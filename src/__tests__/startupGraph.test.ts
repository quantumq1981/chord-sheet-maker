// The Open screen must not wait for the big libraries. This walks every static import that
// starts at main.tsx (type-only imports and import() don't count) and fails when one of them
// is reachable, naming the chain that brings it in.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';

const SRC = resolve(__dirname, '..');
const HEAVY = [
  'opensheetmusicdisplay', '@coderline/alphatab', 'vexflow', 'jspdf', 'jszip', 'html2canvas',
  'pdfjs-dist', 'pdfkit', 'svg-to-pdfkit', '@anthropic-ai/sdk', '@spotify/basic-pitch',
];

/** Module specifiers a file needs at run time as soon as it is imported. */
function staticImports(source: string, fileName: string): string[] {
  const out: string[] = [];
  for (const node of ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true).statements) {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      const named = clause?.namedBindings;
      const onlyTypes = clause && (clause.isTypeOnly
        || (!clause.name && named && ts.isNamedImports(named) && named.elements.length > 0 && named.elements.every((e) => e.isTypeOnly)));
      if (!onlyTypes) out.push((node.moduleSpecifier as ts.StringLiteral).text);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && !node.isTypeOnly) {
      out.push((node.moduleSpecifier as ts.StringLiteral).text);
    }
  }
  return out;
}

function resolveLocal(from: string, spec: string): string | null {
  const base = join(dirname(from), spec.replace(/\?.*$/, ''));
  for (const p of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts')]) {
    if (existsSync(p) && /\.(tsx?|js|mjs)$/.test(p)) return p;
  }
  return null; // css, json, urls
}

function packagesFrom(entry: string): Map<string, string[]> {
  const found = new Map<string, string[]>();
  const seen = new Set<string>([entry]);
  const queue: { file: string; chain: string[] }[] = [{ file: entry, chain: [relative(SRC, entry)] }];
  for (let next = queue.shift(); next; next = queue.shift()) {
    for (const spec of staticImports(readFileSync(next.file, 'utf8'), next.file)) {
      if (!spec.startsWith('.')) {
        const parts = spec.split('/');
        const pkg = spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
        if (!found.has(pkg)) found.set(pkg, next.chain);
        continue;
      }
      const file = resolveLocal(next.file, spec);
      if (!file || seen.has(file)) continue;
      seen.add(file);
      queue.push({ file, chain: [...next.chain, relative(SRC, file)] });
    }
  }
  return found;
}

describe('what the first screen has to download', () => {
  test('none of the big libraries', () => {
    const packages = packagesFrom(join(SRC, 'main.tsx'));
    expect([...packages.keys()]).toContain('react'); // the walk works
    const reached = HEAVY.filter((p) => packages.has(p)).map((p) => `${p} via ${packages.get(p)!.join(' > ')}`);
    expect(reached).toEqual([]);
  });

  test('the walk sees through re-exports and ignores types', () => {
    expect(staticImports("import type { A } from 'a'; import { type B } from 'b'; import c, { type D } from 'c'; export * from 'd'; import 'e'; void import('f');", 'x.ts'))
      .toEqual(['c', 'd', 'e']);
    expect(packagesFrom(join(SRC, 'services/scoreIo.ts')).has('@coderline/alphatab')).toBe(true);
  });
});

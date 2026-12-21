#!/usr/bin/env node
// Build the vendorable plain-JS copy of src/family/familyContract.ts.
//
//   node scripts/build-family-contract.mjs          write src/family/vendor/family-contract.js
//   node scripts/build-family-contract.mjs --check  exit 1 if the committed copy is stale
//
// The output is a UMD file (no imports): `window.FamilyContract` in a browser, `module.exports` in Node.
// It carries a stamp with the sha256 of the TypeScript source and of its own body, so a vendored copy in
// another repo can prove it is unedited (its test re-hashes the body) and say which source it came from.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src/family/familyContract.ts');
const OUT = join(ROOT, 'src/family/vendor/family-contract.js');

export function buildFamilyContract(source) {
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2019, module: ts.ModuleKind.CommonJS, removeComments: false },
  });
  const body = [
    '(function (root, factory) {',
    '  var api = factory();',
    "  if (typeof module === 'object' && module && module.exports) module.exports = api;",
    '  else if (root) root.FamilyContract = api;',
    "})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : null), function () {",
    '  var exports = {};',
    outputText.replace(/^"use strict";\n/, '').replace(/\n+$/, ''),
    '  return exports;',
    '});',
    '',
  ].join('\n');
  const sha = (s) => createHash('sha256').update(s).digest('hex');
  const versionMatch = source.match(/FAMILY_CONTRACT_VERSION = '([^']+)'/);
  const header =
    `/* family-contract.js — GENERATED from chord-sheet-maker src/family/familyContract.ts. Do not edit.\n` +
    ` * family-contract-stamp: version=${versionMatch ? versionMatch[1] : '?'}; src-sha256=${sha(source)}; body-sha256=${sha(body)}\n` +
    ` */\n'use strict';\n`;
  return header + body;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const out = buildFamilyContract(readFileSync(SRC, 'utf8'));
  if (process.argv.includes('--check')) {
    let current = '';
    try { current = readFileSync(OUT, 'utf8'); } catch { /* missing = stale */ }
    if (current !== out) { console.error('family-contract.js is stale: run node scripts/build-family-contract.mjs'); process.exit(1); }
    console.log('family-contract.js is fresh');
  } else {
    writeFileSync(OUT, out);
    console.log(`wrote ${OUT}`);
  }
}

#!/usr/bin/env node
// Build the vendorable plain-JS copies of src/family/familyContract.ts, familyInbox.ts and bandNotes.ts.
//
//   node scripts/build-family-contract.mjs          write src/family/vendor/{family-contract,family-inbox,band-notes}.js
//   node scripts/build-family-contract.mjs --check  exit 1 if a committed copy is stale
//
// Each output is a UMD file (no imports): `window.FamilyContract` / `window.FamilyInbox` / `window.BandNotes` in a browser (the
// contract's script first), `module.exports` in Node. It carries a stamp with the sha256 of the TypeScript source and
// of its own body, so a vendored copy in another repo can prove it is unedited (its test re-hashes the body) and say
// which source it came from.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(ROOT, 'src/family');
const sha = (s) => createHash('sha256').update(s).digest('hex');
const versionOf = (source) => (source.match(/FAMILY_CONTRACT_VERSION = '([^']+)'/) || [])[1] || '?';

/** One module as a UMD file. `needs`: the vendored module it imports, as { global, file }. */
function umd({ source, from, global, out, version, needs }) {
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2019, module: ts.ModuleKind.CommonJS, removeComments: false },
  });
  const code = outputText.replace(/^"use strict";\n/, '').replace(/\n+$/, '');
  const body = [
    '(function (root, factory) {',
    ...(needs ? [
      `  if (typeof module === 'object' && module && module.exports) module.exports = factory(require('./${needs.file}'));`,
      `  else if (root) root.${global} = factory(root.${needs.global});`,
      "})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : null), function (needed) {",
      '  var exports = {}, require = function () { return needed; };',
    ] : [
      '  var api = factory();',
      "  if (typeof module === 'object' && module && module.exports) module.exports = api;",
      `  else if (root) root.${global} = api;`,
      "})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : null), function () {",
      '  var exports = {};',
    ]),
    code,
    '  return exports;',
    '});',
    '',
  ].join('\n');
  return `/* ${out} — GENERATED from chord-sheet-maker src/family/${from}. Do not edit.\n` +
    ` * family-contract-stamp: version=${version}; src-sha256=${sha(source)}; body-sha256=${sha(body)}\n` +
    ` */\n'use strict';\n` + body;
}

export const buildFamilyContract = (source) =>
  umd({ source, from: 'familyContract.ts', global: 'FamilyContract', out: 'family-contract.js', version: versionOf(source) });

/** `contract` is familyContract.ts's source: the inbox carries the version of the contract it was built with. */
export const buildFamilyInbox = (source, contract) =>
  umd({ source, from: 'familyInbox.ts', global: 'FamilyInbox', out: 'family-inbox.js', version: versionOf(contract),
    needs: { global: 'FamilyContract', file: 'family-contract.js' } });

/** Band notes read as music; needs the contract for a chart's header. */
export const buildBandNotes = (source, contract) =>
  umd({ source, from: 'bandNotes.ts', global: 'BandNotes', out: 'band-notes.js', version: versionOf(contract),
    needs: { global: 'FamilyContract', file: 'family-contract.js' } });

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const read = (f) => readFileSync(join(DIR, f), 'utf8');
  const contract = read('familyContract.ts');
  const outputs = { 'family-contract.js': buildFamilyContract(contract), 'family-inbox.js': buildFamilyInbox(read('familyInbox.ts'), contract),
    'band-notes.js': buildBandNotes(read('bandNotes.ts'), contract) };
  let stale = false;
  for (const [file, text] of Object.entries(outputs)) {
    const at = join(DIR, 'vendor', file);
    if (process.argv.includes('--check')) {
      let current = '';
      try { current = readFileSync(at, 'utf8'); } catch { /* missing = stale */ }
      if (current !== text) { stale = true; console.error(`${file} is stale: run node scripts/build-family-contract.mjs`); }
    } else {
      writeFileSync(at, text);
      console.log(`wrote ${at}`);
    }
  }
  if (stale) process.exit(1);
  if (process.argv.includes('--check')) console.log('the vendored copies are fresh');
}

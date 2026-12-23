# signalsmith-stretch.js

Signalsmith Stretch 1.3.2 (MIT, © Geraint Luff / Signalsmith Audio Ltd., licence beside this file).
`SignalsmithStretch.mjs` from the npm package `signalsmith-stretch@1.3.2`, unmodified, renamed to `.js`.
One file is both the page-side loader and the AudioWorklet; the WASM is embedded in it (there is no `.wasm`),
and it uses no `SharedArrayBuffer`, so it runs on GitHub Pages without COOP/COEP headers.

To upgrade: replace the file and the SHA-256 in `src/audio/__tests__/stretchNode.test.ts`.

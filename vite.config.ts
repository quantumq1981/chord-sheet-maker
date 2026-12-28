import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { copyFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

/** The most the first page may download before it works: script, gzipped as Pages sends it. */
const STARTUP_BUDGET_KB = 300;

export default defineConfig({
  base: './',
  plugins: [
    react(),
    // The AlphaTab web worker (alphaTab.worker.min.mjs) imports alphaTab.core.mjs
    // at runtime relative to its own URL. Copy the minified core alongside the
    // worker so the import resolves in both dev and production.
    {
      name: 'copy-alphatab-core',
      async buildStart() {
        const src = resolve('./node_modules/@coderline/alphatab/dist/alphaTab.core.min.mjs');
        const dest = resolve('./public/alphaTab.core.mjs');
        await copyFile(src, dest);
      },
      // AlphaTab's bundled entry builds its web worker and audio worklet URLs
      // from its own chunk's import.meta.url (dist/assets/…), so those files
      // must sit next to it. Without them the worker request got index.html:
      // rendering fell back to the main thread after a 20 s timeout and the
      // player could never start.
      async writeBundle(options) {
        const outDir = options.dir ?? resolve('./dist');
        const assets = resolve(outDir, 'assets');
        await mkdir(assets, { recursive: true });
        const dist = resolve('./node_modules/@coderline/alphatab/dist');
        await copyFile(resolve(dist, 'alphaTab.core.min.mjs'), resolve(assets, 'alphaTab.core.mjs'));
        await copyFile(resolve(dist, 'alphaTab.worker.min.mjs'), resolve(assets, 'alphaTab.worker.mjs'));
        await copyFile(resolve(dist, 'alphaTab.worklet.min.mjs'), resolve(assets, 'alphaTab.worklet.mjs'));
      },
    },
    // Fails the build when a big library is back in what the first page loads
    // (startupGraph.test.ts checks the source; this checks what the bundler made of it).
    {
      name: 'startup-budget',
      generateBundle(_options, bundle) {
        const needed = new Set<string>();
        const add = (file: string) => {
          const chunk = bundle[file];
          if (needed.has(file) || chunk?.type !== 'chunk') return;
          needed.add(file);
          chunk.imports.forEach(add);
        };
        for (const [file, chunk] of Object.entries(bundle)) if (chunk.type === 'chunk' && chunk.isEntry) add(file);
        const sizes = Array.from(needed, (file) => {
          const chunk = bundle[file];
          return { file, kb: chunk.type === 'chunk' ? gzipSync(chunk.code).length / 1024 : 0 };
        });
        const total = sizes.reduce((n, x) => n + x.kb, 0);
        const list = sizes.map((x) => `${x.file} ${Math.round(x.kb)} KB`).join(', ');
        if (total > STARTUP_BUDGET_KB) {
          this.error(`The first page needs ${Math.round(total)} KB of script (limit ${STARTUP_BUDGET_KB}): ${list}`);
        }
        this.info(`first page: ${Math.round(total)} KB of script (${list})`);
      },
    },
  ],
  // The Basic Pitch worker (src/audio/transcribeWorker.ts) is an ES module worker.
  worker: { format: 'es' },
  build: {
    target: 'esnext',
    rollupOptions: {
      output: {
        // Only names. Never list a library that has import()s of its own (jsPDF): Vite's
        // preload helper then lands in its chunk and the first page has to load all of it.
        manualChunks: {
          react: ['react', 'react-dom'],
          alphatab: ['@coderline/alphatab'],
        },
      },
    },
  },
  // Prevent Vite from trying to bundle the alphaTab web worker — it is served
  // as a static asset from public/alphaTab.worker.min.mjs.
  optimizeDeps: {
    exclude: ['@coderline/alphatab'],
  },
});

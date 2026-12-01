import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';

mkdirSync(new URL('./dist', import.meta.url), { recursive: true });

// Native or very large dependencies stay external and are resolved from node_modules at runtime.
const external = ['better-sqlite3', '@huggingface/transformers', 'onnxruntime-node', 'sharp', 'unpdf'];

await build({
  entryPoints: [new URL('./src/main.ts', import.meta.url).pathname],
  outfile: new URL('./dist/server.mjs', import.meta.url).pathname,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  external,
  define: { 'process.env.NODE_ENV': '"production"' },
  // CommonJS dependencies bundled into ESM still call require()
  banner: { js: "import { createRequire as __mcCreateRequire } from 'node:module'; const require = __mcCreateRequire(import.meta.url);" },
  logLevel: 'info',
});

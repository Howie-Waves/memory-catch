import { build, context } from 'esbuild';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const dist = join(root, 'dist');
const watch = process.argv.includes('--watch');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

const entries = [
  { in: 'src/background/index.ts', out: 'background', format: 'esm' },
  { in: 'src/content/extractor.ts', out: 'content/extractor', format: 'iife' },
  { in: 'src/content/bridge.ts', out: 'content/bridge', format: 'iife' },
  { in: 'src/popup/popup.ts', out: 'popup/popup', format: 'iife' },
  { in: 'src/sidepanel/sidepanel.ts', out: 'sidepanel/sidepanel', format: 'iife' },
];

const STATIC = ['shared/theme.css', 'popup/popup.html', 'popup/popup.css', 'sidepanel/sidepanel.html', 'sidepanel/sidepanel.css'];

function copyStatic() {
  for (const file of STATIC) {
    mkdirSync(dirname(join(dist, file)), { recursive: true });
    cpSync(join(root, 'src', file), join(dist, file));
  }
  for (const folder of ['icons', '_locales']) cpSync(join(root, folder), join(dist, folder), { recursive: true });
  const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
  manifest.version = pkg.version;
  writeFileSync(join(dist, 'manifest.json'), JSON.stringify(manifest, null, 2));
}

/** Fails the build when the manifest references a file that does not exist. */
function verify() {
  const manifest = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8'));
  const referenced = [
    manifest.background.service_worker,
    manifest.action.default_popup,
    manifest.side_panel.default_path,
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
    ...manifest.content_scripts.flatMap((c) => c.js),
    'content/extractor.js',
    `_locales/${manifest.default_locale}/messages.json`,
  ];
  const missing = referenced.filter((file) => !existsSync(join(dist, file)));
  if (missing.length) throw new Error(`extension build is missing: ${missing.join(', ')}`);
}

const options = (entry) => ({
  entryPoints: [join(root, entry.in)],
  outfile: join(dist, `${entry.out}.js`),
  bundle: true,
  format: entry.format,
  target: 'chrome123',
  platform: 'browser',
  sourcemap: watch ? 'inline' : false,
  minify: !watch,
  legalComments: 'none',
  logLevel: 'warning',
});

if (!watch) rmSync(dist, { recursive: true, force: true });
copyStatic();
if (watch) {
  for (const entry of entries) await (await context(options(entry))).watch();
  console.log('watching extension sources…');
} else {
  await Promise.all(entries.map((entry) => build(options(entry))));
  verify();
  console.log(`extension built → ${dist}`);
}

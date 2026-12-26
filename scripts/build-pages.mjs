// Run after npm run build. Copy only the standalone public web client into
// the repository's GitHub Pages worktree, with all URLs scoped to the project.
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

const out = resolve(process.argv[2] ?? 'outputs/pages');
const scope = '/pvz-android/';
const html = await readFile('dist/index.html', 'utf8');
const entry = html.match(/src="\/(_expo\/static\/js\/web\/index-[a-f0-9]+\.js)"/)?.[1];
if (!entry) throw new Error('Build the web client first');
await mkdir(join(out, dirname(entry)), { recursive: true });
for (const path of [entry, 'sw.js', 'pwa-icon-192.png', 'pwa-icon-512.png', 'favicon.ico']) {
  await copyFile(join('dist', path), join(out, path));
}
await writeFile(join(out, '.nojekyll'), '');
await writeFile(join(out, 'index.html'), html.replaceAll('href="/', 'href="' + scope)
  .replaceAll('src="/', 'src="' + scope).replace("register('/sw.js'", "register('" + scope + "sw.js'"));
const manifest = JSON.parse(await readFile('dist/manifest.json', 'utf8'));
manifest.start_url = manifest.scope = scope;
for (const icon of manifest.icons) icon.src = scope + icon.src.slice(1);
await writeFile(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));

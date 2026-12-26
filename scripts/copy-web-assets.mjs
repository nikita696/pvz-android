import { createHash } from 'node:crypto';
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(new URL('../package.json', import.meta.url)));
const dist = join(root, 'dist');
const assets = ['manifest.json', 'pwa-icon-192.png', 'pwa-icon-512.png'];
await Promise.all(assets.map(asset => copyFile(join(root, 'public', asset), join(dist, asset))));

const html = await readFile(join(dist, 'index.html'), 'utf8');
const entry = html.match(/src="\/(_expo\/static\/js\/web\/index-[a-f0-9]+\.js)"/)?.[1];
if (!entry) throw new Error('Could not locate the Expo entry script');
const hash = createHash('sha384').update(await readFile(join(dist, entry))).digest('base64');
const worker = await readFile(join(root, 'public/sw.js'), 'utf8');
const revision = createHash('sha256').update(html).update(worker).digest('hex').slice(0, 16);
await writeFile(join(dist, 'sw.js'), worker
  .replaceAll('__ENTRY__', entry)
  .replace('__REVISION__', revision)
  .replace('__INTEGRITY__', 'sha384-' + hash));

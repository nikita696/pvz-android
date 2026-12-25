/* global caches, fetch, self, URL, Request */

// Postbuild pins each shell to the JS file referenced by that exact HTML.
const PREFIX = 'pvz-android-shell-';
const CACHE_NAME = PREFIX + 'v5-afa88d0c5f370523';
const root = self.registration.scope;
const entry = new URL('_expo/static/js/web/index-91157514bbc4c70715aac430139bf2b2.js', root).href;
const assets = [entry, ...['manifest.json', 'pwa-icon-192.png', 'pwa-icon-512.png', 'favicon.ico']
  .map(path => new URL(path, root).href)];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const page = await fetch(root, { cache: 'reload' });
    if (!page.ok || !(await page.clone().text()).includes('_expo/static/js/web/index-91157514bbc4c70715aac430139bf2b2.js')) {
      throw new Error('Deployment changed during install');
    }
    await cache.addAll(assets.map(url => new Request(url, {
      integrity: url === entry ? 'sha384-tEMkSCr6X2ecbtZPetM26zxdgj4B0sDCyaooEjjR3/dEBGgV1VHI6Fj75Jv6e1kz' : '',
    })));
    await cache.put(root, page);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  url.search = '';
  const navigation = request.mode === 'navigate' && (url.href === root || url.href === root + 'index.html');
  // Precise allowlist. Neither API responses nor user input enter Cache Storage.
  if (!navigation && !assets.includes(url.href)) return;
  const key = navigation ? root : url.href;
  event.respondWith(caches.open(CACHE_NAME).then(async cache => (await cache.match(key)) || fetch(request)));
});

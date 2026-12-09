// Filled after Vite emits the complete site, including the GLBs for levels not yet visited.
const files = /* ASSETS */ [];
const scope = self.registration.scope;
const prefix = `robi:${scope}:`;
const version = `${prefix}__VERSION__`;
const urls = new Set(files.map((file) => new URL(file, scope).href));
const home = new URL('index.html', scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(version)
      .then((cache) => cache.addAll([...urls].map((url) => new Request(url, { cache: 'reload' })))),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith(prefix) && key !== version)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  url.search = '';
  const key =
    event.request.mode === 'navigate' && (url.href === scope || url.href === home)
      ? home
      : url.href;
  if (!urls.has(key)) return;
  event.respondWith(
    (async () => (await (await caches.open(version)).match(key)) ?? fetch(event.request))(),
  );
});

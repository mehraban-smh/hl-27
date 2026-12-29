// Keeps a copy on the phone, so an accepted player can also play without internet.
// Pages come from the internet first. The game file is big, so the copy is used first (its name changes with every version).
const CACHE = 'hardo-line-1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

async function answer(request) {
  const cache = await caches.open(CACHE);
  const isGame = /game-\w+\.bin$/.test(new URL(request.url).pathname);
  const copy = await cache.match(request, { ignoreSearch: true });
  if (isGame && copy) return copy;
  try {
    const reply = await fetch(request, isGame ? {} : { cache: 'no-cache' });     // always the newest pages, not the phone's 10-minute copy
    if (reply.ok) {
      await cache.put(request, reply.clone());
      if (isGame) {                                    // the new version is safe on the phone: remove the older one
        for (const old of await cache.keys()) if (/game-\w+\.bin$/.test(old.url) && old.url !== request.url) await cache.delete(old);
      }
    }
    return reply;
  } catch (e) {
    if (copy) return copy;
    throw e;
  }
}

self.addEventListener('fetch', (e) => {
  const own = new URL(e.request.url).origin === self.location.origin;
  if (e.request.method === 'GET' && own) e.respondWith(answer(e.request));
});

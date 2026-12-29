// Keeps a copy on the phone, so an accepted player can also play without internet.
// Pages come from the internet first, and from the copy when the internet fails or is slow. There is always something to show.
// The game file is big, so the copy is used first (its name changes with every version).
const CACHE = 'hardo-line-1';
const HOME = self.registration.scope;                  // the page itself, without ?home
const PARTS = ['', 'config.js', 'gate.js', 'gate.css', 'fonts/lalezar.ttf', 'fonts/vazirmatn.woff2', 'icons/peach-192.png'].map((p) => HOME + p);
const isGame = (url) => /game-\w+\.bin$/.test(url);

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(Promise.all(PARTS.map((url) => newest(url).catch(() => null))));     // a copy of every part from the start
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// The newest version from the internet, kept on the phone. Gives up when there is no answer in time.
async function newest(url, wait = 15000) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), wait);
  let reply;
  try { reply = await fetch(url, { cache: 'no-cache', signal: stop.signal }); } finally { clearTimeout(timer); }
  if (!reply.ok) throw new Error(url + ' ' + reply.status);
  const body = await reply.arrayBuffer();
  const clean = () => new Response(body.slice(0), { headers: { 'Content-Type': reply.headers.get('Content-Type') || '' } });
  await (await caches.open(CACHE)).put(url, clean()).catch(() => {});              // the phone may be full
  return clean();
}

async function page(url) {
  const copy = await (await caches.open(CACHE)).match(url, { ignoreSearch: true });
  try {
    return await newest(url, copy ? 2500 : 15000);     // with a copy ready, there is no need to wait long
  } catch (e) {
    if (copy) return copy;
    if (url !== HOME) return Response.error();
    return new Response('<!DOCTYPE html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
      + '<body style="margin:0;height:100vh;display:grid;place-content:center;text-align:center;background:#0d0620;color:#fff;font:20px Tahoma">'
      + '<p>وصل نشد. اینترنتت رو چک کن.</p><button onclick="location.reload()" style="font:bold 20px Tahoma;padding:14px;border:0;border-radius:14px;background:#ffc94d">دوباره امتحان کن</button>',
      { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
}

async function gameFile(request) {
  const cache = await caches.open(CACHE);
  const copy = await cache.match(request.url);
  if (copy) return copy;
  const reply = await fetch(request.url);
  if (!reply.ok) return reply;
  try {
    await cache.put(request.url, reply.clone());
    for (const old of await cache.keys()) if (isGame(old.url) && old.url !== request.url) await cache.delete(old);     // the new one is safe: remove the older one
  } catch (e) { /* the phone may be full: play without a copy */ }
  return reply;
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (isGame(url.pathname)) e.respondWith(gameFile(e.request));
  else e.respondWith(page(e.request.mode === 'navigate' ? HOME : url.origin + url.pathname));
});

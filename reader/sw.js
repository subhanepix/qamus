// Qāriʾ service worker, scoped to /reader/. It controls the reader page, so it also serves the
// shared site files the page loads (engine.js, data/). Cache-first, filled as files are used;
// the shell and the start-up data are fetched at install so the reader opens offline.
const VERSION = 'qari-v1';
const SHELL = [
  './', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest',
  'lib/analyze.js', 'lib/arabic.js', 'lib/data.js', 'lib/endings.js', 'lib/lexicon.js',
  'lib/morph.js', 'lib/sense.js', 'lib/syntax.js', 'lib/ocr.js', 'lib/ocrfix.js',
  '../engine.js', '../particles.js', '../icon-512.png', '../data/hw/index.json', '../data/morph.json',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('qari-') && k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  const font = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (!sameOrigin && !font) return;
  // Code files: network first so a deploy shows up, cache as fallback offline.
  const code = sameOrigin && /\.(js|html|css|webmanifest)$|\/$/.test(url.pathname) && !url.pathname.includes('/vendor/');
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    if (code) {
      try {
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      } catch {
        return (await cache.match(req, { ignoreSearch: true })) || Response.error();
      }
    }
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
    return res;
  })());
});

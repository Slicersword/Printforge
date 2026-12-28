// Offline support and fast starts. The saved copy is used straight away, and a fresh copy is fetched in the background,
// so a new upload shows up on the reload after next at the latest. Raise the number in CACHE with each release: the new
// files are then downloaded together and used from the next reload.
const CACHE = 'printforge-v26';
const SHELL = ['./', 'index.html', 'css/app.css', 'css/extras.css', 'manifest.webmanifest', 'assets/icon.svg', 'vendor/manifold.js', 'vendor/manifold.wasm',
  'js/main.js', 'js/kernel.js', 'js/math.js', 'js/scene.js', 'js/shapes.js', 'js/renderer.js', 'js/viewport.js', 'js/ui.js', 'js/io.js',
  'js/printers.js', 'js/generators.js', 'js/sketch.js', 'js/script.js', 'js/printprep.js', 'js/textshape.js', 'js/gcode.js', 'js/palette.js', 'js/makers.js', 'js/keychains.js', 'js/signs.js', 'js/repair.js', 'js/tools.js', 'js/qr.js', 'js/studio.js', 'js/mold.js', 'js/cost.js', 'js/joints.js', 'js/pattern.js', 'js/enclosure.js', 'js/models.js', 'js/texture.js', 'js/templates.js', 'js/printlink.js', 'js/storage.js', 'js/fillet.js', 'js/motion.js', 'js/share.js', 'js/geo.js', 'js/geoops.js', 'js/worker.js'];
// 'no-cache' asks the server whether the file changed, instead of trusting the browser's own ten-minute copy
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'no-cache' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('printforge-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); }); // deletes only PrintForge's own old caches
self.addEventListener('fetch', (e) => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url); const sameOrigin = url.origin === self.location.origin; const font = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (!sameOrigin && !font) return;
  const saved = caches.open(CACHE).then((c) => c.match(req, { ignoreSearch: sameOrigin }));
  const fresh = async () => {
    const res = await (sameOrigin ? fetch(url.href, { cache: 'no-cache' }) : fetch(req));
    if (res.ok || res.type === 'opaque') { const copy = res.clone(); const c = await caches.open(CACHE); await c.put(req, copy); }
    return res;
  };
  e.respondWith(saved.then((hit) => hit || fresh()));
  e.waitUntil(saved.then((hit) => (hit && !(font && url.hostname === 'fonts.gstatic.com') ? fresh() : null)).catch(() => {})); // font files never change
});

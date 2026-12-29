// Keeps RoboRoute working without internet, such as in a competition venue.
// Online, files always come from the network, so a new release shows up at once.
const CACHE = 'roboroute-4.1.0';
const FILES = `./ manifest.webmanifest css/app.css js/app.js js/version.js js/store.js js/actions.js js/share.js vendor/three.min.js
js/core/geometry.js js/core/fields.js js/core/model.js js/core/sim.js js/core/checks.js js/core/codegen.js js/core/templates.js js/core/sketch.js
js/scene/stage.js js/scene/materials.js js/scene/field3d.js js/scene/robot3d.js js/scene/route3d.js
js/ui/dom.js js/ui/icons.js js/ui/workspace.js js/ui/steps.js js/ui/inspector.js js/ui/timeline.js js/ui/code.js js/ui/dialogs.js
fonts/gabarito.woff2 fonts/figtree.woff2 fonts/jetbrains-mono.woff2 img/icon.svg img/icon-192.png img/icon-512.png
img/fields/override-matches.jpg img/fields/override-skills.jpg img/fields/push-back-matches.jpg img/fields/push-back-skills.jpg
img/fields/high-stakes-matches.jpg img/fields/high-stakes-skills.jpg img/fields/over-under-matches.jpg img/fields/over-under-skills.jpg img/fields/empty-field.jpg`.split(/\s+/);

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('roboroute-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const net = fetch(e.request).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return res;
  });
  const saved = () => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || (e.request.mode === 'navigate' ? caches.match('./') : undefined));
  // Venue Wi-Fi often hangs instead of failing, so use the saved copy after a short wait.
  const slow = new Promise((done) => setTimeout(done, 2500));
  e.respondWith(Promise.race([net.catch(() => null), slow]).then((res) => res || saved()).then((res) => res || net));
});

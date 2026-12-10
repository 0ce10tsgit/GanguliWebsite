// Offline cache for the text editor. Scoped to /tools/text-editor/ only.
// Page, style.css, app.js: network-first (so updates show up), falling back to cache when offline.
// Fonts/icon: cache-first (they rarely change).
const CACHE = 'text-editor-v1';
// Keep the ?v= numbers in sync with index.html. Keep v1 until the first deployment.
const PRECACHE = ['./', './index.html', './style.css?v=1', './app.js?v=1', './diagram.js?v=1', './snapshot.js?v=1', './spell.js?v=1', './vendor/en_US.aff', './vendor/en_US.dic', './vendor/marked.min.js', './vendor/purify.min.js?rev=3.5.1', './assets/shapes/box.png', './assets/shapes/browser.png', './assets/shapes/bulb.png', './assets/shapes/circle.png', './assets/shapes/cloud.png', './assets/shapes/db.png', './assets/shapes/diamond.png', './assets/shapes/docker.png', './assets/shapes/firewall.png', './assets/shapes/folder.png', './assets/shapes/git.png', './assets/shapes/laptop.png', './assets/shapes/lb.png', './assets/shapes/line.png', './assets/shapes/microcontroller.png', './assets/shapes/note.png', './assets/shapes/person.png', './assets/shapes/phone.png', './assets/shapes/queue.png', './assets/shapes/rounded.png', './assets/shapes/router.png', './assets/shapes/sensor.png', './assets/shapes/server.png', './assets/shapes/vault.png', '../../image.png'];

self.addEventListener('install', (e) => {
    // Refresh precached files even when their v1 URLs are unchanged.
    const requests = PRECACHE.map(url => new Request(new URL(url, self.registration.scope), { cache: 'reload' }));
    e.waitUntil(caches.open(CACHE).then(c => c.addAll(requests)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
    e.waitUntil(
        caches.keys()
            .then(keys => Promise.all(keys.filter(k => k.startsWith('text-editor-') && k !== CACHE).map(k => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (e) => {
    const req = e.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);

    const isFont = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
    if (isFont || url.pathname.endsWith('/image.png')) {
        e.respondWith(
            caches.match(req).then(hit => hit || fetch(req).then(res => {
                if (res.ok || res.type === 'opaque') {
                    const copy = res.clone();
                    caches.open(CACHE).then(c => c.put(req, copy));
                }
                return res;
            }))
        );
        return;
    }

    // Same-origin files inside this folder (page, CSS, JS): network-first.
    const scope = new URL(self.registration.scope);
    if (url.origin === location.origin && url.pathname.startsWith(scope.pathname)) {
        const key = req.mode === 'navigate' ? './index.html' : req;
        e.respondWith(
            fetch(req).then(res => {
                if (res.ok) {
                    const copy = res.clone();
                    caches.open(CACHE).then(c => c.put(key, copy));
                }
                return res;
            }).catch(() => caches.match(key).then(hit => hit || caches.match('./')))
        );
    }
});

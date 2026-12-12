// offline cache for the app"s own files; chat + feed always go to the network
const V = "bs-135c03fdbe", FILES = ["./", "apple-touch-icon.png", "city.jpg", "config.js", "icon-192.png", "icon-512.png", "icon-maskable-512.png", "icon.png", "index.html", "ios.js", "manifest.webmanifest", "room.jpg", "shim.js", "spotify.js", "supabase.js", "viz/LICENSE-butterchurn-presets.txt", "viz/LICENSE-butterchurn.txt", "viz/bg.jpg", "viz/butterchurn.min.js", "viz/butterchurnPresets.min.js", "viz/viz.html", "viz/viz.js", "web.js"];
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(V).then(c => c.addAll(FILES))); });
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => { const u = new URL(e.request.url); if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request))); });

// Service worker del Giradischi: tiene l'app (non la musica) in memoria per aprirla senza internet.
const V = "giradischi-v6";
const CORE = ["./", "index.html", "icon.png"];

self.addEventListener("install", e => {
  e.waitUntil(
    caches.open(V)
      .then(c => c.addAll(CORE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET") return;
  const u = new URL(r.url);

  if (u.origin === location.origin) {
    const isHtml = r.mode === "navigate" || u.pathname.endsWith("/") || u.pathname.endsWith("/index.html");
    e.respondWith(
      isHtml
        ? fetch(r)
            .then(x => {
              if (x.ok) caches.open(V).then(c => c.put(r, x.clone()));
              return x;
            })
            .catch(() => caches.match(r, { ignoreSearch: true }).then(m => m || caches.match("index.html")))
        : caches.match(r, { ignoreSearch: true }).then(m => {
            const net = fetch(r)
              .then(x => {
                if (x.ok) caches.open(V).then(c => c.put(r, x.clone()));
                return x;
              })
              .catch(() => m);
            return m || net;
          })
    );
  } else if (/(^|\.)(googleapis|gstatic)\.com$/.test(u.hostname)) {
    e.respondWith(
      caches.match(r).then(m => m || fetch(r).then(x => {
        if (x.ok) caches.open(V).then(c => c.put(r, x.clone()));
        return x;
      }))
    );
  }
});

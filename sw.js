// Service worker del Giradischi: tiene l'app (non la musica) in memoria per aprirla senza internet.
const V = "giradischi-v2";
const CORE = ["./", "index.html", "icon.png", "./lyrics.js"];
const FRESH_PATHS = new Set(["/", "/index.html", "/lyrics.js"]);

self.addEventListener("install", e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isFreshTarget(request, url) {
  if (request.mode === "navigate") return true;
  const path = url.pathname.endsWith("/") && url.pathname.length > 1
    ? url.pathname.slice(0, -1)
    : url.pathname;
  return FRESH_PATHS.has(path) || path.endsWith("/index.html") || path.endsWith("/lyrics.js");
}

self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET") return;
  const u = new URL(r.url);

  if (u.origin === location.origin) {
    if (isFreshTarget(r, u)) {
      // Network-first per index.html e lyrics.js: aggiornamenti subito al primo refresh.
      e.respondWith(
        fetch(r)
          .then(x => {
            if (x.ok) caches.open(V).then(c => c.put(r, x.clone()));
            return x;
          })
          .catch(() =>
            caches.match(r, { ignoreSearch: true })
              .then(m => m || (r.mode === "navigate" ? caches.match("index.html") : undefined))
          )
      );
    } else {
      // Stale-while-revalidate per il resto dell'origine.
      e.respondWith(
        caches.match(r, { ignoreSearch: true }).then(m => {
          const net = fetch(r)
            .then(x => {
              if (x.ok) caches.open(V).then(c => c.put(r, x.clone()));
              return x;
            })
            .catch(() => m);
          return m || net;
        })
      );
    }
  } else if (/(^|\.)(googleapis|gstatic)\.com$/.test(u.hostname)) {
    e.respondWith(
      caches.match(r).then(m => m || fetch(r).then(x => {
        caches.open(V).then(c => c.put(r, x.clone()));
        return x;
      }))
    );
  }
});

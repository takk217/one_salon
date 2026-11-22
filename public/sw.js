/* サロン投稿・カルテ帳 の Service Worker
 * - 画面（HTML）はネット優先。つながらないときは前に開いた画面を出す
 * - JS・CSS・アイコン・フォントは、一度読んだものを手元に置いて速く開く
 * - /api/ （カルテのデータやAI）は手元に置かない
 */
const VERSION = "v2";
const SHELL = `shell-${VERSION}`;
const RUNTIME = `runtime-${VERSION}`;

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(SHELL)
      .then(c => c.addAll(["/offline.html", "/icons/icon-192.png", "/manifest.webmanifest"]))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== SHELL && k !== RUNTIME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isStatic(url) {
  if (url.origin === self.location.origin) {
    return url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/");
  }
  return url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
}

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin && url.pathname.startsWith("/api/")) return;

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then(res => {
          if (res.ok && !res.redirected && url.origin === self.location.origin) {
            const copy = res.clone();
            caches.open(RUNTIME).then(c => c.put(url.pathname === "/" ? "/" : req, copy));
          }
          return res;
        })
        .catch(async () => (await caches.match(req)) || (await caches.match("/")) || caches.match("/offline.html"))
    );
    return;
  }

  if (isStatic(url)) {
    event.respondWith(
      caches.match(req).then(
        hit =>
          hit ||
          fetch(req).then(res => {
            if (res.ok || res.type === "opaque") {
              const copy = res.clone();
              caches.open(RUNTIME).then(c => c.put(req, copy));
            }
            return res;
          })
      )
    );
  }
});

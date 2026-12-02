// SmartNote 웹앱 서비스 워커: 앱 파일(HTML·JS·CSS·글꼴)만 캐시한다.
// 노트와 API 키는 캐시하지 않으며(IndexedDB·localStorage에 있음), Anthropic API 요청은 건드리지 않는다.
const CACHE = "smartnote-app-v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  const font = url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
  if (!sameOrigin && !font) return; // api.anthropic.com 등은 그대로 네트워크로

  // 페이지: 네트워크 우선(새 버전 반영), 오프라인이면 캐시
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match("./"))),
    );
    return;
  }
  // 파일 이름에 해시가 붙은 자산·글꼴: 캐시 우선
  e.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok || res.type === "opaque") {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});

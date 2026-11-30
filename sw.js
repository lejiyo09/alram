/* MOMENT 서비스 워커 — 앱 셸 오프라인 캐시 + 알림 클릭 처리
 * 배포 시 파일을 바꾸면 CACHE 버전을 올려야 사용자 기기에 새 파일이 반영된다.
 */
const CACHE = 'moment-v1.2.0';
const ASSETS = [
  './', './index.html', './styles.css', './app.js', './i18n.js', './sounds.js', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('moment-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// 캐시 우선(cache-first). 네비게이션 요청은 오프라인일 때 index.html로 대체.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: req.mode === 'navigate' }).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      }).catch(() => (req.mode === 'navigate' ? caches.match('./index.html') : Response.error()));
    })
  );
});

// 알림을 누르면 열려 있는 MOMENT 창으로 이동(없으면 새로 연다)
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) { c.postMessage({ type: 'focus' }); if ('focus' in c) return c.focus(); }
    return self.clients.openWindow('./');
  })());
});

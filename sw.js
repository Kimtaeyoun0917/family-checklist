/* ─────────────────────────────────────────────────────────────
   우리집 체크리스트 — Service Worker

   - 앱 셸(index.html, css, js, 아이콘): 캐시 사용 + 뒤에서 갱신
   - 화면 이동(navigate): 네트워크 우선, 실패하면 캐시된 index.html
   - Apps Script API(다른 출처): 절대 캐시하지 않음 (네트워크 전용)
     → 체크 상태가 오래된 값으로 되돌아가는 일을 막습니다.
   ───────────────────────────────────────────────────────────── */

var CACHE_NAME = 'family-checklist-v10';
var VERSION = '1.2.3';
var SHELL = [
  './',
  './index.html',
  './style.css?v=' + VERSION,
  './app.js?v=' + VERSION,
  './manifest.json?v=' + VERSION,
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      // 하나가 실패해도 나머지는 캐시되도록 개별 요청으로 넣습니다.
      return Promise.all(SHELL.map(function (url) {
        return cache.add(new Request(url, { cache: 'reload' })).catch(function () { return null; });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (key) {
        return key !== CACHE_NAME;
      }).map(function (key) {
        return caches.delete(key);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var request = event.request;

  // GET 이외(체크·추가·삭제 POST)는 그대로 네트워크로
  if (request.method !== 'GET') return;

  var url;
  try { url = new URL(request.url); } catch (e) { return; }

  // 같은 출처(앱 파일)가 아니면 손대지 않음 = Apps Script API는 캐시 금지
  if (url.origin !== self.location.origin) return;

  // 화면 이동: 네트워크 먼저, 안 되면 캐시된 index.html
  // (안드로이드 WebView·홈화면 앱에서 이전 화면이 남지 않도록 항상 새 문서를 먼저 받는다)
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(new Request(request, { cache: 'no-store' })).then(function (response) {
        if (response && response.ok) {
          var copy = response.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put('./index.html', copy);
          });
        }
        return response;
      }).catch(function () {
        return caches.match('./index.html').then(function (cached) {
          return cached || caches.match('./');
        });
      })
    );
    return;
  }

  // 정적 파일: 캐시 먼저 주고, 뒤에서 새 버전으로 갱신
  event.respondWith(
    caches.match(request).then(function (cached) {
      var network = fetch(request).then(function (response) {
        if (response && response.ok) {
          var copy = response.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(request, copy);
          });
        }
        return response;
      }).catch(function () { return cached; });

      return cached || network;
    })
  );
});

// 새 버전 알림용(앱에서 필요하면 사용)
self.addEventListener('message', function (event) {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

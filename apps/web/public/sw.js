// 테라호밍 서비스 워커: 오프라인에서도 앱을 열 수 있게 한다.
// - 화면(HTML): 네트워크 먼저 (3초 넘게 걸리면 저장해 둔 화면), 안 되면 마지막으로 받은 화면
// - /_next/static, /fonts: 이름에 내용이 들어 있어 캐시 먼저
// - /api/market: 네트워크 먼저, 안 되면 마지막으로 받은 시세 (오류 응답은 저장하지 않는다).
//   no-store여도 저장한다: 온라인에서는 늘 새로 받고, 저장본은 오프라인일 때만 쓰기 때문
//   (오프라인에서 받아 둔 적 없는 지역은 '불러오지 못했어요'로 나온다)
const VERSION = 'v2';
const SHELL = `shell-${VERSION}`;
const STATIC = `static-${VERSION}`;
const DATA = `data-${VERSION}`;
const STATIC_MAX = 300;
// 지도를 옮길 때마다 주소가 달라 끝없이 쌓인다: 오래 안 쓴 것부터 지운다
const DATA_MAX = 200;
const NAV_TIMEOUT = 3000;
// 단지 페이지는 가격을 그려 넣은 화면이라 예전 저장본을 서둘러 주지 않는다
const PRICE_TIMEOUT = 12000;

self.addEventListener('install', (e) => {
  // 로그인 전이면 '/'가 로그인 화면으로 넘어간다: 그 화면을 계산기 자리에 저장하지 않는다
  e.waitUntil(
    caches.open(SHELL)
      .then((c) => fetch('/').then(async (res) => {
        if (!storable(res)) return;
        const html = await res.clone().text();
        await c.put('/', res);
        await saveFilesOf(html);
      }))
      .catch(() => {})
      .then(() => self.skipWaiting()),
  );
});

/** 첫 방문 때는 워커가 켜지기 전에 스크립트를 이미 받아 저장되지 않는다: 계산기 화면이 쓰는 파일을 함께 저장해 곧바로 오프라인이 돼도 열리게 (브라우저가 갓 받아 둔 것이라 다시 내려받지 않는다) */
async function saveFilesOf(html) {
  const files = [...new Set(html.match(/\/_next\/static\/[\w\-./~%]+\.(?:js|css)/g))];
  const cache = await caches.open(STATIC);
  await Promise.all(files.map((f) => fetch(f).then((res) => (storable(res) ? safePut(cache, f, res) : undefined), () => {})));
}

self.addEventListener('activate', (e) => {
  const keep = new Set([SHELL, STATIC, DATA]);
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !keep.has(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** 저장할 만한 응답인지: 같은 출처의 200, 다른 주소로 넘어가지 않은 것 (로그인 화면으로 넘어간 응답을 그 주소에 저장하지 않게) */
const storable = (res) => res.status === 200 && res.type === 'basic' && !res.redirected;

/** 저장 실패(저장 공간 부족 등)가 응답을 망치지 않게 */
async function safePut(cache, key, res) {
  try {
    await cache.put(key, res);
    return true;
  } catch {
    return false;
  }
}

async function networkFirst(e, cacheName, key, timeoutMs) {
  const req = e.request;
  const cache = await caches.open(cacheName);
  // 저장이 끝날 때까지 워커가 꺼지지 않게 한다 (저장본을 먼저 준 뒤 늦게 온 응답도)
  let saved = Promise.resolve();
  const net = fetch(req).then((res) => {
    if (storable(res)) {
      saved = safePut(cache, key, res.clone()).then((ok) => (ok && cacheName === DATA ? trim(cache, DATA_MAX) : undefined));
    }
    return res;
  });
  e.waitUntil(net.then(() => saved, () => {})); // 저장본을 먼저 돌려준 뒤 실패해도 처리되지 않은 오류로 남지 않게
  if (timeoutMs) {
    // 느린 연결: 일정 시간 안에 오지 않으면 저장해 둔 것을 먼저 보여 준다 (없으면 계속 기다린다)
    const slow = new Promise((resolve) => setTimeout(resolve, timeoutMs, 'slow'));
    const first = await Promise.race([net.catch(() => 'failed'), slow]);
    if (first !== 'slow' && first !== 'failed') return first;
    const hit = await cache.match(key);
    if (hit) return hit;
    return net;
  }
  try {
    return await net;
  } catch (err) {
    const hit = await cache.match(key);
    if (hit) return hit;
    throw err;
  }
}

// 이번 서비스 워커가 살아 있는 동안 한 번씩만 '최근에 씀'으로 다시 넣는다 (오래 넣은 것부터 지우므로)
const touched = new Set();

async function cacheFirst(req, e) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(req);
  if (hit) {
    if (!touched.has(req.url)) {
      touched.add(req.url);
      // 복사는 화면에 넘기기 전에 해야 한다 (넘긴 뒤에는 이미 읽힌 응답이라 복사가 실패해 저장본이 사라졌다).
      // put은 같은 주소를 한 번에 바꿔 맨 뒤로 보내므로 따로 지우지 않는다
      e.waitUntil(safePut(cache, req, hit.clone()));
    }
    return hit;
  }
  const res = await fetch(req);
  if (storable(res)) {
    touched.add(req.url);
    // 저장을 기다리지 않고 화면에 먼저 준다
    e.waitUntil(safePut(cache, req, res.clone()).then((ok) => (ok ? trim(cache, STATIC_MAX) : undefined)));
  }
  return res;
}

/** 배포가 바뀌면 예전 파일이 쌓이므로 오래 쓰지 않은 것부터 지운다 */
async function trim(cache, max) {
  try {
    const keys = await cache.keys();
    for (const k of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(k);
  } catch {
    /* 다음 기회에 */
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Google 로그인 왕복(리디렉션·쿠키)은 네트워크로만 — 3초 넘으면 저장한 화면을 주는 규칙에 걸리면 안 된다
  if (url.pathname.startsWith('/api/auth/')) return;
  if (req.mode === 'navigate') {
    // 주소의 ?gu= 같은 조건은 화면이 브라우저에서 읽으므로 화면마다 하나로 저장한다 (받아 둔 /map 이면 /map?gu=… 도 오프라인에서 열린다).
    // 단지 페이지만 서버가 조건마다 다른 내용을 그리므로 주소 그대로, 끝없이 쌓이지 않게 개수를 제한하는 쪽에 저장한다
    e.respondWith(url.pathname === '/complex' ? networkFirst(e, DATA, req, PRICE_TIMEOUT) : networkFirst(e, SHELL, url.pathname, NAV_TIMEOUT));
    return;
  }
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/fonts/')) {
    e.respondWith(cacheFirst(req, e));
    return;
  }
  if (url.pathname.startsWith('/api/market/')) {
    e.respondWith(networkFirst(e, DATA, req));
  }
});

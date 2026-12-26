import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/** 맨 위 메뉴(햄버거)를 열고 그 화면으로 간다 */
async function goNav(page: import('@playwright/test').Page, name: '계산기' | '시세 지도' | '살까 말까') {
  await page.getByRole('button', { name: '메뉴' }).click();
  await page.getByRole('navigation', { name: '화면' }).getByRole('link', { name, exact: true }).click();
}

/** 맨 위 '살까 말까' 탭으로 가서 그 안의 도구 탭을 연다 (전월세 vs 매수, 매수 vs 주식) */
async function openDecide(page: import('@playwright/test').Page, tab: '전월세 vs 매수' | '매수 vs 주식') {
  await goNav(page, '살까 말까');
  await page.waitForURL(/\/decide$/);
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  // 탭 없이 두 비교가 위아래로 있다: 그 비교로 내려간다
  await page.getByRole('heading', { name: tab, exact: true }).scrollIntoViewIfNeeded();
}


// 카카오 SDK 대신 쓰는 가짜. 실제처럼 핀을 폭 0인 층 안의 position:absolute 자리에 붙이고, setLevel 하면 idle을 다시 부른다
const FAKE_SDK = `
window.kakao = { maps: {
  load(cb) { cb(); },
  LatLng: function (lat, lng) { this.getLat = () => lat; this.getLng = () => lng; },
  Map: function (el, o) {
    let lv = o.level; const ls = []; const layer = document.createElement('div');
    layer.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;';
    el.style.position = 'relative'; el.appendChild(layer); this._layer = layer; this._ls = ls;
    this.getLevel = () => lv;
    window.__map = this;
    this.view = [37.4, 126.8, 37.7, 127.2];
    this.getBounds = () => ({ getSouthWest: () => new window.kakao.maps.LatLng(this.view[0], this.view[1]), getNorthEast: () => new window.kakao.maps.LatLng(this.view[2], this.view[3]) });
    this.setLevel = (l) => { lv = l; ls.forEach((f) => setTimeout(f)); };
    // 모든 좌표가 지도 아래쪽(카드 밑)에 있다고 치고, 민 만큼을 적어 둔다
    this.panned = []; this.moved = 0; this.panBy = (x, y) => { this.panned.push([x, y]); setTimeout(() => { this.moved += y; }, 400); }; // 실제처럼 조금 뒤에 다 움직인다
    this.getProjection = () => ({ containerPointFromCoords: () => ({ x: el.clientWidth / 4, y: el.clientHeight - 60 - this.moved }) });
    this.setCenter = () => {}; this.relayout = () => {}; this.addControl = () => {};
    this.getCenter = () => o.center;
  },
  CustomOverlay: function (o) {
    const w = document.createElement('div'); w.style.cssText = 'position:absolute;left:80px;top:140px;'; w.dataset.z = String(o.zIndex ?? 0); w.appendChild(o.content);
    this.setMap = (m) => { if (m) m._layer.appendChild(w); else w.remove(); };
  },
  event: { addListener(m, e, cb) { m._ls.push(cb); } },
  ZoomControl: function () {}, ControlPosition: { RIGHT: 0 },
} };`;

/** 분양 지도 위 핀 (지도 아래 목록 버튼과 구분) */
const pins = (page: Page) => page.getByRole('region', { name: '분양 공고 지도' });

async function mockMap(page: Page, { villa = false } = {}) {
  await page.route('https://dapi.kakao.com/**', (r) => r.fulfill({ contentType: 'application/javascript', body: FAKE_SDK }));
  // 지도 아래 구 시세는 이 테스트들에서 다루지 않는다 (market.spec)
  await page.route(/\/api\/market\/(overview|\d{5})(\?|$)/, (r) => r.fulfill({ status: 503, json: { error: 'no_key' } }));
  await page.route('**/api/market/status', (r) => r.fulfill({ json: { available: true, kakaoJsKey: 'test' } }));
  await page.route('**/api/market/map?**', (r) => {
    const u = new URL(r.request().url());
    const level = u.searchParams.get('level');
    // 기본은 빌라 자료가 아직 하나도 없다. 있으면 구·동까지만 (빌라는 단지 좌표가 없다)
    if (u.searchParams.get('type') === 'villa' && (!villa || level === 'complex')) return r.fulfill({ json: { level, items: [] } });
    const items =
      level === 'gu' ? [{ id: '11680', name: '강남구', lat: 37.5, lng: 127.05, deals: 300, medianPrice: 250000, perPyeong: 8000 }]
      : level === 'dong' ? [{ id: '11680:역삼동', name: '역삼동', lat: 37.5, lng: 127.04, deals: 50, medianPrice: 200000, perPyeong: 7000 }]
      : [{ id: 'c1', lawd: '11680', jibun: '1', name: '가단지', lat: 37.5, lng: 127.04, deals: 12, lastPrice: 95000, lastArea: 84.9, lastDate: '2026-11-07', perPyeong: 3700, dong: '역삼동', buildYear: 2015, place: '서울특별시 강남구' }];
    return r.fulfill({ json: { level, items, ...(level === 'gu' ? { updatedAt: '2026-12-09T19:30:00Z' } : {}) } });
  });
  await page.route('**/api/market/complex-trades?**', (r) =>
    r.fulfill({ json: { trades: [{ date: '2026-11-07', price: 95000, areaM2: 84.9, floor: 12 }, { date: '2026-09-20', price: 91000, areaM2: 59.9, floor: 3 }],
      areas: [
        { areaM2: 59, sale: 91000, saleCount: 1, jeonse: 52000, jeonseCount: 3 },
        { areaM2: 84, sale: 95000, saleCount: 4, jeonse: 61000, jeonseCount: 5 },
        { areaM2: 114, sale: null, saleCount: 0, jeonse: 80000, jeonseCount: 1 },
      ] } }));
  await page.route('**/api/market/complexes?**', (r) => {
    const q = new URL(r.request().url()).searchParams.get('q') ?? '';
    const all = [{ id: 'c1', lawd: '11680', jibun: '1', name: '가단지', gu: '강남구', place: '서울특별시 강남구', dong: '역삼동', lat: 37.5, lng: 127.04, deals: 12, lastPrice: 95000, lastArea: 84.9, lastDate: '2026-11-07', perPyeong: 3700 }];
    return r.fulfill({ json: { items: all.filter((x) => x.name.includes(q)) } });
  });
}

test('시세 지도: 단지를 누르면 카드가 지도 위에 보이고, 자료가 없는 종류는 지도 위에 알린다', async ({ page }) => {
  await mockMap(page);
  // 키가 작은 휴대폰(iPhone SE): 지도 아래쪽이 첫 화면 밖으로 나간다
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/map');
  // 핀이 세로로 눌리지 않고 글자 폭만큼 넓다 (iOS에서 '강남구'가 핀 밖으로 삐져나왔다)
  const pin = page.getByRole('button', { name: /^강남 / });
  await expect(pin).toHaveText('강남 8,000만');
  expect((await pin.boundingBox())!.width).toBeGreaterThan(50);
  await pin.click();
  await page.getByRole('button', { name: /^역삼동/ }).click();
  await page.getByRole('button', { name: /^가단지 .*최근 거래/ }).click();
  // 카드는 지도 위에 뜨고, 지도 아래쪽이 화면 밖이면 화면 안으로 당겨진다
  const card = page.getByRole('dialog', { name: '가단지 최근 거래' });
  await expect(card).toBeInViewport();
  await expect(card.getByRole('button', { name: '이 값으로 살 수 있나 보기' })).toBeInViewport({ ratio: 1 });
  // 면적별 매매·전세 중앙값과 전세가율 (전세만 있는 면적은 매매·전세가율이 비어 있다)
  const areas = card.getByRole('table', { name: /면적별 최근 12개월 중앙값/ });
  await expect(areas.getByRole('row', { name: /^84㎡/ })).toHaveText(/84㎡\s*9억 5,000만\s*4건\s*6억 1,000만\s*5건\s*64%/);
  await expect(areas.getByRole('row', { name: /^114㎡/ })).toHaveText(/114㎡\s*–\s*8억\s*1건\s*–/);
  // 좁은 휴대폰에서도 표가 카드 밖으로 넘치지 않는다
  await page.setViewportSize({ width: 320, height: 667 });
  expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  expect(await areas.evaluate((el) => el.parentElement!.scrollWidth - el.parentElement!.clientWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 375, height: 667 });
  await card.getByRole('button', { name: '닫기' }).click();
  await expect(card).toBeHidden();

  await page.getByRole('button', { name: '빌라' }).click();
  await expect(page.getByRole('status').filter({ hasText: '아직 모은 빌라 실거래가 없어요.' })).toBeInViewport();
});

test('시세 지도: 빌라는 단지 단계에서 동까지만 보인다고 알린다', async ({ page }) => {
  await mockMap(page, { villa: true });
  await page.goto('/map');
  await page.getByRole('button', { name: /^강남 / }).click();
  await page.getByRole('button', { name: /^역삼동/ }).click();
  await page.getByRole('button', { name: '빌라' }).click();
  await expect(page.getByRole('status').filter({ hasText: '빌라는 단지별 위치가 없어 동까지만 보여요.' })).toBeVisible();
});

test('시세 지도: 계산기 조건이 있으면 초록색 기준 금액을 보여 준다', async ({ page }) => {
  await mockMap(page);
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.locator('#qs-cash').fill('30000');
  await page.locator('#qs-income').fill('8000');
  await page.getByRole('button', { name: '얼마까지 되는지 보기' }).click();
  await expect(page.getByText('살 수 있는 최대 매매가', { exact: true })).toBeVisible();
  await goNav(page, '시세 지도');
  // 단지 카드는 최근 거래가를 내 최대 매매가와 바로 비교해 준다 (가단지 9.5억)
  await page.getByRole('button', { name: /^강남 / }).click();
  await page.getByRole('button', { name: /^역삼동/ }).click();
  await page.getByRole('button', { name: /^가단지 .*최근 거래/ }).click();
  await expect(page.getByRole('dialog', { name: '가단지 최근 거래' }).getByText(/내 최대 매매가(보다 .+ 비싸요| 안이에요)/)).toBeVisible();
  // 살 수 있는 곳만: 가단지(9.5억)는 최대 매매가를 넘어 숨는다
  await page.getByRole('dialog', { name: '가단지 최근 거래' }).getByRole('button', { name: '닫기' }).click();
  await page.getByRole('checkbox', { name: '살 수 있는 곳만' }).check();
  await expect(page.getByRole('button', { name: /^가단지 .*최근 거래/ })).toBeHidden();
  await expect(page.getByText(/최대 매매가 안의 단지가 없어요/)).toBeVisible();
  // 다시 들어와도 켜진 채로
  await page.reload();
  await expect(page.getByRole('checkbox', { name: '살 수 있는 곳만' })).toBeChecked();
  await page.getByRole('checkbox', { name: '살 수 있는 곳만' }).uncheck();
  await expect(page.getByRole('button', { name: /^가단지 .*최근 거래/ })).toBeVisible();
});

test('시세 지도: 계산기에 다녀와도 보던 확대 단계로 돌아온다', async ({ page }) => {
  await mockMap(page);
  await page.goto('/map');
  await page.getByRole('button', { name: /^강남 / }).click();
  await page.getByRole('button', { name: /^역삼동/ }).click();
  await page.getByRole('button', { name: /^가단지 .*최근 거래/ }).click();
  await page.getByRole('button', { name: '이 값으로 살 수 있나 보기' }).click();
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  // 단지가 있는 구로 지역을 맞춘다
  await expect(page.locator('#district')).toContainText('강남구');
  // 같은 면적(84㎡) 전세 중앙값을 전월세 vs 매수 탭에 넣어 둔다
  await expect(page.getByRole('status').filter({ hasText: "'살까 말까' 탭의 전월세 vs 매수에 이 단지 전세 6억 1,000만을 넣어 뒀어요." })).toBeVisible();
  await openDecide(page, '전월세 vs 매수');
  await expect(page.locator('#rvb-deposit')).toHaveValue('61,000');
  await expect(page.getByText('실거래로 채웠어요: 가단지 전용 84㎡ 최근 12개월 전세 중앙값')).toBeVisible();
  // 살까 말까 → 계산기 → 지도
  await page.goBack();
  await page.waitForURL((u) => u.pathname === '/');
  await page.goBack();
  await expect(page.getByRole('button', { name: /^가단지 .*최근 거래/ })).toBeVisible();
});

test('시세 지도: 단지 이름으로 찾으면 그 단지로 가서 카드를 연다', async ({ page }) => {
  await mockMap(page);
  await page.goto('/map');
  const box = page.getByRole('searchbox', { name: '단지 이름으로 찾기' });
  await box.fill('없는단지');
  await expect(page.getByText(/찾는 단지가 없어요/)).toBeVisible();
  await box.fill('가단');
  await page.getByRole('list', { name: '찾은 단지' }).getByRole('button', { name: /가단지 강남구 역삼동/ }).click();
  await expect(page.getByRole('dialog', { name: '가단지 최근 거래' })).toBeVisible();
  await page.getByText('최근 거래 2건').click();
  await expect(page.getByRole('list', { name: '최근 거래' }).getByText('26.09.20 · 59.9㎡ · 3층')).toBeVisible();
  await expect(page.getByRole('link', { name: '카카오맵에서 주변 보기' })).toHaveAttribute('href', 'https://map.kakao.com/link/map/%EA%B0%80%EB%8B%A8%EC%A7%80,37.5,127.04');
  await expect(box).toHaveValue('');
  // 빌라에서는 단지 검색을 숨긴다 (빌라는 단지 좌표가 없다)
  await page.getByRole('button', { name: '빌라' }).click();
  await expect(box).toBeHidden();
});

test('시세 지도: 내 위치를 누르면 그 주변 단지로 간다', async ({ page, context }) => {
  await mockMap(page);
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 37.5, longitude: 127.04 });
  await page.goto('/map');
  await page.getByRole('button', { name: '내 위치' }).click();
  await expect(page.getByRole('button', { name: /^가단지 .*최근 거래/ })).toBeVisible();
});

test('분양 지도: 진행 중인 공고만 핀으로, 누르면 일정과 주택형별 분양가, 분양가를 계산기로', async ({ page }) => {
  await mockMap(page);
  const kst = (d: number) => new Date(Date.now() + 9 * 3600_000 + d * 86_400_000).toISOString().slice(0, 10);
  const base = { kind: 'apt', region: '서울', units: 500, url: 'https://www.applyhome.co.kr/x', moveIn: '202906', lat: 37.5, lng: 127.04 };
  await page.route('**/api/market/presales', (r) =>
    r.fulfill({
      json: {
        items: [
          { ...base, id: 'p1', name: '새단지', address: '서울특별시 강남구 역삼동 1', rules: ['상한제', '투기과열'], noticeDate: kst(-3), receiptBegin: kst(5), receiptEnd: kst(7), winnerDate: kst(14), contractBegin: kst(30), contractEnd: kst(32),
            models: [{ type: '084.9800A', areaM2: 84.98, units: 120, price: 98000 }, { type: '059.9900A', areaM2: 59.99, units: 80, price: 72000 }], minPrice: 72000, maxPrice: 98000 },
          { ...base, id: 'p2', name: '끝난단지', address: '서울특별시 강남구 역삼동 2', noticeDate: kst(-80), receiptBegin: kst(-70), receiptEnd: kst(-68), winnerDate: kst(-60), contractBegin: kst(-50), contractEnd: kst(-48), models: [], minPrice: null, maxPrice: null },
        ],
      },
    }));
  await page.goto('/map');
  await page.getByRole('group', { name: '주택 종류' }).getByRole('button', { name: '분양' }).click();
  await expect(page.getByRole('region', { name: '분양 공고 지도' })).toBeVisible();
  const pin = pins(page).getByRole('button', { name: /^새단지 .*접수 D-5/ });
  await expect(pin).toBeVisible();
  await expect(pins(page).getByRole('button', { name: /^끝난단지/ })).toHaveCount(0);
  await page.getByLabel('마감한 공고도').check();
  await expect(pins(page).getByRole('button', { name: /^끝난단지 .*마감/ })).toBeVisible();
  // 넓은 화면에서는 목록이 두 칸, 휴대폰은 한 칸
  const rows = page.getByRole('region', { name: /공고 목록/ }).getByRole('listitem');
  await expect(rows).toHaveCount(2);
  const [y0, y1] = [(await rows.nth(0).boundingBox())!.y, (await rows.nth(1).boundingBox())!.y];
  expect(Math.abs(y0 - y1) < 1).toBe(test.info().project.name === 'desktop');
  // 가짜 지도는 핀을 한 자리에 겹쳐 놓는다
  await page.getByLabel('마감한 공고도').uncheck();
  await pin.click();
  const card = page.getByRole('dialog', { name: '새단지 분양 공고' });
  await expect(card).toContainText('청약 접수');
  await expect(card).toContainText('2029년 6월');
  await expect(card).toContainText('분양가상한제 · 투기과열지구');
  await expect(page.getByRole('region', { name: /공고 목록/ }).getByRole('button', { name: /새단지/ })).toContainText('상한제·투기과열');
  await expect(card).toContainText('실거주 의무·전매 제한');
  // 강남구는 규제지역: 최저 7.2억의 20%
  await expect(card).toContainText('규제지역이라 중도금 중 1억 4,400만도 입주 전에 내 돈으로');
  // 최저 분양가 7.2억의 계약금 10%
  await expect(card).toContainText('계약금(10% 기준) 7,200만부터');
  // 띄어쓰기 없는 긴 이름이어도 제목 칸을 넘어 닫기 버튼에 겹치지 않는다
  const title = card.locator('b').first();
  await title.evaluate((e) => { e.textContent = '아주아주긴이름의분양단지아파트에듀포레스트더퍼스트센트럴파크'; });
  expect(await title.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  await expect(card.getByRole('link', { name: '청약홈 공고 보기' })).toHaveAttribute('href', 'https://www.applyhome.co.kr/x');
  await card.getByRole('button', { name: /^59A · 전용 59.99㎡ .*살 수 있나 보기/ }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('#price')).toHaveValue('72,000');
  // 공고 주소의 지역으로 맞춘다
  await expect(page.locator('#district')).toContainText('강남구');
  await expect(page.getByRole('status').filter({ hasText: '서울 강남구 기준으로' })).toBeVisible();
  // 분양은 중개보수가 없다
  await expect(page.getByRole('checkbox', { name: /분양\(청약\)으로 사요/ })).toBeChecked();
  await expect(page.getByText(/^세금·법무·중도금 이자 /)).toBeVisible();
  // 7.2억: 계약금 7,200만 · 중도금 4억 3,200만 · 잔금 2억 1,600만
  const plan = page.getByRole('note', { name: '분양 대금 나눠 내기' });
  await expect(plan).toContainText('계약금 7,200만');
  await expect(plan).toContainText('중도금 4억 3,200만');
  await expect(plan).toContainText('잔금 2억 1,600만');
  // 규제지역이라 분양가의 40%까지만 대출, 나머지 20%는 내 돈
  await expect(plan).toContainText('대출은 보통 분양가의 40%인 2억 8,800만까지예요. 나머지 1억 4,400만은 입주 전에 내 돈으로 내요');
  await expect(plan).toContainText(/이자후불제면 입주 때 이자 약 .+만도 내요/);
  await expect(plan).toContainText(/입주\((보통 2~3년 뒤|\d+년 \d+월)\) 전까지 .+을 더 마련해야 해요/);
  // 도구도 분양 일정·절차로 바뀐다
  await plan.getByRole('button', { name: '날짜별로 보기' }).click();
  await expect(page.getByRole('tab', { name: '돈 내는 일정' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('중도금 1~4회', { exact: true })).toBeVisible();
  await expect(page.getByText('잔금과 중도금 대출 갚기')).toBeVisible();
  // 공고의 계약일과 입주 예정 달이 들어와 있다
  await expect(page.locator('#ps-movein')).toHaveValue('2029-06-01');
  await expect(page.locator('#ps-contract')).toHaveValue(kst(30));
  // 고친 날짜는 같은 공고의 다른 주택형을 골라도 남는다
  await page.locator('#ps-movein').fill('2029-07-20');
  await page.goto('/map');
  await page.getByRole('region', { name: '분양 공고 지도' }).waitFor();
  await pins(page).getByRole('button', { name: /^새단지 / }).click();
  await page.getByRole('dialog', { name: '새단지 분양 공고' }).getByRole('button', { name: /^84A · .*살 수 있나 보기/ }).click();
  await expect(page.locator('#price')).toHaveValue('98,000');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('homeready.checklist.v1')!).moveIn)).toBe('2029-07-20');
  await page.getByLabel('도구 묶음').getByRole('button', { name: '살 준비' }).click();
  await page.getByRole('tab', { name: '매수 절차' }).click();
  await expect(page.getByText('분양 계약, 계약금 입금')).toBeVisible();
});

test('시세 지도: 건축연도 필터는 단지 단계에서 서버에 넘기고, 다시 열어도 기억한다', async ({ page }) => {
  await mockMap(page);
  const urls: string[] = [];
  page.on('request', (r) => r.url().includes('/api/market/map?') && urls.push(r.url()));
  await page.goto('/map');
  await page.getByText('필터', { exact: true }).click();
  await page.locator('#map-built').click();
  await page.getByRole('option', { name: '10년 이내' }).click();
  await expect(page.getByRole('status')).toContainText('단지가 보일 만큼 확대하면');
  await page.getByRole('button', { name: /^강남 / }).click();
  await page.getByRole('button', { name: /^역삼동/ }).click();
  await page.getByRole('button', { name: /^가단지 .*최근 거래/ }).click();
  await expect(page.getByRole('dialog', { name: '가단지 최근 거래' })).toContainText('2015년 준공');
  expect(urls.filter((u) => u.includes('level=complex')).every((u) => u.includes('built=10'))).toBe(true);
  expect(urls.some((u) => u.includes('level=gu') && u.includes('built'))).toBe(false);
  await page.reload();
  await expect(page.getByText('필터 · 10년 이내')).toBeVisible();
  await page.getByText('필터 · 10년 이내').click();
  await expect(page.locator('#map-built')).toContainText('10년 이내');
});

test('시세 지도: 평형·최근 거래가·12개월 거래 수 필터를 단지 단계에서 서버에 넘기고, 평형을 고르면 그 평형 값으로 그린다', async ({ page }) => {
  await mockMap(page);
  const urls: string[] = [];
  page.on('request', (r) => r.url().includes('/api/market/map?') && urls.push(r.url()));
  // 평형을 걸면 서버가 그 평형의 마지막 거래(59㎡ 7억)로 돌려준다
  await page.route('**/api/market/map?level=complex**', (r) => {
    const u = new URL(r.request().url());
    const small = u.searchParams.get('band') === 'small';
    return r.fulfill({ json: { level: 'complex', items: [{ id: 'c1', lawd: '11680', jibun: '1', name: '가단지', lat: 37.5, lng: 127.04, deals: 12, lastPrice: small ? 70000 : 95000, lastArea: small ? 59.9 : 84.9, lastDate: '2026-11-07', perPyeong: 3700, dong: '역삼동', buildYear: 2015 }] } });
  });
  await page.goto('/map');
  await page.getByText('필터', { exact: true }).click();
  await page.locator('#map-band').click();
  await page.getByRole('option', { name: '60㎡ 이하' }).click();
  await page.locator('#map-price').click();
  await page.getByRole('option', { name: '6~9억' }).click();
  await page.locator('#map-deals').click();
  await page.getByRole('option', { name: '10건 이상' }).click();
  await expect(page.getByRole('status')).toContainText('단지가 보일 만큼 확대하면');
  await page.getByRole('button', { name: /^강남 / }).click();
  await page.getByRole('button', { name: /^역삼동/ }).click();
  await expect(page.getByRole('button', { name: /^가단지 7억/ })).toBeVisible();
  const complex = urls.filter((u) => u.includes('level=complex'));
  expect(complex.length).toBeGreaterThan(0);
  for (const u of complex) expect(['band', 'price', 'deals'].map((k) => new URL(u).searchParams.get(k))).toEqual(['small', '6to9', '10']);
  // 구·동 단계에는 필터를 넘기지 않는다
  expect(urls.some((u) => !u.includes('level=complex') && /band=|price=|deals=/.test(u))).toBe(false);
  // 다시 열어도 기억하고, 요약에 보인다
  await page.reload();
  await expect(page.getByText('필터 · 60㎡ 이하 · 6~9억 · 거래 10건 이상')).toBeVisible();
});

test('분양 지도: 평형·분양가·세대수·입주 시기로 거르고, 다음 접속에도 기억한다', async ({ page }) => {
  await mockMap(page);
  const kst = (d: number) => new Date(Date.now() + 9 * 3600_000 + d * 86_400_000).toISOString().slice(0, 10);
  const base = { kind: 'apt', region: '서울', url: 'https://www.applyhome.co.kr/x', lat: 37.5, lng: 127.04, address: '서울특별시 강남구 역삼동 1', noticeDate: kst(-3), receiptBegin: kst(5), receiptEnd: kst(7), winnerDate: kst(14), contractBegin: kst(30), contractEnd: kst(32) };
  const y = Number(kst(0).slice(0, 4));
  await page.route('**/api/market/presales', (r) =>
    r.fulfill({
      json: {
        items: [
          { ...base, id: 'p1', name: '새단지', units: 500, moveIn: `${y + 1}06`, models: [{ type: '084.9800A', areaM2: 84.98, units: 120, price: 98000 }, { type: '059.9900A', areaM2: 59.99, units: 80, price: 72000 }], minPrice: 72000, maxPrice: 98000 },
          { ...base, id: 'p3', name: '큰단지', units: 1200, moveIn: `${y + 5}06`, models: [{ type: '114.0000A', areaM2: 114, units: 1200, price: 150000 }], minPrice: 150000, maxPrice: 150000 },
        ],
      },
    }));
  await page.goto('/map');
  await page.getByRole('group', { name: '주택 종류' }).getByRole('button', { name: '분양' }).click();
  await expect(pins(page).getByRole('button', { name: /^큰단지 / })).toBeVisible();
  await page.getByText('필터', { exact: true }).click();
  // 85㎡ 초과: 새단지는 85㎡ 넘는 주택형이 없다
  await page.locator('#presale-band').click();
  await page.getByRole('option', { name: '85㎡ 초과' }).click();
  await expect(pins(page).getByRole('button', { name: /^새단지 / })).toHaveCount(0);
  // 평형을 되돌리고 분양가 6~9억: 새단지는 7.2억 주택형만 맞고(9.8억은 빠짐), 큰단지(15억)는 숨는다
  await page.locator('#presale-band').click();
  await page.getByRole('option', { name: '전체' }).click();
  await page.locator('#presale-price').click();
  await page.getByRole('option', { name: '6~9억' }).click();
  await expect(pins(page).getByRole('button', { name: /^새단지 7\.2억~.*최저 분양가 7억 2,000만/ })).toBeVisible();
  await expect(pins(page).getByRole('button', { name: /^큰단지 / })).toHaveCount(0);
  // 카드에서는 조건 밖 주택형(9.8억)에 표시
  await pins(page).getByRole('button', { name: /^새단지 / }).click();
  const card = page.getByRole('dialog', { name: '새단지 분양 공고' });
  await expect(card.getByRole('listitem').filter({ hasText: '84A' })).toContainText('조건 밖');
  await expect(card.getByRole('listitem').filter({ hasText: '59A' })).not.toContainText('조건 밖');
  await card.getByRole('button', { name: '닫기' }).click();
  // 1000세대 이상까지 걸면 맞는 공고가 없다
  await page.locator('#presale-units').click();
  await page.getByRole('option', { name: '1000세대 이상' }).click();
  await expect(page.getByRole('status')).toContainText('필터에 맞는 분양 공고가 없어요');
  await page.reload();
  // 지도 종류(분양)도 기억한다
  await expect(page.getByRole('group', { name: '주택 종류' }).getByRole('button', { name: '분양' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('필터 · 2개 적용')).toBeVisible();
  await expect(page.getByRole('status')).toContainText('필터에 맞는 분양 공고가 없어요');
  await page.getByText('필터 · 2개 적용').click();
  await page.getByRole('button', { name: '필터 지우기' }).click();
  // 입주 시기 4년 넘게: 큰단지만
  await page.locator('#presale-movein').click();
  await page.getByRole('option', { name: '4년 넘게' }).click();
  await expect(pins(page).getByRole('button', { name: /^큰단지 / })).toBeVisible();
  await expect(pins(page).getByRole('button', { name: /^새단지 / })).toHaveCount(0);
});

test('분양 지도: 지도 아래 목록은 접수 중 → 접수 임박 순, 누르면 그 공고 카드를 연다', async ({ page }) => {
  await mockMap(page);
  const kst = (d: number) => new Date(Date.now() + 9 * 3600_000 + d * 86_400_000).toISOString().slice(0, 10);
  const base = { kind: 'apt', region: '서울', units: 300, url: null, moveIn: null, lat: 37.5, lng: 127.04, address: '서울특별시 강남구 역삼동 1', noticeDate: kst(-3), models: [], minPrice: 80000, maxPrice: 90000 };
  const at = (b: number) => ({ receiptBegin: kst(b), receiptEnd: kst(b + 2), winnerDate: kst(b + 9), contractBegin: kst(b + 25), contractEnd: kst(b + 27) });
  await page.route('**/api/market/presales', (r) =>
    r.fulfill({ json: { updatedAt: '2026-12-10T19:20:00.000Z', items: [{ ...base, id: 'a', name: '임박단지', ...at(5) }, { ...base, id: 'b', name: '끝난단지', ...at(-80) }, { ...base, id: 'c', name: '접수중단지', ...at(-1) }] } }));
  await page.goto('/map');
  await page.getByRole('group', { name: '주택 종류' }).getByRole('button', { name: '분양' }).click();
  // 배치 시각(UTC 19:20)은 한국 시간으로 다음 날 새벽
  await expect(page.getByRole('heading', { name: /공고 목록/ })).toContainText('2곳 · 청약홈 12.11 기준');
  const list = page.getByRole('region', { name: /공고 목록/ }).getByRole('listitem');
  await expect(list).toHaveCount(2);
  await expect(list.nth(0)).toContainText('접수중단지');
  await expect(list.nth(0)).toContainText('접수 중');
  await expect(list.nth(0)).toContainText('서울 강남구');
  await expect(list.nth(1)).toContainText('접수 D-5');
  await list.nth(1).getByRole('button').click();
  await expect(page.getByRole('dialog', { name: '임박단지 분양 공고' })).toBeVisible();
});

for (const scheme of ['light', 'dark'] as const) {
  test(`접근성(${scheme}): 시세 지도 필터, 분양 필터·카드·목록`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await mockMap(page);
    const kst = (d: number) => new Date(Date.now() + 9 * 3600_000 + d * 86_400_000).toISOString().slice(0, 10);
    await page.route('**/api/market/presales', (r) =>
      r.fulfill({ json: { items: [{ id: 'p1', kind: 'remndr', name: '새단지', address: '서울특별시 강남구 역삼동 1', region: '서울', units: 3, url: 'https://www.applyhome.co.kr/x', moveIn: '202906', lat: 37.5, lng: 127.04, noticeDate: kst(-3), receiptBegin: kst(5), receiptEnd: kst(7), winnerDate: kst(14), contractBegin: kst(30), contractEnd: kst(32), models: [{ type: '084.9800A', areaM2: 84.98, units: 2, price: 98000 }, { type: '059.9900A', areaM2: 59.99, units: 1, price: 72000 }], minPrice: 72000, maxPrice: 98000 }] } }));
    // 지도 타일 자리(가짜 SDK)는 빼고 본다
    const scan = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations.map((v) => `${v.id} ${v.nodes[0]?.html.slice(0, 160)}`);
    await page.goto('/map');
    await page.getByText('필터', { exact: true }).click();
    expect(await scan()).toEqual([]);
    // 단지 단계: 단지 목록과 단지 카드
    await page.getByRole('button', { name: /^강남 / }).click();
    await page.getByRole('button', { name: /^역삼동/ }).click();
    await page.getByRole('region', { name: /이 화면의 단지/ }).getByRole('button').first().click();
    await expect(page.getByRole('dialog', { name: '가단지 최근 거래' })).toBeVisible();
    expect(await scan()).toEqual([]);
    await page.getByRole('group', { name: '주택 종류' }).getByRole('button', { name: '분양' }).click();
    await page.getByText('필터', { exact: true }).click();
    await page.locator('#presale-band').click();
    await page.getByRole('option', { name: '60㎡ 이하' }).click();
    await page.getByRole('region', { name: /공고 목록/ }).getByRole('button').first().click();
    await expect(page.getByRole('dialog', { name: '새단지 분양 공고' })).toContainText('조건 밖');
    expect(await scan()).toEqual([]);
  });
}

test('분양 지도: 카드에서 주변 아파트 시세로 가면 그 자리 단지 단계로 연다', async ({ page }) => {
  await mockMap(page);
  const kst = (d: number) => new Date(Date.now() + 9 * 3600_000 + d * 86_400_000).toISOString().slice(0, 10);
  await page.route('**/api/market/presales', (r) =>
    r.fulfill({ json: { items: [{ id: 'p1', kind: 'apt', name: '새단지', address: '서울특별시 강남구 역삼동 1', region: '서울', units: 300, url: null, moveIn: null, lat: 37.5, lng: 127.04, noticeDate: kst(-3), receiptBegin: kst(5), receiptEnd: kst(7), winnerDate: kst(14), contractBegin: kst(30), contractEnd: kst(32), models: [], minPrice: 80000, maxPrice: 90000 }] } }));
  await page.goto('/map');
  await page.getByRole('group', { name: '주택 종류' }).getByRole('button', { name: '분양' }).click();
  await pins(page).getByRole('button', { name: /^새단지 / }).click();
  await page.getByRole('dialog', { name: '새단지 분양 공고' }).getByRole('button', { name: '주변 아파트 시세 보기' }).click();
  await expect(page.getByRole('group', { name: '주택 종류' }).getByRole('button', { name: '아파트' })).toHaveAttribute('aria-pressed', 'true');
  // 단지 단계(레벨 4)로 바로 열려 단지 핀이 보인다
  await expect(page.getByRole('button', { name: /^가단지 .*최근 거래/ })).toBeVisible();
});

test('분양 지도: 카드에 분양가 평당가와 주변(약 1km) 아파트 평당가를 견준다', async ({ page }) => {
  await mockMap(page);
  // 주변 단지 셋 (평당 3,000·3,500·4,000만 → 중앙 3,500만)
  await page.route('**/api/market/map?level=complex**', (r) =>
    r.fulfill({ json: { level: 'complex', items: [3000, 3500, 4000].map((v, i) => ({ id: `n${i}`, name: `근처${i}`, lat: 37.5, lng: 127.04, deals: 5, lastPrice: 90000, perPyeong: v })) } }));
  const kst = (d: number) => new Date(Date.now() + 9 * 3600_000 + d * 86_400_000).toISOString().slice(0, 10);
  await page.route('**/api/market/presales', (r) =>
    r.fulfill({ json: { items: [{ id: 'p1', kind: 'apt', name: '새단지', address: '서울특별시 강남구 역삼동 1', region: '서울', units: 300, url: null, moveIn: null, lat: 37.5, lng: 127.04, noticeDate: kst(-3), receiptBegin: kst(5), receiptEnd: kst(7), winnerDate: kst(14), contractBegin: kst(30), contractEnd: kst(32), models: [{ type: '084.9800A', areaM2: 84.98, units: 300, price: 98000 }], minPrice: 98000, maxPrice: 98000 }] } }));
  await page.goto('/map');
  await page.getByRole('group', { name: '주택 종류' }).getByRole('button', { name: '분양' }).click();
  await pins(page).getByRole('button', { name: /^새단지 / }).click();
  // 9억 8,000만 ÷ (84.98㎡ ÷ 3.3058) ≈ 평당 3,812만 → 3,500만보다 9% 비쌈
  const card = page.getByRole('dialog', { name: '새단지 분양 공고' });
  await expect(card).toContainText('분양가 평당 3,812만 · 주변 아파트 평당 3,500만 (9% 비쌈)');
  // 좁은 휴대폰에서도 카드 안 글자가 가로로 넘치지 않는다
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await card.evaluate((c) => [...c.querySelectorAll('*')].filter((e) => getComputedStyle(e).overflowX === 'visible' && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0).map((e) => e.textContent?.slice(0, 20)))).toEqual([]);
});

test('시세 지도: 단지 단계에서는 지도 아래 화면 안 단지 목록, 누르면 그 단지 카드', async ({ page }) => {
  await mockMap(page);
  await page.goto('/map');
  await expect(page.getByRole('region', { name: /이 화면의 단지/ })).toHaveCount(0);
  await page.getByRole('button', { name: /^강남 / }).click();
  await page.getByRole('button', { name: /^역삼동/ }).click();
  const list = page.getByRole('region', { name: /이 화면의 단지/ });
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await expect(list).toContainText('역삼동 · 2015년 · 12개월 12건');
  await list.getByRole('button').click();
  await expect(page.getByRole('dialog', { name: '가단지 최근 거래' })).toBeVisible();
});

test('분양 지도: 카드에서 남은 청약 일정을 캘린더 파일로 (지난 일정은 빼고, 공고마다 고유 UID)', async ({ page }) => {
  await mockMap(page);
  const kst = (d: number) => new Date(Date.now() + 9 * 3600_000 + d * 86_400_000).toISOString().slice(0, 10);
  await page.route('**/api/market/presales', (r) =>
    r.fulfill({ json: { items: [{ id: 'p1', kind: 'apt', name: '새단지', address: '서울특별시 강남구 역삼동 1', region: '서울', units: 300, url: 'https://www.applyhome.co.kr/x', moveIn: null, lat: 37.5, lng: 127.04, noticeDate: kst(-3), receiptBegin: kst(-1), receiptEnd: kst(1), winnerDate: kst(8), contractBegin: kst(20), contractEnd: kst(22), models: [], minPrice: null, maxPrice: null }] } }));
  await page.goto('/map');
  await page.getByRole('group', { name: '주택 종류' }).getByRole('button', { name: '분양' }).click();
  await pins(page).getByRole('button', { name: /^새단지 / }).click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '캘린더에 추가 (.ics)' }).click()]);
  expect(dl.suggestedFilename()).toBe('청약 일정 새단지.ics');
  const ics = (await (await import('node:fs/promises')).readFile((await dl.path())!, 'utf8')).replace(/\r\n /g, '');
  expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(3);
  expect(ics).not.toContain('접수 시작');
  expect(ics).toContain('SUMMARY:[청약] 새단지 청약 접수 마감');
  expect(ics).toContain('UID:homeready-presale-p1-w@homeready');
  expect(ics).toContain('청약홈 공고: https://www.applyhome.co.kr/x');
});

test('분양 지도: 관심 공고는 필터와 상관없이 위에, 다음 접속에도 남고, 빼면 사라진다', async ({ page }) => {
  await mockMap(page);
  const kst = (d: number) => new Date(Date.now() + 9 * 3600_000 + d * 86_400_000).toISOString().slice(0, 10);
  const base = { kind: 'apt', region: '서울', url: null, moveIn: null, lat: 37.5, lng: 127.04, address: '서울특별시 강남구 역삼동 1', noticeDate: kst(-3), receiptBegin: kst(5), receiptEnd: kst(7), winnerDate: kst(14), contractBegin: kst(30), contractEnd: kst(32), models: [] };
  await page.route('**/api/market/presales', (r) =>
    r.fulfill({ json: { items: [{ ...base, id: 'a', name: '작은단지', units: 50, minPrice: 50000, maxPrice: 50000 }, { ...base, id: 'b', name: '큰단지', units: 1500, minPrice: 90000, maxPrice: 90000 }] } }));
  await page.goto('/map');
  await page.getByRole('group', { name: '주택 종류' }).getByRole('button', { name: '분양' }).click();
  await page.getByRole('region', { name: /공고 목록/ }).getByRole('button', { name: /작은단지/ }).click();
  const fav = page.getByRole('dialog', { name: '작은단지 분양 공고' }).getByRole('button', { name: /관심 공고/ });
  await fav.click();
  await expect(fav).toHaveAttribute('aria-pressed', 'true');
  const watched = page.getByRole('region', { name: '관심 공고' });
  await expect(watched.getByRole('listitem')).toHaveCount(1);
  await expect(page.getByRole('region', { name: /공고 목록/ })).not.toContainText('작은단지');
  // 1000세대 이상 필터에 걸려도 관심 공고는 남는다
  await page.getByText('필터', { exact: true }).click();
  await page.locator('#presale-units').click();
  await page.getByRole('option', { name: '1000세대 이상' }).click();
  await expect(watched).toContainText('작은단지');
  await page.reload();
  await expect(page.getByRole('region', { name: '관심 공고' })).toContainText('작은단지');
  await page.getByRole('region', { name: '관심 공고' }).getByRole('button').click();
  await page.getByRole('dialog', { name: '작은단지 분양 공고' }).getByRole('button', { name: /관심 공고/ }).click();
  await expect(page.getByRole('region', { name: '관심 공고' })).toHaveCount(0);
});

test('청약 가점 탭에서 분양 공고 지도로 바로 간다', async ({ page }) => {
  await mockMap(page);
  await page.route('**/api/market/presales', (r) => r.fulfill({ json: { items: [] } }));
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.getByLabel('도구 묶음').getByRole('button', { name: '살 준비' }).click();
  await page.getByRole('tab', { name: '청약 가점' }).click();
  await page.getByRole('link', { name: /분양 공고 지도에서 보기/ }).click();
  await expect(page).toHaveURL(/\/map$/);
  await expect(page.getByRole('group', { name: '주택 종류' }).getByRole('button', { name: '분양' })).toHaveAttribute('aria-pressed', 'true');
});

test('관심 공고: 접수가 안 끝난 공고는 첫 화면에도 보이고 누르면 분양 지도로', async ({ page }) => {
  await mockMap(page);
  const kst = (d: number) => new Date(Date.now() + 9 * 3600_000 + d * 86_400_000).toISOString().slice(0, 10);
  const base = { kind: 'apt', region: '서울', address: '서울특별시 강남구 역삼동 1', units: 100, url: null, moveIn: null, lat: 37.5, lng: 127.04, noticeDate: kst(-3), models: [], minPrice: null, maxPrice: null };
  await page.route('**/api/market/presales', (r) =>
    r.fulfill({
      json: {
        items: [
          { ...base, id: 'p1', name: '새단지', receiptBegin: kst(2), receiptEnd: kst(4), winnerDate: kst(10), contractBegin: kst(20), contractEnd: kst(22) },
          { ...base, id: 'p2', name: '끝난단지', receiptBegin: kst(-40), receiptEnd: kst(-38), winnerDate: kst(-30), contractBegin: kst(-20), contractEnd: kst(-18) },
          { ...base, id: 'p3', name: '안담은단지', receiptBegin: kst(2), receiptEnd: kst(4), winnerDate: kst(10), contractBegin: kst(20), contractEnd: kst(22) },
        ],
      },
    }),
  );
  await page.addInitScript(() => localStorage.setItem('homeready.presale.watch.v1', JSON.stringify(['p1', 'p2'])));
  await page.goto('/');
  const link = page.getByRole('link', { name: /^관심 공고/ });
  await expect(link).toHaveText(/새단지 접수 D-2/);
  await expect(link).not.toContainText('끝난단지');
  await expect(link).not.toContainText('안담은단지');
  // 띄어쓰기 없는 긴 이름도 좁은 화면을 넘지 않는다
  await page.setViewportSize({ width: 320, height: 700 });
  await page.evaluate(() => { document.querySelector('a[href="/map"] span')!.firstChild!.textContent = '아주아주긴이름의분양단지아파트에듀포레스트더퍼스트'; });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await link.click();
  await expect(page).toHaveURL(/\/map$/);
  await expect(page.getByRole('group', { name: '주택 종류' }).getByRole('button', { name: '분양' })).toHaveAttribute('aria-pressed', 'true');
});

test('관심 공고가 없으면 첫 화면에서 분양 공고를 받지 않는다', async ({ page }) => {
  let called = false;
  await page.route('**/api/market/presales', (r) => {
    called = true;
    return r.fulfill({ json: { items: [] } });
  });
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.waitForTimeout(300);
  expect(called).toBe(false);
});

test('계산기에서 분양을 켜 두어도 아파트 지도의 살 수 있는 값은 중개보수를 넣고, 분양 지도만 뺀다', async ({ page }) => {
  await mockMap(page);
  await page.route('**/api/market/presales', (r) => r.fulfill({ json: { items: [] } }));
  const titleWith = async (presale: boolean) => {
    await page.evaluate((presale) => {
      const input = { region: 'regulated', owner: 'firstTime', price: 90000, cash: 35000, annualIncome: 9000, ratePct: 4, termYears: 30, rateType: 'mixed', lender: 'bank', creditBalance: 0, creditRatePct: 5, otherAnnualDebt: 0, over85: false, ...(presale ? { presale: true } : {}) };
      localStorage.setItem('homeready.calculator.v2', JSON.stringify({ input }));
      localStorage.setItem('homeready.map.type.v1', JSON.stringify('apt'));
    }, presale);
    await page.reload();
    const label = page.locator('label').filter({ hasText: '살 수 있는 곳만' });
    await expect(label).toBeVisible();
    return label.getAttribute('title');
  };
  await page.goto('/map');
  const resale = await titleWith(false);
  expect(await titleWith(true)).toBe(resale);
});

test('시세 지도: 이름으로 찾은 단지로 계산기에 가도 그 지역으로 맞춘다', async ({ page }) => {
  await mockMap(page);
  await page.goto('/map');
  await page.getByRole('searchbox', { name: '단지 이름으로 찾기' }).fill('가단');
  await page.getByRole('list', { name: '찾은 단지' }).getByRole('button', { name: /가단지 강남구 역삼동/ }).click();
  await page.getByRole('dialog', { name: '가단지 최근 거래' }).getByRole('button', { name: '이 값으로 살 수 있나 보기' }).click();
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(page.locator('#district')).toContainText('강남구');
});

test('분양 카드: 계약금(10%)을 계산기에 넣어 둔 현금과 견준다', async ({ page }) => {
  await mockMap(page);
  const kst = (d: number) => new Date(Date.now() + 9 * 3600_000 + d * 86_400_000).toISOString().slice(0, 10);
  await page.route('**/api/market/presales', (r) =>
    r.fulfill({ json: { items: [{ id: 'p1', kind: 'apt', name: '새단지', address: '서울특별시 강남구 역삼동 1', region: '서울', units: 100, url: null, moveIn: null, lat: 37.5, lng: 127.04, noticeDate: kst(-3), receiptBegin: kst(5), receiptEnd: kst(7), winnerDate: kst(14), contractBegin: kst(30), contractEnd: kst(32), models: [{ type: '059.9900A', areaM2: 59.99, units: 100, price: 72000 }], minPrice: 72000, maxPrice: 72000 }] } }),
  );
  await page.addInitScript(() => {
    const input = { region: 'regulated', owner: 'firstTime', price: 90000, cash: 5000, annualIncome: 9000, ratePct: 4, termYears: 30, rateType: 'mixed', lender: 'bank', creditBalance: 0, creditRatePct: 5, otherAnnualDebt: 0, over85: false };
    localStorage.setItem('homeready.calculator.v2', JSON.stringify({ input }));
    localStorage.setItem('homeready.map.type.v1', JSON.stringify('presale'));
  });
  await page.goto('/map');
  await pins(page).getByRole('button', { name: /^새단지 / }).click();
  await expect(page.getByRole('dialog', { name: '새단지 분양 공고' })).toContainText('계약금(10% 기준) 7,200만부터 · 지금 현금보다 2,200만 많아요');
});

test('분양 지도: 발표가 끝난 공고 카드에 경쟁률과 당첨 가점, 청약 가점 탭의 내 점수와 비교', async ({ page }) => {
  await mockMap(page);
  // 만 40세·미혼·부양가족 2명·통장 10년 → 22 + 15 + 12 = 49점
  await page.addInitScript(() =>
    localStorage.setItem('homeready.subscription.v1', JSON.stringify({ age: 40, married: false, marriedYears: null, dependents: 2, account: 10, spouseAccount: null, soldBefore: false, homelessYears: null })));
  const kst = (d: number) => new Date(Date.now() + 9 * 3600_000 + d * 86_400_000).toISOString().slice(0, 10);
  await page.route('**/api/market/presales', (r) =>
    r.fulfill({
      json: {
        items: [
          { id: 'p9', kind: 'apt', region: '서울', units: 300, url: null, moveIn: '202812', lat: 37.5, lng: 127.04, name: '결과단지', address: '서울특별시 강남구 역삼동 9',
            noticeDate: kst(-40), receiptBegin: kst(-30), receiptEnd: kst(-28), winnerDate: kst(-20), contractBegin: kst(-10), contractEnd: kst(-8),
            models: [{ type: '084.9800A', areaM2: 84.98, units: 100, price: 98000 }, { type: '059.9900A', areaM2: 59.99, units: 50, price: 72000 }], minPrice: 72000, maxPrice: 98000,
            results: [
              { type: '084.9800A', rate: '12.35', applicants: 1235, minScore: 45, maxScore: 69, avgScore: 52.5 },
              { type: '059.9900A', rate: '미달', applicants: 30, minScore: 60, maxScore: 60, avgScore: 60 },
            ] },
        ],
      },
    }));
  await page.goto('/map');
  await page.getByRole('group', { name: '주택 종류' }).getByRole('button', { name: '분양' }).click();
  await page.getByLabel('마감한 공고도').check();
  await pins(page).getByRole('button', { name: /^결과단지 .*마감/ }).click();
  const box = page.getByRole('dialog', { name: '결과단지 분양 공고' }).getByRole('region', { name: '당첨 결과' });
  await expect(box).toContainText('12.35 : 1');
  await expect(box).toContainText('가점 45~69점 · 내 점수면 당첨권');
  await expect(box).toContainText('미달');
  await expect(box).toContainText('가점 60점 · 11점 부족');
  await expect(box).toContainText('내 청약 가점 49점');
  // 지도 아래 공고 목록에도 가장 낮은 당첨 가점 (내 점수 49점이면 45점은 당첨권 색)
  const row = page.getByRole('region', { name: /공고 목록/ }).getByRole('button', { name: /결과단지/ });
  await expect(row).toContainText('가점 45점~');
  await expect(row.locator('.text-ok', { hasText: '가점 45점~' })).toHaveCount(1);
});

test('시세 지도: 관심 단지에 담으면 지도 아래 목록에 남고, 본 뒤 새 거래가 생기면 표시한다', async ({ page }) => {
  await mockMap(page);
  await page.goto('/map');
  await page.getByRole('button', { name: /^강남 / }).click();
  await page.getByRole('button', { name: /^역삼동/ }).click();
  await page.getByRole('button', { name: /^가단지 .*최근 거래/ }).click();
  const card = page.getByRole('dialog', { name: '가단지 최근 거래' });
  await card.getByRole('button', { name: '☆ 관심 단지에 담기' }).click();
  await expect(card.getByRole('button', { name: '★ 관심 단지' })).toHaveAttribute('aria-pressed', 'true');
  const list = page.getByRole('region', { name: '관심 단지 1곳' });
  await expect(list.getByRole('button', { name: /^가단지/ })).toContainText('9억 5,000만');
  await expect(list).not.toContainText('새 거래');
  // 마지막으로 본 날짜보다 새 거래가 있으면 (본 날짜를 예전으로 돌려 흉내 낸다)
  await page.evaluate(() => {
    const w = JSON.parse(localStorage.getItem('homeready.apt.watch.v1')!);
    w[0].seen = '2026-10-01';
    localStorage.setItem('homeready.apt.watch.v1', JSON.stringify(w));
  });
  await page.reload();
  await expect(list).toContainText('새 거래');
  // 눌러서 카드를 열면 본 것으로
  await list.getByRole('button', { name: /^가단지/ }).click();
  await expect(card).toBeVisible();
  await expect(list).not.toContainText('새 거래');
  // 담은 뒤 새 거래가 있었으면 카드도 담은 날 값이 아니라 새 값으로 (계산기로 넘기는 값도)
  await page.evaluate(() => {
    const w = JSON.parse(localStorage.getItem('homeready.apt.watch.v1')!);
    Object.assign(w[0], { lastPrice: 80000, lastArea: 59.9, lastDate: '2026-08-01', deals: 3, seen: '2026-08-01' });
    localStorage.setItem('homeready.apt.watch.v1', JSON.stringify(w));
  });
  await page.reload();
  await list.getByRole('button', { name: /^가단지/ }).click();
  await expect(card).toContainText('9억 5,000만 전용 84.9㎡ · 26.11.07');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('homeready.apt.watch.v1')!)[0].lastPrice)).toBe(95000);
  // 빼면 목록도 사라진다
  await card.getByRole('button', { name: '★ 관심 단지' }).click();
  await expect(page.getByRole('region', { name: /^관심 단지/ })).toHaveCount(0);
});

test('시세 지도: 카드를 열면 초점이 카드로, Esc로 닫으면 누른 핀으로 돌아오고, 빌라로 바꾸면 닫힌다', async ({ page }) => {
  await mockMap(page);
  await page.goto('/map');
  await page.getByRole('button', { name: /^강남 / }).click();
  await page.getByRole('button', { name: /^역삼동/ }).click();
  const pin = page.getByRole('button', { name: /^가단지 .*최근 거래/ });
  await pin.focus();
  await page.keyboard.press('Enter');
  const card = page.getByRole('dialog', { name: '가단지 최근 거래' });
  await expect(card).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  await expect(pin).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(card).toBeVisible();
  await page.getByRole('button', { name: '빌라', exact: true }).click();
  await expect(card).toHaveCount(0);
});

test('청약 가점 탭: 점수가 나오면 최근 발표된 주택형의 최저 당첨 가점과 견준다 (자료가 없으면 안 보인다)', async ({ page }) => {
  // 49점 (만 40세·미혼·부양가족 2명·통장 10년)
  await page.addInitScript(() =>
    localStorage.setItem('homeready.subscription.v1', JSON.stringify({ age: 40, married: false, marriedYears: null, dependents: 2, account: 10, spouseAccount: null, soldBefore: false, homelessYears: null })));
  let items: unknown[] = [];
  await page.route('**/api/market/presales', (r) => r.fulfill({ json: { items } }));
  const open = async () => {
    await page.goto('/');
    await page.locator('[data-ready]').waitFor({ state: 'attached' });
    await page.getByLabel('도구 묶음').getByRole('button', { name: '살 준비' }).click();
    await page.getByRole('tab', { name: '청약 가점' }).click();
    await expect(page.getByText('/ 84점')).toBeVisible();
  };
  await open();
  await expect(page.getByRole('region', { name: '최근 당첨 가점과 비교' })).toHaveCount(0);
  // 앞으로의 가점: 무주택 1년마다 2점, 통장 1년마다 1점 (만점에서 멈춤)
  await expect(page.getByLabel('앞으로의 가점')).toContainText('1년 뒤 52점 · 3년 뒤 58점 · 5년 뒤 64점');
  const base = { kind: 'apt', region: '서울', address: '', units: 1, lat: 0, lng: 0, models: [] };
  items = [
    { ...base, id: 'a', name: '가단지', winnerDate: '2026-12-01', results: [{ type: '084.9800A', minScore: 45 }, { type: '059.9900A', minScore: 60 }] },
    { ...base, id: 'b', name: '무순위', kind: 'remndr', winnerDate: '2026-12-02', results: [{ type: '084.9800A', minScore: 10 }] },
    { ...base, id: 'c', name: '나단지', winnerDate: '2026-11-20', results: [{ type: '074.0000B', minScore: null }] },
  ];
  await open();
  const box = page.getByRole('region', { name: '최근 당첨 가점과 비교' });
  await expect(box).toContainText('주택형 2개 중 1개는 내 점수(49점)로 당첨권');
  // 5년 뒤 64점이면 45점·60점 둘 다
  await expect(box).toContainText('5년 뒤(64점)라면 2개예요');
  await expect(box).toContainText('가단지 서울 · 84A');
  await expect(box).toContainText('최저 45점 당첨권');
  await expect(box).toContainText('최저 60점 11점 부족');
  await expect(box).not.toContainText('무순위');
});

test('시세 지도: 세대수·역 거리 필터는 서버에 넘기고 K-apt 안내를 보이며, 카드에 단지 정보 한 줄', async ({ page }) => {
  await mockMap(page);
  const urls: string[] = [];
  page.on('request', (r) => r.url().includes('level=complex') && urls.push(r.url()));
  await page.route('**/api/market/map?level=complex**', (r) =>
    r.fulfill({ json: { level: 'complex', items: [{ id: 'c1', lawd: '11680', jibun: '1', name: '가단지', lat: 37.5, lng: 127.04, deals: 12, lastPrice: 95000, lastArea: 84.9, lastDate: '2026-11-07', perPyeong: 3700, dong: '역삼동', buildYear: 2015, kapt: { households: 1200, buildings: 15, hall: '계단식', heat: '지역난방', parking: 1560, subway: '2호선 역삼역', subwayMin: 5, builder: '현대건설' } }] } }));
  await page.goto('/map');
  await page.getByText('필터', { exact: true }).click();
  await page.locator('#map-hh').click();
  await page.getByRole('option', { name: '500세대 이상' }).click();
  await page.locator('#map-sub').click();
  await page.getByRole('option', { name: '5분 이내' }).click();
  await expect(page.getByText(/K-apt\)에 등록된 단지\(주로 150세대 이상\)만 있어/)).toBeVisible();
  await expect(page.getByText('필터 · 500세대 이상 · 역 5분 이내')).toBeVisible();
  await page.getByRole('button', { name: /^강남 / }).click();
  await page.getByRole('button', { name: /^역삼동/ }).click();
  await page.getByRole('button', { name: /^가단지 .*최근 거래/ }).click();
  await expect(page.getByRole('dialog', { name: '가단지 최근 거래' })).toContainText('1,200세대 · 15개 동 · 2호선 역삼역 걸어서 5분 이내 · 세대당 주차 1.3대 · 계단식 · 지역난방 · 시공 현대건설');
  expect(urls.length).toBeGreaterThan(0);
  for (const u of urls) expect(['hh', 'sub', 'park'].map((k) => new URL(u).searchParams.get(k))).toEqual(['500', '5', null]);
});

test('시세 지도: 자료를 모은 때를 보여 주고, 새벽 배치가 하루 반 넘게 늦으면 알린다', async ({ page }) => {
  await mockMap(page);
  // 구 자료는 2026-12-10 04:30(한국 시간)에 모았다
  await page.clock.setFixedTime(new Date('2026-12-10T12:00:00+09:00'));
  await page.goto('/map');
  await expect(page.getByText('국토교통부 실거래 12월 10일 04:30 기준')).toBeVisible();
  await page.clock.setFixedTime(new Date('2026-12-12T12:00:00+09:00'));
  await page.reload();
  await expect(page.getByRole('note').filter({ hasText: '자료가 12월 10일 04:30 이후로 새로 들어오지 않았어요' })).toBeVisible();
});

test('시세 지도: 단지 페이지에서 지도에서 보기로 오면 그 단지 카드가 열려 있고, 다시 불러오면 열리지 않는다', async ({ page }) => {
  await mockMap(page);
  await page.goto('/map');
  await page.getByRole('button', { name: /^강남 / }).waitFor();
  // 단지 페이지(DB가 있어야 열린다)가 넘기는 값
  await page.evaluate(() => sessionStorage.setItem('homeready.map.focus', JSON.stringify({ id: 'c1', lawd: '11680', jibun: '1', name: '가단지', lat: 37.5, lng: 127.04, deals: 12, dong: '역삼동', place: '서울특별시 강남구' })));
  await page.reload();
  const card = page.getByRole('dialog', { name: '가단지 최근 거래' });
  await expect(card).toContainText('9억 5,000만');
  await page.reload();
  await page.getByRole('button', { name: /^가단지 .*최근 거래/ }).first().waitFor();
  await expect(card).toHaveCount(0);
});

test('첫 화면 관심 공고: 밤새 켜 둔 앱도 날이 바뀌면 D-day를 새로 센다', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-10T22:00:00+09:00') });
  await page.addInitScript(() => localStorage.setItem('homeready.presale.watch.v1', JSON.stringify(['p1'])));
  await page.route('**/api/market/presales', (r) =>
    r.fulfill({ json: { items: [{ id: 'p1', kind: 'apt', name: '새단지', lat: 37.5, lng: 127, receiptBegin: '2026-12-14', receiptEnd: '2026-12-15', winnerDate: '2026-12-22', contractBegin: '2027-01-04', contractEnd: '2027-01-06', models: [] }] } }));
  await page.goto('/');
  const row = page.getByRole('link', { name: /관심 공고/ });
  await expect(row).toContainText('D-4');
  await page.clock.fastForward('10:00:00');
  await expect(row).toContainText('D-3');
});

test('시세 지도: 단지 카드에서 단지 페이지로 가는 링크 (주소로 공유)', async ({ page, request }) => {
  await mockMap(page);
  await page.goto('/map');
  await page.getByRole('button', { name: /^강남 / }).click();
  await page.getByRole('button', { name: /^역삼동/ }).click();
  await page.getByRole('button', { name: /^가단지 .*최근 거래/ }).click();
  const href = await page.getByRole('dialog', { name: '가단지 최근 거래' }).getByRole('link', { name: '단지 페이지' }).getAttribute('href');
  expect(href).toBe(`/complex?${new URLSearchParams({ lawd: '11680', dong: '역삼동', jibun: '1', name: '가단지' })}`);
  // 테스트 서버에는 DB가 없어 단지 페이지는 없는 페이지
  expect((await request.get(href!)).status()).toBe(404);
});

test('시세 지도: 구를 누르면 지도 위 버튼이 그 구 시세를 가리키고, 누르면 지도 아래 구 시세로 내려간다', async ({ page }) => {
  await mockMap(page);
  await page.goto('/map');
  await page.getByRole('button', { name: /^강남 / }).click();
  const jump = page.getByRole('button', { name: '강남구 시세 ↓' });
  await expect(jump).toBeVisible();
  await expect(page.locator('#market-gu')).toContainText('강남구');
  await jump.click();
  await expect(page.locator('#market-gu')).toBeInViewport();
});

test('시세 지도: 지도를 옮겨도 그대로인 핀은 다시 만들지 않고, 살 수 있는 단지 핀은 비싼 단지 위에 둔다', async ({ page }) => {
  await mockMap(page);
  const pin = (id: string, name: string, lastPrice: number) => ({ id, lawd: '11680', jibun: id, name, lat: 37.5, lng: 127.04, deals: 12, lastPrice, lastArea: 84.9, lastDate: '2026-11-07', perPyeong: 3700, dong: '역삼동', buildYear: 2015, place: '서울특별시 강남구' });
  let moved = false;
  await page.route('**/api/market/map?**', (r) =>
    new URL(r.request().url()).searchParams.get('level') === 'complex'
      ? r.fulfill({ json: { level: 'complex', items: [pin('a', '싼단지', 30000), moved ? pin('c', '새단지', 40000) : pin('b', '비싼단지', 300000)] }, headers: { 'cache-control': 'no-store' } })
      : r.fallback());
  await page.addInitScript(() => {
    localStorage.setItem('homeready.calculator.v2', JSON.stringify({ input: { region: 'regulated', owner: 'firstTime', price: 90000, cash: 35000, annualIncome: 9000, ratePct: 4, termYears: 30, rateType: 'mixed', lender: 'bank', creditBalance: 0, creditRatePct: 5, otherAnnualDebt: 0, over85: false } }));
  });
  await page.goto('/map');
  await page.getByRole('button', { name: /^강남 / }).click();
  await page.getByRole('button', { name: /^역삼동/ }).click();
  const cheap = page.locator('.hr-pin', { hasText: '싼단지' }).filter({ hasNotText: '비싼' });
  const dear = page.locator('.hr-pin', { hasText: '비싼단지' });
  await expect(dear).toBeAttached();
  const z = (l: typeof cheap) => l.evaluate((el) => Number(el.parentElement!.dataset.z));
  expect(await z(cheap)).toBeGreaterThan(await z(dear));
  // 표시해 두고 지도를 옮긴 것처럼 새 자료를 받게 한다: 그대로인 핀은 같은 요소로 남는다
  await cheap.evaluate((el) => (el.dataset.mark = '1'));
  moved = true;
  await page.getByText('필터', { exact: true }).click();
  await page.locator('#map-deals').click();
  await page.getByRole('option').nth(1).click();
  await expect(page.locator('.hr-pin', { hasText: '새단지' })).toBeAttached();
  await expect(dear).toHaveCount(0);
  await expect(cheap).toHaveCount(1);
  expect(await cheap.evaluate((el) => el.dataset.mark)).toBe('1');
});

test('분양 지도: 지도를 옮겨도 핀을 다시 만들지 않고, 최대 매매가 안인 공고 핀을 위에 둔다', async ({ page }) => {
  await mockMap(page);
  const kst = (d: number) => new Date(Date.now() + 9 * 3600_000 + d * 86_400_000).toISOString().slice(0, 10);
  const base = { kind: 'apt', region: '서울', url: 'https://www.applyhome.co.kr/x', lat: 37.5, lng: 127.04, address: '서울특별시 강남구 역삼동 1', noticeDate: kst(-3), receiptBegin: kst(5), receiptEnd: kst(7), winnerDate: kst(12), units: 500 };
  const at = (price: number) => ({ models: [{ type: '084.9800A', areaM2: 84.98, units: 120, price }], minPrice: price, maxPrice: price });
  await page.route('**/api/market/presales', (r) => r.fulfill({ json: { items: [{ ...base, id: 'p1', name: '싼공고', ...at(30000) }, { ...base, id: 'p2', name: '비싼공고', ...at(300000) }] } }));
  await page.addInitScript(() => {
    localStorage.setItem('homeready.map.type.v1', JSON.stringify('presale'));
    localStorage.setItem('homeready.calculator.v2', JSON.stringify({ input: { region: 'regulated', owner: 'firstTime', price: 90000, cash: 35000, annualIncome: 9000, ratePct: 4, termYears: 30, rateType: 'mixed', lender: 'bank', creditBalance: 0, creditRatePct: 5, otherAnnualDebt: 0, over85: false } }));
  });
  await page.goto('/map');
  const cheap = pins(page).getByRole('button', { name: /^싼공고 / });
  const dear = pins(page).getByRole('button', { name: /^비싼공고 / });
  await expect(cheap).toHaveClass(/fits/);
  const z = (l: typeof cheap) => l.evaluate((el) => Number(el.parentElement!.dataset.z));
  expect(await z(cheap)).toBeGreaterThan(await z(dear));
  await cheap.evaluate((el) => (el.dataset.mark = '1'));
  // 같은 단계로 옮기면 idle만 다시 온다
  await page.evaluate(async () => {
    const m = (window as unknown as { __map: { getLevel(): number; setLevel(l: number): void } }).__map;
    m.setLevel(m.getLevel());
    await new Promise((r) => setTimeout(r, 100));
  });
  expect(await cheap.evaluate((el) => el.dataset.mark)).toBe('1');
  // 멀리 보면 시·도로 묶인다
  await page.evaluate(() => (window as unknown as { __map: { setLevel(l: number): void } }).__map.setLevel(11));
  await expect(pins(page).getByRole('button', { name: /^서울 2곳/ })).toBeVisible();
  await expect(cheap).toHaveCount(0);
});

for (const kind of ['apt', 'presale'] as const)
  test(`고른 핀을 진하게 표시하고 카드에 가리면 지도를 민다: ${kind}`, async ({ page }, info) => {
    await mockMap(page);
    await page.route('**/api/market/complex-trades**', async (r) => {
      await new Promise((f) => setTimeout(f, 150)); // 지도가 움직이는 도중에 도착한다
      return r.fulfill({ json: { trades: [{ date: '2026-11-07', price: 95000, areaM2: 84.9, floor: 3 }] } });
    });
    const item = { kind: 'apt', id: 'p1', name: '가단지', region: '서울', url: '', lat: 37.5, lng: 127.04, address: '서울특별시 강남구 역삼동 1', units: 500, models: Array.from({ length: 12 }, (_, i) => ({ type: `0${59 + i}.0000A`, areaM2: 59 + i, units: 10, price: 90000 })), minPrice: 90000, maxPrice: 90000, receiptBegin: '2099-01-01', receiptEnd: '2099-01-02', winnerDate: '2099-01-09' };
    await page.route('**/api/market/presales', (r) => r.fulfill({ json: { items: [item] } }));
    await page.addInitScript((k) => {
      localStorage.setItem('homeready.map.type.v1', JSON.stringify(k));
      sessionStorage.setItem('homeready.map.view', JSON.stringify({ lat: 37.5, lng: 127.04, level: 4 }));
    }, kind);
    await page.goto('/map');
    const pin = page.locator('.hr-pin', { hasText: '가단지' });
    await expect(pin).not.toHaveClass(/sel/);
    await pin.click();
    await expect(pin).toHaveClass(/sel/);
    const panned = () => page.evaluate(() => (window as unknown as { __map: { panned: Array<[number, number]> } }).__map.panned);
    await expect.poll(async () => (await panned()).length).toBeGreaterThan(0);
    // 휴대폰은 위로, 넓은 화면은 카드 오른쪽으로
    const [x, y] = (await panned())[0]!;
    if (info.project.name === 'phone') expect(y).toBeGreaterThan(20);
    else expect(x).toBeLessThan(-20);
    // 움직이는 도중 자료가 와도 같은 거리를 두 번 밀지 않는다
    await page.waitForTimeout(1300);
    const total = (await panned()).reduce((a, q) => a + q[1], 0);
    if (info.project.name === 'phone') expect(total).toBeLessThan((await page.getByRole('region', { name: /지도$/ }).first().evaluate((e) => e.clientHeight)) - 60);
    const card = page.getByRole('dialog', { name: /가단지/ });
    if (kind === 'presale') {
      await card.evaluate((e) => (e.scrollTop = e.scrollHeight));
      await expect(card.getByRole('button', { name: '닫기' })).toBeInViewport();
    }
    await card.getByRole('button', { name: '닫기' }).click();
    await expect(pin).not.toHaveClass(/sel/);
  });

test('가까이 확대해도 화면 안 단지를 빠뜨리지 않고, 화면 밖 단지는 목록에서 뺀다', async ({ page }) => {
  await mockMap(page);
  const asked: number[][] = [];
  await page.route('**/api/market/map?level=complex**', (r) => {
    asked.push(new URL(r.request().url()).searchParams.get('bbox')!.split(',').map(Number));
    const it = (id: string, name: string, lat: number, lng: number) => ({ id, name, lat, lng, lawd: '11680', jibun: id, deals: 3, lastPrice: 95000, lastArea: 84.9, lastDate: '2026-11-07', perPyeong: 3700, dong: '역삼동' });
    return r.fulfill({ json: { level: 'complex', items: [it('1', '안단지', 37.5038, 127.0432), it('2', '밖단지', 37.5091, 127.0498)] } });
  });
  await page.goto('/map');
  await page.locator('.hr-pin').first().waitFor();
  const view = [37.5022, 127.0412, 37.5049, 127.0447]; // 휴대폰에서 한 블록 남짓
  await page.evaluate((v) => {
    const m = (window as unknown as { __map: { view: number[]; setLevel(l: number): void } }).__map;
    m.view = v;
    m.setLevel(2);
  }, view);
  await expect(page.locator('.hr-pin', { hasText: '안단지' })).toBeVisible();
  await expect(page.locator('.hr-pin', { hasText: '밖단지' })).toHaveCount(0);
  const [s, w, n, e] = asked.at(-1)!;
  expect(s! <= view[0]! && w! <= view[1]! && n! >= view[2]! && e! >= view[3]!, String(asked.at(-1))).toBe(true);
});

test('320px: 단지 검색 결과가 좁은 칸에 갇혀 세로로 쪼개지지 않는다', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone');
  await page.setViewportSize({ width: 320, height: 693 });
  await mockMap(page);
  await page.route('**/api/market/complexes?**', (r) => r.fulfill({ json: { items: [{ id: 'c9', name: '래미안273단지', gu: '수원시 장안구', dong: '삼성동', lawd: '41111', jibun: '1', lat: 37.5, lng: 127.04, deals: 3, lastPrice: 178161, lastArea: 84.9, lastDate: '2026-11-07' }] } }));
  await page.goto('/map');
  const box = page.getByRole('searchbox').first();
  await box.fill('래미안');
  const row = page.getByRole('search').getByRole('button', { name: /래미안273단지/ });
  await expect(row).toBeVisible();
  expect((await row.boundingBox())!.width).toBeGreaterThan(250);
  expect((await row.boundingBox())!.height).toBeLessThan(80);
});

test('지도를 보던 중 자료를 못 받으면 그린 핀은 두고 다시 불러오기만 띄운다', async ({ page }) => {
  await mockMap(page);
  let down = false;
  await page.route('**/api/market/map?level=dong**', (r) => (down ? r.fulfill({ status: 503, json: { error: 'db' } }) : r.fallback()));
  await page.route('**/api/market/complexes?**', (r) => (down ? r.abort() : r.fallback()));
  await page.route('**/api/market/complex-trades?**', (r) => (down ? r.abort() : r.fallback()));
  await page.goto('/map');
  const gu = page.getByRole('button', { name: /^강남 / });
  await gu.waitFor();
  down = true;
  await gu.click();
  const retry = page.getByRole('status').filter({ hasText: '이 화면의 자료를 불러오지 못했어요.' });
  await expect(retry).toBeVisible();
  await expect(gu).toBeVisible();
  await expect(page.getByText('지도를 불러오지 못했어요.')).toHaveCount(0);
  // 단지 찾기도 실패를 알리고 다시 찾을 수 있다
  await page.getByRole('searchbox', { name: '단지 이름으로 찾기' }).fill('가단지');
  const find = page.getByRole('status').filter({ hasText: '단지를 찾지 못했어요.' });
  await expect(find).toBeVisible();
  down = false;
  await retry.getByRole('button', { name: '다시 불러오기' }).click();
  await expect(retry).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^역삼동/ })).toBeVisible();
  down = true;
  await expect(find).toBeVisible();
  down = false;
  await find.getByRole('button', { name: '다시 불러오기' }).click();
  down = false;
  await page.getByRole('list', { name: '찾은 단지' }).getByRole('button', { name: /가단지/ }).waitFor();
  // 카드의 최근 거래만 실패
  down = true;
  await page.getByRole('list', { name: '찾은 단지' }).getByRole('button', { name: /가단지/ }).click();
  const card = page.getByRole('dialog', { name: '가단지 최근 거래' });
  await expect(card.getByText('최근 거래를 불러오지 못했어요.')).toBeVisible();
  down = false;
  await card.getByRole('button', { name: '다시 불러오기' }).click();
  await expect(card.getByText('최근 거래 2건')).toBeVisible();
});

test('시세 지도: 320px에서 금액이 긴 단지도 카드의 표와 거래 목록이 겹치거나 넘치지 않는다', async ({ page }) => {
  await mockMap(page);
  await page.setViewportSize({ width: 320, height: 693 });
  await page.route('**/api/market/complex-trades?**', (r) =>
    r.fulfill({ json: { trades: [{ date: '2026-11-07', price: 164_412, areaM2: 114.97, floor: 13 }, { date: '2026-09-20', price: 1_123_456, areaM2: 114.97, floor: 22 }],
      areas: [{ areaM2: 114, sale: 1_162_849, saleCount: 14, jeonse: 148_927, jeonseCount: 111 }] } }),
  );
  await page.goto('/map');
  await page.getByRole('button', { name: /^강남 / }).click();
  await page.getByRole('button', { name: /^역삼동/ }).click();
  await page.getByRole('button', { name: /^가단지 .*최근 거래/ }).click();
  const card = page.getByRole('dialog', { name: '가단지 최근 거래' });
  const table = card.getByRole('table');
  await expect(table).toContainText('116억 2,849만');
  await card.getByText('최근 거래 2건').click();
  const bad = await card.evaluate((el) => {
    const out: string[] = [];
    const box = el.getBoundingClientRect();
    for (const row of el.querySelectorAll('tr, li')) {
      const parts = [...row.children].map((c) => {
        const r = document.createRange();
        r.selectNodeContents(c);
        return r.getBoundingClientRect();
      });
      parts.forEach((p, i) => {
        if (p.right > box.right - 8 || (i > 0 && p.left < parts[i - 1]!.right)) out.push(row.textContent!);
      });
    }
    return out;
  });
  expect(bad).toEqual([]);
});

test('시세 지도: 검색어를 고치고 바로 Enter를 쳐도 앞 검색의 단지로 가지 않는다', async ({ page }) => {
  await mockMap(page);
  const it = (id: string, name: string) => ({ id, lawd: '11680', jibun: '1', name, gu: '강남구', place: '서울특별시 강남구', dong: '역삼동', lat: 37.5, lng: 127.04, deals: 12, lastPrice: 95000, lastArea: 84.9, lastDate: '2026-11-07' });
  await page.route('**/api/market/complexes?**', async (r) => {
    const second = new URL(r.request().url()).searchParams.get('q') === '나단지';
    if (second) await new Promise((ok) => setTimeout(ok, 500));
    return r.fulfill({ json: { items: [second ? it('n1', '나단지') : it('c1', '가단지')] } });
  });
  await page.goto('/map');
  const box = page.getByRole('searchbox', { name: '단지 이름으로 찾기' });
  await box.fill('가단지');
  await expect(page.getByRole('list', { name: '찾은 단지' })).toContainText('가단지');
  await box.fill('나단지');
  await box.press('Enter');
  await expect(page.getByRole('dialog', { name: '나단지 최근 거래' })).toBeVisible();
});

test('시세 지도: 계산기 지역이 지방이어도 최대 매매가는 규제지역으로, 분양은 공고가 있는 곳으로 본다', async ({ page }) => {
  await mockMap(page);
  const base = { kind: 'apt', units: 100, url: null, moveIn: null, lat: 37.5, lng: 127.04, noticeDate: null, receiptBegin: null, receiptEnd: '2099-01-01', winnerDate: null, contractBegin: null, contractEnd: null, models: [{ type: '084.9800A', areaM2: 84.98, units: 100, price: 70000 }], minPrice: 70000, maxPrice: 70000 };
  await page.route('**/api/market/presales', (r) => r.fulfill({ json: { items: [{ ...base, id: 's', name: '서울단지', region: '서울', address: '서울특별시 강남구 역삼동 1' }, { ...base, id: 'b', name: '부산단지', region: '부산', address: '부산광역시 해운대구 우동 1' }] } }));
  await page.addInitScript(() => {
    const input = { region: 'local', owner: 'noHome', cash: 35000, annualIncome: 9000, ratePct: 4, termYears: 30, rateType: 'mixed', lender: 'bank', creditBalance: 0, creditRatePct: 5.5, otherAnnualDebt: 0, over85: false };
    localStorage.setItem('homeready.calculator.v2', JSON.stringify({ province: 'busan', district: '', input: { ...input, price: 90000 } }));
    localStorage.setItem('homeready.map.type.v1', JSON.stringify('presale'));
    localStorage.setItem('homeready.presale.filter.v1', JSON.stringify({ band: 'all', price: 'fits', units: '0', moveIn: 'all' }));
  });
  await page.goto('/map');
  const list = page.getByRole('region', { name: /공고 목록/ });
  await expect(list).toContainText('부산단지');
  await expect(list).not.toContainText('서울단지');
});

test('시세 지도: 해제된 거래 값은 관심 단지에서 고치고, 다른 탭에서 모두 지우면 목록도 비운다', async ({ page, context }) => {
  await mockMap(page);
  const day = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
  const w = { id: 'c1', lawd: '11680', jibun: '1', name: '가단지', gu: '강남구', dong: '역삼동', lat: 37.5, lng: 127.04, deals: 3, lastPrice: 120000, lastArea: 84.9, lastDate: day(-5), seen: day(-5) };
  await page.addInitScript((x) => { if (!sessionStorage.getItem('t')) { sessionStorage.setItem('t', '1'); localStorage.setItem('homeready.apt.watch.v1', JSON.stringify([x])); } }, w);
  await page.goto('/map');
  const row = page.getByRole('region', { name: '관심 단지 1곳' }).getByRole('button', { name: /^가단지/ });
  await row.click();
  const last = () => page.evaluate(() => { const x = JSON.parse(localStorage.getItem('homeready.apt.watch.v1')!)[0]; return [x.lastPrice, x.lastDate]; });
  await expect.poll(last).toEqual([95000, '2026-11-07']);
  // 거래가 하나도 남지 않으면 값을 비운다
  await page.route('**/api/market/complex-trades?**', (r) => r.fulfill({ json: { trades: [], areas: [], count: 0 } }));
  await page.evaluate((x) => localStorage.setItem('homeready.apt.watch.v1', JSON.stringify([x])), w);
  await page.reload();
  await row.click();
  await expect.poll(last).toEqual([null, null]);
  const other = await context.newPage();
  await other.goto('/login');
  await other.evaluate(() => localStorage.clear());
  await expect(page.getByRole('region', { name: /^관심 단지/ })).toHaveCount(0);
});

test('시세 지도: 관심 단지를 본 뒤 구별 색칠에 다녀와도 닫은 카드가 다시 열리지 않는다', async ({ page }) => {
  await mockMap(page);
  await page.addInitScript(() => localStorage.setItem('homeready.apt.watch.v1', JSON.stringify([{ id: 'c1', lawd: '11680', jibun: '1', name: '가단지', gu: '강남구', dong: '역삼동', lat: 37.5, lng: 127.04, deals: 3, lastPrice: 95000, lastArea: 84.9, lastDate: '2026-11-07', seen: '2026-11-07' }])));
  await page.goto('/map');
  await page.getByRole('region', { name: '관심 단지 1곳' }).getByRole('button', { name: /^가단지/ }).click();
  const card = page.getByRole('dialog', { name: '가단지 최근 거래' });
  await expect(card).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  await page.getByRole('button', { name: '구별 색칠' }).click();
  await page.getByRole('button', { name: '지도', exact: true }).click();
  await expect(page.getByRole('button', { name: '지도', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(700);
  await expect(card).toHaveCount(0);
});

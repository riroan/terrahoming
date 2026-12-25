import { expect, test } from '@playwright/test';
import { detail, mockMarket } from './fixtures/market';

const findOverflow = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    // 부모 상자 밖으로 삐져나온 요소 (가로 스크롤 영역, 그래프, 절대 위치·화면 낭독기 전용은 뺀다)
    const skip = (e: Element) => {
      if (e.closest('svg') || e.closest('.sr-only')) return true;
      const cs = getComputedStyle(e);
      return cs.position === 'absolute' || cs.position === 'fixed';
    };
    const out: string[] = [];
    for (const e of document.querySelectorAll('main *')) {
      const p = e.parentElement;
      if (!p || skip(e) || /auto|scroll/.test(getComputedStyle(p).overflowX)) continue;
      const r = e.getBoundingClientRect();
      const pr = p.getBoundingClientRect();
      if (r.width === 0 || pr.width === 0) continue;
      if (r.right > pr.right + 1 || r.left < pr.left - 1) out.push(`${e.tagName} "${(e.textContent ?? '').trim().slice(0, 20)}" +${Math.round(r.right - pr.right)}px`);
      // 상자는 그대로인데 글자가 상자 밖으로 넘친 경우 (줄바꿈 금지 글자 등)
      const cs = getComputedStyle(e);
      if (e.clientWidth > 0 && cs.overflowX === 'visible' && e.scrollWidth > e.clientWidth + 1)
        out.push(`${e.tagName} "${(e.textContent ?? '').trim().slice(0, 20)}" 글자 넘침 +${e.scrollWidth - e.clientWidth}px`);
    }
    return out;
  });

// 홈 화면에 추가한 PWA에서 본문 폭이 300px 안팎까지 좁아진다. 모든 탭이 가로로 넘치지 않아야 한다
// 긴 금액(28억 7,650만)이 들어가면 두 칸짜리 숫자 칸이 좁다
const BIG = { province: 'seoul', district: '강남구', mode: 'forward', input: { region: 'regulated', owner: 'firstTime', price: 287650, cash: 238760, annualIncome: 38760, ratePct: 4.35, termYears: 30, rateType: 'mixed', lender: 'bank', creditBalance: 12340, creditRatePct: 5.5, otherAnnualDebt: 1230, over85: true } };
// 마지막은 거래가 드물어 기준가 기간이 두 자리 달('최근 11개월')로 넓어진 때 (가짜 자료는 2026년 가을 거래)
for (const [label, saved, now] of [['예시 금액', {}, null], ['20억대 금액', BIG, null], ['20억대 금액·드문 거래', BIG, '2027-07-01T12:00:00+09:00']] as const)
test(`좁은 화면(320px)에서 모든 탭이 가로로 넘치지 않는다: ${label}`, async ({ page }, info) => {
  test.skip(info.project.name !== 'phone');
  test.setTimeout(90_000);
  if (now) await page.clock.setFixedTime(new Date(now));
  await page.setViewportSize({ width: 320, height: 800 });
  await mockMarket(page);
  await page.addInitScript((v) => localStorage.setItem('homeready.calculator.v2', v), JSON.stringify(saved));
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  const groups = page.getByLabel('도구 묶음').getByRole('button');
  const problems: string[] = [];
  for (let g = 0; g < (await groups.count()); g++) {
    await groups.nth(g).click();
    const tabs = page.getByRole('tab');
    for (let t = 0; t < (await tabs.count()); t++) {
      await tabs.nth(t).click();
      const over = await findOverflow(page);
      if (over.length) problems.push(`${await tabs.nth(t).innerText()}: ${over.slice(0, 3).join(', ')}`);
    }
  }
  // 맨 위 '살까 말까' 탭도 같은 기준
  await page.goto('/decide');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  {
    const over = await findOverflow(page);
    if (over.length) problems.push(`살까 말까: ${over.slice(0, 3).join(', ')}`);
  }
  // 시세 지도 (테스트에는 카카오 키가 없어 구별 색칠 지도): 구 시세에서 단지 하나를 열고 월세만 보기로 바꾼 상태까지
  await page.goto('/map');
  await page.getByRole('heading', { name: /최근 6개월/ }).waitFor();
  await page.getByRole('list', { name: '찾은 단지' }).getByRole('button').first().click();
  await page.getByRole('group', { name: '전월세 종류' }).getByRole('button', { name: '월세' }).click();
  {
    const over = await findOverflow(page);
    if (over.length) problems.push(`시세 지도: ${over.slice(0, 3).join(', ')}`);
  }
  expect(problems).toEqual([]);
});

test('시세 지도: 좁은 휴대폰(320px)에서 집 종류·지도 종류·지역 토글이 넘치지 않는다', async ({ page }) => {
  // 카카오 키는 있지만 SDK를 못 불러와 구별 색칠 지도로 (지도 종류 토글도 보인다)
  await page.route('**/api/market/status', (r) => r.fulfill({ json: { available: true, kakaoJsKey: 'test' } }));
  await page.route('https://dapi.kakao.com/**', (r) => r.abort());
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/map');
  await expect(page.getByRole('group', { name: '지도 종류' }).getByRole('button', { name: '구별 색칠' })).toHaveAttribute('aria-pressed', 'true');
  const over = await findOverflow(page);
  expect(over).toEqual([]);
});

// 아이폰 16 Pro '더 큰 텍스트'(디스플레이 확대)는 320x693. 아래 요약 막대가 입력칸을 가리지 않아야 한다
test('320x693: 입력하는 동안 아래 요약 막대를 숨기고, 칸으로 스크롤해도 막대에 가리지 않는다', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone');
  await page.setViewportSize({ width: 320, height: 693 });
  await mockMarket(page);
  await page.addInitScript(() => localStorage.setItem('homeready.calculator.v2', '{}'));
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  const bar = page.getByRole('button', { name: /^최대 주담대/ });
  // 결과 카드가 화면 밖으로 나가면 막대가 나온다
  const field = page.locator('#moving');
  await field.evaluate((e) => e.scrollIntoView({ block: 'end' }));
  await expect(bar).toBeVisible();
  // scroll-padding으로 칸 아래가 막대 위에 있다
  const fb = (await field.boundingBox())!;
  const bb = (await bar.boundingBox())!;
  expect(fb.y + fb.height).toBeLessThanOrEqual(bb.y);
  // 칸을 누르면 막대가 사라지고, 칸을 벗어나면 다시 나온다
  await field.focus();
  await expect(bar).toBeHidden();
  await field.blur();
  await expect(bar).toBeVisible();
});

test('320px: 전세가율 높은 단지 이름이 가격에 밀려 잘리지 않는다', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone');
  await page.setViewportSize({ width: 320, height: 693 });
  await mockMarket(page);
  await page.goto('/map');
  await page.getByRole('heading', { name: /최근 6개월/ }).waitFor();
  const names = page.getByRole('list', { name: /전세가율 높은/ }).getByRole('button').locator('span').first();
  await names.scrollIntoViewIfNeeded();
  expect(await names.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
});

test('320px: 로그인·없는 페이지가 가로로 넘치지 않는다', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone');
  await page.setViewportSize({ width: 320, height: 693 });
  for (const url of ['/login?error=1', '/no-such-page']) {
    await page.goto(url);
    expect(await findOverflow(page), url).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), url).toBeLessThanOrEqual(320);
  }
});

test('320px: 띄어쓰기 없는 긴 단지 이름도 목록에서 잘리지 않고 꺾인다', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone');
  await page.setViewportSize({ width: 320, height: 693 });
  const LONG = '래미안크레시티아파트1단지';
  await mockMarket(page);
  // 상세 자료의 단지 이름만 긴 이름으로 바꾼다 (나중에 건 route가 먼저 받는다)
  await page.route(/\/api\/market\/\d{5}(\?|$)/, (route) => {
    const url = new URL(route.request().url());
    const code = url.pathname.split('/').pop()!;
    return route.fulfill({ json: JSON.parse(JSON.stringify({ ...detail(code), months: Number(url.searchParams.get('months') ?? 6) }).replaceAll('푸른숲마을', LONG)) });
  });
  await page.goto('/map');
  await page.getByRole('heading', { name: /최근 6개월/ }).waitFor();
  const names = page.locator('p.line-clamp-2', { hasText: LONG });
  await expect(names.first()).toBeVisible();
  for (const over of await names.evaluateAll((els) => els.map((e) => e.scrollWidth - e.clientWidth))) expect(over).toBeLessThanOrEqual(1);
});

// 비어 있을 때는 멀쩡하고 값을 채우면 넘치는 화면들
test('320px: 청약 가점 전망과 저장한 조건 두 개 비교가 잘리지 않는다', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone');
  await page.setViewportSize({ width: 320, height: 693 });
  await page.addInitScript(() => localStorage.setItem('homeready.calculator.v2', '{}'));
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  const open = async (group: string, tab: string) => {
    await page.getByLabel('도구 묶음').getByRole('button', { name: group }).click();
    await page.getByRole('tab', { name: tab }).click();
  };
  await open('살 준비', '청약 가점');
  const nums = page.getByRole('tabpanel').locator('input[inputmode], input[type=number]');
  for (const [i, v] of ['38', '2', '11'].entries()) await nums.nth(i).fill(v);
  await expect(page.getByLabel('앞으로의 가점')).toContainText('5년 뒤');
  expect(await findOverflow(page)).toEqual([]);

  await open('따져 보기', '조건 비교');
  const panel = page.getByRole('tabpanel');
  for (const n of ['노원 9억', '분당 전세 끼고 12억짜리']) {
    await panel.getByRole('textbox').first().fill(n);
    await panel.getByRole('button', { name: '비교에 추가' }).click();
  }
  const box = panel.locator('table');
  await expect(box.getByRole('columnheader')).toHaveCount(3);
  // 두 개까지는 옆으로 밀지 않고 다 보이고, 값이 같으면 '가장 유리한 값' 표시가 없다
  expect(await box.evaluate((t) => t.parentElement!.scrollWidth - t.parentElement!.clientWidth)).toBeLessThanOrEqual(1);
  await expect(panel.getByText(/가장 유리한 값/)).toHaveCount(0);
});

test('살까 말까: 사는 쪽과 빌리는 쪽 막대가 같은 폭의 자리에서 그려진다', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('homeready.calculator.v2', '{}'));
  await page.goto('/decide');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  const tracks = page.locator('[data-cost-bars] > div > span:nth-child(2)');
  await expect(tracks).toHaveCount(2);
  const [a, b] = await tracks.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
  expect(a).toBeGreaterThan(50);
  expect(a).toBe(b);
});

test('휴대폰을 가로로 눕히면 맨 위 빈자리를 줄인다', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone');
  await page.setViewportSize({ width: 874, height: 402 });
  await page.goto('/map');
  const top = await page.getByRole('button', { name: '메뉴' }).evaluate((e) => e.getBoundingClientRect().top);
  expect(top).toBeLessThanOrEqual(20);
});

// 줄바꿈 금지(whitespace-nowrap) 안에 ⓘ를 넣으면 풍선 글이 한 줄로 뻗어 잘린다
for (const group of ['대출', '돈 마련', '따져 보기', '살 준비'])
  test(`320px: 도움말 풍선이 모두 화면 안에서 줄을 바꿔 다 읽힌다 (${group})`, async ({ page }, info) => {
    test.skip(info.project.name !== 'phone');
    await page.setViewportSize({ width: 320, height: 693 });
    await mockMarket(page);
    await page.addInitScript(() => localStorage.setItem('homeready.calculator.v2', '{}'));
    await page.goto('/');
    await page.locator('[data-ready]').waitFor({ state: 'attached' });
    await page.getByLabel('도구 묶음').getByRole('button', { name: group }).click();
    const tabs = page.getByRole('tab');
    const bad: string[] = [];
    let seen = 0;
    const check = async (root: import('@playwright/test').Locator) => {
      for (const b of await root.locator('button[aria-label$=" 설명"]:visible').elementHandles()) {
        await b.focus();
        const tip = page.getByRole('tooltip');
        await expect(tip).toBeVisible();
        const r = await tip.evaluate((t) => ({ left: t.getBoundingClientRect().left, right: t.getBoundingClientRect().right, over: t.scrollWidth - t.clientWidth, page: document.documentElement.scrollWidth }));
        if (r.left < 0 || r.right > 320 || r.over > 1 || r.page > 320) bad.push(`${await b.getAttribute('aria-label')} ${JSON.stringify(r)}`);
        await b.evaluate((e) => (e as HTMLElement).blur());
        await expect(tip).toHaveCount(0);
        seen++;
      }
    };
    for (let i = 0; i < (await tabs.count()); i++) {
      await tabs.nth(i).click();
      await page.waitForTimeout(200); // 도구 내용은 탭을 누른 다음 박자에 그린다
      await check(page.getByRole('tabpanel'));
    }
    expect(bad).toEqual([]);
    expect(seen).toBeGreaterThan(0);
  });

test('도움말 풍선은 화면 아래에 자리가 없으면 위로 뜬다', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('homeready.calculator.v2', '{}'));
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  const b = page.getByRole('button', { name: '보유 현금 설명' }).first();
  await b.evaluate((e) => window.scrollBy(0, e.getBoundingClientRect().bottom - window.innerHeight + 10));
  await b.focus();
  await expect(page.getByRole('tooltip')).toBeVisible();
  const [tip, btn] = [await page.getByRole('tooltip').boundingBox(), await b.boundingBox()];
  if (btn!.y + btn!.height + tip!.height > (page.viewportSize()!.height)) expect(tip!.y + tip!.height).toBeLessThanOrEqual(btn!.y + 1);
  expect(tip!.y).toBeGreaterThanOrEqual(0);
});

test('320px: 아래 요약 막대에서 긴 금액 둘이 겹치지 않는다', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone');
  await page.setViewportSize({ width: 320, height: 693 });
  await page.addInitScript(() => localStorage.setItem('homeready.calculator.v2', JSON.stringify({ province: 'seoul', district: '노원구', mode: 'forward', input: { region: 'regulated', owner: 'firstTime', price: 148750, cash: 1000, annualIncome: 8760, ratePct: 4, termYears: 30, rateType: 'mixed', lender: 'bank', creditBalance: 0, creditRatePct: 5, otherAnnualDebt: 0, over85: true } })));
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.getByLabel('도구 묶음').scrollIntoViewIfNeeded(); // 결과가 화면 밖일 때만 막대가 나온다
  const bar = page.locator('button.fixed').filter({ hasText: '최대 주담대' });
  await expect(bar).toContainText(/\d억 [\d,]+만원.*현금 부족 1\d억 [\d,]+만/);
  const over = await bar.evaluate((b) => [...b.children].map((c) => c.scrollWidth - c.clientWidth));
  expect(Math.max(...over)).toBeLessThanOrEqual(0);
});

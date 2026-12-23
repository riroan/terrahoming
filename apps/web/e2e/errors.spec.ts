import { expect, test } from '@playwright/test';
import { mockMarket } from './fixtures/market';

test('없는 주소는 404 안내', async ({ page }) => {
  const res = await page.goto('/no-such-page');
  expect(res?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: '찾는 페이지가 없어요' })).toBeVisible();
  // 세 화면으로 바로 갈 수 있다
  const nav = page.getByRole('navigation', { name: '화면' });
  await expect(nav.getByRole('link')).toHaveText([/계산기/, /시세 지도/, /살까 말까/]);
  await nav.getByRole('link', { name: /^계산기/ }).click();
  await expect(page.getByRole('heading', { name: '이 집, 내가 살 수 있을까' })).toBeVisible();
});

test('깨진 시세 자료는 오류로 보여 주고 화면은 멀쩡하다', async ({ page }) => {
  await mockMarket(page);
  // 상세 자료를 깨진 모양으로 돌려준다
  await page.route(/\/api\/market\/\d{5}/, (route) => route.fulfill({ json: { months: 6, summary: { count: 3 }, complexes: 'x' } }));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('homeready.calculator.v2', JSON.stringify({ province: 'seoul', district: '노원구' })));
  await page.goto('/map');
  await expect(page.getByText('노원구 실거래가를 불러오지 못했어요.')).toBeVisible();
  // 다른 구로 옮겨도 화면은 그대로 쓸 수 있다
  await page.locator('svg[aria-label="서울 구 지도"]').getByRole('button', { name: /^강남구/ }).click();
  await expect(page.getByText('강남구 실거래가를 불러오지 못했어요.')).toBeVisible();
  expect(errors).toEqual([]);
});

test('일부 지역만 받은 개요는 안내', async ({ page }) => {
  await mockMarket(page);
  const { overview } = await import('./fixtures/market');
  await page.route('**/api/market/overview**', (route) => {
    const o = overview('seoul');
    return route.fulfill({ json: { ...o, districts: o.districts.slice(3), partial: true } });
  });
  await page.goto('/map');
  await expect(page.getByText('일부 지역 자료를 받지 못해 빈칸으로 보여요.', { exact: false })).toBeVisible();
});

test('robots.txt는 API를 막고, 서비스 주소를 모르면 sitemap은 비어 있다', async ({ request }) => {
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toContain('Disallow: /api/');
  const sm = await (await request.get('/sitemap.xml')).text();
  expect(sm).toContain('<urlset');
  expect(sm).not.toContain('<url>');
});

test('시세 지도를 못 불러오면 다시 불러오기, 인터넷이 돌아오면 저절로', async ({ page }) => {
  await mockMarket(page);
  let down = true;
  let asked = 0;
  await page.route('**/api/market/status', (route) => {
    asked++;
    return down ? route.abort() : route.fallback();
  });
  await page.goto('/map');
  const msg = page.getByText('시세 지도를 불러오지 못했어요.');
  await expect(msg).toBeVisible();
  const before = asked;
  await page.getByRole('button', { name: '다시 불러오기' }).click();
  await expect.poll(() => asked).toBeGreaterThan(before);
  await expect(msg).toBeVisible();
  down = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('svg[aria-label="서울 구 지도"]')).toBeVisible();
  await expect(msg).toHaveCount(0);
});

test('구 시세를 못 불러오면 그 자리에서 다시 불러온다', async ({ page }) => {
  await mockMarket(page);
  let down = true;
  await page.route(/\/api\/market\/\d{5}/, (route) => (down ? route.fulfill({ status: 503, json: { error: 'db' } }) : route.fallback()));
  await page.addInitScript(() => localStorage.setItem('homeready.calculator.v2', JSON.stringify({ province: 'seoul', district: '노원구' })));
  await page.goto('/map');
  const box = page.getByRole('status').filter({ hasText: '노원구 실거래가를 불러오지 못했어요.' });
  await expect(box).toBeVisible();
  down = false;
  await box.getByRole('button', { name: '다시 불러오기' }).click();
  await expect(box).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /노원구/ }).first()).toBeVisible();
});

test('응답이 끝내 안 오면 기다리기를 그만두고 알린다', async ({ page }) => {
  await page.clock.install();
  let asked = false;
  await page.route('**/api/market/status', () => { asked = true; }); // 답하지 않는다
  await page.goto('/map');
  await expect.poll(() => asked).toBe(true);
  await page.clock.fastForward(29_000);
  await expect(page.getByText('불러오는 중…')).toBeAttached();
  // 바쁜 기계에서는 화면이 늦게 그려진다. 시계를 조금씩 더 넘기며 본다
  await expect(async () => {
    await page.clock.fastForward(2_000);
    await expect(page.getByText('시세 지도를 불러오지 못했어요.')).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 10_000 });
});

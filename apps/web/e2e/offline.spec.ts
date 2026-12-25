import { expect, test } from '@playwright/test';

// 이 파일만 서비스 워커를 허용한다
test.use({ serviceWorkers: 'allow' });

test('PWA: 한 번 연 뒤에는 오프라인에서도 계산기가 열린다', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // 서비스 워커가 화면을 맡은 상태로 한 번 더 열어 정적 파일을 담는다
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: /이 집, 내가 살 수 있을까/ })).toBeVisible();
  // 오프라인이라고 알린다 (저장해 둔 화면·시세)
  await expect(page.getByRole('status').filter({ hasText: '오프라인이에요' })).toBeVisible();
  // 계산은 브라우저에서 하므로 오프라인에서도 바뀐다
  await page.getByLabel('도구 묶음').getByRole('button', { name: '따져 보기' }).click();
  await expect(page.getByRole('tab', { name: '보유 비용' })).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByRole('status').filter({ hasText: '오프라인이에요' })).toHaveCount(0);
});

test('PWA: 받아 둔 화면은 주소 뒤에 조건이 붙어도(/map?gu=…) 오프라인에서 열린다', async ({ page, context }) => {
  await page.goto('/map');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await page.reload();
  await expect.poll(() => page.evaluate(async () => Boolean(await caches.match('/map')))).toBe(true);
  await context.setOffline(true);
  await page.goto('/map?gu=11680');
  await expect(page.getByRole('button', { name: '메뉴' })).toBeVisible();
  await context.setOffline(false);
});

test('저장해 둔 파일은 다시 써도 사라지지 않고, 쓴 것이 맨 뒤로 간다', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  const list = () => page.evaluate(async () => (await (await caches.open('static-v2')).keys()).map((r) => r.url));
  await expect.poll(async () => (await list()).length).toBeGreaterThan(5);
  await page.waitForLoadState('networkidle');
  const before = await list();
  // 워커가 새로 켜진 뒤(앱을 다시 연 때) 저장본을 쓴다
  const cdp = await context.newCDPSession(page);
  await cdp.send('ServiceWorker.enable');
  await cdp.send('ServiceWorker.stopAllWorkers');
  const first = before[0]!;
  const size = await page.evaluate(async (u) => (await (await fetch(u, { cache: 'no-store' })).arrayBuffer()).byteLength, first);
  expect(size).toBeGreaterThan(0);
  await expect.poll(async () => (await list()).at(-1)).toBe(first);
  expect([...(await list())].sort()).toEqual([...before].sort());
});

test('처음 한 번 열어 본 뒤 바로 오프라인이 돼도 계산기가 움직인다', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  // 브라우저가 따로 받아 둔 것 말고 워커가 저장한 것만으로 열리는지 본다
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.clearBrowserCache');
  await context.setOffline(true);
  const next = await context.newPage();
  await next.goto('/');
  await next.getByRole('button', { name: /얼마짜리까지 되나/ }).first().click();
  await expect(next.getByRole('button', { name: /얼마짜리까지 되나/ }).first()).toHaveAttribute('aria-pressed', 'true');
  await context.setOffline(false);
});

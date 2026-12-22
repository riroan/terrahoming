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

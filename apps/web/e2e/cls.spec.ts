import { expect, test, type Page } from '@playwright/test';

// 첫 화면이 그려진 뒤 늦게 끼어드는 요소로 화면이 밀리지 않는지 (Lighthouse CLS)
async function shift(page: Page) {
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.waitForTimeout(500);
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let sum = 0;
        new PerformanceObserver((list) => {
          for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) sum += e.value;
        }).observe({ type: 'layout-shift', buffered: true });
        setTimeout(() => resolve(sum), 100);
      }),
  );
}

test('첫 방문: 빠른 시작이 처음부터 자리를 잡는다', async ({ page }) => {
  await page.goto('/');
  expect(await shift(page)).toBeLessThan(0.1);
  await expect(page.getByRole('heading', { name: '처음이면 몇 가지만 알려 주세요' })).toBeVisible();
});

test('다시 방문: 빠른 시작이 보이지 않고 화면이 밀리지 않는다', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('homeready.calculator.v2', '{}'));
  await page.goto('/');
  expect(await shift(page)).toBeLessThan(0.1);
  await expect(page.getByRole('heading', { name: '처음이면 몇 가지만 알려 주세요' })).toHaveCount(0);
});

test('살까 말까, 다시 방문: 예시값 안내가 잠깐 나왔다 사라지며 화면이 밀리지 않는다', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('homeready.calculator.v2', '{}'));
  await page.goto('/decide');
  expect(await shift(page)).toBeLessThan(0.03);
});

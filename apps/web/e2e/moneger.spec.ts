import { expect, test } from '@playwright/test';

test('moneger에서 불러오기: 보유 현금·연소득을 채우고 내역을 알린다', async ({ page }) => {
  await page.route('**/api/moneger', (r) =>
    r.fulfill({
      json: { cash: 42_000, parts: { cash: 2_000, savings: 10_000, investment: 30_000 }, annualIncome: 8_000, incomeMonths: 6, loans: 1, creditBalance: 5_000, creditRatePct: 4.2 },
    }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'moneger에서 자산·소득 불러오기' }).first().click();
  await expect(page.getByText(/moneger에서 불러왔어요: 현금 2,000만·예적금 1억·투자 3억/)).toBeVisible();
  await expect(page.locator('#cash')).toHaveValue('42,000');
});

test('moneger에 연결 안 된 계정이면 연결 방법을 알린다', async ({ page }) => {
  await page.route('**/api/moneger', (r) => r.fulfill({ status: 404, json: { error: 'not_linked' } }));
  await page.goto('/');
  await page.getByRole('button', { name: 'moneger에서 자산·소득 불러오기' }).first().click();
  await expect(page.getByText(/moneger 설정 > 계정에서 연결/)).toBeVisible();
});

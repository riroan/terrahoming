import { expect, test, type Page } from '@playwright/test';

// 로그인했고 서버에 moneger 연결 값이 있다
const linked = (page: Page) => page.route('**/api/auth/me', (r) => r.fulfill({ json: { user: { email: 'me@example.com', name: null }, moneger: true } }));

test('moneger에서 불러오기: 보유 현금·연소득을 채우고 내역을 알린다', async ({ page }) => {
  await linked(page);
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
  await linked(page);
  await page.route('**/api/moneger', (r) => r.fulfill({ status: 404, json: { error: 'not_linked' } }));
  await page.goto('/');
  await page.getByRole('button', { name: 'moneger에서 자산·소득 불러오기' }).first().click();
  await expect(page.getByText(/moneger 설정 > 계정에서 연결/)).toBeVisible();
});

test('moneger 연결 값이 없는 곳(또는 로그인 전)이면 불러오기 버튼을 보이지 않는다', async ({ page }) => {
  await page.route('**/api/auth/me', (r) => r.fulfill({ json: { user: null, moneger: false } }));
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(page.getByRole('button', { name: /moneger/ })).toHaveCount(0);
});

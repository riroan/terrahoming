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

const summary = (annualIncome: number | null) => ({ cash: 42_000, parts: { cash: 2_000, savings: 10_000, investment: 30_000 }, annualIncome, incomeMonths: 6, loans: 1, creditBalance: 5_000, creditRatePct: 4.2 });

test('첫 방문에서 불러오면 빠른 시작을 닫고 살 수 있는 최대 매매가를 보여 주고, 되돌리면 빠른 시작이 돌아온다', async ({ page }) => {
  await linked(page);
  await page.route('**/api/moneger', (r) => r.fulfill({ json: summary(8_000) }));
  await page.goto('/');
  const quick = page.getByRole('heading', { name: '처음이면 몇 가지만 알려 주세요' });
  await expect(quick).toBeVisible();
  await page.getByRole('button', { name: 'moneger에서 자산·소득 불러오기' }).click();
  await expect(quick).toHaveCount(0);
  await expect(page.getByText(/아래는 예시 조건/)).toHaveCount(0);
  const result = page.getByRole('region', { name: '계산 결과' });
  await expect(result).toContainText('살 수 있는 최대 매매가');
  // 예시 지역(노원구)을 내 지역인 척 남기지 않는다
  await expect(result).not.toContainText('노원구');
  await expect(page.locator('#cash')).toHaveValue('42,000');
  await page.getByRole('status').getByRole('button', { name: '되돌리기' }).click();
  await expect(quick).toBeVisible();
  await expect(page.locator('#price')).toHaveValue('90,000');
  await expect(page.locator('#cash')).toHaveValue('35,000');
  await page.reload();
  await expect(quick).toBeVisible();
});

test('첫 방문에서 불러온 조건은 새로고침해도 남고, 빠른 시작은 다시 나오지 않는다', async ({ page }) => {
  await linked(page);
  await page.route('**/api/moneger', (r) => r.fulfill({ json: summary(8_000) }));
  await page.goto('/');
  await page.getByRole('button', { name: 'moneger에서 자산·소득 불러오기' }).click();
  await expect(page.locator('#cash')).toHaveValue('42,000');
  await page.reload();
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(page.getByRole('heading', { name: '처음이면 몇 가지만 알려 주세요' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: '계산 결과' })).toContainText('살 수 있는 최대 매매가');
  await expect(page.locator('#cash')).toHaveValue('42,000');
});

test('첫 방문인데 moneger에 수입 기록이 없으면 예시 연소득을 남기지 않고 직접 넣게 한다', async ({ page }) => {
  await linked(page);
  await page.route('**/api/moneger', (r) => r.fulfill({ json: summary(null) }));
  await page.goto('/');
  await page.getByRole('button', { name: 'moneger에서 자산·소득 불러오기' }).click();
  await expect(page.getByText(/수입 기록이 없어 연소득은 직접 넣어 주세요/)).toBeVisible();
  await expect(page.locator('#income')).toHaveValue('');
  await page.locator('#income').fill('7000');
  await expect(page.getByRole('region', { name: '계산 결과' })).toContainText('살 수 있는 최대 매매가');
});

test('쓰던 사람이 불러오면 집값·지역·계산 방식은 그대로 두고 자산·소득만 바꾼다', async ({ page }) => {
  await linked(page);
  await page.route('**/api/moneger', (r) => r.fulfill({ json: summary(8_000) }));
  await page.addInitScript(() => localStorage.setItem('homeready.calculator.v2', '{}'));
  await page.goto('/');
  await page.getByRole('button', { name: 'moneger에서 자산·소득 불러오기' }).click();
  await expect(page.locator('#cash')).toHaveValue('42,000');
  await expect(page.locator('#price')).toHaveValue('90,000');
  await expect(page.getByRole('region', { name: '계산 결과' })).toContainText('노원구');
});

import { expect, test, type Page } from '@playwright/test';
import { mockMarket } from './fixtures/market';

const CALC = JSON.stringify({ province: 'seoul', district: '노원구', mode: 'forward', input: { price: 90000, cash: 35000, annualIncome: 9000, region: 'regulated', owner: 'firstTime', lender: 'bank', ratePct: 4, termYears: 30, rateType: 'mixed' } });
const fill = async (page: Page, id: string, v: string) => { await page.locator(id).fill(v); await page.locator(id).blur(); };

test.beforeEach(async ({ context }) => {
  await context.addInitScript((c) => { if (!localStorage.getItem('homeready.calculator.v2')) localStorage.setItem('homeready.calculator.v2', c); }, CALC);
});

test('살까 말까를 두 창에서 고쳐도 서로의 값을 지우지 않는다', async ({ page, context }) => {
  const other = await context.newPage();
  await mockMarket(page);
  await mockMarket(other);
  await page.goto('/decide');
  await other.goto('/decide');
  await expect(page.locator('#rvb-growth')).toBeVisible();
  await expect(other.locator('#rvb-growth')).toBeVisible();
  await fill(other, '#rvb-growth', '4.5');
  await expect(page.locator('#rvb-growth')).toHaveValue('4.5');
  await fill(page, '#rvb-jrate', '3.3');
  await expect(other.locator('#rvb-jrate')).toHaveValue('3.3');
  await expect(other.locator('#rvb-growth')).toHaveValue('4.5');
  await page.reload();
  await expect(page.locator('#rvb-growth')).toHaveValue('4.5');
});

test('다른 화면에 가 있는 동안 다른 창에서 바꾼 도구 값은 돌아오면 보인다', async ({ page, context }) => {
  await mockMarket(page);
  const openRatio = async (p: Page) => {
    await p.locator('[data-ready]').waitFor({ state: 'attached' });
    await p.getByLabel('도구 묶음').getByRole('button', { name: '따져 보기' }).click();
    await p.getByRole('tab', { name: '보유 비용', exact: true }).click();
  };
  const go = async (p: Page, name: RegExp) => {
    await p.getByRole('button', { name: /메뉴|열기/ }).first().click();
    await p.getByRole('link', { name }).first().click();
  };
  await page.goto('/');
  await openRatio(page);
  await fill(page, '#ratio', '75');
  await go(page, /살까 말까/);
  await expect(page.locator('#rvb-growth')).toBeVisible();
  const other = await context.newPage();
  await mockMarket(other);
  await other.goto('/');
  await openRatio(other);
  await expect(other.locator('#ratio')).toHaveValue('75');
  await fill(other, '#ratio', '81');
  await page.getByRole('link', { name: /테라호밍/ }).first().click();
  await openRatio(page);
  await expect(page.locator('#ratio')).toHaveValue('81');
});

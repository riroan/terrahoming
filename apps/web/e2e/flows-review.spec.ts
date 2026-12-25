import { expect, test, type Page } from '@playwright/test';
import { mockMarket } from './fixtures/market';

const input = { price: 90000, cash: 5000, annualIncome: 12000, region: 'regulated', owner: 'oneHomeDispose', lender: 'bank', ratePct: 4, termYears: 30, rateType: 'mixed', creditBalance: 0 };
const sale = { salePrice: 61000, acquisitionCost: 40000, holdYears: 5, resideYears: 5, adjustedAtPurchase: false, loanBalance: 15000, include: true };
const calc = (more: object = {}, state: object = {}) => JSON.stringify({ province: 'seoul', district: '노원구', mode: 'forward', ...state, input: { ...input, ...more } });

async function open(page: Page, saved: string, tab?: string, kept: object = {}, path = '/') {
  await page.addInitScript(
    ([c, t, k]) => {
      if (localStorage.getItem('homeready.calculator.v2') === null) {
        localStorage.setItem('homeready.calculator.v2', c!);
        localStorage.setItem('homeready.tools.v1', k!);
      }
      if (t) sessionStorage.setItem('homeready.tab', t);
    },
    [saved, tab ?? null, JSON.stringify(kept)] as const,
  );
  await page.goto(path);
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
}
const state = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('homeready.calculator.v2')!));

test('갈아타기 조건을 저장했다 불러와도 보유 현금과 기존 집이 그대로다', async ({ page }) => {
  await open(page, calc({}, { sale }), 'compare');
  await page.getByRole('button', { name: /비교에 추가/ }).first().click();
  await page.locator('#cash').fill('9000');
  await page.locator('#cash').blur();
  await page.getByRole('tabpanel').getByRole('button', { name: /불러오기/ }).first().click();
  await expect(page.locator('#cash')).toHaveValue('5,000');
  const s = await state(page);
  expect(s.sale).toMatchObject({ include: true, salePrice: 61000 });
});

test('자금조달계획서: 먼저 사고 나중에 팔면 판 돈을 빼고, 증여를 넣어도 합계가 매매가와 같다', async ({ page }) => {
  await open(page, calc({}, { sale: { ...sale, salePrice: 90000 } }), 'fundplan', { 'schedule.saleTiming': 'buyFirst' });
  const panel = page.getByRole('tabpanel');
  await expect(panel).not.toContainText('부동산 처분대금');
  await expect(panel).toContainText('내 예금(5,000만)보다');
  await page.evaluate(() => localStorage.setItem('homeready.tools.v1', '{}'));
  await page.reload();
  await expect(panel).toContainText('부동산 처분대금');
  await page.locator('#plan-gift').fill('10000');
  await page.locator('#plan-gift').blur();
  await expect(panel).toContainText('합계가 매매가와 같아요');
});

test('두 창에서 조건을 고쳐도 옛 조건으로 덮어쓰지 않는다', async ({ page, context }) => {
  await open(page, calc({ owner: 'noHome', cash: 30000 }));
  const other = await context.newPage();
  await other.goto('/');
  await other.locator('[data-ready]').waitFor({ state: 'attached' });
  await other.locator('#cash').fill('50000');
  await other.locator('#cash').blur();
  await expect(page.locator('#cash')).toHaveValue('50,000');
  await page.locator('#income').fill('9000');
  await page.locator('#income').blur();
  await expect(other.locator('#income')).toHaveValue('9,000');
  expect((await state(page)).input).toMatchObject({ cash: 50000, annualIncome: 9000 });
});

test('시세 지도에서 넘어온 비교를 되돌리면 전세 보증금도 돌아온다', async ({ page }) => {
  await mockMarket(page);
  await page.addInitScript(() => {
    if (sessionStorage.getItem('done')) return;
    sessionStorage.setItem('done', '1');
    localStorage.setItem('homeready.decide.shared.v1', JSON.stringify({ deposit: 40000, fromMap: false, monthlyRent: 0, jeonseRate: 4, growth: 2, yearEnd: true }));
    sessionStorage.setItem('homeready.decide.handoff.v1', JSON.stringify({ rent: { aptName: '한빛', deposit: 70000, monthlyRent: 0, salePrice: 120000, areaM2: 84, type: 'apt' } }));
  });
  await open(page, calc({ owner: 'noHome', cash: 60000 }), undefined, {}, '/decide');
  await expect(page.locator('#rvb-deposit')).toHaveValue('70,000');
  await page.getByRole('button', { name: '되돌리기' }).first().click();
  await expect(page.locator('#rvb-deposit')).toHaveValue('40,000');
  await expect(page.getByText('실거래로 채웠어요')).toHaveCount(0);
});

test('분양 카드는 일정에서 고친 비율과 내는 방식을 쓴다', async ({ page }) => {
  await open(page, calc({ owner: 'noHome', cash: 15000, presale: true }), 'schedule', { 'presale.deposit': 20, 'presale.middle': 50, 'presale.way': 'free' });
  const card = page.getByLabel('분양 대금 나눠 내기');
  await expect(card).toContainText('일정에 넣은 비율 20·50·30');
  await expect(card).toContainText('지금 현금보다 3,000만 많아요');
  await expect(card).not.toContainText('이자');
});

test('원금균등을 고르면 금리·중도상환 계산이 원리금균등 기준이라고 알린다', async ({ page }) => {
  await open(page, calc({ owner: 'noHome', cash: 60000 }), 'repay');
  const note = page.getByText('원리금균등으로 갚을 때 기준이에요.');
  await expect(note).toHaveCount(0);
  await page.getByRole('tabpanel').getByRole('button', { name: /^원금균등/ }).click();
  await expect(note).toHaveCount(2);
});

test('moneger에 대출이 없으면 직접 넣은 신용대출은 그대로 둔다', async ({ page }) => {
  await page.route('**/api/auth/me', (r) => r.fulfill({ json: { user: { email: 'me@example.com', name: null }, moneger: true } }));
  await page.route('**/api/moneger', (r) => r.fulfill({ json: { cash: 42000, parts: { cash: 42000, savings: 0, investment: 0 }, annualIncome: 8000, incomeMonths: 6, creditBalance: 0, creditRatePct: 0, loans: 0 } }));
  await open(page, calc({ owner: 'noHome', creditBalance: 5000, creditRatePct: 5 }));
  await page.getByRole('button', { name: 'moneger에서 자산·소득 불러오기' }).first().click();
  await expect(page.locator('#cash')).toHaveValue('42,000');
  expect((await state(page)).input).toMatchObject({ creditBalance: 5000, creditRatePct: 5 });
});

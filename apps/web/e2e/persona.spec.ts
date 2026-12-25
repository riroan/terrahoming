import { expect, test, type Page } from '@playwright/test';

/** 실제 사용자 상황(신혼 생애최초, 갈아타기)으로 써 보며 나온 문제들 */
const saved = (input: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    province: 'seoul', district: '노원구', mode: 'forward', scenario2027: false, leaseDeposit: 0,
    input: { region: 'regulated', owner: 'firstTime', price: 60000, cash: 25000, annualIncome: 9200, ratePct: 5, termYears: 30, rateType: 'mixed', lender: 'bank', creditBalance: 0, creditRatePct: 5, otherAnnualDebt: 0, over85: false, ...input },
    household: { newlywed: false, newborn: false, dualIncome: false, netAssets: null },
    ...extra,
  });
async function open(page: Page, store: Record<string, string>, tab?: string, path = '/') {
  await page.addInitScript(({ s, t }) => {
    for (const [k, v] of Object.entries(s)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
    if (t && !sessionStorage.getItem('homeready.tab')) sessionStorage.setItem('homeready.tab', t);
  }, { s: store, t: tab });
  await page.goto(path);
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
}
const V = 'homeready.calculator.v2';

test('부모님 지원: 몇 번을 눌러도 한 번만 더하고, 뺄 수 있고, 자금조달계획서에는 증여·빌린 돈으로 들어간다', async ({ page }) => {
  await open(page, { [V]: saved() }, 'funding');
  const p = page.getByRole('tabpanel');
  await page.getByRole('button', { name: /보유 현금에 1억 더하기/ }).click();
  const line = page.getByRole('button', { name: /부모님 지원 1억원/ });
  await expect(line).toContainText('합계 3억 5,000만원으로 계산 중');
  // 보유 현금 칸은 그대로다
  await expect(page.locator('#cash')).toHaveValue('25,000');
  await expect(p.getByRole('button', { name: /더하기/ })).toHaveCount(0);
  await expect(p.getByRole('button', { name: '계산에서 1억 빼기' })).toBeVisible();
  await page.reload();
  await expect(line).toBeVisible();
  await page.getByRole('tab', { name: '자금조달계획서' }).click();
  await expect(page.locator('#plan-gift')).toHaveValue('5,000');
  await expect(page.locator('#plan-family')).toHaveValue('5,000');
  await expect(p.getByText(/합계가 매매가와 같아요/)).toBeVisible();
  await page.getByRole('tab', { name: '부모님 지원' }).click();
  await p.getByRole('button', { name: '계산에서 1억 빼기' }).click();
  await expect(line).toHaveCount(0);
});

test('전세 만기가 잔금일보다 늦으면 살 수 있다고 하지 않는다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-28T03:00:00Z'));
  await open(page, { [V]: saved({ cash: 13000 }, { leaseDeposit: 12000 }), 'homeready.checklist.v1': JSON.stringify({ leaseEnd: '2027-08-20' }) }, 'savings');
  await expect(page.getByText('잔금일을 늦춰야 해요').first()).toBeVisible();
  await expect(page.getByLabel('자산 준비 단계')).toContainText('3/5');
  await expect(page.getByLabel('자산 준비 단계')).toContainText('보증금을 잔금일 뒤에 받아요');
  await expect(page.getByRole('tabpanel')).not.toContainText('지금 바로 살 수 있어요');
});

test('맞벌이: 실수령액을 두 사람 따로 어림한다', async ({ page }) => {
  const h = { newlywed: true, newborn: false, dualIncome: true, lowerIncome: 4000, netAssets: null };
  await open(page, { [V]: saved({}, { household: h }) }, 'budget');
  await expect(page.locator('#bg-takehome, #takeHome, [id*="take"]').first()).toHaveValue(/^6[45]\d$/);
});

test('정책대출: 집값이 비싸서 안 되면 되는 집값을 먼저 말한다', async ({ page }) => {
  await open(page, { [V]: saved({ price: 65000, cash: 30000 }, { household: { newlywed: true, newborn: false, dualIncome: true, lowerIncome: 4000, netAssets: null } }) }, 'policy');
  await expect(page.getByRole('tabpanel')).toContainText('6억 5,000만 집으로는 받을 수 있는 정책대출이 없어요. 집값을 낮추면');
  await expect(page.getByRole('tabpanel')).toContainText('최대 6억 집까지 살 수 있어요');
});

test('출산 예정이면 신생아 특례로 계산할 때 잔금일을 출산 뒤로 잡으라고 한다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-28T03:00:00Z'));
  await open(page, { [V]: saved({}, { household: { newlywed: true, newborn: true, dualIncome: false, netAssets: null } }) }, 'policy');
  await page.locator('#due-date').fill('2027-05-10');
  await page.getByRole('listitem').filter({ hasText: '신생아' }).getByRole('button', { name: '이 대출로 계산' }).click();
  await expect(page.getByText(/신생아 특례는 아이가 태어난 뒤에 신청할 수 있어요/).first()).toContainText('6/9');
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '돈 내는 일정' }).click();
  await expect(page.getByRole('tabpanel').getByRole('note').filter({ hasText: '신생아 특례' })).toBeVisible();
  // 태어났으면 안내가 없다
  await page.clock.setFixedTime(new Date('2027-06-20T03:00:00Z'));
  await page.reload();
  await expect(page.getByRole('tabpanel').getByRole('note').filter({ hasText: '신생아 특례' })).toHaveCount(0);
});

test('출산 가구 취득세 감면을 고르면 필요한 현금이 준다', async ({ page }) => {
  await open(page, { [V]: saved({ owner: 'noHome' }) });
  const before = await page.evaluate(() => document.body.innerText.match(/([^\n]+)\n+필요한 총 현금/)?.[1]);
  await page.getByRole('checkbox', { name: /아이를 낳았거나 곧 낳아요/ }).check();
  await expect.poll(() => page.evaluate(() => document.body.innerText.match(/([^\n]+)\n+필요한 총 현금/)?.[1])).not.toBe(before);
});

test('갈아타기: 먼저 사면 기존 대출 경고가 늘 보이고, 매수 절차는 고른 순서를 따른다', async ({ page }) => {
  const sale = { salePrice: 80000, acquisitionCost: 60000, holdYears: 5, resideYears: 5, adjustedAtPurchase: false, loanBalance: 20000, include: true };
  await open(page, { [V]: saved({ owner: 'oneHomeDispose', otherAnnualDebt: 300 }, { sale }), 'homeready.tools.v1': JSON.stringify({ 'schedule.saleTiming': 'sellFirst' }) }, 'checklist');
  const p = page.getByRole('tabpanel');
  await expect(p).toContainText('기존 집 팔 계약부터');
  await expect(p).not.toContainText('기존 집 처분');
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '돈 내는 일정' }).click();
  await page.getByRole('radio', { name: /먼저 사고 나중에 팔기/ }).check();
  await expect(p.getByRole('note').filter({ hasText: '기존 집 대출 2억이 남은 채로' })).toBeVisible();
  await expect(page.getByText(/먼저 사면 기존 집 대출\(2억\)의 원리금도 DSR에 들어가요/)).toBeVisible();
  await page.getByLabel('도구 묶음').getByRole('button', { name: '살 준비' }).click();
  await page.getByRole('tab', { name: '매수 절차' }).click();
  await expect(p).toContainText('기존 집 처분');
  await expect(p).not.toContainText('기존 집 팔 계약부터');
});

test('살까 말까: 지금 사는 전세에 계속 살기와 비교한다', async ({ page }) => {
  await open(page, { [V]: saved({}, { leaseDeposit: 12000 }) }, undefined, '/decide');
  await page.getByRole('checkbox', { name: '지금 사는 집에 계속 살기와 비교' }).check();
  await page.locator('#rvb-deposit').fill('28000');
  await page.locator('#rvb-deposit').blur();
  await expect(page.getByText('내 돈 1억 2,000만, 전세대출 1억 6,000만')).toBeVisible();
  // 아래 주식 비교가 쓰는 '같은 집 전세'는 바뀌지 않는다
  await page.getByRole('checkbox', { name: '지금 사는 집에 계속 살기와 비교' }).uncheck();
  await expect(page.locator('#rvb-deposit')).not.toHaveValue('28,000');
});

test('경기 비규제지역이면 자료가 없는 시세 지도로 보내지 않는다', async ({ page }) => {
  await open(page, { [V]: saved({ region: 'metro' }, { province: 'gyeonggi', district: '그 외 경기', mode: 'reverse' }) });
  await expect(page.getByText('살 수 있는 최대 매매가').first()).toBeVisible();
  await expect(page.getByRole('button', { name: '이 가격으로 살 수 있는 동네 보기' })).toHaveCount(0);
});

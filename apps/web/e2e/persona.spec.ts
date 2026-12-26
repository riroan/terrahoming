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
  await expect(page.getByLabel('자산 준비 단계')).toContainText('일부가 잔금일 뒤에 들어와요');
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
  await page.locator('#rvb-stay-loan').fill('16000');
  await page.locator('#rvb-stay-loan').blur();
  await expect(page.getByText('보증금 2억 8,000만 (내 돈 1억 2,000만)')).toBeVisible();
  await expect(page.getByText(/위 .전월세 vs 매수.와 같아요/)).toHaveCount(0);
  // 아래 주식 비교가 쓰는 '같은 집 전세'는 바뀌지 않는다
  await page.getByRole('checkbox', { name: '지금 사는 집에 계속 살기와 비교' }).uncheck();
  await expect(page.locator('#rvb-deposit')).not.toHaveValue('28,000');
});

test('경기 비규제지역이면 자료가 없는 시세 지도로 보내지 않는다', async ({ page }) => {
  await open(page, { [V]: saved({ region: 'metro' }, { province: 'gyeonggi', district: '그 외 경기', mode: 'reverse' }) });
  await expect(page.getByText('살 수 있는 최대 매매가').first()).toBeVisible();
  await expect(page.getByRole('button', { name: '이 가격으로 살 수 있는 동네 보기' })).toHaveCount(0);
});

test('살까 말까: 갈아타기면 지금 집에 계속 살 때와 새 집을 견주고, 매도가가 없으면 넣으러 가게 한다', async ({ page }) => {
  const sale = { salePrice: 80000, acquisitionCost: 60000, holdYears: 5, resideYears: 5, adjustedAtPurchase: false, loanBalance: 20000, include: true };
  await open(page, { [V]: saved({ owner: 'oneHomeDispose', price: 100000, cash: 15000 }, { sale }) }, undefined, '/decide');
  const box = page.getByRole('region', { name: '지금 집 vs 새 집' });
  await expect(box.getByText(/(갈아타는 쪽이|지금 집이) .+ 많아요/)).toBeVisible();
  await expect(box.getByRole('row', { name: /^순자산/ })).toBeVisible();
  // 새 집이 훨씬 더 오르면 갈아타는 쪽, 덜 오르면 지금 집
  await page.locator('#mu-extra').fill('5');
  await page.locator('#mu-extra').blur();
  await expect(box.getByText(/갈아타는 쪽이 .+ 많아요/)).toBeVisible();
  await page.locator('#mu-extra').fill('-5');
  await page.locator('#mu-extra').blur();
  await expect(box.getByText(/지금 집이 .+ 많아요/)).toBeVisible();
});

test('살까 말까: 갈아타기인데 기존 집 매도가가 없으면 넣으러 가게 한다', async ({ page }) => {
  await open(page, { [V]: saved({ owner: 'oneHomeDispose' }) }, undefined, '/decide');
  const box = page.getByRole('region', { name: '지금 집 vs 새 집' });
  await box.getByRole('link', { name: /기존 집 매도가를 넣으면/ }).click();
  await expect(page.getByRole('tab', { name: '기존 집 팔기' })).toHaveAttribute('aria-selected', 'true');
});

const FAMILY = { price: 75000, cash: 18000, annualIncome: 7800, presale: true };
const DATES = { 'homeready.checklist.v1': JSON.stringify({ moveIn: '2029-06-15', presaleContract: '2027-01-11' }) };

test('분양: 모자란 돈이 결과와 날짜별 일정에서 같고, 최대 분양가로도 모자라지 않는다', async ({ page }) => {
  await open(page, { [V]: saved(FAMILY, { leaseDeposit: 5000 }), ...DATES }, 'schedule');
  const card = page.getByRole('note', { name: '분양 대금 나눠 내기' });
  const short = (await card.getByText(/전까지 .+을 더 마련해야 해요/).textContent())!.match(/전까지 (.+)을 더/)![1]!;
  await expect(card).toContainText('입주(2029년 6월)');
  const p = page.getByRole('tabpanel');
  await expect(p.getByText(new RegExp(`모두 ${short}이`))).toBeVisible();
  await expect(p.getByText(/월 실수령\(약 .+\)보다 많아 이대로는 어려워요/)).toBeVisible();
  await expect(p.getByText(/씩 모으면 최대 .+ 분양까지 돼요/)).toBeVisible();
  // 저축 로드맵으로 보내지 않고 입주까지 모을 돈으로 보낸다
  await expect(page.getByRole('button', { name: '입주까지 매달 모을 돈 보기' }).first()).toBeVisible();
  await page.getByRole('button', { name: /얼마짜리까지 되나/ }).click();
  await expect(p.getByText(/모든 단계를 지금 현금으로 낼 수 있어요/)).toBeVisible();
});

test('분양: 매수 절차의 계약금이 일정에 넣은 비율을 따른다', async ({ page }) => {
  await open(page, { [V]: saved(FAMILY), ...DATES, 'homeready.tools.v1': JSON.stringify({ 'presale.deposit': 20 }) }, 'checklist');
  await expect(page.getByRole('tabpanel')).toContainText('일정에 넣은 비율(20%)이면 1억 5,000만');
});

test('빌라라고 표시하면 토지거래허가 안내와 허가 날짜를 넣지 않는다', async ({ page }) => {
  await open(page, { [V]: saved({ price: 30000 }) }, 'schedule');
  const p = page.getByRole('tabpanel');
  await expect(p.getByText(/구청에 허가를 신청하세요/)).toBeVisible();
  await page.getByRole('checkbox', { name: /전용 60㎡ 이하 빌라/ }).check();
  await expect(p.getByText(/구청에 허가를 신청하세요/)).toHaveCount(0);
});

test('지도에서 고른 소형 빌라는 빌라로 계산한다', async ({ page }) => {
  await open(page, { [V]: saved() }, undefined, '/#price=30000&area=59.9&name=%EB%B9%8C%EB%9D%BC&type=villa');
  await expect(page.getByRole('checkbox', { name: /전용 60㎡ 이하 빌라/ })).toBeChecked();
});

test('가구를 넣기 전에는 미혼 1인이면 안 되는 정책대출이라고 알린다', async ({ page }) => {
  await open(page, { [V]: saved({ price: 32000, cash: 12500, annualIncome: 5200, creditBalance: 2500, creditRatePct: 6.2, smallHome: true }) });
  await expect(page.getByText(/디딤돌 대출.+살 수 있어요.+혼자 사는 미혼이면 이 집값은 안 돼요/)).toBeVisible();
});

test('은행 견적 비교: 고른 정책대출을 한 줄로 함께 견준다', async ({ page }) => {
  await open(page, {
    [V]: saved({ price: 32000, cash: 12500, annualIncome: 5200 }, { policy: { id: 'bogeumjari' } }),
    'homeready.offers.v1': JSON.stringify({ offers: [{ id: 'a', name: '은행 A', amount: null, ratePct: 4.6, prepayFeePct: 0.6, upfront: 0 }], years: 5 }),
  }, 'offers');
  await expect(page.getByRole('tabpanel').getByRole('row', { name: /보금자리론/ })).toBeVisible();
  await expect(page.getByRole('tabpanel').getByRole('row', { name: /은행 A/ })).toBeVisible();
});

test('빠른 시작: 신용대출을 넣으면 한도에 바로 반영한다', async ({ page }) => {
  await page.goto('/');
  await page.locator('#qs-cash').fill('20000');
  await page.locator('#qs-income').fill('6000');
  await page.locator('#qs-credit').fill('3000');
  await page.getByRole('button', { name: '얼마까지 되는지 보기' }).click();
  await expect(page.getByText('살 수 있는 최대 매매가').first()).toBeVisible();
  const st = await page.evaluate(() => JSON.parse(localStorage.getItem('homeready.calculator.v2')!) as { input: { creditBalance: number } });
  expect(st.input.creditBalance).toBe(3000);
});

test('저축 로드맵: 지금 살 수 있어도 기다리면 얼마짜리까지 되는지 보여 주고, 분양이면 보여 주지 않는다', async ({ page }) => {
  await open(page, { [V]: saved({ price: 40000 }) }, 'savings');
  const t = page.getByRole('table', { name: '기다리면 살 수 있는 최대 매매가' });
  await expect(t.getByRole('row')).toHaveCount(6);
  await expect(t.getByRole('row', { name: /^지금/ })).toBeVisible();
  const now = await t.getByRole('row', { name: /^5년 뒤/ }).textContent();
  await page.locator('#growth').fill('8');
  await page.locator('#growth').blur();
  // 집값이 더 빨리 오르면 5년 뒤 살 수 있는 집의 지금 값이 준다
  await expect(t.getByRole('row', { name: /^5년 뒤/ })).not.toHaveText(now!);
  await page.getByRole('checkbox', { name: /분양\(청약\)으로 사요/ }).check();
  await expect(t).toHaveCount(0);
});

const OLD_HOME = { salePrice: 60000, acquisitionCost: 60000, holdYears: 5, resideYears: 5, adjustedAtPurchase: false, loanBalance: 10000, include: true };
const BUY_FIRST = { 'homeready.tools.v1': JSON.stringify({ 'schedule.saleTiming': 'buyFirst' }) };

for (const [name, input, mode] of [['분양', { price: 80000, presale: true }, 'forward'], ['얼마짜리까지', {}, 'reverse'], ['이미 모자랄 때', { price: 130000 }, 'forward']] as const)
  test(`먼저 사고 나중에 팔기(${name}): 판 돈이 잔금 때 없다고 알리고, 살 수 있다고 하지 않는다`, async ({ page }) => {
    await open(page, { [V]: saved({ owner: 'oneHomeDispose', cash: 10000, ...input }, { sale: OLD_HOME, mode }), ...BUY_FIRST });
    await expect(page.getByText(/먼저 사면 잔금 때 기존 집 판 돈 .+이 없어 모두 .+ 모자라요/)).toBeVisible();
    await expect(page.getByText(/집, 살 수 있어요/)).toHaveCount(0);
  });

test('분양: 필요한 총 현금의 구성에 중도금 이자가 보인다', async ({ page }) => {
  await open(page, { [V]: saved({ price: 50000, cash: 20000, annualIncome: 5000, presale: true }) });
  await expect(page.getByText(/^세금·법무·중도금 이자 /)).toBeVisible();
});

test('이자를 넣기 전에 저장한 분양 조건도 같은 잣대로 비교한다', async ({ page }) => {
  await open(page, { [V]: saved({ price: 50000, cash: 20000, presale: true }) }, 'compare');
  const p = page.getByRole('tabpanel');
  await p.getByRole('textbox').first().fill('새로');
  await p.getByRole('button', { name: '비교에 추가' }).click();
  await expect(p.getByRole('row', { name: /^필요한 현금/ })).toBeVisible();
  await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.includes('scenarios'))!;
    const s = JSON.parse(localStorage.getItem(k)!) as Array<{ id: string; name: string; input: Record<string, unknown> }>;
    const { presaleTerms: _t, ...old } = s[0]!.input;
    localStorage.setItem(k, JSON.stringify([...s, { ...s[0], id: 'old', name: '예전', input: old }]));
  });
  await page.reload();
  const cells = page.getByRole('tabpanel').getByRole('row', { name: /^필요한 현금/ }).getByRole('cell');
  await expect(cells).toHaveCount(3);
  expect(await cells.nth(1).textContent()).toBe(await cells.nth(2).textContent());
});

test('생애최초가 아니어도 빌라라고 표시할 수 있고, 허가 절차가 사라진다', async ({ page }) => {
  await open(page, { [V]: saved({ owner: 'noHome', price: 40000 }) }, 'checklist', '/#price=40000&area=70&name=%EB%B9%8C%EB%9D%BC&type=villa');
  const box = page.getByRole('checkbox', { name: /아파트가 아니에요/ });
  await expect(box).toBeChecked();
  const p = page.getByRole('tabpanel');
  await expect(p).not.toContainText('토지거래허가구역이면 허가 신청');
  await box.uncheck();
  await expect(p).toContainText('토지거래허가구역이면 허가 신청');
});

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
  await expect(page.getByText(/먼저 사는 동안 남는 기존 집 대출\(2억\)의 원리금\(연 .+\)을 DSR에 넣어 계산했어요/)).toBeVisible();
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
  // 월세를 넣기 전에는 0으로 보고 답을 내지 않는다
  await expect(page.getByText(/지금 내는 월세를 넣으면 비교해 드려요/)).toBeVisible();
  await expect(page.locator('[data-cost-bars]')).toHaveCount(0);
  await page.locator('#rvb-rent').fill('0');
  await page.locator('#rvb-rent').blur();
  await expect(page.locator('[data-cost-bars]')).toBeVisible();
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
    if (name === '이미 모자랄 때') {
      // 제목·메모가 같은 부족액을 말한다
      const short = (await page.getByText(/이 없어 모두 .+ 모자라요/).textContent())!.match(/모두 (.+?) 모자라요/)![1]!;
      await expect(page.getByText(`현금 ${short} 부족해요`)).toBeVisible();
      await expect(page.getByText(/판 돈이 다 들어와도 현금이/)).toBeVisible();
    }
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

test('분양: 납부 조건도 공유 링크에 담기고, 되돌리면 내 조건으로 돌아온다', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const way = () => page.evaluate(() => (JSON.parse(localStorage.getItem('homeready.tools.v1') ?? '{}') as Record<string, unknown>)['presale.way']);
  await open(page, { [V]: saved({ price: 50000, cash: 20000, presale: true }), 'homeready.tools.v1': JSON.stringify({ 'presale.way': 'free' }) });
  await expect(page.getByText(/^세금·법무 /)).toBeVisible();
  await page.getByRole('button', { name: '조건 링크 복사' }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  // 받는 사람은 매달 이자를 낸다
  await page.evaluate(() => localStorage.setItem('homeready.tools.v1', JSON.stringify({ 'presale.way': 'monthly' })));
  await page.goto('about:blank');
  await page.goto(link);
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(page.getByText(/^세금·법무 /)).toBeVisible();
  expect(await way()).toBe('free');
  await page.getByRole('status').getByRole('button', { name: '되돌리기' }).click();
  await expect(page.getByText(/^세금·법무·중도금 이자 /)).toBeVisible();
  expect(await way()).toBe('monthly');
});

test('지방에서도 빌라라고 표시할 수 있고, 생애최초가 아니면 보금자리론 한도가 준다', async ({ page }) => {
  await open(page, { [V]: saved({ region: 'local', owner: 'noHome', price: 40000, annualIncome: 6000 }, { province: 'other', district: '' }) }, 'policy');
  const p = page.getByRole('tabpanel');
  await expect(p).toContainText('2억 8,000만');
  await page.getByRole('checkbox', { name: /아파트가 아니에요/ }).check();
  await expect(p).toContainText('2억 6,000만');
});

test('저장한 분양 조건을 불러오면 표에서 본 필요 현금과 같다', async ({ page }) => {
  await open(page, { [V]: saved({ price: 60000, cash: 20000, presale: true }) }, 'compare');
  const p = page.getByRole('tabpanel');
  await p.getByRole('textbox').first().fill('분양');
  await p.getByRole('button', { name: '비교에 추가' }).click();
  await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.includes('scenarios'))!;
    const s = JSON.parse(localStorage.getItem(k)!) as Array<{ input: { presaleTerms: Record<string, unknown> } }>;
    s[0]!.input.presaleTerms.loanPct = 20;
    localStorage.setItem(k, JSON.stringify(s));
  });
  await page.reload();
  const cash = (await p.getByRole('row', { name: /^필요한 현금/ }).getByRole('cell').nth(1).textContent())!.trim();
  await p.getByRole('button', { name: '불러오기' }).first().click();
  await expect(page.getByText(/조건을 불러왔어요/)).toBeVisible();
  await expect(page.locator('div').filter({ hasText: /^필요한 총 현금/ }).or(page.locator('div').filter({ hasText: /필요한 총 현금$/ })).last()).toContainText(cash);
});

const DAEGU = saved({ region: 'local', price: 42000, cash: 9000, annualIncome: 9500, otherAnnualDebt: 300 }, { province: 'other', district: '', leaseDeposit: 12000 });
const LEASE = { 'homeready.checklist.v1': JSON.stringify({ leaseEnd: '2027-09-15' }) };

test('보증금이 잔금일보다 늦으면: 비상금이 모자란다고 알리고, 계약일을 미뤄 날짜를 맞춘다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-28T03:00:00Z'));
  await open(page, { [V]: DAEGU, ...LEASE }, 'schedule');
  await expect(page.getByLabel('자산 준비 단계')).toContainText('4/5');
  await expect(page.getByText(/잔금일에는 .+만 남아요\. 보증금 1억 2,000만은 그 뒤에 들어오니/)).toBeVisible();
  const p = page.getByRole('tabpanel');
  await expect(p.getByText(/개월은 주담대\(월 .+\)와 지금 집/)).toBeVisible();
  await page.locator('#bal').fill('250');
  await page.locator('#bal').blur();
  await expect(p.getByText(/180일까지만 넣을 수 있어요/)).toBeVisible();
  await p.getByRole('button', { name: /계약일을 .+로 미뤄 날짜 맞추기/ }).click();
  await expect(p.getByText('잔금일과 보증금 받는 날이 같아요.', { exact: false })).toBeVisible();
  await expect(page.locator('#sch-contract')).toHaveValue('2027-03-19');
  await expect(page.getByLabel('자산 준비 단계')).toContainText('5/5');
});

test('보증금이 늦는 것을 조건 비교와 공유 링크도 안다', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.clock.setFixedTime(new Date('2026-12-28T03:00:00Z'));
  await open(page, { [V]: DAEGU, ...LEASE }, 'compare');
  const p = page.getByRole('tabpanel');
  await p.getByRole('textbox').first().fill('대구');
  await p.getByRole('button', { name: '비교에 추가' }).click();
  await expect(p.getByRole('row', { name: /^준비 단계/ })).toContainText('4/5');
  await expect(p.getByRole('row', { name: /^잔금일에는/ })).toBeVisible();
  await page.getByRole('button', { name: '조건 링크 복사' }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  // 받는 사람은 만기일이 없다
  await page.evaluate(() => localStorage.setItem('homeready.checklist.v1', JSON.stringify({ home: { district: '노원구', areaM2: 59, name: '' } })));
  await page.goto('about:blank');
  await page.goto(link);
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(page.getByLabel('자산 준비 단계')).toContainText('4/5');
  const dates = () => page.evaluate(() => JSON.parse(localStorage.getItem('homeready.checklist.v1')!) as { leaseEnd: string; home: { district: string } });
  expect(await dates()).toMatchObject({ leaseEnd: '2027-09-15', home: { district: '노원구' } });
  await page.getByRole('status').getByRole('button', { name: '되돌리기' }).click();
  expect((await dates()).leaseEnd).toBe('');
});

test('빠른 시작: 매달 갚는 다른 빚도 넣으면 한도에 들어간다', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.locator('#qs-cash').fill('21000');
  await page.locator('#qs-income').fill('9500');
  await page.locator('#qs-other').fill('25');
  await page.getByRole('button', { name: '얼마까지 되는지 보기' }).click();
  await expect.poll(() => page.evaluate((k) => (JSON.parse(localStorage.getItem(k) ?? '{}') as { input?: { otherAnnualDebt?: number } }).input?.otherAnnualDebt, V)).toBe(300);
});

const NOWON = { salePrice: 85000, acquisitionCost: 42600, holdYears: 11, resideYears: 11, adjustedAtPurchase: false, loanBalance: 11000, include: true };
const TRADE = (i = {}) => saved({ owner: 'oneHomeDispose', price: 130000, cash: 18000, annualIncome: 11000, ...i }, { sale: NOWON });

test('갈아타기, 먼저 사기: 기존 집 대출 원리금을 한 번에 더하고, 로드맵·절차가 판 돈과 세금 기한을 말한다', async ({ page }) => {
  await open(page, { [V]: TRADE({ price: 145000 }), 'homeready.tools.v1': JSON.stringify({ 'schedule.saleTiming': 'buyFirst', 'moveup.rate': 3.9, 'moveup.term': 17 }) }, 'savings');
  const p = page.getByRole('tabpanel');
  await expect(p.getByText(/기존 집을 먼저 팔 때 기준이에요/)).toBeVisible();
  await expect(page.getByLabel('자산 준비 단계')).toContainText('늦게 들어올 돈 포함');
  await expect(page.getByText(/원리금\(연 .+쯤, 금리 3\.9%·남은 17년으로 어림\)을 DSR에 넣어 계산했어요/)).toBeVisible();
  const loan = page.getByRole('region', { name: '계산 결과' }).getByText(/^주담대 /);
  const before = await loan.textContent();
  await page.getByRole('button', { name: '빼기', exact: true }).click();
  await expect(loan).not.toHaveText(before!);
  await page.getByRole('button', { name: '넣어서 계산' }).click();
  await expect(loan).toHaveText(before!);
  await expect(page.locator('#other')).toHaveValue('0');
  // 다시 먼저 파는 것으로 바꾸면 그 원리금은 빠진다
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '돈 내는 일정' }).click();
  await page.getByRole('radio', { name: /먼저 팔고/ }).check();
  await expect(loan).not.toHaveText(before!);
  await page.getByRole('radio', { name: /먼저 사고 나중에 팔기/ }).check();
  await expect(loan).toHaveText(before!);
  await page.getByLabel('도구 묶음').getByRole('button', { name: '살 준비' }).click();
  await page.getByRole('tab', { name: '매수 절차' }).click();
  await expect(p.getByText(/2년\(기존 집이 규제지역이 아니면 3년\) 안에 팔아야/)).toBeVisible();
});

test('현금이 넉넉하면 덜 빌리는 길을 알려 주고, 누르면 그만큼만 빌린다', async ({ page }) => {
  await open(page, { [V]: TRADE({ price: 90000, region: 'metro' }) });
  await expect(page.getByText(/한도까지 빌리지 않아도 돼요/)).toBeVisible();
  await page.getByRole('button', { name: '이만큼만 빌리기' }).click();
  await expect(page.getByText(/한도까지 빌리지 않아도 돼요/)).toHaveCount(0);
  await expect(page.getByLabel('자산 준비 단계')).toContainText('5/5');
});

test('자금조달계획서: 먼저 팔아도 계약금은 내 예금에서 나간다', async ({ page }) => {
  await open(page, { [V]: TRADE({ price: 90000 }) }, 'fundplan');
  await expect(page.getByRole('tabpanel').getByRole('row', { name: /금융기관 예금액/ })).toContainText('9,000만');
});

test('공유 링크: 날짜를 안 넣은 사람이 보내면 받는 사람 날짜를 지우지 않고, 지금 대출 금리·기간은 같이 간다', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, { [V]: TRADE(), 'homeready.tools.v1': JSON.stringify({ 'moveup.rate': 3.9, 'moveup.term': 17 }) });
  // 매수 절차를 열기만 해도 기본 일수가 저장된다
  await page.evaluate(() => localStorage.setItem('homeready.checklist.v1', JSON.stringify({ balanceDays: 60, done: {} })));
  await page.getByRole('button', { name: '조건 링크 복사' }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  await page.evaluate(() => {
    localStorage.setItem('homeready.checklist.v1', JSON.stringify({ contract: '2027-01-20', leaseEnd: '2027-04-10', balanceDays: 75 }));
    localStorage.setItem('homeready.tools.v1', '{}');
  });
  await page.goto('about:blank');
  await page.goto(link);
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(page.locator('#price')).toHaveValue('130,000');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('homeready.checklist.v1')!))).toMatchObject({ contract: '2027-01-20', leaseEnd: '2027-04-10', balanceDays: 75 });
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('homeready.tools.v1')!))).toMatchObject({ 'moveup.rate': 3.9, 'moveup.term': 17 });
});

test('공유 링크로 처음 온 사람이 되돌리면 빠른 시작으로 돌아가고 예시값을 저장하지 않는다', async ({ page, context, browser }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, { [V]: saved(), 'homeready.checklist.v1': JSON.stringify({ contract: '2027-03-02' }) });
  await page.getByRole('button', { name: '조건 링크 복사' }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  const other = await browser.newContext();
  const q = await other.newPage();
  await q.goto(link);
  await q.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(q.locator('#price')).toHaveValue('60,000');
  await q.getByRole('status').getByRole('button', { name: '되돌리기' }).click();
  await expect(q.locator('#qs-cash')).toBeVisible();
  await q.reload();
  await expect(q.locator('#qs-cash')).toBeVisible();
  await other.close();
});

test('갈아타기: 먼저 팔기와 먼저 사기를 나란히 보여 주고, 고른 순서의 결과와 같은 숫자를 쓴다', async ({ page }) => {
  await open(page, { [V]: TRADE({ price: 90000 }), 'homeready.tools.v1': JSON.stringify({ 'moveup.rate': 3.9, 'moveup.term': 17 }) }, 'schedule');
  const t = page.getByRole('tabpanel').getByRole('table').filter({ hasText: '먼저 사기' });
  const cell = async (row: string, i: number) => (await t.getByRole('row', { name: new RegExp(row) }).getByRole('cell').nth(i).textContent())!.trim();
  const loan = page.getByRole('region', { name: '계산 결과' }).getByText(/^주담대 /);
  await expect(loan).toHaveText(`주담대 ${await cell('집 대출', 0)}`);
  await expect(t.getByRole('row', { name: /잔금일 현금/ })).toContainText('부족');
  await expect(t.getByRole('row', { name: /기존 집 팔 기한/ })).toContainText('2~3년');
  const buyLoan = await cell('집 대출', 1);
  // 먼저 사기로 바꾸면 결과 카드도 표의 값이 된다
  await page.getByRole('radio', { name: /먼저 사고 나중에 팔기/ }).check();
  await expect(loan).toHaveText(`주담대 ${buyLoan}`);
  expect(await cell('집 대출', 1)).toBe(buyLoan);
  // 이미 팔았으면 견줄 것이 없다
  await page.getByRole('radio', { name: /이미 팔아서/ }).check();
  await expect(t).toHaveCount(0);
});

test('비교에 저장한 갈아타기 조건: 새로고침 뒤 불러와도 기존 집 대출이 두 번 들어가지 않고 파는 순서도 돌아온다', async ({ page }) => {
  await open(page, { [V]: TRADE({ price: 145000 }), 'homeready.tools.v1': JSON.stringify({ 'schedule.saleTiming': 'buyFirst', 'moveup.rate': 3.9, 'moveup.term': 17 }) });
  const loan = page.getByRole('region', { name: '계산 결과' }).getByText(/^주담대 /);
  const before = (await loan.textContent())!;
  await page.getByRole('button', { name: '비교에 추가' }).click();
  await page.evaluate(() => {
    const k = 'homeready.tools.v1';
    localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k)!), 'schedule.saleTiming': 'sellFirst' }));
    sessionStorage.setItem('homeready.tab', 'compare');
  });
  await page.goto('about:blank');
  await page.goBack();
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(loan).toBeVisible();
  await page.getByRole('tabpanel').getByRole('button', { name: /불러오기/ }).first().click();
  await expect(loan).toHaveText(before);
  await expect(page.locator('#other')).toHaveValue('0');
});

test('갈아타기, 먼저 사기: 기존 집 대출 때문에만 모자라면 먼저 팔 때와 견주게 한다', async ({ page }) => {
  await open(page, { [V]: TRADE({ price: 130000 }), 'homeready.tools.v1': JSON.stringify({ 'schedule.saleTiming': 'buyFirst', 'moveup.rate': 3.9, 'moveup.term': 17 }) }, 'savings');
  await expect(page.getByRole('tabpanel')).toContainText('먼저 팔면 지금 살 수 있어요');
  await expect(page.getByRole('tabpanel')).toContainText('기존 집을 먼저 팔 때 기준이에요');
  await page.getByRole('button', { name: '먼저 팔기와 견주기' }).click();
  await expect(page.getByRole('heading', { name: /먼저 팔기와 먼저 사기/ })).toBeVisible();
});

test('공유 링크: 보낸 사람 매매 날짜는 통째로 바뀌고 되돌리면 내 날짜가 돌아온다', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, { [V]: saved({ cash: 13000 }, { leaseDeposit: 12000 }), 'homeready.checklist.v1': JSON.stringify({ contract: '2027-01-12', balanceDays: 60 }) });
  await page.getByRole('button', { name: '조건 링크 복사' }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  const mine = { contract: '2027-03-02', leaseEnd: '2027-08-20', balanceDays: 120 };
  await page.evaluate((d) => localStorage.setItem('homeready.checklist.v1', JSON.stringify(d)), mine);
  await page.goto('about:blank');
  await page.goto(link);
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  const dates = () => page.evaluate(() => JSON.parse(localStorage.getItem('homeready.checklist.v1')!));
  await expect.poll(dates).toMatchObject({ contract: '2027-01-12', leaseEnd: '', balanceDays: 60 });
  await page.getByRole('status').getByRole('button', { name: '되돌리기' }).click();
  await expect.poll(dates).toMatchObject(mine);
});

const FREELANCE = (i = {}) => saved({ owner: 'firstTime', region: 'metro', price: 32000, cash: 16000, annualIncome: 5200, incomeBefore: 4000, creditBalance: 2000, otherAnnualDebt: 420, ...i }, { province: 'gyeonggi', district: '', leaseDeposit: 3000 });

test('소득이 오른 사람: 잔금 무렵 규칙이 더 불리하면 결과·일정·로드맵·비교·요약이 모두 그 규칙으로 말한다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T10:00:00+09:00'));
  await open(page, { [V]: FREELANCE(), 'homeready.checklist.v1': JSON.stringify({ contract: '2027-03-16', balanceDays: 60 }) }, 'schedule');
  const top = page.getByRole('region', { name: '계산 결과' });
  await expect(page.getByText(/대출은 잔금 무렵 규칙\(2027년 상반기.*으로 심사해서 그 기준으로 계산했어요\. 오늘 규칙이면 대출이 .+ 더 나와요/)).toBeVisible();
  await expect(page.getByText(/예고됐지만/)).toHaveCount(0);
  const short = (await top.getByText(/3억 2,000만 집, 현금 .+ 부족해요/).textContent())!.match(/현금 (.+?) 부족/)![1]!;
  const p = page.getByRole('tabpanel');
  await expect(p).toContainText(`현금이 최대 ${short} 모자라요`);
  await expect(page.getByLabel('자산 준비 단계')).toContainText(`${short}원이 모자라요`);
  await page.getByRole('tab', { name: '저축 로드맵' }).click();
  await expect(p).toContainText(/목표 달성 시점\s*2027년/);
  // 잔금일을 올해 안으로 당기면 오늘 규칙으로 돌아온다
  await page.getByRole('tab', { name: '돈 내는 일정' }).click();
  await page.locator('#sch-contract').fill('2026-10-20');
  await expect(top).toContainText('살 수 있어요');
});

test('소득이 오른 사람: 현금이 이미 모자라도 부족액이 일정과 같다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T10:00:00+09:00'));
  const dates = { 'homeready.checklist.v1': JSON.stringify({ contract: '2027-03-16', balanceDays: 60 }) };
  await open(page, { [V]: FREELANCE({ cash: 9000 }), ...dates }, 'schedule');
  const short = (await page.getByRole('region', { name: '계산 결과' }).getByText(/집, 현금 .+ 부족해요/).textContent())!.match(/현금 (.+?) 부족/)![1]!;
  await expect(page.getByRole('tabpanel')).toContainText(`현금이 최대 ${short} 모자라요`);
});

test('갈아타기: 잔금 무렵 규칙으로 줄어든 대출을 먼저 팔기·먼저 사기 표와 비교 표도 쓴다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T10:00:00+09:00'));
  const sale = { salePrice: 90000, acquisitionCost: 60000, expenses: 1000, holdYears: 6, resideYears: 6, adjustedAtPurchase: false, loanBalance: 20000, include: true };
  await open(page, { [V]: saved({ owner: 'oneHomeDispose', price: 120000, cash: 18000, annualIncome: 9000, incomeBefore: 6000 }, { sale }), 'homeready.checklist.v1': JSON.stringify({ contract: '2027-03-15', balanceDays: 60 }) }, 'schedule');
  const loan = (await page.getByRole('region', { name: '계산 결과' }).getByText(/^주담대 /).textContent())!.replace('주담대 ', '');
  const t = page.getByRole('tabpanel').getByRole('table').filter({ hasText: '먼저 사기' });
  await expect(t.getByRole('row', { name: /집 대출/ }).getByRole('cell').first()).toHaveText(loan);
  // 비교 표도 같은 대출
  await page.getByRole('button', { name: '비교에 추가' }).click();
  await page.getByLabel('도구 묶음').getByRole('button', { name: '따져 보기' }).click();
  await page.getByRole('tab', { name: '조건 비교' }).click();
  await expect(page.getByRole('tabpanel').getByRole('row', { name: /최대 대출/ })).toContainText(loan);
});

test('소득이 오른 사람: 1월 24일까지 계약하면 예고된 경과조치를 같이 알린다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T10:00:00+09:00'));
  await open(page, { [V]: FREELANCE(), 'homeready.checklist.v1': JSON.stringify({ contract: '2027-01-11', balanceDays: 60 }) });
  await expect(page.getByText(/1\/24.+까지 계약금을 내면 .+예고됐지만, 아직 확정 전이에요/)).toBeVisible();
});

test('청약 가점: 전에 집이 있던 사람은 판 뒤 기간부터 묻는다', async ({ page }) => {
  await open(page, { [V]: saved({ owner: 'noHome' }) }, 'subscription');
  await expect(page.getByLabel('예전에 집을 가졌다가 판 적이 있어요')).toBeChecked();
});

test('자금조달계획서: 잔금일 뒤에 받는 보증금은 처분대금에 넣지 않는다', async ({ page }) => {
  const s = { [V]: saved({ owner: 'noHome', region: 'metro', price: 60000, cash: 24000, annualIncome: 8400 }, { leaseDeposit: 15000 }) };
  await open(page, { ...s, 'homeready.checklist.v1': JSON.stringify({ contract: '2027-01-11', leaseEnd: '2027-08-20', balanceDays: 60 }) }, 'fundplan');
  await expect(page.getByRole('tabpanel').getByRole('row', { name: /부동산 처분대금/ })).toHaveCount(0);
});

test('날짜 맞추기: 잔금일이 주말이면 다음 평일로 맞춘다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T10:00:00+09:00'));
  // 만기 2027-05-15는 토요일
  await open(page, { [V]: FREELANCE({ incomeBefore: 0 }), 'homeready.checklist.v1': JSON.stringify({ contract: '2027-01-11', leaseEnd: '2027-05-15', balanceDays: 60 }) }, 'schedule');
  await page.getByRole('button', { name: /날짜 맞추기/ }).click();
  await expect(page.locator('#sch-contract')).toHaveValue('2027-03-08');
  // 집주인에게 알릴 기한(3/15) 일주일 전에 계약하고, 잔금은 만기 뒤 첫 평일(5/17)
  await expect(page.locator('#bal')).toHaveValue('70');
  await expect(page.getByRole('tabpanel')).not.toContainText('주말이에요. 앞뒤 평일로 옮기세요');
});

test('지역 비교: 정책대출이면 빌라일 때 최대 집값을 같이 보여 주고, 은행 주담대면 같아서 보이지 않는다', async ({ page }) => {
  const s = (x = {}) => ({ [V]: saved({ owner: 'noHome', region: 'metro', price: 30000, cash: 12000, annualIncome: 6000 }, { province: 'gyeonggi', district: '', ...x }) });
  await open(page, s({ policy: { id: 'bogeumjari' } }), 'compare');
  const p = page.getByRole('tabpanel');
  await expect(p.getByText(/빌라·오피스텔이면/).first()).toBeVisible();
  await page.evaluate(([k, v]) => localStorage.setItem(k!, v!), [V, s()[V]!]);
  await page.goto('about:blank');
  await open(page, s(), 'compare');
  await expect(p.getByText('같은 조건이면 어디서 얼마까지')).toBeVisible();
  await expect(p.getByText(/빌라·오피스텔이면/)).toHaveCount(0);
});

test('대출 없이 사기: 현금이 넉넉하면 버튼 하나로 대출 없이 계산하고, 한 달 살림·결과가 모두 따라온다', async ({ page }) => {
  const sale = { salePrice: 95000, acquisitionCost: 30000, expenses: 1000, holdYears: 20, resideYears: 20, adjustedAtPurchase: false, loanBalance: 0, include: true };
  await open(page, { [V]: saved({ owner: 'oneHomeDispose', region: 'metro', price: 55000, cash: 12000, annualIncome: 3000 }, { sale }), 'homeready.budget.v1': JSON.stringify({ living: 250 }) }, 'budget');
  await page.getByRole('button', { name: '대출 없이 계산' }).click();
  const top = page.getByRole('region', { name: '계산 결과' });
  await expect(top).toContainText('대출 없이 살 때 필요한 현금');
  await expect(top).toContainText('살 수 있어요');
  // 연금으로 사는 집: 모자란 생활비를 남는 현금으로 얼마나 메우는지
  const p = page.getByRole('tabpanel');
  await expect(p.getByRole('note')).toContainText(/집을 사고 남는 현금 .+으로 \d+년/);
  await expect(p.getByRole('note')).not.toContainText('대출을 줄이거나');
  await page.getByRole('button', { name: '대출 받고 계산' }).click();
  await expect(top).toContainText('받을 수 있는 최대 주담대');
});

test('한 달 살림: 맞벌이는 30% 대신 한 사람만 벌 때를 보여 준다. 출산 예정이면 부모님 지원의 출산 공제를 켜 둔다', async ({ page }) => {
  const s = { [V]: saved({ owner: 'firstTime', region: 'metro', price: 40000, cash: 20000, annualIncome: 7800 }, { household: { newborn: true, newlywed: true, dualIncome: true, lowerIncome: 3300, children: 0, netAssets: 20000 } }), 'homeready.budget.v1': JSON.stringify({ living: 250 }) };
  await open(page, s, 'budget');
  await expect(page.getByRole('tabpanel')).toContainText('한 사람만 벌면');
  await expect(page.getByRole('tabpanel')).not.toContainText('수입이 30% 줄면');
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '부모님 지원' }).click();
  await expect(page.locator('#f-marriage')).toBeChecked();
});

test('잔금 무렵 규칙: 이 집 대출은 그대로여도 최대 집값이 줄면, 내 돈으로 보기와 최대 매매가 모드가 같은 값을 보여 준다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T10:00:00+09:00'));
  const s = (mode: string) => ({ [V]: JSON.stringify({ ...JSON.parse(saved({ owner: 'firstTime', region: 'metro', price: 20000, cash: 20000, annualIncome: 6000, incomeBefore: 4000 })), mode }), 'homeready.checklist.v1': JSON.stringify({ contract: '2027-01-11', balanceDays: 60 }) });
  await open(page, s('reverse'));
  const max = (await page.getByRole('status').filter({ hasText: '최대 매매가' }).first().innerText()).match(/최대 매매가 ([\d억,만 ]+)원/)![1]!.trim();
  const other = await page.context().newPage();
  await other.clock.setFixedTime(new Date('2026-12-26T10:00:00+09:00'));
  await open(other, s('forward'), 'compare');
  await expect(other.getByRole('tabpanel').getByText(max, { exact: true }).first()).toBeVisible();
});

test('대출 없이 분양: 중도금도 내 돈으로 내니 이자가 없고, 지역 비교는 상환 상한 탓을 하지 않는다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T10:00:00+09:00'));
  await open(page, { [V]: saved({ owner: 'noHome', region: 'regulated', price: 60000, cash: 62000, annualIncome: 6000, presale: true, noLoan: true }, { province: 'seoul', district: '노원구' }), 'homeready.checklist.v1': JSON.stringify({ presaleContract: '2027-01-11', moveIn: '2029-06-20' }) }, 'schedule');
  const top = page.getByRole('region', { name: '계산 결과' });
  await expect(top).toContainText('살 수 있어요');
  await expect(top).not.toContainText('중도금 대출 이자');
  await expect(page.locator('#ps-way')).toHaveCount(0);
  await page.getByLabel('도구 묶음').getByRole('button', { name: '따져 보기' }).click();
  await page.getByRole('tab', { name: '조건 비교' }).click();
  await expect(page.getByRole('tabpanel')).not.toContainText('월 상환 상한이 결정');
});

test('날짜 맞추기: 계약일도 평일로 잡고 잔금일은 만기 뒤 평일 그대로 둔다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T10:00:00+09:00'));
  await open(page, { [V]: FREELANCE({ incomeBefore: 0 }), 'homeready.checklist.v1': JSON.stringify({ contract: '2027-01-11', leaseEnd: '2027-06-17', balanceDays: 60 }) }, 'schedule');
  await page.getByRole('button', { name: /날짜 맞추기/ }).click();
  await expect(page.locator('#sch-contract')).toHaveValue('2027-04-09');
  await expect(page.locator('#bal')).toHaveValue('69');
  await expect(page.getByRole('tabpanel')).not.toContainText('주말이에요');
});

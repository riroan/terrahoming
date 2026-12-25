import { calcLoanLimit, calcPurchase, checkPolicyLoans, findLevers, getRuleSet, maxAffordablePrice, maxPolicyPrices, policyPlan, policySavings, priceCliffs, priceWall, affordableByRegion, savingsPlan, tenantPurchase, type HouseholdInput, type PolicyHousehold, type PurchaseInput } from '../src';

const R = getRuleSet('2026-12-26');
const on = new Date(2026, 11, 26);
const house: PolicyHousehold = { newlywed: false, newborn: false, dualIncome: false, netAssets: 20_000 };
const base: PurchaseInput = { price: 45_000, region: 'regulated', owner: 'noHome', cash: 15_000, annualIncome: 6_000, ratePct: 4, termYears: 30, rateType: 'fixed', lender: 'bank', creditBalance: 0, creditRatePct: 5, otherAnnualDebt: 0, over85: false };
const RATE = Object.fromEntries(checkPolicyLoans({ ...house, owner: 'noHome', region: 'regulated', price: 1, householdIncome: 1 }, on).map((c) => [c.product.id, c.ratePct]));
const withLoan = (id: string, p: Partial<PurchaseInput> = {}, h: Partial<PolicyHousehold> = {}): PurchaseInput => ({ ...base, ratePct: RATE[id]!, ...p, policyLoan: { id, household: { ...house, ...h } } });
/** 정책대출을 고르지 않고 자격만 볼 때 넘기는 조건 */
const check = (x: PurchaseInput): HouseholdInput => ({ ...x.policyLoan!.household, owner: x.owner, region: x.region, price: x.price, householdIncome: x.annualIncome, presale: x.presale, areaM2: x.over85 ? 85.01 : undefined });

let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)]!;
const random = () => {
  const dualIncome = rnd() < 0.5;
  const annualIncome = 2_000 + Math.floor(rnd() * 90) * 100;
  return withLoan(
    pick(['newborn', 'didimdol', 'bogeumjari']),
    { price: 10_000 + Math.floor(rnd() * 850) * 100, cash: 2_000 + Math.floor(rnd() * 400) * 100, annualIncome, region: pick(['regulated', 'metro', 'local']), owner: pick(['firstTime', 'noHome', 'oneHomeDispose']), creditBalance: pick([0, 0, 5_000]), otherAnnualDebt: pick([0, 0, 300]), over85: rnd() < 0.1 },
    { newlywed: rnd() < 0.4, newborn: rnd() < 0.4, dualIncome, lowerIncome: dualIncome ? annualIncome * 0.4 : undefined, children: pick([0, 1, 2, 3]) },
  );
};

test('정책대출로 계산한 대출·월 상환·필요 현금은 정책대출 탭이 보여 주는 값과 같다', () => {
  let eligible = 0;
  for (let k = 0; k < 400; k++) {
    const x = random();
    const c = checkPolicyLoans(check(x), on).find((y) => y.product.id === x.policyLoan!.id)!;
    x.ratePct = c.ratePct;
    const plan = policyPlan(c, x, R);
    const r = calcPurchase(x, R);
    if (c.eligible) eligible++;
    expect(r.loan).toBe(plan.loan);
    expect(r.cashNeeded).toBeCloseTo(plan.cashNeeded, 6);
    expect(r.monthlyPayment).toBeCloseTo(plan.monthly, 6);
    expect(r.policy!.reasons).toEqual(c.reasons);
  }
  expect(eligible).toBeGreaterThan(80);
});

test('최대 매매가는 100만 단위 전수 탐색과 같고, 대출이 나오면 정책대출 탭의 최대 집값과 같다', () => {
  for (let k = 0; k < 60; k++) {
    const { price: _p, ...x } = random();
    const got = maxAffordablePrice(x, R);
    let best = 0;
    for (let p = 0; p <= 110_000; p += 100) if (calcPurchase({ ...x, price: p }, R).cashGap >= 0) best = p;
    expect(got.price).toBe(best);
    const { price: _q, ...h } = check({ ...x, price: 0 });
    const tab = maxPolicyPrices(x, h, R, on).find((m) => m.check.product.id === x.policyLoan!.id && m.check.ratePct === x.ratePct);
    if (tab && got.loan > 0) expect(tab.price).toBe(got.price);
  }
});

test('자격이 안 되면 대출이 0이고 까닭을 남긴다. 모르는 상품이면 은행 주담대로 계산한다', () => {
  const r = calcPurchase(withLoan('bogeumjari', { price: 61_000 }), R);
  expect(r).toMatchObject({ loan: 0, monthlyPayment: 0 });
  expect(r.policy!.reasons).toEqual(['집값이 6억원을 넘어요']);
  expect(calcLoanLimit(withLoan('none', { ratePct: 4 }), R)).toEqual(calcLoanLimit(base, R));
});

test('저축 로드맵: 고른 정책대출로 되는 달이 정책대출을 고르지 않고 견준 달과 같다', () => {
  const plan = { monthlySaving: 150, annualReturnPct: 3, priceGrowthPct: 2, incomeGrowthPct: 3 };
  const x = withLoan('bogeumjari', { cash: 8_000 });
  const { policyLoan: _l, ...bank } = x;
  const { price: _p, householdIncome: _i, ...h } = check(x);
  const only = policySavings(bank, plan, h, R, on)!;
  expect(only.plan.check.product.id).toBe('bogeumjari');
  expect(savingsPlan(x, plan, R).months).toBe(only.months);
});

test('6억을 조금 넘으면 협상 포인트로, 6억에 걸리면 까닭으로 나온다', () => {
  const x = withLoan('bogeumjari', { price: 61_000, cash: 60_000 });
  expect(priceCliffs(x, R).find((c) => c.price === 60_000)!.loanJump).toBeGreaterThan(20_000);
  const { price: _p, ...rest } = { ...x, cash: 40_000 };
  expect(maxAffordablePrice(rest, R).price).toBe(60_000);
  expect(priceWall(rest, 60_000, R)).toMatchObject({ kind: 'policy', price: 60_000 });
  expect(priceWall(rest, 59_000, R)).toBeNull();
});

test('은행 주담대에만 맞는 방법(금리 유형·2금융권·서민 우대)은 한도 늘리기에 나오지 않는다', () => {
  const ids = findLevers(withLoan('didimdol', { rateType: 'variable', annualIncome: 2_000, creditBalance: 5_000, price: 40_000 }), R).map((l) => l.id);
  expect(ids).toContain('repayCredit');
  for (const id of ['fixedRate', 'periodicRate', 'nonBank', 'lowMid']) expect(ids).not.toContain(id);
});

test('지역 비교·세 낀 집도 고른 대출로 깨지지 않는다', () => {
  const x = withLoan('bogeumjari');
  expect(affordableByRegion(x, R).every((r) => r.price > 0)).toBe(true);
  expect(Number.isFinite(tenantPurchase(x, R, { deposit: 20_000, balance: '2027-02-01', moveOut: '2027-04-01', monthlySaving: 100 }).loan)).toBe(true);
});

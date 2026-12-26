import { isVilla, affordableByCash, maxTermOf, requiredMonthlySaving, withBankLoan, withCash, calcLoanLimit, calcPurchase, checkPolicyLoans, findLevers, getRuleSet, maxAffordablePrice, maxPolicyPrices, policyPlan, policySavings, priceCliffs, priceWall, affordableByRegion, savingsPlan, tenantPurchase, type HouseholdInput, type PolicyHousehold, type PurchaseInput } from '../src';

const R = getRuleSet('2026-12-26');
const on = new Date(2026, 11, 26);
const house: PolicyHousehold = { newlywed: false, newborn: false, dualIncome: false, netAssets: 20_000 };
const base: PurchaseInput = { price: 45_000, region: 'regulated', owner: 'noHome', cash: 15_000, annualIncome: 6_000, ratePct: 4, termYears: 30, rateType: 'fixed', lender: 'bank', creditBalance: 0, creditRatePct: 5, otherAnnualDebt: 0, over85: false };
const RATE = Object.fromEntries(checkPolicyLoans({ ...house, owner: 'noHome', region: 'regulated', price: 1, householdIncome: 1 }, on).map((c) => [c.product.id, c.ratePct]));
const withLoan = (id: string, p: Partial<PurchaseInput> = {}, h: Partial<PolicyHousehold> = {}): PurchaseInput => ({ ...base, ratePct: RATE[id]!, ...p, policyLoan: { id, household: { ...house, ...h } } });
/** 정책대출을 고르지 않고 자격만 볼 때 넘기는 조건 */
const check = (x: PurchaseInput): HouseholdInput => ({ ...x.policyLoan!.household, owner: x.owner, region: x.region, price: x.price, householdIncome: x.annualIncome, presale: x.presale, apartment: !isVilla(x), areaM2: x.over85 ? 85.01 : undefined });

let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)]!;
const random = () => {
  const dualIncome = rnd() < 0.5;
  const annualIncome = 2_000 + Math.floor(rnd() * 90) * 100;
  return withLoan(
    pick(['newborn', 'didimdol', 'bogeumjari']),
    { price: 10_000 + Math.floor(rnd() * 850) * 100, cash: 2_000 + Math.floor(rnd() * 400) * 100, annualIncome, region: pick(['regulated', 'metro', 'local']), owner: pick(['firstTime', 'noHome', 'oneHomeDispose']), creditBalance: pick([0, 0, 5_000]), otherAnnualDebt: pick([0, 0, 300]), over85: rnd() < 0.1, termYears: pick([10, 20, 30, 40]), maxMonthlyPayment: pick([0, 0, 90]), smallHome: rnd() < 0.3 },
    { newlywed: rnd() < 0.4, newborn: rnd() < 0.4, dualIncome, lowerIncome: dualIncome ? annualIncome * 0.4 : undefined, children: pick([0, 1, 2, 3]) },
  );
};

test('정책대출로 계산한 대출·월 상환·필요 현금은 정책대출 탭이 보여 주는 값과 같다', () => {
  let eligible = 0;
  for (let k = 0; k < 1500; k++) {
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
  expect(r.policy!.reasons).toEqual(['집값이 6억원을 1,000만 넘어요']);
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

test('만기는 30년까지, 월 상환 상한도 지키고, 대출 후 DTI에는 다른 대출 이자를 더한다', () => {
  const at30 = calcPurchase(withLoan('bogeumjari', { region: 'local' }), R);
  expect(calcPurchase(withLoan('bogeumjari', { region: 'local', termYears: 40 }), R)).toMatchObject({ termYears: 30, loan: at30.loan, monthlyPayment: at30.monthlyPayment });
  expect(calcPurchase(withLoan('bogeumjari', { termYears: 20 }), R).termYears).toBe(20);
  const capped = calcPurchase(withLoan('bogeumjari', { maxMonthlyPayment: 100 }), R);
  expect(capped.binding).toBe('budget');
  expect(capped.monthlyPayment).toBeLessThanOrEqual(100);
  expect(capped.monthlyPayment).toBeGreaterThan(99);
  // 신용대출 5,000만(5%)의 이자 250만과 다른 대출 300만
  const debt = calcPurchase(withLoan('bogeumjari', { creditBalance: 5_000, otherAnnualDebt: 300 }), R);
  expect(debt.existingAnnualDebt).toBe(550);
  expect(debt.dsrAfterPct).toBeCloseTo(((debt.monthlyPayment * 12 + 550) / 6_000) * 100, 6);
});

const bank = { ratePct: 4.5, rateType: 'mixed', lender: 'bank' } as const;

test('저축하는 사이 자격을 잃으면 은행 주담대로 이어서 보고 그달과 까닭을 남긴다', () => {
  const plan = { monthlySaving: 200, annualReturnPct: 3, priceGrowthPct: 2, incomeGrowthPct: 3 };
  const x = withLoan('bogeumjari', { price: 60_000, annualIncome: 7_000, owner: 'firstTime' });
  x.policyLoan!.bank = bank;
  const got = savingsPlan(x, plan, R);
  const byBank = savingsPlan(withBankLoan(x), plan, R);
  expect(withBankLoan(x)).toMatchObject({ ...bank, policyLoan: undefined });
  expect(got.policyEnds).toMatchObject({ month: 1, reasons: [expect.stringContaining('집값이 6억원을')] });
  expect(got.months).toBe(byBank.months);
  expect(got.atGoal!.loan).toBeGreaterThan(0);
  expect(requiredMonthlySaving(x, plan, 60, R)).toBe(requiredMonthlySaving(withBankLoan(x), plan, 60, R));
});

test('월 상환 상한을 정하면 정책대출 탭의 값도 그 상한을 지키고, 눌렀을 때 결과와 같다', () => {
  const x = withLoan('bogeumjari', { price: 58_000, cash: 20_000, maxMonthlyPayment: 100 });
  const c = checkPolicyLoans(check(x), on).find((y) => y.product.id === 'bogeumjari')!;
  const plan = policyPlan(c, x, R);
  expect(plan.monthly).toBeLessThanOrEqual(100);
  expect(plan.loanWithoutBudget).toBeGreaterThan(plan.loan);
  expect(calcPurchase(x, R).loan).toBe(plan.loan);
  const { price: _p, ...h } = check(x);
  expect(maxPolicyPrices(x, h, R, on).find((m) => m.check.product.id === 'bogeumjari')!.price).toBe(maxAffordablePrice(x, R).price);
});

test('현금을 바꿔 볼 때 순자산을 현금으로 어림했으면 같이 바뀌고, 직접 넣었으면 그대로다', () => {
  const x = withLoan('newborn', { cash: 40_000, annualIncome: 12_000 }, { newborn: true, netAssets: 40_000 });
  expect(withCash(x, 60_000).policyLoan!.household.netAssets).toBe(40_000);
  x.policyLoan!.assetsFromCash = true;
  expect(withCash(x, 60_000).policyLoan!.household.netAssets).toBe(60_000);
  // 6억이면 순자산 상한(5.11억)을 넘어 대출이 없다
  expect(affordableByCash(x, R, [40_000, 60_000]).map((r) => r.loan > 0)).toEqual([true, false]);
});

test('지방에서도 정책대출의 만기 늘리기는 30년까지다', () => {
  const x = withLoan('bogeumjari', { region: 'local', annualIncome: 3_000, termYears: 10, price: 30_000 });
  expect(findLevers(x, R).find((l) => l.id === 'longerTerm')!.label).toContain('30년');
  expect(maxTermOf(x, R)).toBe(30);
  expect(maxTermOf(withBankLoan(x), R)).toBe(40);
});

test('상한과 딱 같은 값은 된다: 전용 85㎡, 순자산, 맞벌이 2억', () => {
  const h: HouseholdInput = { ...house, newborn: true, owner: 'noHome', region: 'metro', price: 60_000, householdIncome: 9_000, areaM2: 85, netAssets: 51_100 };
  const nb = (p: Partial<HouseholdInput> = {}, day = on) => checkPolicyLoans({ ...h, ...p }, day).find((c) => c.product.id === 'newborn')!.reasons;
  expect(nb()).toEqual([]);
  expect(nb({ areaM2: 85.1 })).toEqual(['전용 85㎡ 이하만 가능해요']);
  expect(nb({ netAssets: 51_101 })).toEqual(['순자산이 5억 1,100만원을 1만 넘어요']);
  // 2027년에 신청하면 그해 상한
  expect(nb({ netAssets: 53_900 }, new Date(2027, 0, 2))).toEqual([]);
  expect(nb({ dualIncome: true, householdIncome: 20_000, lowerIncome: 7_000 })).toEqual([]);
  expect(nb({ dualIncome: true, householdIncome: 20_000, lowerIncome: 6_900 })).toEqual(['부부 중 한 사람 소득이 1억 3,000만원을 넘어요']);
});

test('방공제로 준 금액과, 아파트가 아니면 받는 금액을 100만 단위로 내려 알린다', () => {
  const c = checkPolicyLoans({ ...house, owner: 'noHome', region: 'regulated', price: 30_050, householdIncome: 6_000 }, on).find((x) => x.product.id === 'didimdol')!;
  // 30,050 × 70% = 21,035, 서울 최우선변제금 5,500
  expect(c).toMatchObject({ amount: 15_500, roomDeduction: 5_500, amountNotApartment: 20_000 });
  const low = checkPolicyLoans({ ...house, owner: 'noHome', region: 'regulated', price: 20_050, householdIncome: 6_000 }, on).find((x) => x.product.id === 'didimdol')!;
  expect(low).toMatchObject({ amount: 8_500, amountNotApartment: 14_000 });
});

test('저축 로드맵은 해마다 오르는 소득·저축, 매달 붙는 수익, 늘어나는 순자산으로 따로 계산한 값과 같다', () => {
  for (let k = 0; k < 40; k++) {
    const x = random();
    x.policyLoan!.bank = bank;
    x.incomeBefore = x.annualIncome * 0.8;
    x.incomeBefore2 = x.annualIncome * 0.7;
    const plan = { monthlySaving: pick([50, 200, 400]), annualReturnPct: pick([0, 4]), priceGrowthPct: pick([0, 3]), incomeGrowthPct: pick([0, 5]), maxMonths: 60 };
    const got = savingsPlan(x, plan, R);
    let cash = x.cash;
    let months: number | null = null;
    let ends: number | undefined;
    for (let m = 0; m <= 60 && months === null; m++) {
      if (m > 0) cash = cash * 1.0 ** m * Math.exp(Math.log(1 + plan.annualReturnPct / 100) / 12) + plan.monthlySaving * (1 + plan.incomeGrowthPct / 100) ** Math.floor((m - 1) / 12);
      const incomes = [x.incomeBefore2, x.incomeBefore];
      for (let y = 0; y <= Math.floor(m / 12); y++) incomes.push(x.annualIncome * (1 + plan.incomeGrowthPct / 100) ** y);
      const [before2, before, now] = incomes.slice(-3) as [number, number, number];
      const h = x.policyLoan!.household;
      const at: PurchaseInput = {
        ...x, cash, price: x.price * (1 + plan.priceGrowthPct / 100) ** (m / 12), annualIncome: now, incomeBefore: before, incomeBefore2: before2,
        policyLoan: { ...x.policyLoan!, household: { ...h, netAssets: h.netAssets + (cash - x.cash), lowerIncome: h.lowerIncome === undefined ? undefined : (h.lowerIncome * now) / x.annualIncome } },
      };
      let r = calcPurchase(at, R);
      if (!r.policy!.eligible) {
        ends ??= m;
        r = calcPurchase(withBankLoan(at), R);
      }
      if (m % 12 === 0) expect(got.points.find((p) => p.month === m)!.cashNeeded).toBeCloseTo(r.cashNeeded, 4);
      if (r.cashGap >= 0) months = m;
    }
    expect(got.months).toBe(months);
    expect(got.policyEnds?.month).toBe(ends);
  }
});

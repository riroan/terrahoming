import {
  acquisitionTax, rulesAtClosing, capitalGainsOnSale, oldHomeNet, priceCliffs, checkPolicyLoans, getRuleSetById, LOCAL_DEFERRAL_END_ID, maxPolicyPrices, maxPresalePrice, policyPlan, rentVsBuy, withBankLoan, affordableByRegion, calcPurchase, getRuleSet, grossFromNet, householdTakeHome, maxAffordablePrice, presaleSchedule, readiness, regionTerm, savingsPlan, waitAndBuy, type PresaleTerms,
  type PurchaseInput,
} from '../src';
import { PAYROLL_2026 } from '../src/rules/payroll';

const rules = getRuleSet(new Date('2026-12-26'));
const base: PurchaseInput = {
  region: 'regulated', owner: 'firstTime', price: 75_000, cash: 23_000, annualIncome: 7_800, ratePct: 5, termYears: 30, rateType: 'mixed', lender: 'bank',
  creditBalance: 0, creditRatePct: 5, otherAnnualDebt: 0, over85: false,
};
const terms: PresaleTerms = { days: 900, depositPct: 10, middlePct: 60, way: 'deferred', loanPct: 40 };

describe('분양 중도금 대출 이자', () => {
  const x = { ...base, presale: true, presaleTerms: terms };
  test('필요 현금에 들어가고, 모자란 돈이 날짜별 일정과 같다', () => {
    const plain = calcPurchase({ ...x, presaleTerms: undefined }, rules);
    const r = calcPurchase(x, rules);
    expect(r.middleInterest).toBeGreaterThan(1_000);
    expect(r.cashNeeded).toBeCloseTo(plain.cashNeeded + r.middleInterest, 6);
    expect(Math.round(-r.cashGap)).toBe(presaleSchedule(r, x.cash, { ...terms, ratePct: 5 }).maxShort);
  });
  test('무이자·내 돈이거나 분양이 아니면 0', () => {
    expect(calcPurchase({ ...x, presaleTerms: { ...terms, way: 'free' } }, rules).middleInterest).toBe(0);
    expect(calcPurchase({ ...x, presaleTerms: { ...terms, way: 'cash' } }, rules).middleInterest).toBe(0);
    expect(calcPurchase({ ...x, presale: undefined }, rules).middleInterest).toBe(0);
  });
  test('최대 분양가는 일정에서도 모자라지 않는다', () => {
    const { price: _p, ...rest } = x;
    const r = maxAffordablePrice(rest, rules);
    expect(presaleSchedule(r, x.cash, { ...terms, ratePct: 5 }).maxShort).toBe(0);
    expect(r.price).toBeLessThan(maxAffordablePrice({ ...rest, presaleTerms: undefined }, rules).price);
  });
  test('분양가는 모으는 동안 오르지 않는다', () => {
    const plan = { monthlySaving: 300, annualReturnPct: 3, priceGrowthPct: 2, incomeGrowthPct: 3 };
    expect(savingsPlan(x, plan, rules).atGoal!.price).toBe(75_000);
    expect(savingsPlan(x, plan, rules).months!).toBeLessThan(savingsPlan({ ...x, presale: undefined }, plan, rules).months!);
  });
});

test('사는 집에 묶인 보증금에는 수익이 붙지 않는다', () => {
  const plan = { monthlySaving: 200, annualReturnPct: 3, priceGrowthPct: 0, incomeGrowthPct: 0 };
  const at12 = (idleCash?: number) => savingsPlan(base, { ...plan, idleCash }, rules).points.find((p) => p.month === 12)!.cash;
  expect(at12() - at12(5_000)).toBeCloseTo(5_000 * 0.03, 0);
});

test('만기를 최장으로 두면 지역을 옮겨도 그 지역의 최장으로 비교한다', () => {
  const { price: _p, region: _r, ...rest } = base;
  const of = (i: PurchaseInput) => affordableByRegion({ ...rest, termYears: regionTerm(i, rules) }, rules).map((x) => x.termYears);
  expect(of(base)).toEqual([30, 30, 40]);
  expect(of({ ...base, region: 'local', termYears: 40 })).toEqual([30, 30, 40]);
  expect(of({ ...base, termYears: 20 })).toEqual([20, 20, 20]);
});

test('실수령으로 세전 연봉을 어림할 때도 맞벌이는 두 사람 몫으로', () => {
  for (const c of [{ dualIncome: false }, { dualIncome: true }, { dualIncome: true, lowerIncome: 3_000 }])
    expect(Math.abs(grossFromNet(householdTakeHome(9_000, c).net, PAYROLL_2026, c) - 9_000)).toBeLessThanOrEqual(100);
});

test('취득세 감면이 생애최초인지 출산 가구인지 알려 준다', () => {
  const o = { region: 'regulated', over85: false } as const;
  expect(acquisitionTax(60_000, { ...o, owner: 'firstTime' }, rules).reliefKind).toBe('firstTime');
  expect(acquisitionTax(60_000, { ...o, owner: 'firstTime', birthRelief: true }, rules).reliefKind).toBe('birth');
  expect(acquisitionTax(60_000, { ...o, owner: 'noHome' }, rules).reliefKind).toBeNull();
});

test('고금리 빚을 다 갚으면 비상금이 없어지는 사람에게는 남기고 갚으라고 한다', () => {
  const x = { ...base, price: 40_000, creditBalance: 3_000, creditRatePct: 7 };
  const need = calcPurchase(x, rules).cashNeeded;
  const next = (cash: number) => readiness({ ...x, cash }, calcPurchase({ ...x, cash }, rules)).next;
  expect(next(need + 3_100)).toContain('비상금으로 남기세요');
  expect(next(need + 9_000)).not.toContain('비상금으로 남기세요');
});

describe('기다리면 얼마짜리까지', () => {
  const { price: _p, ...rest } = base;
  const plan = { monthlySaving: 200, annualReturnPct: 3, priceGrowthPct: 2, incomeGrowthPct: 3 };
  test('0년은 지금 최대 매매가, 그 뒤는 savingsPlan과 같은 현금', () => {
    const w = waitAndBuy(rest, plan, [0, 2, 5], rules);
    expect(w.map((x) => x.year)).toEqual([0, 2, 5]);
    expect(w[0]!.price).toBe(maxAffordablePrice(rest, rules).price);
    expect(w[0]!.todayPrice).toBe(w[0]!.price);
    expect(w[1]!.todayPrice).toBeCloseTo(w[1]!.price / 1.02 ** 2, 4);
    // 2년 뒤 최대 매매가를 목표로 잡으면(그때 값) 그때쯤 살 수 있다
    const months = savingsPlan({ ...base, price: w[1]!.todayPrice }, plan, rules).months!;
    expect(months).toBeLessThanOrEqual(24);
    expect(months).toBeGreaterThanOrEqual(21);
  });
  test('저축도 소득 증가도 없이 집값만 오르면 지금 값으로는 줄어든다', () => {
    const w = waitAndBuy(rest, { monthlySaving: 0, annualReturnPct: 0, priceGrowthPct: 4, incomeGrowthPct: 0 }, [0, 3], rules);
    expect(w[1]!.price).toBe(w[0]!.price);
    expect(w[1]!.todayPrice).toBeLessThan(w[0]!.todayPrice);
  });
  test('소득이 올라 정책대출을 못 받게 되면 은행 주담대로 이어서 계산한다', () => {
    const p = { ...rest, annualIncome: 6_900, policyLoan: { id: 'bogeumjari' as const, bank: { ratePct: 5, rateType: 'mixed' as const, lender: 'bank' as const }, assetsFromCash: true, household: { newlywed: false, newborn: false, dualIncome: false, seoul: true, netAssets: 23_000 } } };
    const w = waitAndBuy(p, plan, [0, 3], rules);
    expect(w[0]!.loan).toBeGreaterThan(0);
    expect(w[1]!.loan).toBeGreaterThan(0);
  });
  test('정책대출의 집값 상한에 막히면 은행 주담대로 더 비싼 집을 본다 (목표 시점 계산과 같은 답)', () => {
    const x: PurchaseInput = { ...base, region: 'metro', owner: 'noHome', price: 64_000, cash: 30_000, annualIncome: 6_500, policyLoan: { id: 'bogeumjari', bank: { ratePct: 5, rateType: 'mixed', lender: 'bank' }, assetsFromCash: true, household: { newlywed: false, newborn: false, dualIncome: false, seoul: false, netAssets: 30_000 } } };
    const { price: _q, ...y } = x;
    const w = waitAndBuy(y, plan, [0, 1, 2, 3], rules);
    const bank = waitAndBuy(withBankLoan(y), plan, [0, 1, 2, 3], rules);
    w.forEach((k, i) => expect(k.price).toBeGreaterThanOrEqual(bank[i]!.price));
    expect(w.some((k) => k.byBank)).toBe(true);
    const months = savingsPlan(x, plan, rules).months!;
    const after = w.find((k) => k.year * 12 >= months);
    if (after) expect(after.todayPrice).toBeGreaterThanOrEqual(x.price - 100);
  });
});

test('보금자리론: 생애최초가 아니면 빌라는 LTV 65%, 규제지역은 55%', () => {
  const h = { region: 'metro', price: 30_000, householdIncome: 6_000, newlywed: false, newborn: false, dualIncome: false, netAssets: 10_000 } as const;
  const ltv = (owner: 'noHome' | 'firstTime', apartment: boolean) => checkPolicyLoans({ ...h, owner, apartment }).find((c) => c.product.id === 'bogeumjari')!.ltvPct;
  expect([ltv('noHome', true), ltv('noHome', false), ltv('firstTime', false)]).toEqual([70, 65, 70]);
  const strict = (apartment: boolean) => checkPolicyLoans({ ...h, region: 'regulated', owner: 'noHome', householdIncome: 7_001, apartment }).find((c) => c.product.id === 'bogeumjari')!.ltvPct;
  expect([strict(true), strict(false)]).toEqual([60, 55]);
});

describe('분양 이자를 다른 계산도 같이 본다', () => {
  const x: PurchaseInput = { ...base, region: 'metro', price: 50_000, cash: 20_000, annualIncome: 5_000, presale: true, presaleTerms: { ...terms, days: 913, loanPct: 60 } };
  const h = { region: 'metro', owner: 'firstTime', householdIncome: 5_000, newlywed: false, newborn: false, dualIncome: false, netAssets: 20_000, presale: true } as const;
  const chosen = (price: number) =>
    calcPurchase({ ...x, price, rateType: 'fixed', policyLoan: { id: 'bogeumjari', bank: { ratePct: 5, rateType: 'mixed', lender: 'bank' }, assetsFromCash: false, household: { newlywed: false, newborn: false, dualIncome: false, seoul: false, netAssets: 20_000 } } }, rules);
  test('정책대출 탭의 필요 현금·최대 집값은 그 대출을 고른 뒤와 같다', () => {
    const c = checkPolicyLoans({ ...h, price: 50_000 }).find((k) => k.product.id === 'bogeumjari')!;
    expect(policyPlan(c, x, rules).cashNeeded).toBeCloseTo(chosen(50_000).cashNeeded, 6);
    const { price: _p, ...rest } = x;
    const top = maxPolicyPrices(rest, h, rules).find((k) => k.check.product.id === 'bogeumjari')!;
    expect(chosen(top.price).cashGap).toBeGreaterThanOrEqual(0);
    expect(top.price).toBeLessThan(60_000);
  });
  test('전월세 vs 매수에도 이자가 들어간다', () => {
    const o = { years: 5, priceGrowthPct: 2, opportunityPct: 0, deposit: 27_000, jeonseLoanRatePct: 4.4, cash: 20_000, annualHoldingTax: 0, extraMonthlyCost: 0, ratePct: 5, monthlyRent: 0, depositInsurancePct: 0 };
    const paid = calcPurchase(x, rules);
    const free = calcPurchase({ ...x, presaleTerms: { ...x.presaleTerms!, way: 'free' } }, rules);
    expect(rentVsBuy(paid, o).buy.oneTime - rentVsBuy(free, o).buy.oneTime).toBeCloseTo(paid.middleInterest, 6);
  });
  test('매달 모아서 되는 분양가는 날짜마다 모자라지 않는 값이다', () => {
    const y: PurchaseInput = { ...base, price: 80_000, cash: 29_000, annualIncome: 9_000, presale: true, presaleTerms: terms };
    const at = (price: number) => presaleSchedule(calcPurchase({ ...y, price }, rules), y.cash, { ...terms, ratePct: 5 }, 20_000);
    const p = maxPresalePrice(at, 200, y.price);
    expect(p).toBeGreaterThan(0);
    expect(p).toBeLessThan(y.price);
    expect(at(p).monthlyToSave).toBeLessThanOrEqual(200);
    expect(at(p).shortAtContract).toBe(0);
    expect(at(p + 100).monthlyToSave > 200 || at(p + 100).shortAtContract > 0).toBe(true);
  });
});

test('늦게 들어올 보증금은 잔금일의 비상금으로 치지 않는다', () => {
  const x: PurchaseInput = { ...base, region: 'local', price: 42_000, cash: 21_000, annualIncome: 9_500, termYears: 40 };
  const r = calcPurchase(x, rules);
  const late = Math.floor(r.cashGap) - 19;
  expect(readiness(x, r).checks.find((c) => c.id === 'buffer')!.ok).toBe(true);
  const rd = readiness(x, r, { lateCash: late });
  expect(rd.checks.find((c) => c.id === 'buffer')).toMatchObject({ ok: false, detail: expect.stringContaining('나중에 들어와요') });
  expect(rd.stage).toBe(4);
});

test('기다리는 사이 지방 유예가 끝나면 그 규칙으로 본다', () => {
  const { price: _p, ...rest } = { ...base, region: 'local' as const, cash: 21_000, annualIncome: 9_500, termYears: 40 };
  const plan = { monthlySaving: 200, annualReturnPct: 3, priceGrowthPct: 2, incomeGrowthPct: 3 };
  const later = getRuleSetById(LOCAL_DEFERRAL_END_ID);
  const same = waitAndBuy(rest, plan, [0, 2], rules);
  const w = waitAndBuy(rest, { ...plan, rulesAt: (m) => (m >= 7 ? later : rules) }, [0, 2], rules);
  expect(w[0]!.price).toBe(same[0]!.price);
  expect(w[1]!.price).toBeLessThan(same[1]!.price);
  expect(w[1]!.price).toBe(waitAndBuy(rest, plan, [2], later)[0]!.price);
});

describe('아직 안 판 기존 집', () => {
  const sale = { salePrice: 85_000, acquisitionCost: 42_600, holdYears: 11, resideYears: 11, adjustedAtPurchase: false, loanBalance: 11_000 };
  const home = { sale, ratePct: 3.9, termYears: 17, livingThere: true };
  const x: PurchaseInput = { ...base, owner: 'oneHomeDispose', price: 130_000, cash: 18_000 + capitalGainsOnSale(sale).netProceeds, annualIncome: 11_000 };
  test('지금 값은 매도 계산과 같고, 집값을 따라 오르며 대출은 준다', () => {
    expect(oldHomeNet(home, 5, 0)).toBeCloseTo(capitalGainsOnSale(sale).netProceeds, 6);
    // 5년 뒤: 10억 8,484만에 팔고 남은 대출 8,520만쯤
    const y5 = oldHomeNet(home, 5, 60);
    expect(y5).toBeGreaterThan(99_000);
    expect(y5).toBeLessThan(100_000);
    expect(oldHomeNet({ ...home, gainUnknown: true }, 5, 17 * 12)).toBeGreaterThan(180_000);
  });
  test('살고 있지 않으면 기다려도 거주 기간은 늘지 않는다', () => {
    const away = { sale: { salePrice: 100_000, acquisitionCost: 50_000, holdYears: 5, resideYears: 0, adjustedAtPurchase: true, loanBalance: 0 }, ratePct: 0, termYears: 20, livingThere: false };
    expect(oldHomeNet(away, 0, 24)).toBeCloseTo(capitalGainsOnSale({ ...away.sale, holdYears: 7 }).netProceeds, 6);
    expect(oldHomeNet({ ...away, livingThere: true }, 0, 24)).toBeGreaterThan(oldHomeNet(away, 0, 24) + 10_000);
  });
  test('집값만 오르고 저축이 없어도 판 돈이 같이 오른다', () => {
    const plan = { monthlySaving: 0, annualReturnPct: 0, priceGrowthPct: 5, incomeGrowthPct: 0 };
    const { price: _p, ...rest } = x;
    const without = waitAndBuy(rest, plan, [0, 5], rules);
    const w = waitAndBuy(rest, { ...plan, oldHome: home }, [0, 5], rules);
    expect(w[0]!.price).toBe(without[0]!.price);
    expect(w[1]!.cash - without[1]!.cash).toBeCloseTo(oldHomeNet(home, 5, 60) - oldHomeNet(home, 5, 0), 4);
    expect(w[1]!.price).toBeGreaterThan(without[1]!.price);
  });
});

test('값을 낮출 때 부대비용은 경계 차이가 아니라 모두 준 만큼', () => {
  const x: PurchaseInput = { ...base, owner: 'oneHomeDispose', price: 130_000, cash: 90_000, annualIncome: 11_000 };
  for (const c of priceCliffs(x, rules)) {
    expect(c.costSaved).toBeCloseTo(calcPurchase(x, rules).costs.total - calcPurchase({ ...x, price: c.price }, rules).costs.total, 6);
    expect(c.costSaved).toBeGreaterThanOrEqual(c.costJump);
  }
});

test('보금자리론: 미성년 자녀 셋부터 우대금리를 뺀 가정 금리로 본다', () => {
  const h = { owner: 'noHome' as const, region: 'local' as const, price: 60_000, householdIncome: 8_400, newlywed: false, newborn: false, dualIncome: true, netAssets: 20_000 };
  const rate = (children?: number) => checkPolicyLoans({ ...h, children }).find((c) => c.product.id === 'bogeumjari')!.ratePct;
  expect(rate(2)).toBe(rate());
  expect(rate(3)).toBeCloseTo(rate() - 0.7, 9);
});

test('잔금 무렵 규칙은 더 불리할 때만 쓴다', () => {
  const next = getRuleSet(new Date('2027-03-01'));
  const loan = (x: PurchaseInput) => (r: typeof rules) => calcPurchase(x, r).loan;
  const up: PurchaseInput = { ...base, region: 'metro', price: 60_000, annualIncome: 6_000, incomeBefore: 4_000 };
  const a = rulesAtClosing(rules, next, up);
  expect(a.rules).toBe(next);
  expect(a.cut).toBe(loan(up)(rules) - loan(up)(next));
  expect(rulesAtClosing(rules, next, { ...up, incomeBefore: 0 })).toEqual({ rules, cut: 0 });
  expect(rulesAtClosing(rules, null, up).rules).toBe(rules);
  // 싼 집이라 대출은 LTV에 걸려 그대로여도, 최대 집값이 줄면 잔금일 규칙으로 본다
  const cheap = { ...up, price: 20_000, cash: 20_000 };
  expect(loan(cheap)(rules)).toBe(loan(cheap)(next));
  expect(rulesAtClosing(rules, next, cheap)).toEqual({ rules: next, cut: 0 });
  expect(rulesAtClosing(rules, next, cheap, 'price').cut).toBeGreaterThan(100);
  // 대출 없이 살 때도 은행 대출을 견주는 화면이 있어 같은 규칙으로, 분양은 오늘 규칙 그대로
  expect(rulesAtClosing(rules, next, { ...up, noLoan: true }).rules).toBe(next);
  expect(rulesAtClosing(rules, next, { ...up, presale: true }).rules).toBe(rules);
});

test('대출 없이 사기: 은행·정책대출 모두 대출이 0이고 필요한 현금은 집값 전부와 부대비용', () => {
  const x: PurchaseInput = { ...base, region: 'metro', price: 40_000, annualIncome: 6_000, noLoan: true };
  const r = calcPurchase(x, rules);
  expect([r.loan, r.monthlyPayment]).toEqual([0, 0]);
  expect(r.cashNeeded).toBe(40_000 + r.costs.total);
  // 분양이면 중도금 대출도 받지 않으니 이자가 없다
  expect(calcPurchase({ ...x, presale: true, presaleTerms: { days: 900, depositPct: 10, middlePct: 60, way: 'deferred', loanPct: 60 } }, rules).middleInterest).toBe(0);
});

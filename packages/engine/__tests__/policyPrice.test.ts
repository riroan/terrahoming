import { checkPolicyLoans, getRuleSet, maxAffordablePrice, maxPolicyPrices, policyPlan, policySavings, savingsPlan, type HouseholdInput, type PurchaseInput } from '../src';

const R = getRuleSet('2026-12-26');
const on = new Date(2026, 11, 26);
const input: Omit<PurchaseInput, 'price'> = { region: 'regulated', owner: 'noHome', cash: 20_000, annualIncome: 6_000, ratePct: 4.5, termYears: 30, rateType: 'fixed', lender: 'bank', creditBalance: 0, creditRatePct: 5, otherAnnualDebt: 0, over85: false };
const h: Omit<HouseholdInput, 'price'> = { owner: 'noHome', region: 'regulated', householdIncome: 6_000, newlywed: false, newborn: false, dualIncome: false, netAssets: 20_000 };

test('정책대출로 살 수 있는 가장 비싼 집: 그 값은 살 수 있고, 그 위로 상품 상한까지는 어느 값도 못 산다', () => {
  for (const cash of [3_000, 9_000, 14_000, 20_000, 60_000])
    for (const own of ['noHome', 'firstTime'] as const)
      for (const region of ['regulated', 'metro', 'local'] as const) {
        const i = { ...input, cash, owner: own, region };
        const hh = { ...h, owner: own, region, householdIncome: 4_000, children: 2 };
        const found = maxPolicyPrices({ ...i, annualIncome: 4_000 }, hh, R, on);
        for (const f of found) {
          const plan = (price: number) => policyPlan(checkPolicyLoans({ ...hh, price }, on).find((c) => c.product.id === f.check.product.id)!, { ...i, annualIncome: 4_000, price }, R);
          let best = 0;
          for (let p = 100; p <= f.check.priceLimit; p += 100) if (plan(p).loan > 0 && plan(p).cashNeeded <= cash) best = p;
          expect(plan(best)).toEqual(f);
        }
      }
});
test('규제지역 무주택(LTV 40%)은 보금자리론을 쓰면 더 비싼 집을 살 수 있다', () => {
  const [best] = maxPolicyPrices(input, h, R, on);
  expect(best!.check.product.id).toBe('bogeumjari');
  expect(best!.price).toBeGreaterThan(maxAffordablePrice(input, R).price + 10_000);
});
test('소득이나 갈아타기처럼 집값과 상관없는 조건에 걸리면 빠지고, 갚을 소득이 없으면 빠진다', () => {
  expect(maxPolicyPrices({ ...input, annualIncome: 12_000 }, { ...h, householdIncome: 12_000 }, R, on)).toEqual([]);
  expect(maxPolicyPrices({ ...input, owner: 'oneHomeDispose' }, { ...h, owner: 'oneHomeDispose' }, R, on).map((p) => p.check.product.id)).toEqual(['bogeumjari']);
  expect(maxPolicyPrices({ ...input, annualIncome: 0 }, { ...h, householdIncome: 0 }, R, on)).toEqual([]);
});

describe('정책대출로 저축 로드맵', () => {
  const plan = { monthlySaving: 150, annualReturnPct: 3, priceGrowthPct: 2, incomeGrowthPct: 3 };
  const x: PurchaseInput = { ...input, cash: 10_000, price: 45_000 };
  test('은행 주담대보다 빨리 되고, 되는 달의 필요 현금은 그달 현금 안이다. 저축이 많으면 더 빠르다', () => {
    const got = policySavings(x, plan, h, R, on)!;
    expect(got.months).toBeGreaterThan(0);
    expect(got.months).toBeLessThan(savingsPlan(x, plan, R).months!);
    expect(policySavings(x, { ...plan, maxMonths: got.months - 1 }, h, R, on)).toBeNull();
    expect(policySavings(x, { ...plan, monthlySaving: 300 }, h, R, on)!.months).toBeLessThan(got.months);
  });
  test('모으는 사이 집값이 상한을 넘거나 소득이 기준을 넘으면 안 된다', () => {
    const far = { ...x, price: 59_000, cash: 5_000 };
    expect(policySavings(far, { ...plan, priceGrowthPct: 5 }, h, R, on)).toBeNull();
    expect(policySavings({ ...x, annualIncome: 6_900 }, { ...plan, monthlySaving: 20, incomeGrowthPct: 10 }, h, R, on)).toBeNull();
  });
});

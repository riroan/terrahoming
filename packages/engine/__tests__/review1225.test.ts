import { TAX_2026, TAX_2027_PROVISIONAL, TAX_2028_PROVISIONAL, TAX_2029_PROVISIONAL, buyVsInvest, calcPurchase, capitalGainsOnSale, getRuleSetById, holdingRulesOn, holdingTax, purchaseSchedule, rateShock, rentVsBuy, subscriptionScore } from '../src';

const rules = getRuleSetById('2026H2');
const base = { region: 'metro', owner: 'firstTime', price: 60_000, cash: 25_000, annualIncome: 12_000, ratePct: 4, termYears: 30, rateType: 'fixed', lender: 'bank', creditBalance: 0, creditRatePct: 5, otherAnnualDebt: 0, over85: false } as const;

test('보유세는 6월 1일 소유자에게: 12월에 사면 첫 고지서는 다음 해 규칙', () => {
  expect(holdingRulesOn(new Date(2026, 5, 1))).toBe(TAX_2026);
  expect(holdingRulesOn(new Date(2026, 5, 2))).toBe(TAX_2027_PROVISIONAL);
  expect([0, 1, 2, 9].map((k) => holdingRulesOn(new Date(2026, 11, 24), k))).toEqual([TAX_2027_PROVISIONAL, TAX_2028_PROVISIONAL, TAX_2029_PROVISIONAL, TAX_2029_PROVISIONAL]);
  // 20억(공시 13.8억): 2026년 규칙이면 종부세가 있지만 2027년부터는 14억 이하라 없다
  expect(holdingTax(200_000, 69, TAX_2026, { resident: true }).comprehensive.tax).toBeGreaterThan(0);
  expect(holdingTax(200_000, 69, holdingRulesOn(new Date(2026, 11, 24)), { resident: true }).comprehensive.tax).toBe(0);
});

test('전월세 vs 매수: 보유세를 해마다 그때 집값으로 구할 수 있다', () => {
  const r = calcPurchase(base, rules);
  const i = { years: 3, priceGrowthPct: 10, opportunityPct: 3, deposit: 30_000, jeonseLoanRatePct: 4, cash: 25_000, extraMonthlyCost: 0, ratePct: 4 };
  const seen: Array<[number, number]> = [];
  const x = rentVsBuy(r, { ...i, annualHoldingTax: (k, p) => { if (seen.length < 3) seen.push([k, Math.round(p)]); return p / 1_000; } });
  expect(seen).toEqual([[0, 60_000], [1, 66_000], [2, 72_600]]);
  expect(x.buy.holdingTax).toBeCloseTo(60 + 66 + 72.6, 6);
  // 손익분기 상승률에서는 두 쪽 비용이 같다
  const even = rentVsBuy(r, { ...i, priceGrowthPct: x.breakEvenGrowthPct, annualHoldingTax: (_, p) => p / 1_000 });
  expect(even.buyAdvantage).toBeCloseTo(0, 3);
});

test('대금 일정: 대출이 잔금보다 커도 마지막 누적 현금은 필요한 총 현금과 같다', () => {
  const r = calcPurchase(base, rules);
  for (const middlePct of [0, 20, 30, 60, 90]) {
    const s = purchaseSchedule(r, 25_000, { depositPct: 10, middlePct, middleDays: 30, balanceDays: 60 });
    expect(s.steps.at(-1)!.cashUsedToDate).toBeCloseTo(r.cashNeeded, 6);
  }
  expect(r.loan).toBeGreaterThan(36_000); // 중도금 30%면 잔금(3.6억)보다 대출이 크다
  // 계약금과 중도금을 합쳐 매매가를 넘지 않는다
  const over = purchaseSchedule(r, 25_000, { depositPct: 30, middlePct: 90, middleDays: 30, balanceDays: 60 });
  expect(over.steps.slice(0, 3).reduce((t, x) => t + x.amount, 0)).toBeCloseTo(60_000, 6);
});

test('금리가 30%까지 올라도 월소득의 40%를 안 넘으면 최대 금리가 없다', () => {
  expect(rateShock(10_000, 4, 30, 'variable', 10_000).maxRatePct).toBeNull();
  expect(rateShock(30_000, 4, 30, 'variable', 9_000).maxRatePct).toBeGreaterThan(4);
});

test('청약 가점: 만 30세 전이라도 혼인했으면 1년 미만은 2점', () => {
  const at = (marriedYears: number) => subscriptionScore({ age: 28, married: true, marriedYears, dependents: 1, accountYears: 5 }).homeless;
  expect([at(0), at(1), at(2)]).toEqual([2, 4, 6]);
  expect(subscriptionScore({ age: 28, married: false, dependents: 0, accountYears: 5 }).homeless).toBe(0);
});

test('기존 집을 팔아도 모자란 돈이 현금보다 크면 부족한 현금에 다 잡힌다', () => {
  const at = (cash: number) => calcPurchase({ ...base, price: 40_000, annualIncome: 8_000, owner: 'oneHomeDispose', cash }, rules).cashGap;
  expect(at(-2_220)).toBeCloseTo(at(0) - 2_220, 6);
});

test('거주 기간은 보유 기간까지만 쳐서 양도세를 계산한다', () => {
  const s = { salePrice: 200_000, acquisitionCost: 80_000, holdYears: 10, adjustedAtPurchase: false, loanBalance: 0 };
  expect(capitalGainsOnSale({ ...s, resideYears: 15 })).toEqual(capitalGainsOnSale({ ...s, resideYears: 10 }));
});

test('매수 vs 주식: 인테리어비는 취득가에 넣지 않는다 (도배·장판은 필요경비가 아니다)', () => {
  const at = (interior?: 'full') =>
    buyVsInvest(calcPurchase({ ...base, price: 200_000, cash: 250_000, interior }, rules), {
      years: 10, priceGrowthPct: 8, stockReturnPct: 5, account: 'domestic', cash: 250_000, ratePct: 4,
      deposit: 50_000, monthlyRent: 0, jeonseLoanRatePct: 4, rentGrowthPct: 2, extraMonthlyCost: 0, adjustedAtPurchase: false,
    }).buy;
  expect(at('full').oneTime).toBeGreaterThan(at().oneTime);
  expect(at().saleCost).toBeGreaterThan(1_000);
  expect(at('full').saleCost).toBeCloseTo(at().saleCost, 6);
});

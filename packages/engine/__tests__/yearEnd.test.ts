import { annualIncomeTax, buyVsInvest, calcPurchase, getRuleSetById, holdingTax, mortgageDeductionCap, mortgageRefund, PAYROLL_2027, rentVsBuy, takeHomePay, tenantRefund, YEAR_END_RULES, type BuyVsInvestInput, type PurchaseInput, type YearEndProfile } from '../src';

const p: YearEndProfile = { annualIncome: 7_000, assessed: 50_000, over85: false, termYears: 30, rateType: 'periodic', payroll: PAYROLL_2027 };

describe('주담대 이자 소득공제', () => {
  test('한도: 고정·주기형 2,000만, 혼합·변동형 1,800만, 10~14년 600만, 공시 6억 초과는 없음', () => {
    expect(mortgageDeductionCap(p)).toBe(2_000);
    expect(mortgageDeductionCap({ ...p, rateType: 'fixed' })).toBe(2_000);
    expect(mortgageDeductionCap({ ...p, rateType: 'mixed' })).toBe(1_800);
    expect(mortgageDeductionCap({ ...p, rateType: 'variable' })).toBe(1_800);
    expect(mortgageDeductionCap({ ...p, termYears: 14 })).toBe(600);
    expect(mortgageDeductionCap({ ...p, termYears: 9 })).toBe(0);
    expect(mortgageDeductionCap({ ...p, assessed: 60_000 })).toBe(2_000);
    expect(mortgageDeductionCap({ ...p, assessed: 60_001 })).toBe(0);
  });
  test('돌려받는 세금은 공제액 × 한계세율(지방세 포함) 안팎이고, 낸 세금을 넘지 않는다', () => {
    // 연봉 7,000만은 과세표준이 15% 구간: 이자 1,000만이면 1,000 × 15% × 1.1 = 165만
    expect(mortgageRefund(p, 1_000)).toBeCloseTo(165, 0);
    expect(mortgageRefund(p, 5_000)).toBeCloseTo(mortgageRefund(p, 2_000), 6);
    expect(mortgageRefund({ ...p, annualIncome: 2_500 }, 2_000)).toBeLessThanOrEqual(annualIncomeTax(2_500, PAYROLL_2027));
    expect(mortgageRefund({ ...p, annualIncome: 0 }, 2_000)).toBe(0);
  });
  test('맞벌이는 소득을 반으로 나눠 낮은 세율로 본다', () => {
    const both = { ...p, annualIncome: 16_000 };
    expect(mortgageRefund({ ...both, dualIncome: true }, 1_000)).toBeLessThan(mortgageRefund(both, 1_000));
  });
});

describe('전월세 연말정산', () => {
  const t = (x: Partial<YearEndProfile>, yearRent: number, yearLoanPayment = 0) => tenantRefund({ ...p, ...x }, { yearRent, yearLoanPayment });
  test('월세 세액공제: 총급여 5,500만 이하 17%, 8,000만 이하 15%, 넘으면 없음 (연 1,400만까지)', () => {
    // 표준세액공제 13만보다 이미 유리한 소득이면 세액공제 × 1.1(지방세)만큼 준다
    expect(t({}, 1_200)).toBeCloseTo(1_200 * 0.15 * 1.1, 6);
    expect(t({ annualIncome: 5_500 }, 1_000)).toBeCloseTo(1_000 * 0.17 * 1.1, 6);
    expect(t({}, 3_000)).toBeCloseTo(YEAR_END_RULES.rent.cap * 0.15 * 1.1, 6);
    expect(t({ annualIncome: 8_001 }, 1_200)).toBe(0);
  });
  test('85㎡를 넘으면 공시 4억 이하만 월세 공제, 전세대출 공제는 없음', () => {
    expect(t({ over85: true, assessed: 50_000 }, 1_200)).toBe(0);
    expect(t({ over85: true, assessed: 40_000 }, 1_200)).toBeGreaterThan(0);
    expect(t({ over85: true }, 0, 800)).toBe(0);
  });
  test('전세대출 이자의 40%, 400만까지 소득공제', () => {
    expect(t({}, 0, 500)).toBeCloseTo(200 * 0.15 * 1.1, 0);
    expect(t({}, 0, 5_000)).toBeCloseTo(t({}, 0, 1_000), 6);
  });
});

describe('두 비교에 반영', () => {
  const input: PurchaseInput = { region: 'metro', owner: 'firstTime', price: 60_000, cash: 30_000, annualIncome: 7_000, ratePct: 4, termYears: 30, rateType: 'periodic', lender: 'bank', creditBalance: 0, creditRatePct: 5, otherAnnualDebt: 0, over85: false };
  const r = calcPurchase(input, getRuleSetById('2026H2')!);
  const yearEnd = { ...p, assessed: 60_000 * 0.69, termYears: r.termYears };
  test('전월세 vs 매수: 환급만큼 순비용이 준다', () => {
    const i = { years: 5, priceGrowthPct: 2, opportunityPct: 3, deposit: 5_000, jeonseLoanRatePct: 4, cash: 30_000, annualHoldingTax: 80, extraMonthlyCost: 0, ratePct: 4, monthlyRent: 100 };
    const a = rentVsBuy(r, i);
    const b = rentVsBuy(r, { ...i, yearEnd });
    expect(a.buy.refund + a.rent.refund).toBe(0);
    expect(b.buy.refund).toBeGreaterThan(0);
    expect(b.rent.refund).toBeCloseTo(1_200 * 0.15 * 1.1 * 5, 4);
    expect(b.buy.net).toBeCloseTo(a.buy.net - b.buy.refund, 6);
    expect(b.rent.net).toBeCloseTo(a.rent.net - b.rent.refund, 6);
    expect(b.breakEvenGrowthPct).not.toBe(a.breakEvenGrowthPct);
  });
  const inv: BuyVsInvestInput = { years: 5, priceGrowthPct: 2, stockReturnPct: 0, account: 'domestic', cash: 30_000, ratePct: 4, deposit: 5_000, monthlyRent: 100, jeonseLoanRatePct: 4, rentGrowthPct: 0, extraMonthlyCost: 0, adjustedAtPurchase: false, monthlyBudget: 300 };
  test('매수 vs 주식: 수익률 0%면 환급 합계만큼만 순자산이 는다', () => {
    const a = buyVsInvest(r, inv);
    const b = buyVsInvest(r, { ...inv, yearEnd });
    expect(b.buy.refund).toBeCloseTo(rentVsBuy(r, { years: 5, priceGrowthPct: 0, opportunityPct: 0, deposit: 0, jeonseLoanRatePct: 0, cash: 0, annualHoldingTax: 0, extraMonthlyCost: 0, ratePct: 4, yearEnd }).buy.refund, 4);
    expect(b.buy.net - a.buy.net).toBeCloseTo(b.buy.refund, 4);
    expect(b.invest.net - a.invest.net).toBeCloseTo(b.invest.refund, 4);
  });
  test('매수 vs 주식의 보유세는 넣은 공시가격 비율을 쓴다', () => {
    const tax = (ratio?: number) => buyVsInvest(r, { ...inv, years: 1, assessedRatioPct: ratio }).buy.holdingTaxPaid;
    expect(tax(50)).toBeCloseTo(holdingTax(60_000, 50, undefined, { resident: true }).total, 4);
    expect(tax(50)).toBeLessThan(tax());
  });
});

test('실수령액의 소득세는 한 해 소득세의 12분의 1', () => {
  expect(takeHomePay(7_000, PAYROLL_2027).incomeTax * 12).toBeCloseTo(annualIncomeTax(7_000, PAYROLL_2027), 8);
});

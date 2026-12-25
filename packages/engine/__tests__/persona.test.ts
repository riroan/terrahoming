import { acquisitionTax, calcPurchase, getRuleSet, householdTakeHome, readiness, rentVsBuy, takeHomePay, type PurchaseInput } from '../src';
import { mortgageRefund } from '../src/yearEnd';
import { PAYROLL_2026 } from '../src/rules/payroll';

const rules = getRuleSet(new Date('2026-12-26'));
const base: PurchaseInput = {
  region: 'regulated', owner: 'firstTime', price: 60_000, cash: 25_000, annualIncome: 9_200, ratePct: 5, termYears: 30, rateType: 'mixed', lender: 'bank',
  creditBalance: 0, creditRatePct: 5, otherAnnualDebt: 0, over85: false,
};

describe('맞벌이 실수령액', () => {
  test('두 사람을 따로 어림해 더한다', () => {
    const both = householdTakeHome(9_200, { dualIncome: true, lowerIncome: 4_000 });
    expect(both.net).toBeCloseTo(takeHomePay(5_200).net + takeHomePay(4_000).net, 6);
    expect(both.net).toBeGreaterThan(takeHomePay(9_200).net + 30);
    expect(both.grossMonthly).toBeCloseTo(9_200 / 12, 6);
  });
  test('적은 쪽을 모르면 반씩, 외벌이면 한 사람', () => {
    expect(householdTakeHome(9_200, { dualIncome: true }).net).toBeCloseTo(2 * takeHomePay(4_600).net, 6);
    expect(householdTakeHome(9_200, { dualIncome: false, lowerIncome: 4_000 }).net).toBe(takeHomePay(9_200).net);
  });
  test('적은 쪽이 절반보다 크게 적혀도 많은 쪽이 음수가 되지 않는다', () => {
    expect(householdTakeHome(5_000, { dualIncome: true, lowerIncome: 9_000 }).net).toBeCloseTo(2 * takeHomePay(2_500).net, 6);
  });
  test('연말정산은 많이 버는 쪽이 공제받는다고 본다', () => {
    const p = { annualIncome: 9_200, assessed: 40_000, over85: false, termYears: 30, rateType: 'fixed' as const, payroll: PAYROLL_2026 };
    const known = mortgageRefund({ ...p, dualIncome: true, lowerIncome: 4_000 }, 1_800);
    expect(known).toBeCloseTo(mortgageRefund({ ...p, annualIncome: 5_200 }, 1_800), 6);
    expect(known).toBeGreaterThan(mortgageRefund({ ...p, dualIncome: true }, 1_800));
  });
});

describe('보증금이 잔금일 뒤에 들어올 때 준비 단계', () => {
  const r = calcPurchase(base, rules);
  test('총액은 되지만 그날 현금이 없으면 살 수 있다고 하지 않는다', () => {
    expect(r.cashGap).toBeGreaterThan(0);
    const ok = readiness(base, r);
    const late = readiness(base, r, { lateCash: 12_000 });
    expect(ok.stage).toBeGreaterThanOrEqual(4);
    expect(late.stage).toBe(3);
    expect(late.checks.find((c) => c.id === 'cash')).toMatchObject({ ok: false });
    expect(late.next).toContain('잔금일');
  });
  test('보증금 없이도 되면 그대로다', () => {
    const rich = { ...base, cash: 60_000 };
    expect(readiness(rich, calcPurchase(rich, rules), { lateCash: 5_000 }).stage).toBe(readiness(rich, calcPurchase(rich, rules)).stage);
  });
});

describe('출산·양육 주택 취득세 감면', () => {
  const tax = (price: number, o: Partial<Parameters<typeof acquisitionTax>[1]> = {}) => acquisitionTax(price, { owner: 'noHome', region: 'regulated', over85: false, birthRelief: true, ...o }, rules);
  test('500만까지, 세금이 더 적으면 전액', () => {
    expect(tax(60_000)).toMatchObject({ relief: 500 });
    expect(tax(40_000)).toMatchObject({ relief: 400, base: 400 });
  });
  test('12억까지만', () => {
    expect(tax(120_000).relief).toBe(500);
    expect(tax(120_001).relief).toBe(0);
  });
  test('생애최초 감면과 겹치면 큰 쪽만', () => {
    expect(tax(60_000, { owner: 'firstTime' }).relief).toBe(500);
    expect(tax(60_000, { owner: 'firstTime', birthRelief: false }).relief).toBe(200);
  });
  test('집이 더 생기는 매수에는 없다', () => {
    expect(tax(60_000, { owner: 'oneHomeKeep' }).relief).toBe(0);
    expect(tax(60_000, { owner: 'multiHome' }).relief).toBe(0);
  });
});

describe('지금 사는 집에 계속 살기와 비교', () => {
  const r = calcPurchase(base, rules);
  const i = { years: 5, priceGrowthPct: 2, opportunityPct: 3, deposit: 28_000, jeonseLoanRatePct: 4, cash: 25_000, annualHoldingTax: 0, extraMonthlyCost: 0, ratePct: 5 };
  test('내 돈은 돌려받을 보증금만큼, 나머지는 전세대출. 첫 4년은 중개보수가 없다', () => {
    const fresh = rentVsBuy(r, i).rent;
    const stay = rentVsBuy(r, { ...i, stayingWith: 12_000 }).rent;
    expect(stay.ownDeposit).toBe(12_000);
    expect(stay.jeonseLoan).toBe(16_000);
    expect(stay.brokerage).toBeCloseTo(fresh.brokerage / 2, 6);
    expect(rentVsBuy(r, { ...i, years: 4, stayingWith: 12_000 }).rent.brokerage).toBe(0);
  });
});

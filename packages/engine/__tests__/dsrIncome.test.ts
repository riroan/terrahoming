import { calcLoanLimit, calcPurchase, dsrIncome, getRuleSetById, findLevers, savingsPlan, type PurchaseInput } from '../src';

const now = getRuleSetById('2027H1');
const before = getRuleSetById('2026H2');
const x: PurchaseInput = {
  region: 'metro', owner: 'noHome', price: 90_000, cash: 30_000, annualIncome: 6_500, incomeBefore: 4_500, incomeBefore2: 4_000,
  ratePct: 4, termYears: 30, rateType: 'fixed', lender: 'bank', creditBalance: 0, creditRatePct: 5, otherAnnualDebt: 0, over85: false,
};

describe('DSR 심사 소득 (8·13 대책, 2027.1.1부터)', () => {
  test('30% 넘게 오르면 3년 평균, 20% 넘게 오르면 2년 평균', () => {
    expect(dsrIncome(x, now)).toEqual({ amount: 5_000, years: 3 }); // 보도 예: 4,000 → 4,500 → 6,500이면 5,000
    expect(dsrIncome({ annualIncome: 5_000, incomeBefore: 4_000, incomeBefore2: 1_000 }, now)).toEqual({ amount: 4_500, years: 2 });
  });
  test('딱 20%·30%는 넘은 것이 아니다', () => {
    expect(dsrIncome({ annualIncome: 6_000, incomeBefore: 5_000 }, now).years).toBe(1);
    expect(dsrIncome({ annualIncome: 6_001, incomeBefore: 5_000 }, now).years).toBe(2);
    expect(dsrIncome({ annualIncome: 6_500, incomeBefore: 5_000, incomeBefore2: 5_000 }, now).years).toBe(2);
    expect(dsrIncome({ annualIncome: 6_501, incomeBefore: 5_000, incomeBefore2: 5_000 }, now).years).toBe(3);
  });
  test('지난 소득을 모르거나 소득이 줄었으면 최근 1년, 2년 전만 모르면 2년 평균', () => {
    expect(dsrIncome({ annualIncome: 6_500 }, now)).toEqual({ amount: 6_500, years: 1 });
    expect(dsrIncome({ annualIncome: 4_000, incomeBefore: 6_000, incomeBefore2: 6_000 }, now)).toEqual({ amount: 4_000, years: 1 });
    expect(dsrIncome({ annualIncome: 6_000, incomeBefore: 4_000 }, now)).toEqual({ amount: 5_000, years: 2 });
    // 재작년이 훨씬 많아도 평균이 지금 소득을 넘지 않는다
    expect(dsrIncome({ annualIncome: 6_000, incomeBefore: 4_000, incomeBefore2: 20_000 }, now).amount).toBe(6_000);
  });
  test('2026년 규칙에는 없고, 2027년에는 평균 소득을 넣은 것과 한도가 같다', () => {
    expect(calcLoanLimit(x, before).limits.dsr).toBeCloseTo(calcLoanLimit({ ...x, incomeBefore: 0 }, before).limits.dsr, 6);
    const averaged = calcLoanLimit(x, now);
    const plain = calcLoanLimit({ ...x, annualIncome: 5_000, incomeBefore: 0 }, now);
    expect(averaged.limits.dsr).toBeCloseTo(plain.limits.dsr, 6);
    expect(averaged.dsrAfterPct).toBeCloseTo(plain.dsrAfterPct, 6);
    expect(averaged.dsrIncome).toEqual({ amount: 5_000, years: 3 });
  });
  test('소득 10% 늘리기: 지난 소득도 같이 늘어 한도가 줄지 않는다', () => {
    expect(findLevers(x, now).find((l) => l.id === 'incomeUp')!.gain).toBeGreaterThan(0);
    const calm = { ...x, annualIncome: 5_400, incomeBefore: 4_600 }; // 17% 올라 지금은 그대로 심사
    expect(findLevers(calm, now).find((l) => l.id === 'incomeUp')!.gain).toBeGreaterThan(0);
  });
  test('저축 로드맵: 한 해가 지나면 오른 소득이 작년 소득이 되어 그대로 인정된다', () => {
    const p = savingsPlan({ ...x, cash: calcPurchase(x, now).cashNeeded - 1_000 }, { monthlySaving: 1, annualReturnPct: 0, priceGrowthPct: 0, incomeGrowthPct: 0 }, now);
    // 한도가 풀리는 12개월째에 바로 살 수 있다
    expect(p.months).toBe(12);
  });
});

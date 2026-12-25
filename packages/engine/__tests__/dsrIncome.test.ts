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
    expect(dsrIncome({ annualIncome: 6_000, incomeBefore: 4_000, incomeBefore2: 20_000 }, now)).toEqual({ amount: 5_000, years: 2 });
    // 30% 넘게 올랐으면 2년·3년 평균 중 적은 쪽
    expect(dsrIncome({ annualIncome: 10_000, incomeBefore: 6_000, incomeBefore2: 9_000 }, now)).toEqual({ amount: 8_000, years: 2 });
    expect(dsrIncome({ annualIncome: 10_000, incomeBefore: 6_000, incomeBefore2: 5_000 }, now)).toEqual({ amount: 7_000, years: 3 });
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
  test('저축하는 동안 지난 소득도 한 해씩 밀린다: 해마다 필요한 현금이 그해 심사 소득으로 계산한 값과 같다', () => {
    const plan = (incomeGrowthPct: number) => savingsPlan({ ...x, cash: 1_000 }, { monthlySaving: 0, annualReturnPct: 0, priceGrowthPct: 0, incomeGrowthPct, maxMonths: 24 }, now).points.map((q) => q.cashNeeded);
    const need = (income: number) => calcPurchase({ ...x, annualIncome: income, incomeBefore: 0, incomeBefore2: 0 }, now).cashNeeded;
    expect(calcPurchase(x, now).binding).toBe('dsr'); // 소득이 결과를 정하는 조건이어야 뜻이 있다
    // 소득이 그대로면 1년 뒤부터는 지금 소득 전부로 심사한다
    expect(plan(0)).toEqual([need(5_000), need(6_500), need(6_500)]);
    // 해마다 35%: 1년 뒤 (8,775 + 6,500 + 4,500) ÷ 3, 2년 뒤 (11,846.25 + 8,775 + 6,500) ÷ 3
    const got = plan(35);
    [5_000, (8_775 + 6_500 + 4_500) / 3, (11_846.25 + 8_775 + 6_500) / 3].forEach((inc, k) => expect(got[k]).toBeCloseTo(need(inc), 4));
  });
});

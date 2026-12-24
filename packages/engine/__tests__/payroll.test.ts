import { compareLoanOffers, DEAL_RULES, grossFromNet, PAYROLL_2026, PAYROLL_2027, payrollRulesOn, postPurchaseBudget, takeHomePay } from '../src';

describe('실수령에서 연봉 거꾸로', () => {
  test('연봉 → 실수령 → 연봉이 제자리 (만원 단위)', () => {
    for (const g of [3_000, 5_000, 9_000, 15_000]) expect(Math.abs(grossFromNet(takeHomePay(g).net) - g)).toBeLessThanOrEqual(1);
  });
  test('실수령이 없으면 0', () => {
    expect(grossFromNet(0)).toBe(0);
    expect(grossFromNet(Number.NaN)).toBe(0);
  });
});

describe('월 실수령액 어림 (2026)', () => {
  test('연봉 5,000만: 4대보험 요율대로 빼고, 실수령은 350만 안팎', () => {
    const t = takeHomePay(5_000);
    expect(t.grossMonthly).toBeCloseTo(416.67, 1);
    expect(t.pension).toBeCloseTo((416.67 * PAYROLL_2026.pensionPct) / 100, 1);
    expect(t.longTermCare).toBeCloseTo((t.health * 13.14) / 100, 6);
    expect(t.net).toBeGreaterThan(345);
    expect(t.net).toBeLessThan(360);
  });
  test('국민연금은 기준소득월액 상한까지만', () => {
    const t = takeHomePay(15_000);
    expect(t.pension).toBeCloseTo((PAYROLL_2026.pensionMonthlyCap * PAYROLL_2026.pensionPct) / 100, 6);
  });
  test('소득이 늘면 실수령도 늘고, 0이면 0', () => {
    expect(takeHomePay(6_000).net).toBeGreaterThan(takeHomePay(5_000).net);
    expect(takeHomePay(0).net).toBe(0);
    expect(takeHomePay(-100).net).toBe(0);
  });
  test('낮은 소득은 근로소득세액공제로 소득세가 거의 없다', () => {
    expect(takeHomePay(2_000).incomeTax).toBeLessThan(1.5);
  });

  test('건강·고용보험료 공제와 표준세액공제는 함께 받지 않고 유리한 쪽만', () => {
    // 연봉 6,000만: 보험료 공제(세율 15% 구간) > 13만
    const t = takeHomePay(6_000);
    const y = (x: number) => x * 12;
    const base = 6_000 - 1_275 - 150 - y(t.pension + t.health + t.longTermCare + t.employment); // 근로소득공제 350+400+450+75
    const computed = 84 + (base - 1_400) * 0.15;
    expect(y(t.incomeTax)).toBeCloseTo((computed - 66) * 1.1, 6);
    // 세금이 두 공제를 겹친 값보다 적게 나오지 않는다
    expect(y(t.incomeTax)).toBeGreaterThan((computed - 66 - 13) * 1.1);
  });
});

describe('2027년 4대보험', () => {
  test('해가 바뀌면 2027년 요율', () => {
    expect(payrollRulesOn(new Date(2026, 11, 31))).toBe(PAYROLL_2026);
    expect(payrollRulesOn(new Date(2027, 0, 1))).toBe(PAYROLL_2027);
  });
  test('연봉 5,000만: 국민연금 5%, 장기요양은 건강보험료의 13.9%라 실수령이 조금 준다', () => {
    const [a, b] = [takeHomePay(5_000, PAYROLL_2026), takeHomePay(5_000, PAYROLL_2027)];
    expect(b.pension).toBeCloseTo(20.83, 2);
    expect(b.health).toBe(a.health);
    expect(b.longTermCare).toBeCloseTo(2.08, 2);
    expect(a.net - b.net).toBeGreaterThan(0.5);
    expect(a.net - b.net).toBeLessThan(1.2);
  });
});

describe('집을 산 뒤 한 달 살림', () => {
  test('상환 + 보유세/12 + 관리비 + 다른 대출 + 생활비를 빼고 남는 돈', () => {
    const b = postPurchaseBudget({ takeHome: 400, mortgage: 150, otherDebt: 20, holdingTaxYear: 120, maintenance: 25, living: 150 });
    expect(b.spend).toBe(150 + 10 + 25 + 20 + 150);
    expect(b.left).toBe(400 - 355);
    expect(b.housingSharePct).toBeCloseTo((185 / 400) * 100, 6);
  });
  test('모자라면 음수', () => {
    expect(postPurchaseBudget({ takeHome: 200, mortgage: 180, otherDebt: 0, holdingTaxYear: 0, maintenance: 20, living: 100 }).left).toBe(-100);
  });
});

describe('거래 절차 기준', () => {
  test('거래 신고 30일, 비규제 자금조달계획서 6억 이상', () => {
    expect(DEAL_RULES.reportDays).toBe(30);
    expect(DEAL_RULES.fundingPlanMinPriceNonRegulated).toBe(60_000);
  });
});

describe('은행 견적 비교', () => {
  const base = { name: 'A', amount: 30_000, ratePct: 4, termYears: 30, prepayFeePct: 1.2, upfront: 15 };
  test('금리가 낮으면 같은 기간 이자가 적다', () => {
    const [a, b] = compareLoanOffers([base, { ...base, name: 'B', ratePct: 3.8 }], 5);
    expect(b!.interest).toBeLessThan(a!.interest);
    expect(b!.firstMonthly).toBeLessThan(a!.firstMonthly);
  });
  test('3년 안에 갚으면 남은 기간에 비례한 중도상환수수료, 3년 뒤면 없음', () => {
    const [r1] = compareLoanOffers([base], 1);
    expect(r1!.prepayFee).toBeCloseTo((r1!.balance * 1.2) / 100 * (2 / 3), 6);
    expect(compareLoanOffers([base], 3)[0]!.prepayFee).toBe(0);
  });
  test('비용 = 이자 + 처음 비용 + 수수료', () => {
    const [r] = compareLoanOffers([base], 2);
    expect(r!.cost).toBeCloseTo(r!.interest + 15 + r!.prepayFee, 6);
  });
});

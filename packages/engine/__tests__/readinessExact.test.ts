/** 준비 단계 경계, 순자산 추이, 현금 단계를 손으로 계산한 값으로 못 박는다 */
import { cashLevels, equityPath, readiness, type Amortization, type PurchaseInput, type PurchaseResult } from '../src';

const input = { cash: 30_000, annualIncome: 12_000, creditBalance: 0, creditRatePct: 5 } as PurchaseInput; // 월소득 1,000만
/** 딱 '준비 완료'의 경계에 놓인 결과 */
const edge = { cashNeeded: 27_900, cashGap: 2_100, monthlyPayment: 350, monthlyPaymentPlus2: 400, loan: 50_000 } as PurchaseResult;
const stage = (i: Partial<PurchaseInput> = {}, r: Partial<PurchaseResult> = {}) => readiness({ ...input, ...i }, { ...edge, ...r }).stage;
const failed = (i: Partial<PurchaseInput> = {}, r: Partial<PurchaseResult> = {}) => readiness({ ...input, ...i }, { ...edge, ...r }).checks.filter((c) => !c.ok).map((c) => c.id);

describe('자산 준비 단계의 경계', () => {
  test('딱 비상금 6개월치·부담 35%·금리 +2%p에 40%면 준비 완료', () => {
    expect(failed()).toEqual([]);
    expect(stage()).toBe(5);
  });
  test('하나만 1만 원 모자라거나 넘어도 4단계', () => {
    expect([failed({}, { cashGap: 2_099 }), stage({}, { cashGap: 2_099 })]).toEqual([['buffer'], 4]);
    expect([failed({}, { monthlyPayment: 351, cashGap: 2_106 }), stage({}, { monthlyPayment: 351, cashGap: 2_106 })]).toEqual([['burden'], 4]);
    expect([failed({}, { monthlyPaymentPlus2: 401 }), stage({}, { monthlyPaymentPlus2: 401 })]).toEqual([['shock'], 4]);
  });
  test('현금이 딱 맞으면 살 수 있고, 1만 모자라면 3단계, 딱 절반이면 3단계, 절반이 안 되면 2단계', () => {
    expect(stage({}, { cashGap: 0 })).toBe(4);
    expect(stage({}, { cashGap: -1 })).toBe(3);
    expect(stage({ cash: 10_000 }, { cashNeeded: 20_000, cashGap: -10_000 })).toBe(3);
    expect(stage({ cash: 9_999 }, { cashNeeded: 20_000, cashGap: -10_001 })).toBe(2);
  });
  test('신용대출은 잔액이 있고 금리가 딱 6%부터 고금리다', () => {
    expect(stage({ creditBalance: 1, creditRatePct: 6 })).toBe(1);
    expect(stage({ creditBalance: 1, creditRatePct: 5.9 })).toBe(5);
    expect(stage({ creditBalance: 0, creditRatePct: 20 })).toBe(5);
  });
  test('대출이 없으면 소득이 없어도 부담은 0, 대출이 있는데 소득이 없으면 부담을 못 넘는다', () => {
    expect(stage({ annualIncome: 0 }, { loan: 0, monthlyPayment: 0, monthlyPaymentPlus2: 0 })).toBe(5);
    const r = readiness({ ...input, annualIncome: 0 }, edge);
    expect(r.stage).toBe(4);
    expect(r.checks.find((c) => c.id === 'burden')!.detail).toBe('소득이 없어요.');
  });
  test('필요 현금 대비 비율은 0~100%', () => {
    expect(readiness({ ...input, cash: 60_000 }, edge).cashProgressPct).toBe(100);
    expect(readiness({ ...input, cash: -5 }, { ...edge, cashGap: -1 }).cashProgressPct).toBe(0);
    expect(readiness(input, { ...edge, cashNeeded: 0 }).cashProgressPct).toBe(100);
  });
});

test('순자산 추이: 집값은 해마다 복리로 오르고, 내 몫은 집값 − 대출 잔액', () => {
  const a = { years: [{ year: 1, balance: 39_000 }, { year: 2, balance: 38_000 }] } as unknown as Amortization;
  expect(equityPath(100_000, 40_000, a, 10)).toEqual([
    { year: 0, value: 100_000, balance: 40_000, equity: 60_000 },
    { year: 1, value: expect.closeTo(110_000, 6), balance: 39_000, equity: expect.closeTo(71_000, 6) },
    { year: 2, value: expect.closeTo(121_000, 6), balance: 38_000, equity: expect.closeTo(83_000, 6) },
  ]);
  expect(equityPath(100_000, 40_000, a, -10)[2]!.value).toBeCloseTo(81_000, 6);
});

test('비교할 현금: 2억 미만은 5천만, 2억부터는 1억 간격', () => {
  expect(cashLevels(19_999)).toEqual([10_000, 15_000, 19_999, 20_000, 25_000, 30_000, 35_000]);
  expect(cashLevels(20_000)).toEqual([10_000, 20_000, 30_000, 40_000, 50_000]);
  expect(cashLevels(0)).toEqual([0, 5_000, 10_000, 15_000]);
});

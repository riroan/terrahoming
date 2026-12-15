import {
  amortize,
  calcLoanLimit,
  calcPurchase,
  districtsOf,
  findLevers,
  getRuleSetById,
  purchaseSchedule,
  regionOf,
  savingsPlan,
  requiredMonthlySaving,
  type PurchaseInput,
} from '../src';

const rules = getRuleSetById('2026H2');
const seoul: PurchaseInput = {
  region: 'regulated', owner: 'firstTime', price: 90_000, cash: 35_000, annualIncome: 9_000, ratePct: 4.0,
  termYears: 30, rateType: 'mixed', lender: 'bank', creditBalance: 3_000, creditRatePct: 5.5, otherAnnualDebt: 0, over85: false,
};

describe('지역 판정', () => {
  test('서울은 전역 규제지역', () => {
    expect(regionOf('seoul', '노원구')).toBe('regulated');
    expect(districtsOf('seoul')).toHaveLength(25);
  });
  test('경기는 지정 지역만 규제, 나머지는 수도권 비규제', () => {
    expect(regionOf('gyeonggi', '과천시')).toBe('regulated');
    expect(regionOf('gyeonggi', '화성시 동탄구')).toBe('regulated');
    expect(regionOf('gyeonggi', '그 외 경기')).toBe('metro');
    expect(regionOf('gyeonggi', '')).toBe('regulated');
    expect(districtsOf('gyeonggi')).toHaveLength(16);
    expect(districtsOf('other')).toContain('대전');
    expect(regionOf('other', '대전')).toBe('local');
  });
  test('인천은 수도권 비규제, 그 외는 지방', () => {
    expect(regionOf('incheon')).toBe('metro');
    expect(regionOf('other')).toBe('local');
  });
});

describe('한도 늘리는 방법', () => {
  test('DSR이 막을 때: 늘어나는 순서로, 모두 실제로 한도가 늘어남', () => {
    const levers = findLevers(seoul, rules);
    expect(levers.length).toBeGreaterThan(0);
    const base = calcLoanLimit(seoul, rules).loan;
    for (let i = 0; i < levers.length; i++) {
      expect(levers[i]!.gain).toBeGreaterThan(0);
      expect(levers[i]!.loan).toBe(base + levers[i]!.gain);
      if (i > 0 && levers[i]!.id !== 'nonBank') expect(levers[i]!.gain).toBeLessThanOrEqual(levers[i - 1]!.gain);
    }
    expect(levers.map((l) => l.id)).toContain('fixedRate');
    expect(levers.at(-1)!.id).toBe('nonBank');
    expect(levers.find((l) => l.id === 'repayCredit')?.cashCost).toBe(3_000);
  });
  test('LTV 0%(다주택)면 어떤 방법도 한도를 못 늘림', () => {
    expect(findLevers({ ...seoul, owner: 'multiHome' }, rules)).toEqual([]);
  });
  test('총액 한도에 막히면 고정금리로 바꿔도 늘지 않음', () => {
    const rich = { ...seoul, annualIncome: 40_000, creditBalance: 0 };
    expect(findLevers(rich, rules).find((l) => l.id === 'fixedRate')).toBeUndefined();
  });
});

describe('대금 일정', () => {
  test('계약금 10%는 현금, 잔금에 대출 실행, 합계가 맞음', () => {
    const r = calcPurchase(seoul, rules);
    const s = purchaseSchedule(r, seoul.cash);
    const deposit = s.steps.find((x) => x.id === 'deposit')!;
    const balance = s.steps.find((x) => x.id === 'balance')!;
    expect(deposit.fromCash).toBe(9_000);
    expect(balance.fromLoan).toBe(r.loan);
    const totalCash = s.steps.reduce((a, x) => a + x.fromCash, 0);
    expect(totalCash).toBeCloseTo(r.cashNeeded, 6);
    expect(s.steps.at(-1)!.cashUsedToDate).toBeCloseTo(r.cashNeeded, 6);
  });
  test('현금이 모자라면 처음 모자라는 단계를 알려줌', () => {
    const r = calcPurchase(seoul, rules);
    expect(purchaseSchedule(r, seoul.cash).firstShortfall).toBe('balance');
    expect(purchaseSchedule(r, 5_000).firstShortfall).toBe('deposit');
    expect(purchaseSchedule(r, 100_000).firstShortfall).toBeNull();
  });
  test('잔금일에 돌려받는 보증금은 계약금에 못 씀', () => {
    const r = calcPurchase(seoul, rules);
    const deposit = r.price * 0.1;
    // 현금이 넉넉해도 그중 계약금보다 많은 몫이 잔금일에야 들어오면 계약금에서 모자란다
    expect(purchaseSchedule(r, 100_000, undefined, 100_000 - deposit + 1).firstShortfall).toBe('deposit');
    expect(purchaseSchedule(r, 100_000, undefined, 100_000 - deposit - 1).firstShortfall).toBeNull();
  });
  test('중도금을 넣으면 대출 전 현금이 늘어남', () => {
    const r = calcPurchase(seoul, rules);
    const s = purchaseSchedule(r, seoul.cash, { depositPct: 10, middlePct: 30, middleDays: 30, balanceDays: 60 });
    expect(s.cashBeforeLoan).toBe(36_000);
  });
});

describe('상환 계획', () => {
  test('원리금균등: 원금 합계 = 대출, 잔액 0, 매달 상환액 같음', () => {
    const a = amortize(30_000, 4, 30, 'equalPayment');
    expect(a.years).toHaveLength(30);
    expect(a.years.reduce((s, y) => s + y.principal, 0)).toBeCloseTo(30_000, 4);
    expect(a.years.at(-1)!.balance).toBeCloseTo(0, 4);
    expect(a.firstMonthly).toBeCloseTo(a.lastMonthly, 6);
    expect(a.firstMonthly).toBeCloseTo(143.22, 1);
  });
  test('원금균등은 첫 달 부담이 크고 총이자가 적음', () => {
    const eq = amortize(30_000, 4, 30, 'equalPayment');
    const pr = amortize(30_000, 4, 30, 'equalPrincipal');
    expect(pr.firstMonthly).toBeGreaterThan(eq.firstMonthly);
    expect(pr.lastMonthly).toBeLessThan(eq.lastMonthly);
    expect(pr.totalInterest).toBeLessThan(eq.totalInterest);
  });
  test('대출 0이면 모두 0', () => {
    expect(amortize(0, 4, 30, 'equalPayment').totalInterest).toBe(0);
  });
});

describe('저축 로드맵', () => {
  test('이미 살 수 있으면 0개월', () => {
    expect(savingsPlan({ ...seoul, cash: 80_000 }, { monthlySaving: 300, annualReturnPct: 0, priceGrowthPct: 0, incomeGrowthPct: 0 }, rules).months).toBe(0);
  });
  test('집값이 안 오르면 부족액 ÷ 월저축 근처', () => {
    const gap = -calcPurchase(seoul, rules).cashGap;
    const p = savingsPlan(seoul, { monthlySaving: 300, annualReturnPct: 0, priceGrowthPct: 0, incomeGrowthPct: 0 }, rules);
    expect(p.months).toBe(Math.ceil(gap / 300));
    expect(p.atGoal!.cashGap).toBeGreaterThanOrEqual(0);
  });
  test('목표 기간에서 거꾸로: 필요한 월 저축이면 그 안에 되고, 1만 원 적으면 안 된다', () => {
    const flat = { annualReturnPct: 0, priceGrowthPct: 0, incomeGrowthPct: 0 };
    const gap = -calcPurchase(seoul, rules).cashGap;
    const need = requiredMonthlySaving(seoul, flat, 60, rules);
    // 집값·수익이 그대로면 부족액 ÷ 60개월 (올림)
    expect(need).toBe(Math.ceil(gap / 60));
    expect(savingsPlan(seoul, { ...flat, monthlySaving: need }, rules).months).toBeLessThanOrEqual(60);
    expect(savingsPlan(seoul, { ...flat, monthlySaving: need - 1 }, rules).months).toBeGreaterThan(60);
    // 집값이 오르면 더 모아야 하고, 이미 살 수 있으면 0
    expect(requiredMonthlySaving(seoul, { ...flat, priceGrowthPct: 3 }, 60, rules)).toBeGreaterThan(need);
    expect(requiredMonthlySaving({ ...seoul, cash: 80_000 }, flat, 60, rules)).toBe(0);
    // 기간이 0개월이면 어떤 금액으로도 안 된다
    expect(requiredMonthlySaving(seoul, flat, 0, rules)).toBe(Infinity);
  });
  test('집값이 저축보다 빨리 오르면 기간 안에 못 삼', () => {
    const p = savingsPlan(seoul, { monthlySaving: 50, annualReturnPct: 0, priceGrowthPct: 10, incomeGrowthPct: 0, maxMonths: 120 }, rules);
    expect(p.months).toBeNull();
    expect(p.points.length).toBe(11);
  });
});

import { miscCosts, stampDuty } from '../src';
describe('인지세', () => {
  test('주택 1억 이하 비과세, 10억까지 15만, 넘으면 35만', () => {
    expect(stampDuty(10_000)).toBe(0);
    expect(stampDuty(50_000)).toBe(15);
    expect(stampDuty(100_000)).toBe(15);
    expect(stampDuty(100_001)).toBe(35);
    // 1~10억 구간은 예전 추정(0.2% + 50만)과 같다
    expect(miscCosts(50_000)).toBeCloseTo(50_000 * 0.002 + 50, 6);
  });
});

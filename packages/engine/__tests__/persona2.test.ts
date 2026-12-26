import {
  acquisitionTax, affordableByRegion, calcPurchase, getRuleSet, grossFromNet, householdTakeHome, maxAffordablePrice, presaleSchedule, readiness, regionTerm, savingsPlan, type PresaleTerms,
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

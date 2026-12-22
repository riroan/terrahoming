/**
 * 무작위 입력으로 확인하는 성질들. 규칙 수치가 바뀌어도 이 성질은 지켜져야 한다.
 * (난수는 고정 시드라 실패하면 같은 입력으로 다시 재현된다)
 */
import { RULE_SETS, calcLoanLimit, calcPurchase, maxAffordablePrice, type PurchaseInput } from '../src';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T,>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;

function randomInput(r: () => number): PurchaseInput {
  return {
    region: pick(r, ['regulated', 'metro', 'local'] as const),
    owner: pick(r, ['firstTime', 'noHome', 'oneHomeDispose', 'oneHomeKeep', 'multiHome'] as const),
    price: Math.round(10_000 + r() * 290_000),
    cash: Math.round(r() * 150_000),
    annualIncome: Math.round(2_000 + r() * 28_000),
    ratePct: Math.round((2.5 + r() * 4) * 10) / 10,
    termYears: pick(r, [10, 20, 30, 40, 50]),
    rateType: pick(r, ['variable', 'mixed', 'periodic', 'fixed'] as const),
    lender: pick(r, ['bank', 'nonBank'] as const),
    creditBalance: r() < 0.5 ? 0 : Math.round(r() * 10_000),
    creditRatePct: Math.round((4 + r() * 4) * 10) / 10,
    otherAnnualDebt: r() < 0.7 ? 0 : Math.round(r() * 2_000),
    over85: r() < 0.3,
  };
}

const N = 300;

describe.each(RULE_SETS.map((rs) => [rs.id, rs] as const))('%s', (_id, rules) => {
  test('대출 한도는 0 이상, 100만원 단위, LTV·총액·DSR 한도 중 가장 작은 값 이하', () => {
    const r = rng(1);
    for (let k = 0; k < N; k++) {
      const i = randomInput(r);
      const l = calcLoanLimit(i, rules);
      expect(l.loan).toBeGreaterThanOrEqual(0);
      expect(l.loan % 100).toBe(0);
      expect(l.loan).toBeLessThanOrEqual(Math.min(l.limits.ltv, l.limits.cap, l.limits.dsr) + 1e-6);
      expect(l.loan).toBeLessThanOrEqual(i.price);
    }
  });

  test('소득이 늘면 한도가 줄지 않는다', () => {
    const r = rng(2);
    for (let k = 0; k < N; k++) {
      const i = randomInput(r);
      const more = { ...i, annualIncome: i.annualIncome + Math.round(r() * 5_000) + 1 };
      expect(calcLoanLimit(more, rules).loan).toBeGreaterThanOrEqual(calcLoanLimit(i, rules).loan);
    }
  });

  test('다른 빚이나 금리가 늘면 한도가 늘지 않는다', () => {
    const r = rng(3);
    for (let k = 0; k < N; k++) {
      const i = randomInput(r);
      const base = calcLoanLimit(i, rules).loan;
      expect(calcLoanLimit({ ...i, creditBalance: i.creditBalance + 1_000 }, rules).loan).toBeLessThanOrEqual(base);
      expect(calcLoanLimit({ ...i, otherAnnualDebt: i.otherAnnualDebt + 300 }, rules).loan).toBeLessThanOrEqual(base);
      expect(calcLoanLimit({ ...i, ratePct: i.ratePct + 0.5 }, rules).loan).toBeLessThanOrEqual(base);
    }
  });

  test('필요 현금 = 매매가 − 대출 + 부대비용', () => {
    const r = rng(4);
    for (let k = 0; k < N; k++) {
      const i = randomInput(r);
      const p = calcPurchase(i, rules);
      expect(p.cashNeeded).toBeCloseTo(i.price - p.loan + p.costs.total, 6);
      expect(p.cashGap).toBeCloseTo(i.cash - p.cashNeeded, 6);
      expect(p.monthlyPaymentPlus2).toBeGreaterThanOrEqual(p.monthlyPayment);
    }
  });

  test('최대 매매가: 현금으로 감당되고, 현금·소득이 늘면 줄지 않는다', () => {
    const r = rng(5);
    for (let k = 0; k < 60; k++) {
      const { price: _p, ...i } = randomInput(r);
      const base = maxAffordablePrice(i, rules);
      if (base.price > 0) expect(base.cashGap).toBeGreaterThanOrEqual(0);
      expect(maxAffordablePrice({ ...i, cash: i.cash + 5_000 }, rules).price).toBeGreaterThanOrEqual(base.price);
      expect(maxAffordablePrice({ ...i, annualIncome: i.annualIncome + 2_000 }, rules).price).toBeGreaterThanOrEqual(base.price);
    }
  });
});

test('최대 매매가는 진짜 최대: 100만원이라도 더 비싼 집은 현금이 모자란다', () => {
  let seed = 7;
  const r = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (const rules of RULE_SETS)
    for (let n = 0; n < 400; n++) {
      const i = {
        region: (['regulated', 'metro', 'local'] as const)[Math.floor(r() * 3)]!, owner: (['firstTime', 'noHome'] as const)[Math.floor(r() * 2)]!,
        cash: Math.round(r() * 150_000), annualIncome: Math.round(r() * 25_000), ratePct: Math.round((1 + r() * 7) * 100) / 100, termYears: 30,
        rateType: 'mixed' as const, lender: 'bank' as const, creditBalance: 0, creditRatePct: 5.5, otherAnnualDebt: 0, over85: false,
      };
      const m = maxAffordablePrice(i, rules);
      if (m.price > 0) expect(m.cashGap).toBeGreaterThanOrEqual(0);
      for (const d of [100, 200, 300, 1_000]) expect(calcPurchase({ ...i, price: m.price + d }, rules).cashGap).toBeLessThan(0);
    }
});

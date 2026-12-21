/**
 * '살까 말까'의 두 비교(전월세 vs 매수, 매수 vs 주식)를 무작위 입력으로 확인하는 성질들.
 * 고정 시드라 실패하면 같은 입력으로 다시 재현된다.
 */
import { RULE_SETS, buyVsInvest, calcPurchase, holdingTax, rentVsBuy, type BuyVsInvestInput, type PurchaseInput, type RentVsBuyInput } from '../src';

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
const rules = RULE_SETS[0]!;

function purchase(r: () => number): PurchaseInput {
  return {
    region: pick(r, ['regulated', 'metro', 'local'] as const),
    owner: pick(r, ['firstTime', 'noHome'] as const),
    price: Math.round(20_000 + r() * 150_000),
    cash: Math.round(10_000 + r() * 150_000),
    annualIncome: Math.round(3_000 + r() * 20_000),
    ratePct: Math.round((3 + r() * 3) * 10) / 10,
    termYears: pick(r, [30, 40]),
    rateType: 'mixed',
    lender: 'bank',
    creditBalance: 0,
    creditRatePct: 5,
    otherAnnualDebt: 0,
    over85: false,
  };
}

function invest(r: () => number, p: PurchaseInput): BuyVsInvestInput & { monthlyBudget?: number; budgetGrowthPct?: number } {
  const wolse = r() < 0.4;
  return {
    years: pick(r, [1, 5, 10, 20, 30]),
    priceGrowthPct: Math.round((-3 + r() * 10) * 10) / 10,
    stockReturnPct: Math.round((-2 + r() * 12) * 10) / 10,
    account: pick(r, ['overseas', 'isa', 'domestic'] as const),
    cash: p.cash,
    ratePct: p.ratePct,
    deposit: Math.round(p.price * (wolse ? 0.1 : 0.4 + r() * 0.3)),
    monthlyRent: wolse ? Math.round(50 + r() * 200) : 0,
    jeonseLoanRatePct: 4,
    rentGrowthPct: 2,
    extraMonthlyCost: 0,
    adjustedAtPurchase: p.region === 'regulated',
    ...(r() < 0.5 ? { monthlyBudget: Math.round(100 + r() * 500), budgetGrowthPct: Math.round(r() * 5) } : {}),
  };
}

const N = 200;

test('매수 vs 주식: 값이 모두 유한하고, 그래프 마지막 점이 결과와 같다', () => {
  const r = rng(11);
  for (let k = 0; k < N; k++) {
    const p = purchase(r);
    const res = calcPurchase(p, rules);
    const i = invest(r, p);
    const x = buyVsInvest(res, i);
    expect(Number.isFinite(x.buy.net) && Number.isFinite(x.invest.net) && Number.isFinite(x.buyAdvantage)).toBe(true);
    expect(x.points).toHaveLength(i.years + 1);
    expect(x.points.at(-1)!.buy).toBeCloseTo(x.buy.net, 0);
    expect(x.points.at(-1)!.invest).toBeCloseTo(x.invest.net, 0);
  }
});

test('매수 vs 주식: 집값이 더 오르면 매수 쪽 순자산이 줄지 않고, 주식 쪽도 줄지 않는다 (매수 쪽 보유세가 커지면 그만큼 주식 쪽이 더 넣으니)', () => {
  const r = rng(12);
  for (let k = 0; k < N; k++) {
    const p = purchase(r);
    const res = calcPurchase(p, rules);
    const i = invest(r, p);
    const a = buyVsInvest(res, i);
    const b = buyVsInvest(res, { ...i, priceGrowthPct: i.priceGrowthPct + 1 });
    expect(b.buy.net).toBeGreaterThanOrEqual(a.buy.net - 1);
    expect(b.invest.net).toBeGreaterThanOrEqual(a.invest.net - 1);
  }
});

test('매수 vs 주식: 주식이 더 벌면 주식 쪽 순자산이 줄지 않는다', () => {
  const r = rng(13);
  for (let k = 0; k < N; k++) {
    const p = purchase(r);
    const res = calcPurchase(p, rules);
    const i = invest(r, p);
    const a = buyVsInvest(res, i);
    const b = buyVsInvest(res, { ...i, stockReturnPct: i.stockReturnPct + 1 });
    expect(b.invest.net).toBeGreaterThanOrEqual(a.invest.net - 1);
  }
});

function rent(r: () => number, p: PurchaseInput): RentVsBuyInput {
  const wolse = r() < 0.4;
  return {
    years: pick(r, [1, 2, 5, 10]),
    priceGrowthPct: Math.round((-3 + r() * 8) * 10) / 10,
    opportunityPct: Math.round(r() * 6 * 10) / 10,
    deposit: Math.round(p.price * (wolse ? 0.1 : 0.4 + r() * 0.3)),
    jeonseLoanRatePct: 4,
    cash: p.cash,
    annualHoldingTax: holdingTax(p.price).total,
    extraMonthlyCost: 0,
    ratePct: p.ratePct,
    monthlyRent: wolse ? Math.round(50 + r() * 200) : 0,
    depositInsurancePct: r() < 0.5 ? 0.12 : 0,
  };
}

test('전월세 vs 매수: 값이 유한하고, 집값이 더 오르거나 월세가 비싸면 매수 쪽이 불리해지지 않는다', () => {
  const r = rng(14);
  for (let k = 0; k < N; k++) {
    const p = purchase(r);
    const res = calcPurchase(p, rules);
    const i = rent(r, p);
    const a = rentVsBuy(res, i);
    expect(Number.isFinite(a.buyAdvantage)).toBe(true);
    expect(rentVsBuy(res, { ...i, priceGrowthPct: i.priceGrowthPct + 1 }).buyAdvantage).toBeGreaterThanOrEqual(a.buyAdvantage - 1);
    expect(rentVsBuy(res, { ...i, monthlyRent: (i.monthlyRent ?? 0) + 30 }).buyAdvantage).toBeGreaterThanOrEqual(a.buyAdvantage - 1);
  }
});


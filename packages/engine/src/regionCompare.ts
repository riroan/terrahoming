import { withCash } from './loan';
import { maxAffordablePrice } from './purchase';
import type { LimitKind, PurchaseInput, Region, RuleSet } from './types';
import type { Amortization } from './amortization';

export interface RegionAffordability {
  region: Region;
  price: number;
  loan: number;
  binding: LimitKind;
  ltvPct: number;
  termYears: number;
}

/** 같은 사람이 지역 유형만 바꿨을 때 살 수 있는 최대 매매가 */
export function affordableByRegion(input: Omit<PurchaseInput, 'price' | 'region'>, rules: RuleSet): RegionAffordability[] {
  return (['regulated', 'metro', 'local'] as Region[]).map((region) => {
    const r = maxAffordablePrice({ ...input, region }, rules);
    return { region, price: r.price, loan: r.loan, binding: r.binding, ltvPct: r.ltvPct, termYears: r.termYears };
  });
}

export interface EquityPoint {
  year: number;
  value: number;
  balance: number;
  equity: number;
}

/** 집값이 매년 growthPct% 오를 때 집값·대출 잔액·내 몫(순자산) 추이 */
export function equityPath(price: number, loan: number, a: Amortization, growthPct: number): EquityPoint[] {
  const pts: EquityPoint[] = [{ year: 0, value: price, balance: loan, equity: price - loan }];
  a.years.forEach((y) => {
    const value = price * Math.pow(1 + growthPct / 100, y.year);
    pts.push({ year: y.year, value, balance: y.balance, equity: value - y.balance });
  });
  return pts;
}

export interface CashAffordability {
  cash: number;
  price: number;
  loan: number;
  binding: LimitKind;
  monthlyPayment: number;
  /** 입력한 보유 현금 줄인지 */
  current: boolean;
}

/**
 * 비교할 보유 현금 단계: 지금 현금 앞뒤로 같은 간격 (2억 미만은 5천만, 그 이상은 1억 간격).
 * 지금 현금도 꼭 넣고, 0 미만은 뺀다
 */
export function cashLevels(cash: number): number[] {
  const step = cash < 20_000 ? 5_000 : 10_000;
  const base = Math.round(cash / step) * step;
  const out = new Set<number>([Math.max(0, Math.round(cash))]);
  for (let k = -2; k <= 3; k++) {
    const c = base + k * step;
    if (c > 0) out.add(c);
  }
  return [...out].sort((a, b) => a - b);
}

/** 보유 현금만 바꿨을 때 살 수 있는 최대 매매가 (소득·금리·지역 등은 그대로) */
export function affordableByCash(input: Omit<PurchaseInput, 'price'>, rules: RuleSet, levels = cashLevels(input.cash)): CashAffordability[] {
  return levels.map((cash) => {
    const r = maxAffordablePrice(withCash(input, cash), rules);
    return { cash, price: r.price, loan: r.loan, binding: r.binding, monthlyPayment: r.monthlyPayment, current: cash === Math.max(0, Math.round(input.cash)) };
  });
}

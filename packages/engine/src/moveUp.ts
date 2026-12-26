import { amortize } from './amortization';

/** 한 집을 n년 갖고 있는 동안의 돈 */
export interface HomePath {
  /** 지금 값 */
  value: number;
  loan: number;
  ratePct: number;
  /** 남은 대출 기간 (년) */
  termYears: number;
  growthPct: number;
  /** 집을 정리하고 남아 굴릴 수 있는 현금 */
  cash: number;
  /** k번째 해(0부터)의 보유세 */
  holdingTax: (year: number, price: number) => number;
}

export interface HomeOutcome {
  value: number;
  balance: number;
  /** 굴린 현금 + 매달 덜 쓴 돈을 굴린 것 */
  savings: number;
  /** 순자산 = 집값 − 남은 대출 + 모은 돈 */
  net: number;
  /** 첫 달에 나가는 돈 (원리금 + 보유세의 12분의 1) */
  firstMonthly: number;
}

export interface MoveUpResult {
  stay: HomeOutcome;
  move: HomeOutcome;
  /** 갈아탔을 때 더 많은 순자산 (음수면 지금 집이 낫다) */
  moveAdvantage: number;
  /** 갈아타는 쪽이 같아지려면 새 집이 매년 오르는 비율 (%). 연 −20~30% 안에서 못 찾으면 null */
  breakEvenGrowthPct: number | null;
}

/** 달마다 나가는 돈 (원리금 + 보유세) */
function outflow(h: HomePath, n: number): { monthly: number[]; balance: number } {
  const a = amortize(h.loan, h.ratePct, h.termYears, 'equalPayment');
  const pay = a.firstMonthly;
  const months = Math.round(h.termYears * 12);
  const monthly = Array.from({ length: n * 12 }, (_, m) => {
    const k = Math.floor(m / 12);
    return (h.loan > 0 && m < months ? pay : 0) + h.holdingTax(k, h.value * Math.pow(1 + h.growthPct / 100, k)) / 12;
  });
  return { monthly, balance: a.years[Math.min(n, a.years.length) - 1]?.balance ?? 0 };
}

/**
 * 지금 집에 계속 살 때와 팔고 새 집으로 옮길 때 n년 뒤 순자산 (둘 다 그때 집을 팔지는 않는다고 본다).
 * 달마다 덜 나가는 쪽이 그 차이를 같은 수익률로 굴린다
 */
export function moveUpCompare(stay: HomePath, move: HomePath, opts: { years: number; returnPct: number }): MoveUpResult {
  const n = Math.max(1, Math.round(opts.years));
  const grow = (years: number) => Math.pow(1 + opts.returnPct / 100, years);
  const run = (mv: HomePath) => {
    const [s, m] = [outflow(stay, n), outflow(mv, n)];
    let [saveS, saveM] = [stay.cash * grow(n), mv.cash * grow(n)];
    for (let i = 0; i < n * 12; i++) {
      const diff = m.monthly[i]! - s.monthly[i]!;
      const later = Math.abs(diff) * grow(n - (i + 1) / 12);
      if (diff > 0) saveS += later;
      else saveM += later;
    }
    const end = (h: HomePath, o: typeof s, savings: number): HomeOutcome => {
      const value = h.value * Math.pow(1 + h.growthPct / 100, n);
      return { value, balance: o.balance, savings, net: value - o.balance + savings, firstMonthly: o.monthly[0]! };
    };
    return { stay: end(stay, s, saveS), move: end(mv, m, saveM) };
  };
  const now = run(move);
  const gap = (g: number) => {
    const r = run({ ...move, growthPct: g });
    return r.move.net - r.stay.net;
  };
  let lo = -20;
  let hi = 30;
  let breakEvenGrowthPct: number | null = null;
  if (gap(lo) < 0 && gap(hi) > 0) {
    for (let k = 0; k < 40; k++) {
      const mid = (lo + hi) / 2;
      if (gap(mid) < 0) lo = mid;
      else hi = mid;
    }
    breakEvenGrowthPct = (lo + hi) / 2;
  }
  return { ...now, moveAdvantage: now.move.net - now.stay.net, breakEvenGrowthPct };
}

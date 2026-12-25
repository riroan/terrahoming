import { amortize } from './amortization';
import type { RateType } from './types';

/** 금리 유형별로 금리가 처음 바뀌는 시점 (년). 변동형은 바로, 고정은 바뀌지 않음 */
export const RATE_RESET_YEARS: Record<RateType, number | null> = {
  variable: 0,
  mixed: 5,
  periodic: 5,
  fixed: null,
};

export interface RateShockRow {
  /** 금리 변화 (%p) */
  deltaPct: number;
  ratePct: number;
  /** 금리가 바뀐 뒤 월 상환액 (원리금균등) */
  monthly: number;
  /** 지금보다 늘어나는 월 상환액 */
  increase: number;
  /** 월소득 대비 (%) */
  burdenPct: number;
}

export interface RateShock {
  /** 금리가 처음 바뀌는 시점 (년), 고정이면 null */
  resetYear: number | null;
  /** 그 시점 남은 잔액 */
  balanceAtReset: number;
  baseMonthly: number;
  rows: RateShockRow[];
  /** 월 상환이 월소득의 limitPct%가 되는 금리. MAX_RATE까지 올라도 넘지 않으면 null */
  maxRatePct: number | null;
}

/** 이보다 높은 금리는 따지지 않는다 (%) */
export const MAX_RATE = 30;

function monthlyPay(balance: number, ratePct: number, months: number) {
  if (balance <= 0 || months <= 0) return 0;
  const r = ratePct / 1200;
  if (r === 0) return balance / months;
  return (balance * r) / (1 - Math.pow(1 + r, -months));
}

/**
 * 금리가 deltaPct만큼 바뀌었을 때 월 상환액 (원리금균등). 금리가 처음 다시 정해지는 때의 남은 대출에 새 금리를 매긴다:
 * 변동형은 바로, 혼합·주기형은 5년 뒤, 고정형은 그대로. 화면의 '금리 +2%p'는 모두 이 값이다
 */
export function monthlyAfterRateChange(loan: number, ratePct: number, termYears: number, rateType: RateType, deltaPct: number): number {
  const months = Math.round(termYears * 12);
  const reset = RATE_RESET_YEARS[rateType];
  const base = monthlyPay(loan, ratePct, months);
  if (reset === null || reset * 12 >= months) return base;
  const r = ratePct / 1200;
  const k = reset * 12;
  // k달 갚은 뒤 남은 원금 = 남은 달의 상환액을 지금 금리로 되돌린 값
  const left = r === 0 ? (loan * (months - k)) / months : (base * (1 - Math.pow(1 + r, k - months))) / r;
  return monthlyPay(left, Math.max(0, ratePct + deltaPct), months - k);
}

/** 금리가 오르거나 내리면 월 상환액이 어떻게 바뀌는지 (원리금균등 기준) */
export function rateShock(
  loan: number,
  ratePct: number,
  termYears: number,
  rateType: RateType,
  annualIncome: number,
  deltas: number[] = [-1, 0, 1, 2, 3],
  limitPct = 40,
): RateShock {
  const resetYear = RATE_RESET_YEARS[rateType];
  const months = Math.round(termYears * 12);
  const resetAt = resetYear === null ? 0 : Math.min(months, resetYear * 12);
  const a = amortize(loan, ratePct, termYears, 'equalPayment');
  const balanceAtReset = resetAt === 0 ? loan : (a.years[resetAt / 12 - 1]?.balance ?? 0);
  const remaining = months - resetAt;
  const baseMonthly = monthlyPay(loan, ratePct, months);
  const monthlyIncome = annualIncome / 12;
  const rows = deltas.map((d) => {
    const rate = Math.max(0, ratePct + d);
    const monthly = monthlyAfterRateChange(loan, ratePct, termYears, rateType, d);
    return {
      deltaPct: d,
      ratePct: rate,
      monthly,
      increase: monthly - baseMonthly,
      burdenPct: monthlyIncome > 0 ? (monthly / monthlyIncome) * 100 : Infinity,
    };
  });
  // 견딜 수 있는 최대 금리: 월 상환 = 월소득 × limitPct%
  const target = (monthlyIncome * limitPct) / 100;
  let lo = 0;
  let hi = MAX_RATE;
  const safe = monthlyPay(balanceAtReset, hi, remaining) <= target;
  if (!safe)
    for (let k = 0; k < 60; k++) {
      const mid = (lo + hi) / 2;
      if (monthlyPay(balanceAtReset, mid, remaining) <= target) lo = mid;
      else hi = mid;
    }
  return { resetYear, balanceAtReset, baseMonthly, rows, maxRatePct: safe ? null : monthlyPay(balanceAtReset, 0, remaining) > target ? 0 : lo };
}

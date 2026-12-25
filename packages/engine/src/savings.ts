import { calcPurchase } from './purchase';
import type { PurchaseInput, PurchaseResult, RuleSet } from './types';

export interface SavingsPlanInput {
  /** 매달 모으는 금액 (만원) */
  monthlySaving: number;
  /** 모은 돈의 연 수익률 (%) */
  annualReturnPct: number;
  /** 목표 집값의 연 상승률 (%) */
  priceGrowthPct: number;
  /** 연소득 상승률 (%). 월 저축액도 같은 비율로 늘어난다고 본다 */
  incomeGrowthPct: number;
  /** 최대 탐색 기간 (개월) */
  maxMonths?: number;
}

export interface SavingsPoint {
  month: number;
  cash: number;
  cashNeeded: number;
  price: number;
}

export interface SavingsPlan {
  /** 목표 달성까지 걸리는 개월 수. 기간 안에 안 되면 null */
  months: number | null;
  /** 달성 시점의 계산 결과 */
  atGoal: PurchaseResult | null;
  /** 연 단위 추이 (0개월 포함) */
  points: SavingsPoint[];
}

/**
 * 지금 현금에서 매달 저축하면 언제 목표 집을 살 수 있는지.
 * 매달 집값·소득을 올리고 대출 한도와 필요 현금을 다시 계산한다.
 */
export function savingsPlan(input: PurchaseInput, plan: SavingsPlanInput, rules: RuleSet): SavingsPlan {
  const maxMonths = plan.maxMonths ?? 360;
  const mr = Math.pow(1 + plan.annualReturnPct / 100, 1 / 12) - 1;
  let cash = input.cash;
  const points: SavingsPoint[] = [];

  for (let m = 0; m <= maxMonths; m++) {
    const t = m / 12;
    const price = input.price * Math.pow(1 + plan.priceGrowthPct / 100, t);
    const y = Math.floor(t);
    const incomeAt = (k: number) => input.annualIncome * Math.pow(1 + plan.incomeGrowthPct / 100, k);
    const growth = Math.pow(1 + plan.incomeGrowthPct / 100, y);
    // 해가 지나면 지난 소득도 한 해씩 밀린다 (올해 오른 소득이 내년에는 작년 소득)
    const past = [y >= 1 ? incomeAt(y - 1) : input.incomeBefore, y >= 2 ? incomeAt(y - 2) : y === 1 ? input.incomeBefore : input.incomeBefore2];
    const r = calcPurchase({ ...input, price, cash, annualIncome: incomeAt(y), incomeBefore: past[0], incomeBefore2: past[1] }, rules);
    if (m % 12 === 0) points.push({ month: m, cash, cashNeeded: r.cashNeeded, price });
    if (r.cashGap >= 0) {
      if (m % 12 !== 0) points.push({ month: m, cash, cashNeeded: r.cashNeeded, price });
      return { months: m, atGoal: r, points };
    }
    cash = cash * (1 + mr) + plan.monthlySaving * growth;
  }
  return { months: null, atGoal: null, points };
}

/**
 * 목표 집을 months개월 안에 사려면 매달 얼마를 모아야 하는지 (만원, 1만 단위 올림).
 * 지금 바로 살 수 있으면 0, 어떤 금액으로도 안 되면(기간이 1개월 미만 등) Infinity. 저축은 소득 상승률만큼 해마다 늘어난다고 본다 (savingsPlan과 같은 가정).
 */
export function requiredMonthlySaving(input: PurchaseInput, plan: Omit<SavingsPlanInput, 'monthlySaving' | 'maxMonths'>, months: number, rules: RuleSet): number {
  const within = (monthlySaving: number) => {
    const m = savingsPlan(input, { ...plan, monthlySaving, maxMonths: months }, rules).months;
    return m !== null && m <= months;
  };
  if (within(0)) return 0;
  // 위 끝: 모자라면 두 배씩 늘린다 (필요 현금이 무한히 커지지는 않으니 금방 닿는다)
  let hi = Math.max(10, Math.ceil(input.price / Math.max(1, months)));
  for (let i = 0; i < 40 && !within(hi); i++) hi *= 2;
  if (!within(hi)) return Infinity;
  let lo = 0;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (within(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

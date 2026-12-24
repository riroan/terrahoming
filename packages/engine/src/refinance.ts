export interface RefinanceInput {
  balance: number;
  remainingYears: number;
  oldRatePct: number;
  newRatePct: number;
  /** 기존 대출 중도상환수수료율 (%) — 남은 수수료 기간 비례분을 이미 반영한 값 */
  prepayFeePct: number;
  /** 새 대출 부대비용 (인지세·감정료 등, 만원) */
  newCosts: number;
}
export interface RefinanceResult {
  oldMonthly: number;
  newMonthly: number;
  monthlySaving: number;
  /** 남은 기간 동안 아끼는 이자 (비용 빼기 전) */
  interestSaving: number;
  upfront: number;
  netSaving: number;
  /** 비용을 회수하는 데 걸리는 개월 (남은 기간 안에 못 회수하면 null) */
  breakEvenMonths: number | null;
}

const pay = (b: number, rate: number, n: number) => {
  if (b <= 0 || n <= 0) return 0;
  const r = rate / 1200;
  return r === 0 ? b / n : (b * r) / (1 - Math.pow(1 + r, -n));
};

/** 남은 잔액을 같은 남은 기간으로 더 낮은 금리 대출로 갈아탈 때 */
export function refinance(i: RefinanceInput): RefinanceResult {
  const n = Math.max(1, Math.round(i.remainingYears * 12));
  const oldMonthly = pay(i.balance, i.oldRatePct, n);
  const newMonthly = pay(i.balance, i.newRatePct, n);
  const monthlySaving = oldMonthly - newMonthly;
  const interestSaving = monthlySaving * n;
  const upfront = (i.balance * i.prepayFeePct) / 100 + i.newCosts;
  return {
    oldMonthly,
    newMonthly,
    monthlySaving,
    interestSaving,
    upfront,
    netSaving: interestSaving - upfront,
    breakEvenMonths: monthlySaving > 0 && upfront <= interestSaving ? Math.ceil(upfront / monthlySaving) : null,
  };
}

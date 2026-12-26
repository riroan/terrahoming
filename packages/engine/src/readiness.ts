import type { PurchaseInput, PurchaseResult } from './types';
import { formatManwon, pctBeside } from './format';

export type ReadinessStage = 1 | 2 | 3 | 4 | 5;

export interface ReadinessCheck {
  id: 'debt' | 'seed' | 'cash' | 'buffer' | 'burden' | 'shock';
  label: string;
  ok: boolean;
  detail: string;
}

export interface Readiness {
  stage: ReadinessStage;
  title: string;
  /** 다음에 할 일 한 줄 */
  next: string;
  /** 필요 현금 대비 보유 현금 비율 (%) */
  cashProgressPct: number;
  checks: ReadinessCheck[];
  /** 고금리 빚을 갚으면 주담대 한도도 느는지 */
  debtLimits: boolean;
}

export const READINESS_STAGES: Record<ReadinessStage, string> = {
  1: '빚 정리',
  2: '종잣돈',
  3: '목표 근접',
  4: '살 수 있음',
  5: '준비 완료',
};

export interface ReadinessOptions {
  /** 지금 조건으로 받을 수 있는 정책대출이 있는지 (모르면 비워 둔다) */
  policyPossible?: boolean;
  /** 현금에 들어 있지만 잔금일보다 늦게 들어오는 돈 (만기가 늦은 전세 보증금, 먼저 살 때 기존 집 판 돈) */
  lateCash?: number;
  /** 잔금 후 남길 비상금, 월 상환액의 몇 달치 (기본 6) */
  bufferMonths?: number;
  /** 월 상환액이 월소득의 몇 %까지 괜찮은지 (기본 35) */
  maxBurdenPct?: number;
  /** 고금리로 보는 신용대출 금리 (기본 6%) */
  highRatePct?: number;
}

/**
 * 자산 준비 단계. 앞 단계의 조건을 못 채우면 그 단계에 머문다.
 * 1 빚 정리 → 2 종잣돈 (필요 현금의 50% 미만) → 3 목표 근접 (현금 부족) → 4 살 수 있음 (비상금·부담 미흡) → 5 준비 완료
 */
export function readiness(input: PurchaseInput, r: PurchaseResult, opts: ReadinessOptions = {}): Readiness {
  const bufferMonths = opts.bufferMonths ?? 6;
  const maxBurden = opts.maxBurdenPct ?? 35;
  const highRate = opts.highRatePct ?? 6;
  const monthlyIncome = input.annualIncome / 12;
  // 갚을 돈이 없으면(대출 없이 현금으로 사면) 소득이 없어도 부담은 0이다
  const share = (pay: number) => (pay <= 0 ? 0 : monthlyIncome > 0 ? (pay / monthlyIncome) * 100 : Infinity);
  const burden = share(r.monthlyPayment);
  const burdenShock = share(r.monthlyPaymentPlus2);
  const buffer = r.monthlyPayment * bufferMonths;
  // 잔금일에 없는 돈은 뺀 여유
  const late = Math.max(0, opts.lateCash ?? 0);
  const gap = r.cashGap - late;
  /** 돈은 되는데 날짜만 안 맞는다 */
  const onlyLate = gap < 0 && r.cashGap >= 0;
  const cashProgressPct = r.cashNeeded > 0 ? Math.min(100, (Math.max(0, input.cash) / r.cashNeeded) * 100) : 100;
  const highDebt = input.creditBalance > 0 && input.creditRatePct >= highRate;

  // DSR이 막고 있을 때만 빚을 갚으면 주담대가 는다 (LTV·총액 한도가 막으면 그대로)
  const debtLimits = highDebt && r.binding === 'dsr';

  const checks: ReadinessCheck[] = [
    {
      id: 'debt',
      label: '고금리 빚 없음',
      ok: !highDebt,
      detail: highDebt ? `금리 ${input.creditRatePct}% 신용대출 ${formatManwon(input.creditBalance)}원.${debtLimits ? ` 갚으면 ${r.policy ? 'DTI' : 'DSR'} 여유도 늘어나요.` : ''}` : '고금리 신용대출이 없어요.',
    },
    {
      id: 'seed',
      label: '필요 현금의 절반 이상',
      ok: cashProgressPct >= 50,
      detail: `필요 현금의 ${pctBeside(cashProgressPct, 50)}를 모았어요.`,
    },
    {
      id: 'cash',
      label: '잔금까지 현금 충분',
      ok: gap >= 0,
      detail: gap >= 0 ? '계약금·잔금·세금을 모두 낼 수 있어요.' : onlyLate ? `${formatManwon(late)}원이 잔금일 뒤에 들어와 그날 ${formatManwon(Math.round(-gap))}원이 모자라요.` : late > 0 ? `잔금일에는 ${formatManwon(Math.round(-gap))}원, 늦게 들어올 돈까지 더해도 ${formatManwon(Math.round(-r.cashGap))}원이 모자라요.` : `${formatManwon(-r.cashGap)}원이 모자라요.`,
    },
    {
      id: 'buffer',
      label: `잔금 후 비상금 ${bufferMonths}개월치`,
      // 늦게 들어올 돈은 잔금일의 비상금이 못 된다
      ok: gap >= buffer,
      detail: `${late > 0 && gap >= 0 && gap < buffer && r.cashGap >= buffer ? `잔금일에는 ${formatManwon(Math.round(gap))}원만 남고 ${formatManwon(late)}원은 나중에 들어와요. ` : ''}월 상환액 ${bufferMonths}개월치는 ${formatManwon(Math.round(buffer))}원이에요.`,
    },
    {
      id: 'burden',
      label: `월 상환 ≤ 월소득 ${maxBurden}%`,
      ok: burden <= maxBurden,
      detail: r.loan <= 0 ? '대출이 없어 갚을 돈이 없어요.' : Number.isFinite(burden) ? `지금 월소득의 ${pctBeside(burden, maxBurden)}예요.` : '소득이 없어요.',
    },
    {
      id: 'shock',
      label: '금리 2%p 올라도 월소득 40% 이내',
      ok: burdenShock <= 40,
      detail: r.loan <= 0 ? '대출이 없어 갚을 돈이 없어요.' : Number.isFinite(burdenShock) ? `그때 월소득의 ${pctBeside(burdenShock, 40)}예요.` : '소득이 없어요.',
    },
  ];
  const ok = (id: ReadinessCheck['id']) => checks.find((c) => c.id === id)!.ok;

  let stage: ReadinessStage;
  let next: string;
  if (!ok('debt')) {
    stage = 1;
    // 빚을 다 갚으면 비상금이 모자라는 경우
    next = gap >= 0 && gap - input.creditBalance < r.monthlyPayment * 6 ? '고금리 신용대출을 갚되, 월 상환액 6개월치는 비상금으로 남기세요.' : debtLimits ? '고금리 신용대출부터 갚으세요. 이자를 아끼고 주담대 한도도 늘어나요.' : '고금리 신용대출부터 갚아 이자를 아끼세요.';
  } else if (!ok('seed')) {
    stage = 2;
    next = '매달 저축액을 정해 종잣돈을 모으세요.';
  } else if (!ok('cash')) {
    stage = 3;
    next = onlyLate ? '돈은 되지만 일부가 잔금일 뒤에 들어와요. 날짜를 맞추거나 그만큼 따로 마련하세요.' : `${cashProgressPct >= 80 ? '조금 남았어요' : '절반은 넘게 모았어요'}. ${r.policy || opts.policyPossible === false ? '언제 살 수 있는지 보거나' : '정책대출 자격과'} 집값을 낮춘 대안을 비교해 보세요.`;
  } else if (!ok('buffer') || !ok('burden') || !ok('shock')) {
    stage = 4;
    next = '다만 여유가 빠듯해요. 매달 얼마가 남는지 보고 비상금이나 대출 금액을 조정하세요.';
  } else {
    stage = 5;
    next = '숫자로는 준비됐어요. 계약 전에 확인할 것을 챙기세요.';
  }
  return { stage, title: READINESS_STAGES[stage], next, cashProgressPct, checks, debtLimits };
}

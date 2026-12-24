import type { PurchaseResult } from './types';

export interface ScheduleOptions {
  /** 계약금 비율 (%) */
  depositPct: number;
  /** 중도금 비율 (%), 없으면 0 */
  middlePct: number;
  /** 계약일로부터 중도금까지 일수 */
  middleDays: number;
  /** 계약일로부터 잔금까지 일수 */
  balanceDays: number;
}

export const DEFAULT_SCHEDULE: ScheduleOptions = { depositPct: 10, middlePct: 0, middleDays: 30, balanceDays: 60 };

export interface ScheduleStep {
  id: 'deposit' | 'middle' | 'balance' | 'tax';
  label: string;
  /** 계약일 기준 경과 일수 */
  day: number;
  /** 이 단계에 매도인 등에게 내는 총액 */
  amount: number;
  /** 그중 대출로 내는 금액 */
  fromLoan: number;
  /** 그중 내 현금으로 내는 금액. 대출이 잔금보다 크면 음수 (남는 대출금이 나에게 온다) */
  fromCash: number;
  /** 이 단계까지 쓴 내 현금 누계 */
  cashUsedToDate: number;
  note: string;
}

export interface PurchaseSchedule {
  steps: ScheduleStep[];
  /** 대출이 나오기 전(잔금 전)까지 필요한 현금 */
  cashBeforeLoan: number;
  /** 각 단계에서 보유 현금이 모자라는 첫 단계 */
  firstShortfall: ScheduleStep['id'] | null;
}

/**
 * 매매 대금 일정. 주담대는 잔금일에 실행된다고 본다.
 * 취득세는 잔금일로부터 60일 안에 내야 하지만 보통 잔금일에 등기와 함께 낸다.
 * @param lateCash cash 중 잔금일에야 들어오는 돈 (돌려받을 전세 보증금 등). 계약금·중도금에는 쓸 수 없다.
 */
export function purchaseSchedule(r: PurchaseResult, cash: number, opts: ScheduleOptions = DEFAULT_SCHEDULE, lateCash = 0): PurchaseSchedule {
  const deposit = (r.price * opts.depositPct) / 100;
  const middle = (r.price * Math.min(opts.middlePct, 100 - opts.depositPct)) / 100;
  const balance = Math.max(0, r.price - deposit - middle);
  const steps: ScheduleStep[] = [];
  let used = 0;
  const push = (s: Omit<ScheduleStep, 'cashUsedToDate'>) => {
    used += s.fromCash;
    steps.push({ ...s, cashUsedToDate: used });
  };

  push({ id: 'deposit', label: '계약금', day: 0, amount: deposit, fromLoan: 0, fromCash: deposit, note: `매매가의 ${opts.depositPct}%. 가계약금을 먼저 보내는 경우가 많아요.` });
  if (middle > 0) {
    push({ id: 'middle', label: '중도금', day: opts.middleDays, amount: middle, fromLoan: 0, fromCash: middle, note: '중도금을 넣으면 매도인이 계약을 일방적으로 해제하기 어려워져요.' });
  }
  push({
    id: 'balance',
    label: '잔금',
    day: opts.balanceDays,
    amount: balance,
    fromLoan: r.loan,
    fromCash: balance - r.loan,
    note: '주담대가 이날 실행돼요. 소유권 이전 등기를 같은 날 진행해요.',
  });
  push({
    id: 'tax',
    label: `취득세·${r.costs.brokerage > 0 ? '중개보수·' : ''}법무비${r.costs.moving > 0 ? '·이사' : ''}${r.costs.interior > 0 ? '·인테리어' : ''}`,
    day: opts.balanceDays,
    amount: r.costs.total,
    fromLoan: 0,
    fromCash: r.costs.total,
    note: '취득세 신고·납부 기한은 잔금일로부터 60일이에요. 대출로는 낼 수 없어요.',
  });

  const early = cash - Math.max(0, lateCash);
  const firstShortfall = steps.find((s) => s.cashUsedToDate > (s.id === 'deposit' || s.id === 'middle' ? early : cash) + 1e-6)?.id ?? null;
  return { steps, cashBeforeLoan: deposit + middle, firstShortfall };
}

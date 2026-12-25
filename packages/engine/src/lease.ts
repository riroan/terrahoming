import { LEASE_RULES, type LeaseRules } from './rules/lease';

/** 'YYYY-MM-DD' (현지 날짜) */
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parse = (s: string) => new Date(`${s}T00:00:00`);
/** n개월 더한 날 (말일 넘치면 그 달 말일) */
export function addMonths(s: string, n: number): string {
  const d = parse(s);
  const day = d.getDate();
  const t = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
  t.setDate(Math.min(day, last));
  return iso(t);
}
export const daysBetween = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 86_400_000);

export interface LeaseTiming {
  /** 나간다고 알려야 하는 마지막 날 */
  noticeBy: string;
  /** 오늘부터 noticeBy까지 남은 일수 (지났으면 음수) */
  daysToNotice: number;
  /** 통지 기한이 지나 묵시적 갱신이 됐을 수 있으면, 오늘 해지를 알렸을 때 끝나는 날 */
  implicitEnd?: string;
  /** 만기일이 이미 지났는지 (아직 산다면 같은 조건으로 연장된 상태) */
  expired: boolean;
  /** 보증금을 돌려받는다고 볼 날 (기한 안이면 만기, 지났으면 implicitEnd) */
  refundOn: string;
  /** 잔금일 − 보증금 받는 날 (음수면 잔금일이 더 빨라 그날 보증금을 못 쓴다) */
  balanceMinusRefund?: number;
  /** 계약갱신요구권을 쓸 수 있는 첫날 (마지막 날은 noticeBy) */
  renewalFrom: string;
}

/**
 * 지금 사는 집의 만기와 새 집 잔금일 맞추기.
 * 통지 기한이 지났으면(이미 알렸을 수도 있지만 모르므로) 묵시적 갱신으로 보고 오늘 알렸을 때를 함께 보여 준다.
 */
export function leaseTiming(expiry: string, balanceDate: string | undefined, today: string, rules: LeaseRules = LEASE_RULES): LeaseTiming {
  const noticeBy = addMonths(expiry, -rules.noticeByMonths);
  const daysToNotice = daysBetween(today, noticeBy);
  const expired = today >= expiry;
  const implicitEnd = daysToNotice < 0 ? addMonths(today, rules.implicitTerminationMonths) : undefined;
  const refundOn = implicitEnd && implicitEnd > expiry ? implicitEnd : expiry;
  return {
    noticeBy,
    daysToNotice,
    renewalFrom: addMonths(expiry, -rules.renewalFromMonths),
    expired,
    ...(implicitEnd ? { implicitEnd } : {}),
    refundOn,
    ...(balanceDate ? { balanceMinusRefund: daysBetween(refundOn, balanceDate) } : {}),
  };
}

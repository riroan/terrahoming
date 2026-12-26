import { DEAL_RULES } from './rules/deal';
import { withBankLoan } from './loan';
import type { PresaleTerms, PurchaseInput, PurchaseResult } from './types';

export type { MiddleWay } from './types';

export interface PresaleStep {
  id: 'deposit' | 'middle' | 'interest' | 'balance' | 'tax';
  label: string;
  /** 계약일부터 며칠 뒤. 이자를 매달 내면 null (입주까지 나눠 낸다) */
  day: number | null;
  /** 내는 돈 */
  amount: number;
  fromLoan: number;
  fromCash: number;
  /** 이 단계까지 쓴 내 돈 */
  cashUsedToDate: number;
  /** 이 단계까지 모자란 내 돈 */
  short: number;
}

export interface PresaleSchedule {
  steps: PresaleStep[];
  /** 입주까지 개월 수 (반올림) */
  months: number;
  /** 중도금 중 대출로 내는 돈 */
  middleLoan: number;
  /** 중도금 대출 이자 합계 (무이자·내 돈이면 0) */
  middleInterest: number;
  /** 계약금 때 이미 모자란 돈 */
  shortAtContract: number;
  /** 가장 많이 모자란 돈 */
  maxShort: number;
  /** 어느 단계에서도 모자라지 않으려면 계약 뒤 매달 모아야 하는 돈 */
  monthlyToSave: number;
}

const MONTH_DAYS = 365.25 / 12;

/** 중도금을 회차로 나누고, 회차마다 대출로 내는 돈과 입주까지의 대출 이자를 낸다 */
export function presaleMiddle(price: number, o: PresaleTerms & { ratePct: number }) {
  const { untilMoveIn, firstMiddle, lastMiddle, middleCount } = DEAL_RULES.presaleTimeline;
  const depositPct = Math.min(100, Math.max(0, o.depositPct));
  const middle = (price * Math.min(100 - depositPct, Math.max(0, o.middlePct))) / 100;
  const months = Math.max(1, Math.round(o.days / MONTH_DAYS));
  const at = Array.from({ length: middleCount }, (_, k) => (firstMiddle + ((lastMiddle - firstMiddle) * k) / (middleCount - 1)) / untilMoveIn);
  // 한도가 모자라면 앞 회차부터 대출로 내고 뒤 회차는 내 돈으로 낸다
  const each = middle / middleCount;
  const middleLoan = o.way === 'cash' ? 0 : Math.min(middle, (price * Math.max(0, o.loanPct ?? 100)) / 100);
  const loanAt = at.map((_, k) => Math.min(each, Math.max(0, middleLoan - each * k)));
  const middleInterest =
    o.way === 'deferred' || o.way === 'monthly' ? Math.round(loanAt.reduce((sum, l, k) => sum + (l * Math.max(0, o.ratePct) * (1 - at[k]!) * (months / 12)) / 100, 0)) : 0;
  return { deposit: (price * depositPct) / 100, middle, months, at, each, middleLoan, loanAt, middleInterest };
}

/** 필요 현금에 더할 중도금 대출 이자 (분양이 아니거나 무이자면 0). 정책대출을 골라도 중도금 대출은 은행 금리고, 이자는 입주 때든 매달이든 내 돈으로 낸다 */
export const middleInterestOf = (input: PurchaseInput): number =>
  input.presale && input.presaleTerms && !input.noLoan ? presaleMiddle(input.price, { ...input.presaleTerms, ratePct: withBankLoan(input).ratePct }).middleInterest : 0;

/** 입주까지 매달 saving씩 모을 때 계약금부터 잔금까지 날짜마다 모자라지 않는 가장 비싼 분양가 (100만원 단위). upper보다 비싼 집은 보지 않는다 */
export function maxPresalePrice(at: (price: number) => { shortAtContract: number; monthlyToSave: number }, saving: number, upper: number): number {
  const fits = (k: number) => {
    const s = at(k * 100);
    return s.shortAtContract === 0 && s.monthlyToSave <= saving;
  };
  let lo = 0;
  let hi = Math.floor(upper / 100) + 1;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (fits(mid)) lo = mid;
    else hi = mid;
  }
  return lo * 100;
}

/**
 * 분양 대금을 내는 일정. 중도금은 같은 금액으로 나눠 같은 간격으로 내고, 첫 회와 마지막 회의 자리는 규칙(presaleTimeline)을 따른다.
 * 입주 때 주담대로 잔금을 내고 중도금 대출을 갚는다. 주담대는 그때 낼 돈까지만 쓴다.
 */
export function presaleSchedule(
  r: Pick<PurchaseResult, 'price' | 'loan' | 'costs'>,
  /** 입주 때 쓸 수 있는 돈 전부 */
  cash: number,
  o: PresaleTerms & { ratePct: number },
  /** 그중 입주 때에야 들어오는 돈 (돌려받을 보증금, 기존 집 판 돈) */
  lateCash = 0,
): PresaleSchedule {
  const { deposit, middle, months, at, each, middleLoan, loanAt, middleInterest } = presaleMiddle(r.price, o);

  const early = cash - Math.max(0, lateCash);
  const steps: PresaleStep[] = [];
  let used = 0;
  const push = (s: Omit<PresaleStep, 'cashUsedToDate' | 'short'>, have: number) => {
    used += s.fromCash;
    steps.push({ ...s, cashUsedToDate: used, short: Math.max(0, Math.round(used - have)) });
  };
  push({ id: 'deposit', label: '계약금', day: 0, amount: deposit, fromLoan: 0, fromCash: deposit }, early);
  if (middle > 0)
    at.forEach((x, k) => {
      const fromLoan = loanAt[k]!;
      push({ id: 'middle', label: `중도금 ${k + 1}회`, day: Math.round(o.days * x), amount: each, fromLoan, fromCash: each - fromLoan }, early);
    });
  if (o.way === 'monthly' && middleInterest > 0) push({ id: 'interest', label: '중도금 대출 이자', day: null, amount: middleInterest, fromLoan: 0, fromCash: middleInterest }, early);
  // 입주 때: 잔금 + 중도금 대출 원금 (+ 미뤄 둔 이자)
  const due = r.price - deposit - middle + middleLoan;
  const balance = due + (o.way === 'deferred' ? middleInterest : 0);
  const loan = Math.min(r.loan, due);
  push({ id: 'balance', label: middleLoan > 0 ? '잔금과 중도금 대출 갚기' : '잔금', day: o.days, amount: balance, fromLoan: loan, fromCash: balance - loan }, cash);
  push({ id: 'tax', label: '취득세·법무비 등', day: o.days, amount: r.costs.total, fromLoan: 0, fromCash: r.costs.total }, cash);

  return {
    steps,
    months,
    middleLoan,
    middleInterest,
    shortAtContract: steps[0]!.short,
    maxShort: Math.max(...steps.map((s) => s.short)),
    // 날짜는 하루 단위로 반올림했으니 하루쯤 모자라도 그 달로 센다
    monthlyToSave: Math.max(0, ...steps.filter((s) => s.day !== 0).map((s) => Math.ceil(s.short / Math.max(1, Math.floor((s.day ?? o.days) / MONTH_DAYS + 0.05))))),
  };
}

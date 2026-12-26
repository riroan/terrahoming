'use client';

import { addMonths, DEAL_RULES, type MiddleWay, type PresaleTerms, type PurchaseInput, type Region } from '@terrahoming/engine';
import { peekKept, putKept, useKept } from './kept';

export const PRESALE_WAYS: MiddleWay[] = ['deferred', 'free', 'monthly', 'cash'];

/** 분양 조건을 넣기 전의 흔한 조건 (이자후불제) */
export const DEFAULT_PRESALE_TERMS: PresaleTerms = { days: Math.round((DEAL_RULES.presaleTimeline.untilMoveIn * 365.25) / 12), depositPct: DEAL_RULES.presaleDepositPct, middlePct: DEAL_RULES.presaleMiddlePct, way: 'deferred' };

/** 공유 링크·저장한 조건에서 온 분양 조건. 비율이 100%를 넘는 등 깨진 값이면 쓰지 않는다 */
export function cleanTerms(t: unknown): PresaleTerms | undefined {
  if (!t || typeof t !== 'object') return undefined;
  const v = t as Record<string, unknown>;
  const num = (k: string, max: number) => typeof v[k] === 'number' && (v[k] as number) >= 0 && (v[k] as number) <= max;
  const ok = num('days', 36_500) && num('depositPct', 100) && num('middlePct', 100) && (v.loanPct === undefined || num('loanPct', 100));
  return ok && PRESALE_WAYS.includes(v.way as MiddleWay) ? (t as PresaleTerms) : undefined;
}

/** 이자를 넣기 전에 저장한 분양 조건은 흔한 조건(이자후불제)으로 채운다 */
export const withPresaleTerms = (i: PurchaseInput): PurchaseInput =>
  i.presale ? { ...i, presaleTerms: cleanTerms(i.presaleTerms) ?? { ...DEFAULT_PRESALE_TERMS, loanPct: DEAL_RULES.presaleMiddleLoanPct[i.region] } } : i;

type KeptTerms = Array<[string, number | string | undefined]>;
/** 다른 조건을 열 때 그 분양 조건도 넣는다. 돌려주는 함수를 부르면 넣기 전으로 돌아간다 */
export function putPresaleTerms(t: Omit<PresaleTerms, 'days'>, region: Region): () => void {
  const put: KeptTerms = [
    ['presale.deposit', t.depositPct],
    ['presale.middle', t.middlePct],
    ['presale.way', t.way],
    [`presale.loanPct${DEAL_RULES.presaleMiddleLoanPct[region]}`, t.loanPct],
  ];
  const before: KeptTerms = put.map(([k]) => [k, peekKept(k) as number | string | undefined]);
  const all = (list: KeptTerms) => list.forEach(([k, v]) => putKept(k, v));
  all(put);
  return () => all(before);
}

/** 분양 대금 비율과 중도금 내는 방식: '돈 내는 일정'에서 고친 값을 결과 카드도 같이 쓴다 */
/** noLoan: 대출 없이 사면 중도금도 내 돈으로 낸다 (고른 방식은 지우지 않는다) */
export function usePresaleTerms(region: Region, noLoan = false) {
  const [depositPct, setDeposit] = useKept('presale.deposit', DEAL_RULES.presaleDepositPct);
  const [middlePct, setMiddle] = useKept('presale.middle', DEAL_RULES.presaleMiddlePct);
  const [way, setWay] = useKept<MiddleWay>('presale.way', 'deferred', PRESALE_WAYS);
  // 손대지 않으면 지역을 따라간다 (규제지역은 분양가의 40%까지). 한도가 다른 지역으로 옮기면 앞 지역에서 고친 값을 쓰지 않는다
  const usualLoanPct = DEAL_RULES.presaleMiddleLoanPct[region];
  const [loanPct, setLoanPct] = useKept(`presale.loanPct${usualLoanPct}`, usualLoanPct);
  return { depositPct, setDeposit, middlePct, setMiddle, way: noLoan ? ('cash' as const satisfies MiddleWay) : way, setWay, usualLoanPct, loanPct, setLoanPct };
}

/** 계약부터 입주까지 날수. 입주일을 모르거나 계약일보다 앞서면 흔한 기간으로 본다 */
export function presaleDays(contract: string, moveIn: string): number {
  if (!contract) return Math.round((DEAL_RULES.presaleTimeline.untilMoveIn * 365.25) / 12);
  const until = (d: string) => Math.round((Date.parse(d) - Date.parse(contract)) / 86_400_000);
  const gap = moveIn ? until(moveIn) : 0;
  return gap > 0 ? gap : until(addMonths(contract, DEAL_RULES.presaleTimeline.untilMoveIn));
}

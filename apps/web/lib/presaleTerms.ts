'use client';

import { addMonths, DEAL_RULES, type MiddleWay, type PresaleTerms, type Region } from '@terrahoming/engine';
import { useKept } from './kept';

export const PRESALE_WAYS: MiddleWay[] = ['deferred', 'free', 'monthly', 'cash'];

/** 분양 조건을 넣기 전의 흔한 조건 (이자후불제) */
export const DEFAULT_PRESALE_TERMS: PresaleTerms = { days: Math.round((DEAL_RULES.presaleTimeline.untilMoveIn * 365.25) / 12), depositPct: DEAL_RULES.presaleDepositPct, middlePct: DEAL_RULES.presaleMiddlePct, way: 'deferred' };

/** 분양 대금 비율과 중도금 내는 방식: '돈 내는 일정'에서 고친 값을 결과 카드도 같이 쓴다 */
export function usePresaleTerms(region: Region) {
  const [depositPct, setDeposit] = useKept('presale.deposit', DEAL_RULES.presaleDepositPct);
  const [middlePct, setMiddle] = useKept('presale.middle', DEAL_RULES.presaleMiddlePct);
  const [way, setWay] = useKept<MiddleWay>('presale.way', 'deferred', PRESALE_WAYS);
  // 손대지 않으면 지역을 따라간다 (규제지역은 분양가의 40%까지). 한도가 다른 지역으로 옮기면 앞 지역에서 고친 값을 쓰지 않는다
  const usualLoanPct = DEAL_RULES.presaleMiddleLoanPct[region];
  const [loanPct, setLoanPct] = useKept(`presale.loanPct${usualLoanPct}`, usualLoanPct);
  return { depositPct, setDeposit, middlePct, setMiddle, way, setWay, usualLoanPct, loanPct, setLoanPct };
}

/** 계약부터 입주까지 날수. 입주일을 모르거나 계약일보다 앞서면 흔한 기간으로 본다 */
export function presaleDays(contract: string, moveIn: string): number {
  if (!contract) return Math.round((DEAL_RULES.presaleTimeline.untilMoveIn * 365.25) / 12);
  const until = (d: string) => Math.round((Date.parse(d) - Date.parse(contract)) / 86_400_000);
  const gap = moveIn ? until(moveIn) : 0;
  return gap > 0 ? gap : until(addMonths(contract, DEAL_RULES.presaleTimeline.untilMoveIn));
}

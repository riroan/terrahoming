import { calcLoanLimit, lowMidOk, maxTermOf } from './loan';
import { formatManwon } from './format';
import { maxAffordablePrice } from './purchase';
import type { LimitKind, PurchaseInput, RuleSet } from './types';

export interface Lever {
  id: 'fixedRate' | 'periodicRate' | 'repayCredit' | 'halfCredit' | 'longerTerm' | 'nonBank' | 'incomeUp' | 'lowMid';
  label: string;
  /** 이 방법을 쓸 때의 대가나 주의점 */
  caveat: string;
  /** 바꾼 뒤의 대출 한도 */
  loan: number;
  /** 지금보다 늘어나는 한도 */
  gain: number;
  /** 바꾼 뒤 한도를 결정하는 규제 */
  binding: LimitKind;
  /** 이 방법에 드는 현금 (신용대출 상환액 등) */
  cashCost: number;
}

/**
 * 한도를 늘릴 수 있는 방법을 하나씩 적용해 본다.
 * 한도가 늘어나는 방법만, 늘어나는 금액이 큰 순서로 돌려준다. 2금융권은 항상 마지막.
 * @param reverse '얼마짜리까지 되나'면 집값을 못 박지 않고, 방법마다 살 수 있는 가장 비싼 집에서 받을 대출을 견준다 (드는 현금도 뺀다)
 */
export function findLevers(input: PurchaseInput, rules: RuleSet, reverse = false): Lever[] {
  const limitOf = (x: PurchaseInput) => (reverse ? maxAffordablePrice(x, rules) : calcLoanLimit(x, rules));
  const base = limitOf(input);
  const out: Lever[] = [];
  const tryLever = (id: Lever['id'], label: string, caveat: string, patch: Partial<PurchaseInput>, cashCost = 0) => {
    const r = limitOf({ ...input, ...patch, cash: input.cash - cashCost });
    const gain = r.loan - base.loan;
    if (gain > 0) out.push({ id, label, caveat, loan: r.loan, gain, binding: r.binding, cashCost });
  };

  if (input.rateType !== 'fixed') {
    tryLever('fixedRate', '전 기간 고정금리로 바꾸기', '스트레스 가산이 없어지지만 보통 금리가 더 높아요.', { rateType: 'fixed' });
  }
  if (input.rateType === 'variable' || input.rateType === 'mixed') {
    tryLever('periodicRate', '주기형 금리로 바꾸기', '금리가 5년마다 바뀌어요. 스트레스 가산이 혼합형보다 작아요.', { rateType: 'periodic' });
  }
  if (input.creditBalance > 0) {
    tryLever('repayCredit', '신용대출 모두 갚기', '갚는 만큼 보유 현금이 줄어들어요.', { creditBalance: 0 }, input.creditBalance);
    if (input.creditBalance >= 2_000) {
      const half = Math.round(input.creditBalance / 2);
      tryLever('halfCredit', '신용대출 절반 갚기', '갚는 만큼 보유 현금이 줄어들어요.', { creditBalance: input.creditBalance - half }, half);
    }
  }
  if (!input.lowMid && lowMidOk({ ...input, lowMid: true }, rules)) {
    const m = rules.lowMidLtv;
    tryLever('lowMid', `서민·실수요자 우대(LTV ${m.pct}%) 받기`, `무주택 세대주이고 부부합산 연소득이 ${formatManwon(m.maxIncome)} 이하일 때만 돼요. 집값은 ${formatManwon(m.maxPrice)}까지예요.`, { lowMid: true });
  }
  const maxTerm = maxTermOf(input, rules);
  if (input.termYears < maxTerm) {
    tryLever('longerTerm', `만기를 ${maxTerm}년으로 늘리기`, '월 상환액은 줄지만 전체 이자는 늘어나요.', { termYears: maxTerm });
  }
  if (input.lender === 'bank') {
    tryLever('nonBank', '2금융권(DSR 50%) 이용하기', '금리가 은행보다 높은 경우가 많아 총이자를 꼭 비교해야 해요.', { lender: 'nonBank' });
  }
  tryLever('incomeUp', '소득 10% 늘리기 (부부 합산, 연봉 인상)', '부부 합산 소득을 인정받으려면 공동 차주가 되어야 할 수 있어요.', {
    annualIncome: Math.round(input.annualIncome * 1.1),
    // 부부 소득을 합치는 경우처럼 지난 소득도 같이 는 것으로 본다 (소득이 급히 오른 것으로 보여 한도가 줄지 않게)
    incomeBefore: Math.round((input.incomeBefore ?? 0) * 1.1),
    incomeBefore2: Math.round((input.incomeBefore2 ?? 0) * 1.1),
  });

  // 2금융권은 금리 부담이 커서 늘어나는 금액과 관계없이 마지막에 보여준다.
  const last = (l: Lever) => (l.id === 'nonBank' ? 1 : 0);
  return out.sort((a, b) => last(a) - last(b) || b.gain - a.gain);
}

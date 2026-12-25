import { purchaseCosts } from './costs';
import { annualPayment, calcLoanLimit } from './loan';
import { monthlyAfterRateChange } from './rateShock';
import { DEAL_RULES } from './rules/deal';
import type { PurchaseInput, PurchaseResult, RuleSet } from './types';

/**
 * 분양 대금 나눠 내기: 계약 때 계약금(내 돈), 중도금(보통 집단대출), 입주 때 잔금(주담대 + 남은 내 돈).
 * 입주 때 내 돈 = 필요한 총 현금 − 이미 낸 계약금 (취득세 등 부대비용 포함).
 * middleInterest: 이자후불제라면 입주 때 함께 내는 중도금 대출 이자 어림 (무이자 공고면 0이라 합계에는 넣지 않는다)
 */
export function presalePlan(
  r: Pick<PurchaseResult, 'price' | 'cashNeeded'>,
  ratePct = 0,
  rules: Pick<typeof DEAL_RULES, 'presaleDepositPct' | 'presaleMiddlePct' | 'presaleMiddleYears'> = DEAL_RULES,
) {
  const deposit = Math.round((r.price * rules.presaleDepositPct) / 100);
  const middle = Math.round((r.price * rules.presaleMiddlePct) / 100);
  const middleInterest = Math.round((middle * ratePct * rules.presaleMiddleYears) / 100);
  return { deposit, middle, balance: r.price - deposit - middle, cashAtMoveIn: Math.max(0, r.cashNeeded - deposit), middleInterest };
}

/** 특정 매매가로 살 때의 대출 한도, 부대비용, 필요 현금, 월 상환액 */
export function calcPurchase(input: PurchaseInput, rules: RuleSet): PurchaseResult {
  const limit = calcLoanLimit(input, rules);
  const costs = purchaseCosts(input.price, input, rules);
  const cashNeeded = input.price - limit.loan + costs.total;
  const monthlyPayment = annualPayment(limit.loan, input.ratePct, limit.termYears) / 12;
  return {
    ...limit,
    price: input.price,
    costs,
    cashNeeded,
    cashGap: input.cash - cashNeeded,
    monthlyPayment,
    // 만기까지 고정이면 시장 금리가 올라도 그대로고, 혼합·주기형은 5년 뒤 남은 대출에 붙는다
    monthlyPaymentPlus2: input.rateType === 'fixed' ? monthlyPayment : monthlyAfterRateChange(limit.loan, input.ratePct, limit.termYears, input.rateType, 2),
  };
}

/**
 * 보유 현금과 소득으로 살 수 있는 최대 매매가 (100만원 단위 내림).
 * 필요 현금은 매매가에 대해 단조 증가하지 않을 수 있어(총액 한도 구간 경계),
 * 이분 탐색 후 경계 아래쪽을 한 번 더 확인한다.
 */
export function maxAffordablePrice(
  input: Omit<PurchaseInput, 'price'>,
  rules: RuleSet,
  upper = 1_000_000,
): PurchaseResult {
  const at = (price: number) => calcPurchase({ ...input, price }, rules);
  const fits = (price: number) => at(price).cashGap >= 0;

  let best = 0;
  // 구간 경계마다 필요 현금이 뛰므로 경계로 나뉜 각 구간에서 따로 탐색하고 가장 큰 값을 고른다.
  const bounds = [0, ...rules.capTiers.map(([p]) => p).filter((p): p is number => p !== null), upper];
  for (let i = 0; i < bounds.length - 1; i++) {
    let lo = bounds[i]!;
    let hi = bounds[i + 1]!;
    if (!fits(lo)) continue;
    for (let k = 0; k < 60 && hi - lo > 1; k++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) lo = mid;
      else hi = mid;
    }
    best = Math.max(best, lo);
  }
  // 100만원 단위로 내리면 대출(역시 100만원 단위 내림)이 더 줄어 현금이 모자랄 수 있어, 맞을 때까지 한 단위씩 내린다
  // (거꾸로 대출이 한 단위 늘며 한두 단위 비싼 집이 맞기도 해서 조금 위에서 시작한다)
  let price = Math.min(upper, Math.floor(best / 100) * 100 + 300);
  for (let k = 0; k < 23 && price > 0 && !fits(price); k++) price -= 100;
  return at(Math.max(0, price));
}

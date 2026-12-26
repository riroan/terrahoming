import { purchaseCosts } from './costs';
import { annualPayment, calcLoanLimit, lowMidOk, withBankLoan } from './loan';
import { middleInterestOf } from './presaleSchedule';
import { monthlyAfterRateChange } from './rateShock';
import type { PurchaseInput, PurchaseResult, RuleSet } from './types';

/** 특정 매매가로 살 때의 대출 한도, 부대비용, 필요 현금, 월 상환액 */
export function calcPurchase(input: PurchaseInput, rules: RuleSet): PurchaseResult {
  const limit = calcLoanLimit(input, rules);
  const costs = purchaseCosts(input.price, input, rules);
  const middleInterest = middleInterestOf(input);
  const cashNeeded = input.price - limit.loan + costs.total + middleInterest;
  const monthlyPayment = annualPayment(limit.loan, input.ratePct, limit.termYears) / 12;
  // 화면은 만원까지만 보이니 만원이 안 되는 차이로 모자란다고 하지 않는다 (-0은 0으로)
  const gap = input.cash - cashNeeded;
  return {
    ...limit,
    price: input.price,
    costs,
    cashNeeded,
    middleInterest,
    cashGap: Math.abs(gap) < 0.5 ? 0 : gap,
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

  // 정책대출은 집값 상한을 넘으면 대출이 없어지고, 디딤돌은 방공제가 붙는 집값이 따로 있다
  const p = input.policyLoan && at(0).policy;
  const policyBounds = p ? [p.priceLimit, p.product.roomDeduction?.exempt.price ?? null] : [];
  let best = 0;
  // 구간 경계마다 필요 현금이 뛰므로 경계로 나뉜 각 구간에서 따로 탐색하고 가장 큰 값을 고른다.
  const bounds = [0, ...rules.capTiers.map(([p]) => p), lowMidOk(input, rules) ? rules.lowMidLtv.maxPrice : null, ...policyBounds, upper]
    .filter((p): p is number => p !== null && p <= upper)
    .sort((a, b) => a - b);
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

export interface PriceWall {
  /** 한도가 바뀌는 집값 (이 값까지는 살 수 있다) */
  price: number;
  /** 무엇이 줄어드나: 총액 한도(만원), LTV(%), 또는 정책대출 자격이 없어진다 */
  kind: 'cap' | 'ltv' | 'policy';
  /** 그 값까지의 한도와 그 위의 한도 (policy면 둘 다 0) */
  below: number;
  above: number;
  /** 바로 위 집값(100만원 비싼 집)을 사려면 있어야 하는 현금 */
  cashToPass: number;
}

/** 최대 매매가가 총액 한도 구간 끝(예: 15억)에 걸려, 현금이 남아도 더 비싼 집을 못 사는 상태인지 */
export function priceWall(input: Omit<PurchaseInput, 'price'>, maxPrice: number, rules: RuleSet): PriceWall | null {
  const policy = input.policyLoan && calcPurchase({ ...input, price: maxPrice }, rules).policy;
  if (policy) return policy.eligible && policy.priceLimit === maxPrice ? { price: maxPrice, kind: 'policy', below: 0, above: 0, cashToPass: calcPurchase({ ...input, price: maxPrice + 100 }, rules).cashNeeded } : null;
  const i = rules.capTiers.findIndex(([p]) => p === maxPrice);
  const next = rules.capTiers[i + 1];
  const ltv = lowMidOk(input, rules) && maxPrice === rules.lowMidLtv.maxPrice;
  if (!ltv && (i < 0 || !next || !rules.capRegions.includes(input.region))) return null;
  const cashToPass = calcPurchase({ ...input, price: maxPrice + 100 }, rules).cashNeeded;
  // 구간이 아니라 현금이 막고 있으면 (한 칸 위가 대출이 줄어 비싸진 게 아니면) 벽이 아니다
  if (cashToPass - calcPurchase({ ...input, price: maxPrice }, rules).cashNeeded < 1_000) return null;
  return ltv
    ? { price: maxPrice, kind: 'ltv', below: rules.lowMidLtv.pct, above: rules.ltv[input.region][input.owner], cashToPass }
    : { price: maxPrice, kind: 'cap', below: rules.capTiers[i]![1], above: next![1], cashToPass };
}

/**
 * 대출 심사는 잔금 무렵 규칙을 따른다. 잔금일 규칙(closing)이 100만원 넘게 불리하면 그 규칙을, 아니면 오늘 규칙을 쓴다.
 * 이 집의 대출은 LTV에 걸려 그대로여도 살 수 있는 최대 집값이나 은행 대출 한도는 줄 수 있으니, 셋 중 하나라도 불리하면 모두 잔금일 규칙으로 본다 (화면마다 규칙이 갈리지 않게).
 * cut: 오늘 규칙보다 줄어드는 만큼. headline이 'price'면 최대 매매가, 'loan'이면 대출
 */
export function rulesAtClosing(today: RuleSet, closing: RuleSet | null, input: PurchaseInput, headline: 'loan' | 'price' = 'loan'): { rules: RuleSet; cut: number } {
  if (!closing || input.presale) return { rules: today, cut: 0 };
  const { price: _price, ...rest } = input;
  const bank: PurchaseInput = { ...withBankLoan(input), noLoan: undefined };
  const drop = (f: (r: RuleSet) => number) => {
    const d = f(today) - f(closing);
    return d >= 100 ? d : 0;
  };
  const cuts = { loan: drop((r) => calcPurchase(input, r).loan), price: drop((r) => maxAffordablePrice(rest, r).price) };
  return cuts.loan || cuts.price || drop((r) => calcPurchase(bank, r).loan) ? { rules: closing, cut: cuts[headline] } : { rules: today, cut: 0 };
}

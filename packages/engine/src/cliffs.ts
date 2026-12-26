import { calcPurchase } from './purchase';
import type { PurchaseInput, RuleSet } from './types';

export interface PriceCliff {
  /** 이 값 이하로 맞추면 (만원, 억 단위로 끊긴 경계) */
  price: number;
  /** 지금 매매가에서 깎아야 하는 금액 */
  drop: number;
  /** 경계 바로 위와 비교해 대출이 얼마나 늘어나나 (총액 한도 구간 등) */
  loanJump: number;
  /** 경계 바로 위와 비교해 부대비용(취득세·중개보수 등)이 얼마나 줄어드나 */
  costJump: number;
  /** 지금 매매가 대비 부대비용이 모두 얼마나 줄어드나 */
  costSaved: number;
  /** 지금 매매가 대비 필요한 현금이 얼마나 줄어드나 */
  cashSaved: number;
}

/** 한 번에 훑는 최대 칸 수 */
const MAX_STEPS = 100;

/**
 * 매매가를 조금만 깎으면 대출 한도나 부대비용이 계단식으로 바뀌는 경계를 찾는다.
 * 규제·세금 경계는 억 단위로 끊기므로, 지금 매매가 아래 maxDropPct% 안의 억 단위 값마다
 * 경계 바로 위(1만원 더 비싼 값)와 비교해 불연속인 곳만 돌려준다.
 */
export function priceCliffs(input: PurchaseInput, rules: RuleSet, maxDropPct = 10, step = 10_000): PriceCliff[] {
  const price = input.price;
  if (!(price > step)) return [];
  const now = calcPurchase(input, rules);
  const out: PriceCliff[] = [];
  // 잘못 이어 친 90조 같은 값에서 수십만 번 돌지 않게 훑는 칸 수를 묶는다 (100칸 = 100억, 실제 집값에는 닿지 않는다)
  const lowest = Math.max(price * (1 - maxDropPct / 100), price - MAX_STEPS * step);
  for (let t = Math.ceil(price / step) * step; t >= lowest && t > 0; t -= step) {
    // 경계가 '이하'(t까지 낮은 쪽)인지 '미만'(t부터 높은 쪽)인지 둘 다 본다
    for (const low of [t, t - 1]) {
      if (low >= price || low < lowest) continue;
      const at = calcPurchase({ ...input, price: low }, rules);
      const above = calcPurchase({ ...input, price: low + 1 }, rules);
      const loanJump = at.loan - above.loan;
      const costJump = above.costs.total - at.costs.total;
      // 1만원 차이에 1만원보다 크게 바뀌면 계단이다 (비례해서 바뀌는 건 뺀다)
      if (loanJump > 1 || costJump > 1) {
        out.push({ price: low, drop: price - low, loanJump, costJump, costSaved: now.costs.total - at.costs.total, cashSaved: now.cashNeeded - at.cashNeeded });
        break;
      }
    }
  }
  return out;
}

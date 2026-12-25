import { GIFT_2026, type GiftRules } from './rules/gift';
import type { TaxRules } from './rules/tax';
import { capitalGainsOnSale, holdingTax, progressive, type HoldingTaxOptions, type SaleInput } from './tax';

/**
 * 부부가 한 채를 살 때 단독명의와 공동명의의 세금 비교.
 * 취득세와 재산세는 집 전체로 매겨 나누므로 명의와 상관없이 같다. 다른 것은 종부세·양도세·(돈을 낸 만큼과 지분이 다를 때) 증여세다.
 */

/** 공동명의 1주택의 보유세. 종부세는 각자 내는 방식과 한 사람 이름으로 보는 특례 중 적은 쪽 (2027년부터 국세청이 견줘 고지, 그 전에는 9월에 신청) */
export function jointHoldingTax(price: number, assessedRatioPct: number | undefined, rules: TaxRules, opts: HoldingTaxOptions, sharePct: number): number {
  const one = holdingTax(price, assessedRatioPct, rules, opts);
  const c = rules.comprehensive;
  const p = rules.property;
  const topRate = p.standard[p.standard.length - 1]!.ratePct;
  const deduction = opts.resident ? c.jointDeduction.resident : c.jointDeduction.other;
  const each = [sharePct / 100, 1 - sharePct / 100].reduce((sum, share) => {
    if (c.jointThreshold !== undefined && one.assessed * share <= c.jointThreshold) return sum;
    const base = Math.max(0, ((one.assessed * share - deduction) * c.fairRatioPct) / 100);
    // 재산세 중복분은 자기 지분의 재산세 안에서 뺀다. 고령자·장기보유 세액공제는 특례를 고를 때만 있다
    const credit = Math.min(one.property.tax * share, (base * one.property.fairRatioPct * topRate) / 10_000);
    return sum + Math.max(0, progressive(base, c.brackets) - credit) * (1 + c.ruralPct / 100);
  }, 0);
  return one.property.total + Math.min(each, one.comprehensive.total);
}

/** 공동명의로 팔 때 양도세(지방소득세 포함) 합계: 차익을 지분대로 나누고 기본공제와 누진세율을 각자 쓴다 */
export function jointSaleTax(sale: SaleInput, rules: TaxRules, sharePct: number): number {
  const r = capitalGainsOnSale(sale, rules);
  const cg = rules.capitalGains;
  const reside = Math.min(sale.resideYears, sale.holdYears);
  const lr = cg.longResident;
  const basic = lr && r.exemptFailReason === null && reside >= lr.minResideYears && sale.salePrice <= lr.maxSalePrice ? lr.basicDeduction : cg.basicDeduction;
  return [sharePct / 100, 1 - sharePct / 100].reduce((sum, share) => {
    const gain = r.taxableGain * share;
    // 공제 한도가 사람마다인지 집마다인지 확인하지 못해, 적게 깎이는 쪽(한도도 지분대로)으로 본다
    const ltd = Math.min((gain * r.ltdPct) / 100, cg.ltdMaxAmount === undefined ? Infinity : cg.ltdMaxAmount * share);
    const base = Math.max(0, gain - ltd - basic);
    const tax =
      sale.holdYears < 1 ? (base * cg.shortTermPct.underOne) / 100 : sale.holdYears < 2 ? (base * cg.shortTermPct.underTwo) / 100 : progressive(base, cg.brackets);
    return sum + tax * (1 + cg.localTaxPct / 100);
  }, 0);
}

export interface OwnershipInput {
  price: number;
  /** 취득세·중개보수·법무 등 살 때 드는 돈 (인테리어 제외) */
  costs: number;
  loan: number;
  /** 배우자 지분 (%) */
  sharePct: number;
  /** 배우자가 보태는 현금 */
  spouseCash: number;
  /** 대출 중 배우자가 갚는 몫 (%) */
  spouseLoanPct: number;
  /** 몇 년 뒤 파나 */
  years: number;
  priceGrowthPct: number;
  /** 없으면 해마다 그때 시세 구간의 기본값 */
  assessedRatioPct?: number;
  resident: boolean;
  /** 살 때 조정대상지역 */
  adjusted: boolean;
  age?: number;
  /** k번째 해(0부터)의 보유세 규칙과 파는 날의 양도세 규칙 */
  holdingRules: (k: number) => TaxRules;
  saleRules: TaxRules;
}

export interface OwnershipCost {
  /** 보유세 합계 (재산세 + 종부세) */
  holding: number;
  sale: number;
  /** 배우자끼리 준 것으로 보는 돈과 그 증여세. toSpouse면 내가 배우자에게 */
  gift: { amount: number; toSpouse: boolean; tax: number };
  total: number;
}

export interface OwnershipCompare {
  salePrice: number;
  single: OwnershipCost;
  joint: OwnershipCost;
  /** 공동명의가 적게 내는 돈 (음수면 더 낸다) */
  jointSaves: number;
}

export function ownershipCompare(i: OwnershipInput, giftRules: GiftRules = GIFT_2026): OwnershipCompare {
  const years = Math.max(1, Math.round(i.years));
  const share = Math.max(0, Math.min(100, i.sharePct));
  const priceAt = (k: number) => i.price * Math.pow(1 + Math.max(-99, i.priceGrowthPct) / 100, k);
  const total = i.price + i.costs;
  const loan = Math.min(i.loan, total);
  // 배우자가 낸 돈 = 보탠 현금(드는 현금까지만) + 배우자가 갚는 대출
  const spousePaid = Math.min(Math.max(0, i.spouseCash), total - loan) + (loan * i.spouseLoanPct) / 100;
  const giftOf = (sharePct: number) => {
    const diff = (total * sharePct) / 100 - spousePaid;
    const amount = Math.abs(diff);
    const tax = progressive(Math.max(0, amount - giftRules.deduction.spouse), giftRules.brackets) * (1 - giftRules.filingCreditPct / 100);
    return { amount, toSpouse: diff > 0, tax };
  };
  let one = 0;
  let two = 0;
  for (let k = 0; k < years; k++) {
    const opts = { age: i.age === undefined ? undefined : i.age + k, holdYears: k, resident: i.resident };
    const rules = i.holdingRules(k);
    one += holdingTax(priceAt(k), i.assessedRatioPct, rules, opts).total;
    two += jointHoldingTax(priceAt(k), i.assessedRatioPct, rules, opts, share);
  }
  const salePrice = priceAt(years);
  const sale: SaleInput = { salePrice, acquisitionCost: total, holdYears: years, resideYears: i.resident ? years : 0, adjustedAtPurchase: i.adjusted, loanBalance: 0 };
  const cost = (holding: number, saleTax: number, gift: OwnershipCost['gift']): OwnershipCost => ({ holding, sale: saleTax, gift, total: holding + saleTax + gift.tax });
  const single = cost(one, capitalGainsOnSale(sale, i.saleRules).totalTax, giftOf(0));
  const joint = cost(two, jointSaleTax(sale, i.saleRules, share), giftOf(share));
  return { salePrice, single, joint, jointSaves: single.total - joint.total };
}

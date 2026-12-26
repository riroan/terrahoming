import type { CostBreakdown, OwnerStatus, Region, RuleSet } from './types';
import { COST_RULES, feeFromTiers } from './rules/costs';
import { PYEONG_M2 } from './market';

/** 매수 후 보유 주택 수. 처분조건부 1주택은 일시적 2주택으로 1주택 세율을 적용한다. */
export function homesAfterPurchase(owner: OwnerStatus): 1 | 2 | 3 {
  if (owner === 'oneHomeKeep') return 2;
  if (owner === 'multiHome') return 3;
  return 1;
}

/** 1주택 기본 취득세율 (%). 6억 이하 1%, 9억 초과 3%, 그 사이는 (가액(억) × 2/3 − 3)% */
export function basicAcquisitionRatePct(price: number): number {
  const a = COST_RULES.acquisition;
  if (price <= a.flatUpTo) return a.flatPct;
  if (price > a.topOver) return a.topPct;
  // 한 번만 나눠서 반올림한다: 억으로 먼저 나누면 8억 5,575만 원처럼 딱 2.705%인 값이 2.70499…가 되어 2.7%로 내려간다
  return Math.round((price * 2) / 300 - 300) / 100;
}

/**
 * 주택 취득세 (지방교육세·농어촌특별세 포함).
 * 간이 계산: 매수 후 3주택은 규제지역 12%, 비규제 8%. 비규제 4주택 이상(12%)은 다루지 않는다.
 */
export function acquisitionTax(
  price: number,
  opts: { owner: OwnerStatus; region: Region; over85: boolean; depopulated?: boolean; smallHome?: boolean; birthRelief?: boolean },
  rules: RuleSet,
): CostBreakdown['acquisitionTax'] {
  const homes = homesAfterPurchase(opts.owner);
  const regulated = opts.region === 'regulated';
  let ratePct: number;
  if (homes === 1 || (homes === 2 && !regulated)) ratePct = basicAcquisitionRatePct(price);
  else if (homes === 2) ratePct = COST_RULES.acquisition.heavyPct;
  else ratePct = regulated ? COST_RULES.acquisition.heaviestPct : COST_RULES.acquisition.heavyPct;

  const heavy = ratePct >= COST_RULES.acquisition.heavyPct;
  const base = (price * ratePct) / 100;
  const localEducation = (price * (heavy ? 0.4 : ratePct * 0.1)) / 100;
  const ruralPct = opts.over85 ? (heavy ? (ratePct === COST_RULES.acquisition.heavyPct ? 0.6 : 1.0) : 0.2) : 0;
  const ruralSpecial = (price * ruralPct) / 100;

  let relief = 0;
  const r = rules.firstTimeTaxRelief;
  // 규제지역(서울·경기 일부)에는 인구감소지역이 없다
  const small = opts.smallHome && r.smallHome && price <= r.smallHome.maxPrice[opts.region] ? r.smallHome.maxRelief : 0;
  const maxRelief = Math.max(r.maxRelief, small, (opts.depopulated && opts.region !== 'regulated' && r.maxReliefDepopulated) || 0);
  if (opts.owner === 'firstTime' && price <= r.maxPrice) relief = Math.min(maxRelief, base);
  // 1가구 1주택이 되는 매수만. 생애최초 감면과 겹치면 큰 쪽 하나만 받는다
  const b = rules.birthTaxRelief;
  const birth = opts.birthRelief && homes === 1 && price <= b.maxPrice ? Math.min(b.maxRelief, base) : 0;
  const reliefKind = birth > relief ? 'birth' : relief > 0 ? 'firstTime' : null;
  relief = Math.max(relief, birth);

  return { ratePct, base, localEducation, ruralSpecial, relief, reliefKind, total: base + localEducation + ruralSpecial - relief };
}

/** 주택 매매 중개보수 상한 (부가세 포함 여부 선택) */
export function brokerageFee(price: number, includeVat = true): number {
  const fee = feeFromTiers(price, COST_RULES.saleBrokerage);
  return includeVat ? fee * (1 + COST_RULES.vatPct / 100) : fee;
}

/**
 * 주택 임대차(전세·월세) 중개보수 상한 (2021.10 개정, 부가세 포함 여부 선택).
 * 거래금액 = 보증금 + 월세 × 100, 그 값이 5천만 원 미만이면 보증금 + 월세 × 70.
 */
export function leaseBrokerageFee(deposit: number, monthlyRent = 0, includeVat = true): number {
  let amount = deposit + monthlyRent * 100;
  if (amount < 5_000) amount = deposit + monthlyRent * 70;
  if (amount <= 0) return 0;
  const fee = feeFromTiers(amount, COST_RULES.leaseBrokerage);
  return includeVat ? fee * (1 + COST_RULES.vatPct / 100) : fee;
}

/**
 * 매매계약서 인지세 (인지세법 3조, 부동산 소유권 이전 증서). 주택은 1억 이하 비과세(6조).
 * 계약서마다 붙으며 매수인이 자기 몫 1부를 낸다고 본다.
 */
export function stampDuty(price: number): number {
  return COST_RULES.stampDuty.find(([upTo]) => upTo === null || price <= upTo)![1];
}

/** 인지세 + 법무사 보수·등기 수수료·국민주택채권 할인 등 추정 (매매가의 0.2% + 35만원) */
export function miscCosts(price: number): number {
  return price > 0 ? stampDuty(price) + price * 0.002 + 35 : 0;
}

export function purchaseCosts(
  price: number,
  opts: { owner: OwnerStatus; region: Region; over85: boolean; depopulated?: boolean; smallHome?: boolean; birthRelief?: boolean; movingCost?: number; interior?: 'partial' | 'full'; areaM2?: number; presale?: boolean },
  rules: RuleSet,
): CostBreakdown {
  const tax = acquisitionTax(price, opts, rules);
  const brokerage = opts.presale ? 0 : brokerageFee(price);
  const misc = miscCosts(price);
  const moving = Math.max(0, opts.movingCost ?? 0);
  const interior = interiorCost(opts.interior, opts.areaM2);
  return { acquisitionTax: tax, brokerage, misc, moving, interior, total: tax.total + brokerage + misc + moving + interior };
}

/** 인테리어 비용 (만원): 전용면적(평) × 평당 비용, 만원 단위 반올림 */
export function interiorCost(level: 'partial' | 'full' | undefined, areaM2 = 84): number {
  if (!level) return 0;
  const area = areaM2 > 0 ? areaM2 : 84;
  return Math.round((area / PYEONG_M2) * COST_RULES.interiorPerPyeong[level]);
}

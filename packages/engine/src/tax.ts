import { brokerageFee } from './costs';
import { TAX_2026, type Bracket, type TaxRules } from './rules/tax';

/** 누진세율 계산 */
export function progressive(base: number, brackets: Bracket[]): number {
  let tax = 0;
  let prev = 0;
  for (const b of brackets) {
    const top = b.upTo ?? Infinity;
    if (base <= prev) break;
    tax += ((Math.min(base, top) - prev) * b.ratePct) / 100;
    prev = top;
  }
  return tax;
}

/* ─────────────── 양도소득세 (1세대 1주택) ─────────────── */

export interface SaleInput {
  /** 예상 매도가 */
  salePrice: number;
  /** 취득가 + 취득세·중개보수 등 필요경비 */
  acquisitionCost: number;
  holdYears: number;
  resideYears: number;
  /** 취득 당시 조정대상지역이었는지 */
  adjustedAtPurchase: boolean;
  /** 남은 주담대 */
  loanBalance: number;
}

export interface SaleResult {
  gain: number;
  exempt: boolean;
  /** 비과세가 안 되는 이유 */
  exemptFailReason: string | null;
  /** 과세되는 양도차익 (12억 초과분 안분 후) */
  taxableGain: number;
  ltdPct: number;
  taxBase: number;
  incomeTax: number;
  localTax: number;
  totalTax: number;
  sellBrokerage: number;
  /** 손에 쥐는 돈 = 매도가 − 대출 상환 − 매도 중개보수 − 양도세 */
  netProceeds: number;
}

/** 양도차익 = 매도가 − 취득가 − 매도 중개보수 (세금 계산 전에도 따로 보여 줄 수 있게) */
export function saleGain(s: Pick<SaleInput, 'salePrice' | 'acquisitionCost'>): number {
  return Math.max(0, s.salePrice - s.acquisitionCost - brokerageFee(s.salePrice));
}

export function capitalGainsOnSale(input: SaleInput, rules: TaxRules = TAX_2026): SaleResult {
  // 거주 기간은 보유 기간을 넘을 수 없다
  const s = { ...input, resideYears: Math.min(input.resideYears, input.holdYears) };
  const cg = rules.capitalGains;
  const sellBrokerage = brokerageFee(s.salePrice);
  const gain = saleGain(s);

  let exemptFailReason: string | null = null;
  if (s.holdYears < cg.minHoldYears) exemptFailReason = `${cg.minHoldYears}년 이상 보유해야 비과세예요`;
  else if (s.adjustedAtPurchase && s.resideYears < cg.minResideYearsIfAdjusted)
    exemptFailReason = `조정대상지역에서 산 집은 ${cg.minResideYearsIfAdjusted}년 이상 살아야 비과세예요`;
  const qualifies = exemptFailReason === null;

  let taxableGain = gain;
  let ltdPct = 0;
  let incomeTax = 0;

  if (qualifies) {
    if (s.salePrice <= cg.exemptPriceLimit) taxableGain = 0;
    else taxableGain = (gain * (s.salePrice - cg.exemptPriceLimit)) / s.salePrice;
  }
  // 장기보유특별공제: 비과세 요건을 갖춘 1주택이 2년 이상 거주했으면 보유·거주 공제, 아니면 일반 공제.
  // 둘 다 3년 이상 보유해야 한다 (소득세법 제95조 제2항). 2~3년 보유한 집은 거주 공제(8%)도 없다
  const t = cg.ltdOneHome;
  if (qualifies && s.resideYears >= t.resideFromYears) {
    const held = s.holdYears >= t.holdFromYears;
    const hold = held ? Math.min(t.holdMax, Math.floor(s.holdYears) * t.holdPerYear) : 0;
    const reside = held ? Math.min(t.resideMax, Math.floor(s.resideYears) * t.residePerYear) : 0;
    ltdPct = hold + reside;
  } else {
    const g = cg.ltdGeneral;
    ltdPct =
      s.holdYears >= g.fromYears
        ? Math.max(Math.min(g.max, Math.floor(s.holdYears) * g.perYear), Math.min(g.resideMax ?? 0, Math.floor(s.resideYears) * (g.residePerYear ?? 0)))
        : 0;
  }

  const afterLtd = taxableGain - Math.min((taxableGain * ltdPct) / 100, cg.ltdMaxAmount ?? Infinity);
  const lr = cg.longResident;
  const basic = lr && qualifies && s.resideYears >= lr.minResideYears && s.salePrice <= lr.maxSalePrice ? lr.basicDeduction : cg.basicDeduction;
  const taxBase = taxableGain > 0 ? Math.max(0, afterLtd - basic) : 0;
  if (taxBase > 0) {
    if (s.holdYears < 1) incomeTax = (taxBase * cg.shortTermPct.underOne) / 100;
    else if (s.holdYears < 2) incomeTax = (taxBase * cg.shortTermPct.underTwo) / 100;
    else incomeTax = progressive(taxBase, cg.brackets);
  }
  const localTax = (incomeTax * cg.localTaxPct) / 100;
  const totalTax = incomeTax + localTax;
  const exempt = qualifies && taxableGain === 0;

  return {
    gain,
    exempt,
    exemptFailReason,
    taxableGain,
    ltdPct,
    taxBase,
    incomeTax,
    localTax,
    totalTax,
    sellBrokerage,
    netProceeds: s.salePrice - s.loanBalance - sellBrokerage - totalTax,
  };
}

/* ─────────────── 보유세 (1세대 1주택) ─────────────── */

export interface HoldingTaxResult {
  assessed: number;
  property: { fairRatioPct: number; base: number; tax: number; city: number; edu: number; special: boolean; total: number };
  comprehensive: { deduction: number; base: number; /** 재산세 중복분 공제 */ propertyCredit: number; /** 산출세액 − 재산세 중복분 공제 */ gross: number; creditPct: number; /** 세액공제가 금액 한도에 걸렸는지 */ creditCapped: boolean; tax: number; rural: number; total: number };
  total: number;
}

export interface HoldingTaxOptions {
  /** 만 나이 (고령자 세액공제) */
  age?: number;
  /** 보유 연수 (장기보유 세액공제) */
  holdYears?: number;
  /** 실거주 여부 (실거주 공제가 따로 있는 규칙에서만 차이) */
  resident?: boolean;
  /** 거주 연수 (장기거주 세액공제). 없으면 실거주는 보유 연수와 같고 비거주는 0으로 본다 */
  resideYears?: number;
}

const stepPct = (v: number | undefined, table: Array<[number, number]>) =>
  v === undefined ? 0 : table.reduce((acc, [from, pct]) => (v >= from ? pct : acc), 0);

/** 시세에 맞는 공시가격 비율 기본값 (%) */
export const assessedRatioOf = (price: number, rules: TaxRules = TAX_2026): number => rules.assessedRatio.find(([lim]) => lim === null || price < lim)![1];

/**
 * 1세대 1주택 보유세 추정. 종부세에서 재산세 중복분을 빼고, 세부담 상한은 반영하지 않는다(첫해 기준).
 * @param price 시세
 * @param assessedRatioPct 공시가격 ÷ 시세 (%). 없으면 시세 구간별 기본값
 */
export function holdingTax(price: number, assessedRatioPct?: number, rules: TaxRules = TAX_2026, opts: HoldingTaxOptions = {}): HoldingTaxResult {
  const ratio = assessedRatioPct ?? assessedRatioOf(price, rules);
  const assessed = (price * ratio) / 100;
  const p = rules.property;
  const fairRatioPct = p.fairRatio.find(([lim]) => lim === null || assessed <= lim)![1];
  const base = (assessed * fairRatioPct) / 100;
  const special = assessed <= p.specialRateLimit;
  const tax = progressive(base, special ? p.special : p.standard);
  const city = (base * p.cityPct) / 100;
  const edu = (tax * p.eduPct) / 100;
  const propertyTotal = tax + city + edu;

  const c = rules.comprehensive;
  const deduction = opts.resident ? (c.residentDeduction ?? c.deduction) : c.deduction;
  const cBase = c.taxThreshold !== undefined && assessed <= c.taxThreshold ? 0 : Math.max(0, ((assessed - deduction) * c.fairRatioPct) / 100);
  // 재산세 중복분 공제 (종부세법 시행령 4조의2): 재산세 × (종부세 과표 × 재산세 공정시장가액비율 × 재산세 표준세율) ÷ 표준세율 재산세.
  // 종부세가 붙는 공시 12억 초과는 특례세율이 없어 재산세가 곧 표준세율 재산세이고, 과표가 맨 위 구간이라 그 세율을 쓴다.
  const topRate = p.standard[p.standard.length - 1]!.ratePct;
  const propertyCredit = Math.min(tax, (cBase * fairRatioPct * topRate) / 10_000);
  const gross = Math.max(0, progressive(cBase, c.brackets) - propertyCredit);
  const reside = opts.resideYears ?? (opts.resident ? opts.holdYears : 0);
  const longPct = Math.max(stepPct(opts.holdYears, c.longHoldCredit), stepPct(reside, c.longResideCredit ?? []));
  const creditPct = Math.min(c.creditMaxPct, stepPct(opts.age, c.seniorCredit) + longPct);
  const credit = Math.min((gross * creditPct) / 100, c.creditMaxAmount ?? Infinity);
  const creditCapped = credit < (gross * creditPct) / 100;
  const cTax = gross - credit;
  const rural = (cTax * c.ruralPct) / 100;

  return {
    assessed,
    property: { fairRatioPct, base, tax, city, edu, special, total: propertyTotal },
    comprehensive: { deduction, base: cBase, propertyCredit: cBase > 0 ? propertyCredit : 0, gross, creditPct, creditCapped, tax: cTax, rural, total: cTax + rural },
    total: propertyTotal + cTax + rural,
  };
}

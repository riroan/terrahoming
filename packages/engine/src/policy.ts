import { formatManwon as won } from './format';
import { purchaseCosts } from './costs';
import { middleInterestOf } from './presaleSchedule';
import { isVilla } from './loan';
import { annualPayment, principalFromAnnual } from './annuity';
import { POLICY_DTI_PCT, POLICY_LTV, POLICY_MAX_YEARS, POLICY_PRODUCTS, ROOM_DEDUCTION, type PolicyProduct } from './rules/policy';
import type { BorrowerInput, OwnerStatus, PolicyHousehold, PurchaseInput, Region, RuleSet } from './types';

export interface HouseholdInput extends PolicyHousehold {
  owner: OwnerStatus;
  region: Region;
  price: number;
  /** 부부합산 연소득 */
  householdIncome: number;
  /** 빌라·단독처럼 아파트가 아니면 false (방공제가 없다) */
  apartment?: boolean;
  /** 분양(청약)으로 사는지 */
  presale?: boolean;
  /** 전용면적 (㎡). 모르면 비워 두고 면적 조건은 따지지 않는다 */
  areaM2?: number;
}

export interface PolicyCheck {
  product: PolicyProduct;
  eligible: boolean;
  /** 자격이 안 되는 이유 */
  reasons: string[];
  /** 적용한 소득 상한 */
  incomeLimit: number;
  priceLimit: number;
  /** 적용한 전용면적 상한 (㎡, 없으면 제한 없음) */
  maxAreaM2?: number;
  /** 대출 가능액 = min(상품 한도, 매매가 × LTV), 자격이 없으면 0 */
  amount: number;
  ltvPct: number;
  /** 상품 한도 */
  cap: number;
  /** LTV 금액에서 빼는 최우선변제금 (안 빼면 0) */
  room: number;
  /** 심사에 쓰는 DTI (%) */
  dtiPct: number;
  /** 수도권 아파트라 LTV 금액에서 뺀 최우선변제금 (이 때문에 줄었을 때만) */
  roomDeduction?: number;
  /** roomDeduction이 있을 때, 아파트가 아니면 받는 한도 */
  amountNotApartment?: number;
  /** 합산 소득은 넘지만 한 사람 소득으로 되는 경우: 신청하는 사람의 연소득 (상환 능력도 이 소득으로만 본다) */
  applicantIncome?: number;
  /** 계산에 쓸 가정 금리 */
  ratePct: number;
}

/**
 * 소득으로 본(DTI) 정책대출 가능액. 상품 한도(amount)와 따로 두고, 이보다 많으면 '줄어들 수 있다'고 알리는 데 쓴다.
 * otherAnnual: 다른 대출에 1년 동안 내는 돈
 */
export function policyIncomeCap(annualIncome: number, otherAnnual: number, ratePct: number, years: number, dtiPct = POLICY_DTI_PCT): number {
  const room = (Math.max(0, annualIncome) * dtiPct) / 100 - Math.max(0, otherAnnual);
  return Math.floor(principalFromAnnual(room, ratePct, years) / 100) * 100;
}

/** on: 대출을 신청하는 날 (순자산 상한이 해마다 바뀐다) */
export function checkPolicyLoans(h: HouseholdInput, on: Date = new Date()): PolicyCheck[] {
  const firstTime = h.owner === 'firstTime';
  const noHome = h.owner === 'firstTime' || h.owner === 'noHome';
  const baseLtv = firstTime && h.region === 'local' ? POLICY_LTV.firstTimeLocal : POLICY_LTV.default;
  // 2년 안에 낳은(입양한) 아이가 있으면 자녀 수를 안 골랐어도 한 명은 있다
  const children = Math.max(h.newborn ? 1 : 0, h.children ?? 0);

  return POLICY_PRODUCTS.map((p) => {
    const reasons: string[] = [];
    let incomeLimit = p.income.base;
    if (firstTime && p.income.firstTime) incomeLimit = Math.max(incomeLimit, p.income.firstTime);
    if (h.newlywed && p.income.newlywed) incomeLimit = Math.max(incomeLimit, p.income.newlywed);
    if (h.dualIncome && p.income.dualIncome) incomeLimit = Math.max(incomeLimit, p.income.dualIncome);
    for (const [n, limit] of p.income.children ?? []) if (children >= n) incomeLimit = Math.max(incomeLimit, limit);
    let priceLimit = Math.max(p.priceLimit.base, (h.newlywed && p.priceLimit.newlywed) || 0, (children >= 2 && p.priceLimit.twoChildren) || 0);
    let cap = p.cap.base;
    if (firstTime && p.cap.firstTime) cap = Math.max(cap, p.cap.firstTime);
    if (h.newlywed && p.cap.newlywed) cap = Math.max(cap, p.cap.newlywed);
    if (children >= 2 && p.cap.twoChildren) cap = Math.max(cap, p.cap.twoChildren);
    if (children >= 3 && p.cap.threeChildren) cap = Math.max(cap, p.cap.threeChildren);
    let maxArea = p.maxAreaM2;
    const single = p.single && h.singleAge !== undefined && !h.newlywed ? p.single : undefined;
    if (single) {
      cap = Math.min(cap, firstTime && single.capFirstTime ? single.capFirstTime : single.cap);
      priceLimit = Math.min(priceLimit, single.priceLimit);
      maxArea = Math.min(maxArea ?? Infinity, single.maxAreaM2);
      if ((h.singleAge ?? 0) < single.minAge) reasons.push(`미혼 단독세대주는 만 ${single.minAge}세부터 신청할 수 있어요`);
    }

    if (p.noHomeOnly && !noHome) reasons.push('무주택 가구만 신청할 수 있어요');
    if (p.requiresNewborn && !h.newborn) reasons.push('2년 안에 출산(입양)한 가구만 신청할 수 있어요');
    const one = h.newlywed ? p.income.oneSpouse : undefined;
    let applicantIncome: number | undefined;
    if (h.householdIncome > incomeLimit) {
      const over = `${h.singleAge !== undefined && !h.newlywed ? '소득이' : '부부합산 소득이'} ${won(incomeLimit)}원을 ${won(h.householdIncome - incomeLimit)} 넘어요`;
      if (!one) reasons.push(over);
      else if (!h.dualIncome || h.lowerIncome === undefined) reasons.push(`${over} (맞벌이 중 한 사람이 ${won(one.limit)}원 이하면 돼요)`);
      else {
        const lower = Math.min(h.lowerIncome, h.householdIncome / 2);
        const higher = h.householdIncome - lower;
        if (lower > one.limit) reasons.push(`부부합산 소득이 ${won(incomeLimit)}원을, 한 사람 소득도 ${won(one.limit)}원을 넘어요`);
        // 둘 다 되면 소득이 많은 쪽이 신청하는 편이 한도에 유리하다
        else applicantIncome = higher <= one.limit ? higher : lower;
      }
    }
    // 맞벌이로 넓힌 상한은 부부 각자의 소득도 본다 (적은 쪽 소득을 넣었을 때만 안다)
    if (p.income.eachSpouse && h.dualIncome && h.lowerIncome !== undefined && h.householdIncome <= incomeLimit && h.householdIncome > p.income.base) {
      const higher = h.householdIncome - Math.min(h.lowerIncome, h.householdIncome / 2);
      if (higher > p.income.eachSpouse) reasons.push(`부부 중 한 사람 소득이 ${won(p.income.eachSpouse)}원을 넘어요`);
    }
    if (h.price > priceLimit) reasons.push(`집값이 ${won(priceLimit)}원을 ${won(h.price - priceLimit)} 넘어요`);
    const free = p.roomDeduction?.exempt;
    /** 수도권 아파트 관리방안(방공제, 분양 잔금 제한) 대상인지 */
    const managed = free && h.apartment !== false && h.region !== 'local' && !(h.householdIncome <= free.income && h.price <= free.price);
    if (p.noCapitalPresale && managed && h.presale) reasons.push('수도권 분양 아파트는 등기 전이라 잔금대출로 받기 어려워요');
    if (maxArea !== undefined && h.areaM2 !== undefined && h.areaM2 > maxArea) reasons.push(`전용 ${maxArea}㎡ 이하만 가능해요`);
    // 신청하는 해의 상한 (아직 모르는 해는 가장 가까운 앞 해 것으로)
    const assetLimit = p.netAssetLimit && (p.netAssetLimit.filter(([y]) => y <= on.getFullYear()).at(-1) ?? p.netAssetLimit[0])?.[1];
    if (assetLimit !== undefined && h.netAssets > assetLimit) reasons.push(`순자산이 ${won(assetLimit)}원을 ${won(h.netAssets - assetLimit)} 넘어요`);

    const eligible = reasons.length === 0;
    const rateOff = p.childrenRateOff?.filter(([n]) => (h.children ?? 0) >= n).at(-1)?.[1] ?? 0;
    const strict = p.regulated && h.region === 'regulated' && !firstTime && !(noHome && h.householdIncome <= p.regulated.keepIncome) ? p.regulated : undefined;
    const other = h.apartment === false && !firstTime ? (strict?.otherHousingLtvPct ?? p.otherHousingLtvPct) : undefined;
    const ltvPct = Math.min(strict?.ltvPct ?? baseLtv, other ?? Infinity);
    const byLtv = (h.price * ltvPct) / 100;
    const room = managed ? (h.region === 'regulated' && h.seoul !== false ? ROOM_DEDUCTION.seoul : ROOM_DEDUCTION.capital) : 0;
    const amount = eligible ? Math.floor(Math.max(0, Math.min(cap, byLtv - room)) / 100) * 100 : 0;
    const cut = eligible && room > 0 && byLtv - room < cap;
    return { product: p, eligible, reasons, incomeLimit, priceLimit, maxAreaM2: maxArea, amount, ltvPct, cap, room, dtiPct: strict?.dtiPct ?? POLICY_DTI_PCT, ...(cut ? { roomDeduction: room, amountNotApartment: Math.floor(Math.min(cap, byLtv) / 100) * 100 } : {}), applicantIncome: eligible ? applicantIncome : undefined, ratePct: Math.round((((applicantIncome !== undefined && one?.ratePct) || p.typicalRatePct) - rateOff) * 100) / 100 };
  });
}

/** 고른 정책대출(input.policyLoan)의 자격을 볼 조건 */
export function householdOf(input: BorrowerInput & { price: number } & Partial<Pick<PurchaseInput, 'over85' | 'presale' | 'smallHome' | 'villa'>>): HouseholdInput | null {
  if (!input.policyLoan) return null;
  return {
    ...input.policyLoan.household,
    owner: input.owner,
    region: input.region,
    price: input.price,
    householdIncome: input.annualIncome,
    presale: input.presale,
    apartment: !isVilla(input),
    // '전용 85㎡ 초과'를 켰으면 85㎡ 넘는 집으로 본다
    areaM2: input.over85 ? 85.01 : undefined,
  };
}

export interface PolicyPlan {
  check: PolicyCheck;
  price: number;
  /** 상품 한도, 소득(DTI)으로 본 한도, 직접 정한 월 상환 상한 중 적은 쪽 */
  loan: number;
  /** 직접 정한 월 상환 상한 때문에 loan이 준 경우, 상한이 없으면 받는 금액 */
  loanWithoutBudget?: number;
  years: number;
  monthly: number;
  /** 이 대출만 쓴다고 볼 때 필요한 현금 (정책대출은 은행 주담대와 함께 받을 수 없다) */
  cashNeeded: number;
}

/** 정책대출 하나만 써서 이 집을 살 때 (아직 자격이 안 되면 대출 0) */
export function policyPlan(check: PolicyCheck, input: PurchaseInput, rules: RuleSet): PolicyPlan {
  const years = Math.min(input.termYears, POLICY_MAX_YEARS);
  const other = input.otherAnnualDebt + (input.creditBalance * input.creditRatePct) / 100;
  const most = Math.min(check.amount, policyIncomeCap(check.applicantIncome ?? input.annualIncome, other, check.ratePct, years, check.dtiPct));
  const budget = input.noLoan ? 0 : (input.maxMonthlyPayment ?? 0) > 0 ? Math.floor(principalFromAnnual(input.maxMonthlyPayment! * 12, check.ratePct, years) / 100) * 100 : Infinity;
  const loan = Math.min(most, budget);
  return { check, price: input.price, loan, ...(loan < most ? { loanWithoutBudget: most } : {}), years, monthly: annualPayment(loan, check.ratePct, years) / 12, cashNeeded: Math.max(0, input.price - loan) + purchaseCosts(input.price, input, rules).total + middleInterestOf(input) };
}

/**
 * 상품마다 그 대출로 살 수 있는 가장 비싼 집 (100만원 단위, 비싼 순). 집값이 아닌 조건에서 걸리거나 대출이 나오지 않으면 빠진다.
 * rates: 상품 금리를 직접 넣었으면 가정 금리 대신 쓴다.
 * 필요 현금이 집값을 따라 늘기만 하지는 않아서(방공제·취득세 경계) 상한부터 내려오며 처음 맞는 값을 찾는다
 */
export function maxPolicyPrices(input: Omit<PurchaseInput, 'price'>, h: Omit<HouseholdInput, 'price'>, rules: RuleSet, on: Date = new Date(), rates: Partial<Record<string, number>> = {}): PolicyPlan[] {
  const at = (price: number) => checkPolicyLoans({ ...h, price }, on).map((c) => ({ ...c, ratePct: rates[c.product.id] ?? c.ratePct }));
  const out: PolicyPlan[] = [];
  const limits = new Map(at(0).filter((c) => c.eligible).map((c) => [c.product.id, c.priceLimit]));
  for (let price = Math.max(0, ...limits.values()); price > 0 && limits.size > 0; price -= 100) {
    for (const c of at(price)) {
      if (!c.eligible || !limits.has(c.product.id)) continue;
      const plan = policyPlan(c, { ...input, price }, rules);
      if (plan.cashNeeded > input.cash) continue;
      if (plan.loan > 0) out.push(plan);
      limits.delete(c.product.id);
    }
  }
  return out;
}

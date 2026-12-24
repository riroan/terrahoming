import { comma } from './format';
import { principalFromAnnual } from './loan';
import { POLICY_DTI_PCT, POLICY_LTV, POLICY_PRODUCTS, type PolicyProduct } from './rules/policy';
import type { OwnerStatus, Region } from './types';

export interface HouseholdInput {
  owner: OwnerStatus;
  region: Region;
  price: number;
  /** 부부합산 연소득 */
  householdIncome: number;
  /** 혼인 7년 이내 신혼 */
  newlywed: boolean;
  /** 2년 이내 출산 */
  newborn: boolean;
  /** 맞벌이 */
  dualIncome: boolean;
  /** 가구 순자산 (부동산·금융자산 − 부채) */
  netAssets: number;
  /** 전용면적 (㎡). 모르면 비워 두고 면적 조건은 따지지 않는다 */
  areaM2?: number;
  /** 미혼 단독세대주이면 만 나이 (아니면 비워 둔다) */
  singleAge?: number;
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
}

/**
 * 소득으로 본(DTI) 정책대출 가능액. 상품 한도(amount)와 따로 두고, 이보다 많으면 '줄어들 수 있다'고 알리는 데 쓴다.
 * otherAnnual: 다른 대출에 1년 동안 내는 돈
 */
export function policyIncomeCap(annualIncome: number, otherAnnual: number, ratePct: number, years: number): number {
  const room = (Math.max(0, annualIncome) * POLICY_DTI_PCT) / 100 - Math.max(0, otherAnnual);
  return Math.floor(principalFromAnnual(room, ratePct, years) / 100) * 100;
}

/** 화면 표기와 같은 '5억 1,100만' 꼴 */
const won = (m: number) => {
  const r = Math.round(m);
  const eok = Math.floor(r / 10_000);
  const man = r % 10_000;
  if (!eok) return `${comma(man)}만`;
  return man ? `${eok}억 ${comma(man)}만` : `${eok}억`;
};

export function checkPolicyLoans(h: HouseholdInput): PolicyCheck[] {
  const firstTime = h.owner === 'firstTime';
  const noHome = h.owner === 'firstTime' || h.owner === 'noHome';
  const ltvPct = firstTime && h.region === 'local' ? POLICY_LTV.firstTimeLocal : POLICY_LTV.default;

  return POLICY_PRODUCTS.map((p) => {
    const reasons: string[] = [];
    let incomeLimit = p.income.base;
    if (firstTime && p.income.firstTime) incomeLimit = Math.max(incomeLimit, p.income.firstTime);
    if (h.newlywed && p.income.newlywed) incomeLimit = Math.max(incomeLimit, p.income.newlywed);
    if (h.dualIncome && p.income.dualIncome) incomeLimit = Math.max(incomeLimit, p.income.dualIncome);
    let priceLimit = h.newlywed && p.priceLimit.newlywed ? p.priceLimit.newlywed : p.priceLimit.base;
    let cap = p.cap.base;
    if (firstTime && p.cap.firstTime) cap = Math.max(cap, p.cap.firstTime);
    if (h.newlywed && p.cap.newlywed) cap = Math.max(cap, p.cap.newlywed);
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
    if (h.householdIncome > incomeLimit) reasons.push(`${h.singleAge !== undefined && !h.newlywed ? '소득이' : '부부합산 소득이'} ${won(incomeLimit)}원을 넘어요`);
    if (h.price > priceLimit) reasons.push(`집값이 ${won(priceLimit)}원을 넘어요`);
    if (maxArea !== undefined && h.areaM2 !== undefined && h.areaM2 > maxArea) reasons.push(`전용 ${maxArea}㎡ 이하만 가능해요`);
    if (p.netAssetLimit !== undefined && h.netAssets > p.netAssetLimit) reasons.push(`순자산이 ${won(p.netAssetLimit)}원을 넘어요`);

    const eligible = reasons.length === 0;
    const amount = eligible ? Math.floor(Math.min(cap, (h.price * ltvPct) / 100) / 100) * 100 : 0;
    return { product: p, eligible, reasons, incomeLimit, priceLimit, maxAreaM2: maxArea, amount, ltvPct };
  });
}

import { formatManwon as won } from './format';
import { principalFromAnnual } from './loan';
import { POLICY_DTI_PCT, POLICY_LTV, POLICY_PRODUCTS, ROOM_DEDUCTION, type PolicyProduct } from './rules/policy';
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
  /** 맞벌이 둘 중 적은 쪽 연소득 (모르면 비워 둔다). 신혼은 합산 상한을 넘어도 한 사람 기준으로 될 수 있다 */
  lowerIncome?: number;
  /** 미성년 자녀 수 */
  children?: number;
  /** 빌라·단독처럼 아파트가 아니면 false (방공제가 없다) */
  apartment?: boolean;
  /** 서울이 아닌 것을 알면 false (방공제가 적다). 규제지역은 모르면 서울로 본다 */
  seoul?: boolean;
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
  /** 심사에 쓰는 DTI (%) */
  dtiPct: number;
  /** 수도권 아파트라 LTV 금액에서 뺀 최우선변제금 (이 때문에 줄었을 때만) */
  roomDeduction?: number;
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
  const children = Math.max(0, h.children ?? 0);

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
      const over = `${h.singleAge !== undefined && !h.newlywed ? '소득이' : '부부합산 소득이'} ${won(incomeLimit)}원을 넘어요`;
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
    if (h.price > priceLimit) reasons.push(`집값이 ${won(priceLimit)}원을 넘어요`);
    if (maxArea !== undefined && h.areaM2 !== undefined && h.areaM2 > maxArea) reasons.push(`전용 ${maxArea}㎡ 이하만 가능해요`);
    // 신청하는 해의 상한 (아직 모르는 해는 가장 가까운 앞 해 것으로)
    const assetLimit = p.netAssetLimit && (p.netAssetLimit.filter(([y]) => y <= on.getFullYear()).at(-1) ?? p.netAssetLimit[0])?.[1];
    if (assetLimit !== undefined && h.netAssets > assetLimit) reasons.push(`순자산이 ${won(assetLimit)}원을 넘어요`);

    const eligible = reasons.length === 0;
    const strict = p.regulated && h.region === 'regulated' && !firstTime && !(noHome && h.householdIncome <= p.regulated.keepIncome) ? p.regulated : undefined;
    const ltvPct = strict?.ltvPct ?? baseLtv;
    const byLtv = (h.price * ltvPct) / 100;
    const free = p.roomDeduction?.exempt;
    const room = free && h.apartment !== false && h.region !== 'local' && !(h.householdIncome <= free.income && h.price <= free.price) ? (h.region === 'regulated' && h.seoul !== false ? ROOM_DEDUCTION.seoul : ROOM_DEDUCTION.capital) : 0;
    const amount = eligible ? Math.floor(Math.max(0, Math.min(cap, byLtv - room)) / 100) * 100 : 0;
    const cut = eligible && room > 0 && byLtv - room < cap;
    return { product: p, eligible, reasons, incomeLimit, priceLimit, maxAreaM2: maxArea, amount, ltvPct, dtiPct: strict?.dtiPct ?? POLICY_DTI_PCT, ...(cut ? { roomDeduction: room } : {}), applicantIncome: eligible ? applicantIncome : undefined, ratePct: (applicantIncome !== undefined && one?.ratePct) || p.typicalRatePct };
  });
}

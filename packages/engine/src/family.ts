import { GIFT_2026, type GiftRules } from './rules/gift';
import { SUBSCRIPTION_SCORE as S } from './rules/subscription';
import { progressive } from './tax';

/* ─────────────── 증여세 ─────────────── */
export interface GiftInput {
  amount: number;
  /** 받는 사람이 미성년자인지 */
  minor?: boolean;
  /** 혼인·출산 공제 대상인지 */
  marriageBirth?: boolean;
  /** 같은 증여자(부모 합산)에게 최근 10년 안에 받은 금액 */
  prior10y?: number;
  /** 그 예전 증여에 혼인·출산 공제를 이미 썼는지 (기본: 안 썼다. 공제는 혼인·출산 앞뒤 2년 안에 받은 돈에만 쓴다) */
  priorUsedMarriage?: boolean;
}
export interface GiftResult {
  deduction: number;
  base: number;
  tax: number;
  filingCredit: number;
  total: number;
  /** 세금 없이 받을 수 있는 남은 금액 */
  taxFreeLeft: number;
}

export function giftTax(i: GiftInput, rules: GiftRules = GIFT_2026): GiftResult {
  const prior = Math.max(0, i.prior10y ?? 0);
  const amount = Math.max(0, i.amount);
  const basic = i.minor ? rules.deduction.minorChild : rules.deduction.adultChild;
  const special = i.marriageBirth ? rules.deduction.marriageBirth : 0;
  // 혼인·출산 공제는 이번 증여에만 쓴다. 예전 증여에 이미 썼다면 그때 쓴 만큼 빼고 남은 몫만
  const priorSpecial = i.priorUsedMarriage ? Math.min(special, Math.max(0, prior - basic)) : 0;
  const nowSpecial = Math.min(special - priorSpecial, amount);
  // 10년 합산: 이번 증여분 + 이전 증여분 − 공제 − 이전에 이미 매긴 과세표준분 (이전분 세금은 따로 냈다고 보고 이번 증분만 계산)
  const priorBase = Math.max(0, prior - basic - priorSpecial);
  const totalBase = Math.max(0, prior + amount - basic - priorSpecial - nowSpecial);
  const tax = progressive(totalBase, rules.brackets) - progressive(priorBase, rules.brackets);
  const filingCredit = (tax * rules.filingCreditPct) / 100;
  return {
    deduction: basic + special,
    base: totalBase - priorBase,
    tax,
    filingCredit,
    total: tax - filingCredit,
    taxFreeLeft: Math.max(0, basic - prior) + special - priorSpecial,
  };
}

/* ─────────────── 부모님께 빌리기 ─────────────── */
export interface FamilyLoanResult {
  /** 적정이자율로 계산한 연 이자 */
  appropriateInterest: number;
  actualInterest: number;
  /** 차이 (연) */
  gap: number;
  /** 증여로 보는 연 이자 차액 (기준 미만이면 0) */
  deemedGiftPerYear: number;
  /** 이 이자율로 증여 문제 없이 빌릴 수 있는 최대 금액 */
  safeMax: number;
}

export function familyLoan(amount: number, ratePct: number, rules: GiftRules = GIFT_2026): FamilyLoanResult {
  const ar = rules.loan.appropriateRatePct;
  const appropriateInterest = (amount * ar) / 100;
  const actualInterest = (amount * ratePct) / 100;
  const gap = Math.max(0, appropriateInterest - actualInterest);
  const diff = ar - ratePct;
  // 차이가 기준 "미만"이어야 하므로, 경계보다 작은 100만 원 단위 최대값 (소수 오차로 경계 값이 들어가면 한 단위 내린다)
  let safeMax = diff <= 0 ? Infinity : Math.floor(rules.loan.exemptGapPerYear / diff) * 100;
  if (Number.isFinite(safeMax) && (safeMax * diff) / 100 >= rules.loan.exemptGapPerYear - 1e-6) safeMax -= 100;
  return {
    appropriateInterest,
    actualInterest,
    gap,
    deemedGiftPerYear: gap >= rules.loan.exemptGapPerYear ? gap : 0,
    safeMax,
  };
}

/* ─────────────── 청약 가점 ─────────────── */
export interface SubscriptionInput {
  age: number;
  married: boolean;
  /** 혼인 기간 (년) — 30세 전에 혼인했으면 혼인신고일부터 무주택기간을 센다 */
  marriedYears?: number;
  /** 지금까지 주택을 가진 적이 없거나 처분 후 무주택인 기간 (년). 모르면 생략: 나이로 계산 */
  homelessYears?: number;
  dependents: number;
  accountYears: number;
  spouseAccountYears?: number;
}
export interface SubscriptionScore {
  homeless: number;
  dependents: number;
  account: number;
  spouseBonus: number;
  total: number;
  /** 무주택기간으로 인정된 연수 */
  homelessYearsCounted: number;
}

const accountPoints = (y: number) => (y < 0.5 ? 1 : y < 1 ? 2 : Math.min(S.account.max, Math.floor(y) + 2));

/** 배우자 통장: 가입 기간의 절반으로 매긴다 */
const spousePoints = (half: number) => S.spouseAccount.reduce((acc, [from, pts]) => (half >= from ? pts : acc), 0);

export function subscriptionScore(i: SubscriptionInput): SubscriptionScore {
  // 무주택기간 시작: 만 30세와 혼인신고일 중 빠른 날
  const sinceThirty = Math.max(0, i.age - S.homeless.startAge);
  const sinceMarriage = i.married ? Math.max(0, i.marriedYears ?? 0) : 0;
  const eligibleYears = Math.max(sinceThirty, sinceMarriage);
  const counted = Math.min(eligibleYears, i.homelessYears ?? eligibleYears);
  const started = i.age >= S.homeless.startAge || i.married; // 혼인 1년 미만도 혼인신고일부터 센다
  const homeless = !started ? 0 : Math.min(S.homeless.max, 2 * (Math.floor(counted) + 1));
  const dependents = Math.min(S.dependents.max, S.dependents.base + S.dependents.per * Math.max(0, Math.floor(i.dependents)));
  const account = accountPoints(Math.max(0, i.accountYears));
  const spouseBonus = i.married && (i.spouseAccountYears ?? 0) > 0 ? spousePoints(i.spouseAccountYears! / 2) : 0;
  const accountTotal = Math.min(S.account.max, account + spouseBonus);
  return { homeless, dependents, account, spouseBonus: accountTotal - account, total: homeless + dependents + accountTotal, homelessYearsCounted: started ? counted : 0 };
}

/**
 * years년 뒤 가점 (집을 사지 않고 부양가족이 그대로라고 가정).
 * 나이·혼인 기간·통장 기간(배우자 포함)과, 판 뒤 무주택 기간을 같이 늘린다.
 */
export function subscriptionScoreIn(i: SubscriptionInput, years: number): SubscriptionScore {
  const y = Math.max(0, years);
  return subscriptionScore({
    ...i,
    age: i.age + y,
    marriedYears: i.married ? (i.marriedYears ?? 0) + y : i.marriedYears,
    homelessYears: i.homelessYears === undefined ? undefined : i.homelessYears + y,
    accountYears: i.accountYears + y,
    spouseAccountYears: i.spouseAccountYears ? i.spouseAccountYears + y : i.spouseAccountYears,
  });
}

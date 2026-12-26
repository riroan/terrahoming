import { annualPayment, principalFromAnnual } from './annuity';
import { checkPolicyLoans, householdOf } from './policy';
import { POLICY_MAX_YEARS } from './rules/policy';
import type { BorrowerInput, LimitKind, LoanLimitResult, PurchaseInput, RuleSet } from './types';

export { annualPayment, principalFromAnnual };

/** 시가 구간별 주담대 총액 한도. 적용 지역이 아니면 Infinity */
export function priceCap(price: number, region: BorrowerInput['region'], rules: RuleSet): number {
  if (!rules.capRegions.includes(region)) return Infinity;
  for (const [maxPrice, cap] of rules.capTiers) {
    if (maxPrice === null || price <= maxPrice) return cap;
  }
  return Infinity;
}

/** 주담대 스트레스 가산금리 (%p) */
export function mortgageStressAdd(input: Pick<BorrowerInput, 'region' | 'rateType'>, rules: RuleSet): number {
  const s = rules.mortgageStress[input.region];
  const typeRatio = (rules.rateTypeRatioPctByRegion?.[input.region] ?? rules.rateTypeRatioPct)[input.rateType];
  // ratePct(%) × basePct/100 × typeRatio/100
  return (s.ratePct * s.basePct * typeRatio) / 10_000;
}

/** 기존 대출의 DSR 연 원리금 (신용대출은 정해진 기간 분할 상환으로 가정) */
export function existingAnnualDebt(input: BorrowerInput, rules: RuleSet): { annual: number; creditStress: boolean } {
  const c = rules.creditLoan;
  const creditStress = input.creditBalance > c.stressThreshold;
  const rate = input.creditRatePct + (creditStress ? c.stressRatePct : 0);
  const credit = input.creditBalance > 0 ? input.creditBalance / c.dsrTermYears + (input.creditBalance * rate) / 100 : 0;
  return { annual: credit + Math.max(0, input.otherAnnualDebt), creditStress };
}

/**
 * DSR 심사 소득. 1년 새 정해진 비율 넘게 올랐으면 최근 2년·3년 평균으로 본다 (규칙에 있을 때만).
 * 3년 평균을 볼 때는 2년 평균과 견줘 적은 쪽을 쓴다. 3년 평균이어야 하는데 2년 전 소득을 모르면 2년 평균으로 본다. 평균이 최근 소득보다 클 수는 없다 (소득이 줄면 최근 1년으로 심사)
 */
export function dsrIncome(input: Pick<BorrowerInput, 'annualIncome' | 'incomeBefore' | 'incomeBefore2'>, rules: Pick<RuleSet, 'incomeAveraging'>): { amount: number; years: number } {
  const now = input.annualIncome;
  const past = [input.incomeBefore ?? 0, input.incomeBefore2 ?? 0];
  const asIs = { amount: now, years: 1 };
  if (!(past[0]! > 0)) return asIs;
  // 넘은 기준 중 가장 높은 것
  const rule = (rules.incomeAveraging ?? []).filter((x) => (now - past[0]!) * 100 > past[0]! * x.overPct).at(-1);
  if (!rule) return asIs;
  let best = asIs;
  let sum = now;
  for (const [k, x] of past.slice(0, rule.years - 1).entries()) {
    if (!(x > 0)) break;
    sum += x;
    const amount = sum / (k + 2);
    if (amount < best.amount) best = { amount, years: k + 2 };
  }
  return best;
}

/** 서민·실수요자 우대 LTV를 받을 수 있는지 (집값은 따로 본다) */
export const lowMidOk = (input: Pick<BorrowerInput, 'region' | 'owner' | 'annualIncome' | 'lowMid' | 'policyLoan'>, rules: RuleSet): boolean =>
  Boolean(input.lowMid) && !input.policyLoan && input.owner === 'noHome' && input.region === rules.lowMidLtv.region && input.annualIncome <= rules.lowMidLtv.maxIncome;

const ORDER: LimitKind[] = ['ltv', 'cap', 'dsr', 'budget'];

type LimitInput = BorrowerInput & { price: number } & Partial<Pick<PurchaseInput, 'over85' | 'presale' | 'smallHome' | 'villa'>>;

/** 한도 계산에 쓸 수 있는 가장 긴 만기 */
/** 아파트가 아닌 집인지. 소형 빌라 감면을 켰으면 빌라다 */
export const isVilla = (i: Partial<Pick<PurchaseInput, 'villa' | 'smallHome'>>) => Boolean(i.villa || i.smallHome);

/** 그 지역 최장 만기로 두고 있으면 어느 지역에서든 최장으로 본다 (calcLoanLimit이 지역·상품마다 줄인다) */
export const regionTerm = (input: Pick<BorrowerInput, 'region' | 'termYears'>, rules: RuleSet) =>
  input.termYears >= rules.maxTermYears[input.region] ? Math.max(input.termYears, ...Object.values(rules.maxTermYears)) : input.termYears;

export const maxTermOf = (input: Pick<BorrowerInput, 'region' | 'policyLoan'>, rules: RuleSet) => Math.min(rules.maxTermYears[input.region], input.policyLoan ? POLICY_MAX_YEARS : Infinity);

/** 고른 정책대출을 빼고 은행 주담대로 계산할 조건 */
export function withBankLoan<T extends Pick<BorrowerInput, 'policyLoan' | 'ratePct' | 'rateType' | 'lender'>>(input: T): T {
  return input.policyLoan ? { ...input, ...input.policyLoan.bank, policyLoan: undefined } : input;
}

/** 보유 현금만 바꾼 조건. 순자산을 현금으로 어림했으면 같이 바꾼다 */
export function withCash<T extends { cash: number } & Pick<BorrowerInput, 'policyLoan'>>(input: T, cash: number): T {
  const p = input.policyLoan;
  if (!p?.assetsFromCash) return { ...input, cash };
  return { ...input, cash, policyLoan: { ...p, household: { ...p.household, netAssets: Math.max(0, p.household.netAssets + cash - input.cash) } } };
}

/**
 * 정책대출을 골랐을 때의 한도 = min(집값 × LTV − 최우선변제금, 상품 한도, DTI로 본 금액), 자격이 안 되면 0.
 * 스트레스 금리와 시가별 총액 한도는 쓰지 않는다. DTI에는 다른 대출의 이자만 넣는다
 */
function policyLimit(input: LimitInput, rules: RuleSet): LoanLimitResult | null {
  // 순자산 상한은 규칙이 시작하는 해의 것으로 (오늘 날짜에 기대지 않게)
  const h = householdOf(input);
  const c = h && checkPolicyLoans(h, new Date(`${rules.effectiveFrom}T12:00:00`)).find((x) => x.product.id === input.policyLoan!.id);
  if (!c) return null;
  const termYears = Math.max(1, Math.min(input.termYears, POLICY_MAX_YEARS));
  const income = c.applicantIncome ?? input.annualIncome;
  const existing = Math.max(0, input.otherAnnualDebt) + (Math.max(0, input.creditBalance) * input.creditRatePct) / 100;
  const annualRoom = (income * c.dtiPct) / 100 - existing;
  const limits: Record<LimitKind, number> = {
    ltv: Math.max(0, (input.price * c.ltvPct) / 100 - c.room),
    cap: c.cap,
    dsr: principalFromAnnual(annualRoom, input.ratePct, termYears),
    budget: input.noLoan ? 0 : (input.maxMonthlyPayment ?? 0) > 0 ? principalFromAnnual(input.maxMonthlyPayment! * 12, input.ratePct, termYears) : Infinity,
  };
  let binding: LimitKind = 'ltv';
  for (const k of ORDER) if (limits[k] < limits[binding]) binding = k;
  const loan = c.eligible ? Math.floor(limits[binding] / 100) * 100 : 0;
  return {
    ruleSetId: rules.id,
    ltvPct: c.ltvPct,
    limits,
    loan,
    binding,
    termYears,
    stressAddPct: 0,
    dsrRatePct: input.ratePct,
    dsrLimitPct: c.dtiPct,
    dsrIncome: { amount: income, years: 1 },
    existingAnnualDebt: existing,
    annualRoom,
    dsrAfterPct: income > 0 ? ((annualPayment(loan, input.ratePct, termYears) + existing) / income) * 100 : 0,
    creditStressApplied: false,
    policy: c,
  };
}

/**
 * 주택구입 목적 주담대 한도.
 * 최종 한도 = min(LTV 한도, 시가별 총액 한도, 스트레스 DSR 한도), 100만원 단위 내림.
 * input.policyLoan이 있으면 은행 주담대 대신 그 정책대출의 한도
 */
export function calcLoanLimit(input: LimitInput, rules: RuleSet): LoanLimitResult {
  const policy = input.policyLoan && policyLimit(input, rules);
  if (policy) return policy;
  const base = rules.ltv[input.region][input.owner];
  const ltvPct = lowMidOk(input, rules) && input.price <= rules.lowMidLtv.maxPrice ? Math.max(base, rules.lowMidLtv.pct) : base;
  const termYears = Math.max(1, Math.min(input.termYears, rules.maxTermYears[input.region]));
  const stressAddPct = mortgageStressAdd(input, rules);
  const dsrRatePct = input.ratePct + stressAddPct;
  const dsrLimitPct = rules.dsrLimitPct[input.lender];
  const debt = existingAnnualDebt(input, rules);
  const income = dsrIncome(input, rules);
  const annualRoom = (income.amount * dsrLimitPct) / 100 - debt.annual;

  const limits: Record<LimitKind, number> = {
    ltv: (input.price * ltvPct) / 100,
    cap: priceCap(input.price, input.region, rules),
    dsr: Math.max(0, principalFromAnnual(annualRoom, dsrRatePct, termYears)),
    // 실제로 낼 금리(스트레스 없이)로 월 상환액이 상한을 넘지 않는 원금
    budget: input.noLoan ? 0 : (input.maxMonthlyPayment ?? 0) > 0 ? principalFromAnnual(input.maxMonthlyPayment! * 12, input.ratePct, termYears) : Infinity,
  };

  let binding: LimitKind = 'ltv';
  for (const k of ORDER) if (limits[k] < limits[binding]) binding = k;

  const raw = Math.max(0, Math.min(limits.ltv, limits.cap, limits.dsr, limits.budget));
  const loan = Math.floor(raw / 100) * 100;
  const dsrAfterPct =
    income.amount > 0
      ? ((annualPayment(loan, dsrRatePct, termYears) + debt.annual) / income.amount) * 100
      : 0;

  return {
    ruleSetId: rules.id,
    ltvPct,
    limits,
    loan,
    binding,
    termYears,
    stressAddPct,
    dsrRatePct,
    dsrLimitPct,
    dsrIncome: income,
    existingAnnualDebt: debt.annual,
    annualRoom,
    dsrAfterPct,
    creditStressApplied: debt.creditStress,
  };
}

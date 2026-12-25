import type { BorrowerInput, LimitKind, LoanLimitResult, RuleSet } from './types';

/** 원리금균등 상환의 연간 원리금 */
export function annualPayment(principal: number, ratePct: number, years: number): number {
  if (principal <= 0 || years <= 0) return 0;
  const r = ratePct / 1200;
  const n = years * 12;
  if (r === 0) return principal / years;
  return ((principal * r) / (1 - Math.pow(1 + r, -n))) * 12;
}

/** 연간 원리금 여력으로 빌릴 수 있는 원금 (annualPayment의 역함수) */
export function principalFromAnnual(annual: number, ratePct: number, years: number): number {
  if (annual <= 0 || years <= 0) return 0;
  const r = ratePct / 1200;
  const n = years * 12;
  if (r === 0) return annual * years;
  return ((annual / 12) * (1 - Math.pow(1 + r, -n))) / r;
}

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
export const lowMidOk = (input: Pick<BorrowerInput, 'region' | 'owner' | 'annualIncome' | 'lowMid'>, rules: RuleSet): boolean =>
  Boolean(input.lowMid) && input.owner === 'noHome' && input.region === rules.lowMidLtv.region && input.annualIncome <= rules.lowMidLtv.maxIncome;

const ORDER: LimitKind[] = ['ltv', 'cap', 'dsr', 'budget'];

/**
 * 주택구입 목적 주담대 한도.
 * 최종 한도 = min(LTV 한도, 시가별 총액 한도, 스트레스 DSR 한도), 100만원 단위 내림.
 */
export function calcLoanLimit(input: BorrowerInput & { price: number }, rules: RuleSet): LoanLimitResult {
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
    budget: (input.maxMonthlyPayment ?? 0) > 0 ? principalFromAnnual(input.maxMonthlyPayment! * 12, input.ratePct, termYears) : Infinity,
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

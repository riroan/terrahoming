import { PAYROLL_2026, type PayrollRules } from './rules/payroll';
import { progressive } from './tax';

export interface TakeHome {
  /** 세전 월급 */
  grossMonthly: number;
  pension: number;
  health: number;
  longTermCare: number;
  employment: number;
  /** 소득세 + 지방소득세 (월) */
  incomeTax: number;
  /** 월 실수령액 */
  net: number;
}

const insurance = (gross: number, r: PayrollRules) => {
  const m = gross / 12;
  const pension = (Math.min(m, r.pensionMonthlyCap) * r.pensionPct) / 100;
  const health = (m * r.healthPct) / 100;
  const longTermCare = (health * r.longTermCareOfHealthPct) / 100;
  return { pension, health, longTermCare, employment: (m * r.employmentPct) / 100 };
};

/**
 * 한 해 소득세 + 지방소득세 (본인 1인, 비과세 제외).
 * extra: 주택자금 소득공제 금액(deduction)과 월세 세액공제 금액(credit)
 */
export function annualIncomeTax(annualIncome: number, r: PayrollRules = PAYROLL_2026, extra: { deduction?: number; credit?: number } = {}): number {
  const gross = Math.max(0, annualIncome);
  const { pension, health, longTermCare, employment } = insurance(gross, r);
  const earnedDeduction = Math.min(r.earnedIncomeDeductionCap, progressive(gross, r.earnedIncomeDeduction));
  const pensionBase = gross - earnedDeduction - r.personalDeduction - pension * 12;
  const c = r.earnedTaxCredit;
  /** 과세표준 → 근로소득세액공제까지 뺀 세금 */
  const afterEarnedCredit = (base: number) => {
    const computed = progressive(Math.max(0, base), r.brackets);
    const creditRaw = computed <= c.threshold ? (computed * c.lowPct) / 100 : (c.threshold * c.lowPct) / 100 + ((computed - c.threshold) * c.highPct) / 100;
    return Math.max(0, computed - Math.min(creditRaw, creditCap));
  };
  const tier = [...r.earnedTaxCreditCap].reverse().find((t) => gross > t.from) ?? r.earnedTaxCreditCap[0];
  const creditCap = Math.max(tier.min, tier.base - (gross - tier.from) * tier.slope);
  // 건강·고용보험료와 주택자금 소득공제, 월세 세액공제는 표준세액공제(13만)와 함께 받을 수 없어 유리한 쪽 (소득세법 제59조의4 제9항). 연금보험료는 늘 빼 준다
  const itemized = Math.max(0, afterEarnedCredit(pensionBase - (health + longTermCare + employment) * 12 - Math.max(0, extra.deduction ?? 0)) - Math.max(0, extra.credit ?? 0));
  const tax = Math.min(itemized, Math.max(0, afterEarnedCredit(pensionBase) - r.standardCredit));
  return tax * (1 + r.localTaxPct / 100);
}

/** 연봉(세전, 만원)으로 월 실수령액을 어림한다 (본인 1인, 비과세·특별공제 제외) */
export function takeHomePay(annualIncome: number, r: PayrollRules = PAYROLL_2026): TakeHome {
  const gross = Math.max(0, annualIncome);
  const m = gross / 12;
  const ins = insurance(gross, r);
  const incomeTax = annualIncomeTax(gross, r) / 12;
  return { grossMonthly: m, ...ins, incomeTax, net: m - ins.pension - ins.health - ins.longTermCare - ins.employment - incomeTax };
}

/**
 * 맞벌이면 두 사람 실수령을 따로 어림해 더한다 (세금이 누진이라 한 사람이 다 버는 것보다 많이 남는다).
 * lowerIncome: 적은 쪽 연소득, 모르면 반씩 번다고 본다
 */
export function householdTakeHome(annualIncome: number, couple: { dualIncome: boolean; lowerIncome?: number }, r: PayrollRules = PAYROLL_2026): TakeHome {
  if (!couple.dualIncome) return takeHomePay(annualIncome, r);
  const lower = Math.min(couple.lowerIncome ?? annualIncome / 2, annualIncome / 2);
  const [a, b] = [takeHomePay(annualIncome - lower, r), takeHomePay(lower, r)];
  return Object.fromEntries((Object.keys(a) as Array<keyof TakeHome>).map((k) => [k, a[k] + b[k]])) as unknown as TakeHome;
}

/** 월 실수령액(만원)에서 세전 연봉(만원)을 거꾸로 어림한다. 실수령은 연봉이 오르면 늘기만 해서 이분 탐색 */
export function grossFromNet(monthlyNet: number, r: PayrollRules = PAYROLL_2026, couple: { dualIncome: boolean; lowerIncome?: number } = { dualIncome: false }): number {
  if (!(monthlyNet > 0)) return 0;
  let lo = 0;
  let hi = 100_000;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (householdTakeHome(mid, couple, r).net < monthlyNet) lo = mid;
    else hi = mid;
  }
  return Math.round(hi);
}

export interface BudgetInput {
  /** 월 실수령액 */
  takeHome: number;
  /** 주담대 월 상환 */
  mortgage: number;
  /** 다른 대출 월 상환 */
  otherDebt: number;
  /** 연 보유세 (재산세 + 종부세) */
  holdingTaxYear: number;
  /** 월 관리비 */
  maintenance: number;
  /** 월 생활비 (식비·교통·통신·보험 등) */
  living: number;
}

export interface Budget {
  /** 매달 나가는 돈 합계 */
  spend: number;
  /** 남는 돈 (음수면 모자람) */
  left: number;
  /** 실수령액 대비 집에 드는 돈(상환 + 보유세 + 관리비) 비율 % */
  housingSharePct: number;
}

/** 집을 산 뒤 한 달 살림 */
export function postPurchaseBudget(b: BudgetInput): Budget {
  const housing = b.mortgage + b.holdingTaxYear / 12 + b.maintenance;
  const spend = housing + b.otherDebt + b.living;
  return { spend, left: b.takeHome - spend, housingSharePct: b.takeHome > 0 ? (housing / b.takeHome) * 100 : 0 };
}

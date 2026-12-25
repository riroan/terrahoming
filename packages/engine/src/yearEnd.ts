import { annualIncomeTax } from './payroll';
import type { PayrollRules } from './rules/payroll';
import { YEAR_END_RULES, type YearEndRules } from './rules/yearEnd';
import type { RateType } from './types';

/** 연말정산 어림에 쓰는 가구·집 조건 */
export interface YearEndProfile {
  /** 세전 연소득 (가구) */
  annualIncome: number;
  /** 맞벌이면 한 사람이 공제받는다: 적은 쪽 소득을 알면 많이 버는 쪽이, 모르면 반씩 번다고 본다 */
  dualIncome?: boolean;
  lowerIncome?: number;
  /** 그 집의 공시가격 (취득 때) */
  assessed: number;
  /** 전용 85㎡ 초과 */
  over85: boolean;
  /** 주담대 만기(년)와 금리 유형 */
  termYears: number;
  rateType: RateType;
  payroll: PayrollRules;
}

const earner = (p: YearEndProfile) => {
  const all = Math.max(0, p.annualIncome);
  return p.dualIncome ? all - Math.min(p.lowerIncome ?? all / 2, all / 2) : all;
};

/** 주담대 이자 중 소득공제되는 금액의 한도 (0이면 대상이 아님) */
export function mortgageDeductionCap(p: Pick<YearEndProfile, 'assessed' | 'termYears' | 'rateType'>, r: YearEndRules = YEAR_END_RULES): number {
  const m = r.mortgage;
  if (p.assessed > m.maxAssessed) return 0;
  // 5년 이상 주기로 금리가 바뀌는 주기형은 고정금리로 본다. 혼합형은 고정 기간이 끝나면 변동이라 뺀다
  if (p.termYears >= m.long.minYears) return p.rateType === 'fixed' || p.rateType === 'periodic' ? m.long.fixedCap : m.long.otherCap;
  return p.termYears >= m.short.minYears ? m.short.cap : 0;
}

/** 집을 샀을 때 한 해 연말정산으로 돌려받는 세금 (지방소득세 포함) */
export function mortgageRefund(p: YearEndProfile, yearInterest: number, r: YearEndRules = YEAR_END_RULES): number {
  const deduction = Math.min(Math.max(0, yearInterest), mortgageDeductionCap(p, r));
  if (deduction <= 0) return 0;
  const income = earner(p);
  return annualIncomeTax(income, p.payroll) - annualIncomeTax(income, p.payroll, { deduction });
}

/** 전월세로 살 때 한 해 연말정산으로 돌려받는 세금 (전세대출 소득공제 + 월세 세액공제, 지방소득세 포함) */
export function tenantRefund(p: YearEndProfile, x: { yearRent: number; yearLoanPayment: number }, r: YearEndRules = YEAR_END_RULES): number {
  const income = earner(p);
  const deduction = p.over85 ? 0 : Math.min(r.jeonseLoan.cap, (Math.max(0, x.yearLoanPayment) * r.jeonseLoan.pct) / 100);
  const tier = p.over85 && p.assessed > r.rent.maxAssessedOver85 ? undefined : r.rent.tiers.find((t) => income <= t.maxIncome);
  const credit = tier ? (Math.min(r.rent.cap, Math.max(0, x.yearRent)) * tier.pct) / 100 : 0;
  if (deduction <= 0 && credit <= 0) return 0;
  return annualIncomeTax(income, p.payroll) - annualIncomeTax(income, p.payroll, { deduction, credit });
}

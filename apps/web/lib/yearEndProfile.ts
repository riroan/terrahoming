import { payrollRulesOn, type PurchaseInput, type PurchaseResult, type YearEndProfile } from '@terrahoming/engine';

/** 계산기 조건을 연말정산 어림에 쓰는 모양으로 (살까 말까의 두 비교가 같이 쓴다) */
export const yearEndProfile = (input: PurchaseInput, result: PurchaseResult, assessedRatioPct: number, couple: { dualIncome: boolean; lowerIncome?: number }): YearEndProfile => ({
  annualIncome: input.annualIncome,
  ...couple,
  assessed: (result.price * assessedRatioPct) / 100,
  over85: Boolean(input.over85),
  termYears: result.termYears,
  rateType: input.rateType,
  payroll: payrollRulesOn(),
});

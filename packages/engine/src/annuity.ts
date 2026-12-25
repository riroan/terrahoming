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

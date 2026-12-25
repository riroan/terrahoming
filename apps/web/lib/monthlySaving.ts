import { payrollRulesOn, takeHomePay } from '@terrahoming/engine';

export const SAVINGS_MODE_KEY = 'homeready.savingsMode.v1';

/** 저축 로드맵에서 '월소득의 %로' 저축한다고 골랐으면 그 금액(만원/월), 금액으로 넣었으면 null */
export function pctMonthlySaving(annualIncome: number): number | null {
  try {
    const m = JSON.parse(localStorage.getItem(SAVINGS_MODE_KEY) ?? 'null') as { byPct?: unknown; pct?: unknown; net?: unknown } | null;
    if (!m || m.byPct !== true || !(annualIncome > 0)) return null;
    const pct = typeof m.pct === 'number' && m.pct >= 0 && m.pct <= 100 ? m.pct : 30;
    if (m.net !== true) return Math.round((annualIncome / 12) * (pct / 100));
    const b = JSON.parse(localStorage.getItem('homeready.budget.v1') ?? 'null') as { takeHome?: unknown } | null;
    const net = b && typeof b.takeHome === 'number' && b.takeHome > 0 ? b.takeHome : takeHomePay(annualIncome, payrollRulesOn()).net;
    return Math.round((net * pct) / 100);
  } catch {
    return null;
  }
}

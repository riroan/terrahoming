import { householdTakeHome, payrollRulesOn } from '@terrahoming/engine';

export const SAVINGS_MODE_KEY = 'homeready.savingsMode.v1';

/** 계산기에 저장된 맞벌이 여부와 적은 쪽 소득 */
function savedCouple(): { dualIncome: boolean; lowerIncome?: number } {
  const h = (JSON.parse(localStorage.getItem('homeready.calculator.v2') ?? 'null') as { household?: { dualIncome?: unknown; lowerIncome?: unknown } } | null)?.household;
  return { dualIncome: h?.dualIncome === true, lowerIncome: typeof h?.lowerIncome === 'number' && h.lowerIncome >= 0 ? h.lowerIncome : undefined };
}

/** 저축 로드맵에서 '월소득의 %로' 저축한다고 골랐으면 그 금액(만원/월), 금액으로 넣었으면 null */
export function pctMonthlySaving(annualIncome: number): number | null {
  try {
    const m = JSON.parse(localStorage.getItem(SAVINGS_MODE_KEY) ?? 'null') as { byPct?: unknown; pct?: unknown; net?: unknown } | null;
    if (!m || m.byPct !== true || !(annualIncome > 0)) return null;
    const pct = typeof m.pct === 'number' && m.pct >= 0 && m.pct <= 100 ? m.pct : 30;
    if (m.net !== true) return Math.round((annualIncome / 12) * (pct / 100));
    const b = JSON.parse(localStorage.getItem('homeready.budget.v1') ?? 'null') as { takeHome?: unknown } | null;
    const net = b && typeof b.takeHome === 'number' && b.takeHome > 0 ? b.takeHome : householdTakeHome(annualIncome, savedCouple(), payrollRulesOn()).net;
    return Math.round((net * pct) / 100);
  } catch {
    return null;
  }
}

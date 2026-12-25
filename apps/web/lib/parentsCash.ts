/** 계산에 더한 부모님 지원 (세금을 내고 남는 돈, 만원). 보유 현금 칸과 따로 두어 두 번 더해지지 않고, 자금조달계획서의 제 칸에 들어간다 */
export interface ParentsCash {
  gift: number;
  loan: number;
}

export const parentsTotal = (p?: ParentsCash) => (p ? p.gift + p.loan : 0);

/** 저장된 값이 깨졌거나 0이면 없는 것으로 */
export function cleanParents(v: unknown): ParentsCash | undefined {
  const o = (v ?? {}) as Record<string, unknown>;
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 0);
  const p = { gift: n(o.gift), loan: n(o.loan) };
  return parentsTotal(p) > 0 ? p : undefined;
}

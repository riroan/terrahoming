import { getRuleSet, getRuleSetById, type PurchaseInput, type RuleSet } from '@terrahoming/engine';

/**
 * 시세 지도가 쓰는 계산기 조건: 계산기가 실제로 쓰는 현금(돌려받을 보증금·기존 집 판 돈 포함)과 고른 규칙(2027 가정 등).
 * 계산기가 계산할 때마다 저장하고, 시세 지도는 이걸로 최대 매매가·필요 현금을 계산한다 (두 화면 숫자가 어긋나지 않게)
 */
export const MAP_BASIS_KEY = 'homeready.mapBasis.v1';

export interface MapBasis {
  /** 매매가를 뺀 계산 입력 (cash는 보증금·판 돈을 더한 값) */
  input: Omit<PurchaseInput, 'price'>;
  rulesId: string;
  household?: { newlywed?: boolean; newborn?: boolean; dualIncome?: boolean; netAssets?: number | null; single?: boolean; age?: number };
}

/** 저장된 조건 (없거나 필수 칸이 비었으면 null) */
export function readMapBasis(): { basis: MapBasis; rules: RuleSet } | null {
  try {
    const b = JSON.parse(localStorage.getItem(MAP_BASIS_KEY) ?? 'null') as MapBasis | null;
    if (!b?.input || !(b.input.cash > 0) || !(b.input.annualIncome > 0)) return null;
    let rules: RuleSet;
    try {
      rules = getRuleSetById(b.rulesId);
    } catch {
      rules = getRuleSet(new Date());
    }
    return { basis: b, rules };
  } catch {
    return null;
  }
}

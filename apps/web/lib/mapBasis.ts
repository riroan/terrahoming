import { PRESALE_WAYS } from './presaleTerms';
import { getRuleSet, getRuleSetById, MARKET_MORTGAGE_RATE, type Lender, type OwnerStatus, type PurchaseInput, type RateType, type Region, type RuleSet, type PresaleTerms } from '@terrahoming/engine';
import { cleanPolicyLoan } from './policyLoan';

/** 계산기의 기본 조건 (첫 화면 예시값) */
export const DEFAULT_INPUT: PurchaseInput = {
  region: 'regulated',
  owner: 'firstTime',
  price: 90_000,
  cash: 35_000,
  annualIncome: 9_000,
  ratePct: MARKET_MORTGAGE_RATE.pct,
  termYears: 30,
  rateType: 'mixed',
  lender: 'bank',
  creditBalance: 3_000,
  creditRatePct: 5.5,
  otherAnnualDebt: 0,
  over85: false,
  // 선택 칸도 여기 있어야 저장값이 깨졌을 때 걸러진다
  incomeBefore: 0,
  incomeBefore2: 0,
  maxMonthlyPayment: 0,
  movingCost: 0,
};

// 값이 늘거나 줄면 타입 검사에서 걸리게 Record로 적는다
const REGIONS: Record<Region, 1> = { regulated: 1, metro: 1, local: 1 };
const OWNERS: Record<OwnerStatus, 1> = { firstTime: 1, noHome: 1, oneHomeDispose: 1, oneHomeKeep: 1, multiHome: 1 };
const RATES: Record<RateType, 1> = { variable: 1, mixed: 1, periodic: 1, fixed: 1 };
const LENDERS: Record<Lender, 1> = { bank: 1, nonBank: 1 };
const oneOf = <T extends string>(all: Record<T, 1>, v: unknown, d: T): T => (typeof v === 'string' && Object.hasOwn(all, v) ? (v as T) : d);

function cleanTerms(t: unknown): PresaleTerms | undefined {
  if (!t || typeof t !== 'object') return undefined;
  const v = t as Record<string, unknown>;
  const ok = (['days', 'depositPct', 'middlePct', 'loanPct'] as const).every((k) => typeof v[k] === 'number' && Number.isFinite(v[k]) && (v[k] as number) >= 0);
  return ok && PRESALE_WAYS.includes(v.way as PresaleTerms['way']) ? (t as PresaleTerms) : undefined;
}

/**
 * 저장된 조건을 계산에 쓸 수 있게 채운다. 예전 버전이 저장했거나 가져온 파일로 들어온 값에는 빠지거나 틀린 칸이 있을 수 있고,
 * 그대로 계산하면 한도가 0으로 나오거나 화면이 죽는다. 계산기와 같은 기본값을 쓴다
 */
export function completeInput(saved: Partial<PurchaseInput>): PurchaseInput {
  const out: Record<string, unknown> = { ...DEFAULT_INPUT, ...saved };
  for (const [k, d] of Object.entries(DEFAULT_INPUT)) {
    const v = out[k];
    if (typeof d === 'number' ? !(typeof v === 'number' && Number.isFinite(v) && v >= 0) : typeof v !== typeof d) out[k] = d;
  }
  const o = out as unknown as PurchaseInput;
  return {
    ...o,
    // '소형 빌라'는 계산기에 넣은 그 집 이야기라 지도·단지 페이지의 다른 집에는 쓰지 않는다
    smallHome: undefined,
    villa: undefined,
    presaleTerms: cleanTerms(o.presaleTerms),
    policyLoan: cleanPolicyLoan(o.policyLoan),
    region: oneOf(REGIONS, o.region, DEFAULT_INPUT.region),
    owner: oneOf(OWNERS, o.owner, DEFAULT_INPUT.owner),
    rateType: oneOf(RATES, o.rateType, DEFAULT_INPUT.rateType),
    lender: oneOf(LENDERS, o.lender, DEFAULT_INPUT.lender),
  };
}

/**
 * 시세 지도가 쓰는 계산기 조건: 계산기가 실제로 쓰는 현금(돌려받을 보증금·기존 집 판 돈 포함)과 고른 규칙(2027 가정 등).
 * 계산기가 계산할 때마다 저장하고, 시세 지도는 이걸로 최대 매매가·필요 현금을 계산한다 (두 화면 숫자가 어긋나지 않게)
 */
export const MAP_BASIS_KEY = 'homeready.mapBasis.v1';

export interface MapBasis {
  /** 매매가를 뺀 계산 입력 (cash는 보증금·판 돈을 더한 값) */
  input: Omit<PurchaseInput, 'price'>;
  rulesId: string;
  household?: { lowerIncome?: number; children?: number; newlywed?: boolean; newborn?: boolean; dualIncome?: boolean; netAssets?: number | null; single?: boolean; age?: number };
}

/** 저장된 조건 (없거나 필수 칸이 비었으면 null). 소득 0은 대출 없이 현금으로 사는 조건으로 본다 (빈칸이면 계산기가 저장하지 않는다) */
export function readMapBasis(): { basis: MapBasis; rules: RuleSet } | null {
  try {
    const b = JSON.parse(localStorage.getItem(MAP_BASIS_KEY) ?? 'null') as MapBasis | null;
    if (!b?.input || !(b.input.cash > 0) || !(b.input.annualIncome >= 0)) return null;
    let rules: RuleSet;
    try {
      rules = getRuleSetById(b.rulesId);
      // 저장한 뒤 규칙 기한이 지났으면(계산기를 거치지 않고 지도만 연 날) 오늘 규칙으로
      const now = getRuleSet(new Date());
      if (rules.effectiveFrom < now.effectiveFrom) rules = now;
    } catch {
      rules = getRuleSet(new Date());
    }
    const { price: _price, ...input } = completeInput(b.input);
    return { basis: { ...b, input }, rules };
  } catch {
    return null;
  }
}

import type { RuleSet } from '../types';

/**
 * 2026년 하반기 현행 규칙.
 * - 10·15 대책(2025): 서울 전역 규제지역, 규제지역 LTV 40%, 시가별 총액 한도, 수도권·규제지역 스트레스 금리 3.0%
 * - 6·27 대책(2025): 수도권 다주택자 구입 목적 주담대 금지, 수도권·규제지역 만기 30년, 생애최초 LTV 70%
 * - 지방 주담대 2단계 스트레스 DSR 유예(2026.7.1~12.31): 1.5% × 50%
 * - 8·13 대책(2026): LTV·DSR·총액 한도 유지
 */
const H2_2026: RuleSet = {
  id: '2026H2',
  effectiveFrom: '2026-07-01',
  effectiveTo: '2026-12-31',
  provisional: false,
  label: '2026년 하반기 현행 규제',
  sources: [
    '금융위원회 10·15 가계대출 수요 관리 강화 방안 (2025.10.15)',
    '금융위원회 6·27 가계부채 관리 강화 방안 (2025.6.27)',
    '지방 주담대 스트레스 DSR 2단계 유지 행정지도 (2026.6.30 보도)',
    '8·13 부동산 종합대책 (2026.8.13)',
  ],
  ltv: {
    regulated: { firstTime: 70, noHome: 40, oneHomeDispose: 40, oneHomeKeep: 0, multiHome: 0 },
    metro: { firstTime: 70, noHome: 70, oneHomeDispose: 70, oneHomeKeep: 0, multiHome: 0 },
    local: { firstTime: 80, noHome: 70, oneHomeDispose: 70, oneHomeKeep: 60, multiHome: 60 },
  },
  // 서민·실수요자 60%: 무주택 세대주, 부부합산 9,000만 이하 (10·15 대책 뒤에도 유지, 2026.6.30 규제지역 추가 지정 Q&A 보도).
  // 집값 상한은 자료마다 8억(대부분)과 투기과열지구 9억(금융위 2022년 자료·KB)으로 갈려 낮은 쪽으로 본다
  lowMidLtv: { region: 'regulated', pct: 60, maxPrice: 80_000, maxIncome: 9_000 },
  capTiers: [
    [150_000, 60_000],
    [250_000, 40_000],
    [null, 20_000],
  ],
  capRegions: ['regulated', 'metro'],
  maxTermYears: { regulated: 30, metro: 30, local: 40 },
  dsrLimitPct: { bank: 40, nonBank: 50 },
  mortgageStress: {
    regulated: { ratePct: 3.0, basePct: 100 },
    metro: { ratePct: 3.0, basePct: 100 },
    local: { ratePct: 1.5, basePct: 50 },
  },
  // 3단계(2025.7) 금융위 보도자료: 혼합형 60→80%, 주기형 30→40% (고정·주기 기간이 가장 짧은 구간, 길수록 더 낮다)
  rateTypeRatioPct: { variable: 100, mixed: 80, periodic: 40, fixed: 0 },
  // 지방은 2단계 유지라 유형별 비율도 2단계: 혼합형 60%, 주기형 30% (30년 만기·고정 기간이 가장 짧은 구간)
  rateTypeRatioPctByRegion: { local: { variable: 100, mixed: 60, periodic: 30, fixed: 0 } },
  creditLoan: { stressThreshold: 10_000, stressRatePct: 1.5, dsrTermYears: 5 },
  // 2028.12.31까지 연장. 인구감소지역은 2026.1.1부터 300만.
  // 전용 60㎡ 이하 연립·다세대·도시형생활주택은 3억(수도권 6억) 이하면 300만 (지방세특례제한법 36조의3, 회계사무소 해설 등 2차 자료)
  firstTimeTaxRelief: { maxPrice: 120_000, maxRelief: 200, maxReliefDepopulated: 300, smallHome: { maxRelief: 300, maxPrice: { regulated: 60_000, metro: 60_000, local: 30_000 } } },
  birthTaxRelief: { maxPrice: 120_000, maxRelief: 500, bornBy: '2028-12-31', beforeBirthYears: 1, afterBirthYears: 5, liveMonths: 3, keepYears: 3 },
  // 화면에 노출하지 않는 다주택 LTV와 감면 연장은 원문 대조 전
  verify: ['ltv.local.oneHomeKeep', 'ltv.local.multiHome', 'firstTimeTaxRelief', 'birthTaxRelief', 'lowMidLtv.maxPrice'],
};

/**
 * 2027년 상반기 현행 규칙.
 * 2026.12.10 가계부채 점검회의: 지방 주담대에 2027.1.1~6.30에도 2단계 스트레스 DSR(1.5% × 50%)을 적용한다 (유예 연장).
 * 수도권·규제지역은 3단계(3.0% × 100%) 그대로. 상반기 스트레스 금리는 은행연합회가 12월 말 고시하므로 그때 다시 확인한다.
 */
const H1_2027: RuleSet = {
  ...H2_2026,
  id: '2027H1',
  effectiveFrom: '2027-01-01',
  effectiveTo: '2027-06-30',
  provisional: false,
  label: '2027년 상반기 현행 규제',
  sources: [...H2_2026.sources, '금융위원회 관계기관 합동 가계부채 점검회의: 지방 주담대 2단계 스트레스 DSR 2027년 상반기까지 적용 (2026.12.10)'],
  // 8·13 대책의 DSR 소득산정 합리화 (금융위 카드뉴스: 2027.1.1 시행). 지난 소득을 넣은 사람에게만 적용한다.
  // 금감원 시행세칙 사전예고(2026.12.11, 2차 자료): 2027.1.25 시행 목표, 30% 초과는 2년·3년 평균 중 적은 쪽,
  // 1.24까지 계약하고 계약금을 냈거나 대출 신청이 접수됐으면 예전 기준. 확정 전이라 1월 1일부터 적용해 한도를 크게 잡지 않는다
  incomeAveraging: [
    { overPct: 20, years: 2 },
    { overPct: 30, years: 3 },
  ],
  verify: [...H2_2026.verify, 'mortgageStress (2027 상반기 스트레스 금리 고시)', 'incomeAveraging (시행세칙)'],
};

/**
 * 2027년 하반기 가정 규칙 (미발표).
 * 지방 주담대 유예가 끝나 3단계(1.5% × 100%)가 적용된다고 가정한다.
 * 금융위 발표가 나오면 수치를 고치고 provisional을 false로 바꾼다.
 */
const H2_2027_PROVISIONAL: RuleSet = {
  ...H1_2027,
  id: '2027H2-provisional',
  effectiveFrom: '2027-07-01',
  effectiveTo: undefined,
  provisional: true,
  label: '2027년 하반기 가정 (지방 유예 종료)',
  sources: [...H1_2027.sources, '가정: 지방 주담대 스트레스 DSR 유예 종료'],
  mortgageStress: {
    ...H1_2027.mortgageStress,
    local: { ratePct: 1.5, basePct: 100 },
  },
  rateTypeRatioPctByRegion: undefined,
  verify: [...H1_2027.verify, 'mortgageStress.local'],
};

/**
 * 계산기에 처음 넣어 두는 주담대 금리 (%). 규제가 아니라 시세라 달마다 바뀐다.
 * 한국은행 2026년 10월 신규취급액 주담대 평균 4.98% (고정형 5.13%, 변동형 4.90%, 2026-11-25 발표, 보도 기준)
 */
export const MARKET_MORTGAGE_RATE = { pct: 5.0, asOf: '2026-10' } as const;
/** 전세대출 금리 기본값 (%). 한국은행 2026년 8월 신규취급액 평균 4.35% (2026-09-30 발표, 보도 기준) */
export const MARKET_JEONSE_RATE = { pct: 4.4, asOf: '2026-08' } as const;

/** 지방 유예가 끝났다고 보는 가정 규칙 (화면의 '유예 종료 가정') */
export const LOCAL_DEFERRAL_END_ID = H2_2027_PROVISIONAL.id;
export const RULE_SETS: readonly RuleSet[] = [H2_2026, H1_2027, H2_2027_PROVISIONAL];

/** YYYY-MM-DD 문자열을 로컬 날짜로 비교하기 위한 키 */
function dateKey(d: Date | string): string {
  if (typeof d === 'string') return d;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * 주어진 날짜에 적용되는 규칙. 가정 규칙은 includeProvisional일 때만 고른다.
 * 다만 확정 규칙이 모두 기한(effectiveTo)을 넘겼으면 그 날짜에 맞는 가정 규칙을 쓴다
 * (새 규칙 발표 전에 지난 규칙을 계속 쓰지 않도록).
 */
export function getRuleSet(date: Date | string = new Date(), includeProvisional = false): RuleSet {
  const key = dateKey(date);
  const live = (r: RuleSet) => r.effectiveFrom <= key && (!r.effectiveTo || key <= r.effectiveTo);
  const confirmed = RULE_SETS.filter((r) => !r.provisional && live(r));
  const assumed = RULE_SETS.filter((r) => r.provisional && live(r));
  const picked = includeProvisional
    ? [...confirmed, ...assumed].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom)).at(-1)
    : (confirmed.at(-1) ?? assumed.at(-1));
  if (!picked) throw new Error(`${key}에 적용할 규칙이 없습니다`);
  return picked;
}

export function getRuleSetById(id: string): RuleSet {
  const r = RULE_SETS.find((x) => x.id === id);
  if (!r) throw new Error(`규칙 ${id}를 찾을 수 없습니다`);
  return r;
}

/**
 * 소득 평균 심사(incomeAveraging) 경과조치: 이날까지 계약하고 계약금을 냈으면 예전 기준 (금감원 시행세칙 사전예고 2026.12.11, 2차 자료. 확정 전)
 */
export const INCOME_AVERAGING_GRACE = '2027-01-24';

/** m개월 뒤에 적용될 규칙 (아직 가정인 규칙 포함). 고른 규칙(rules)보다 앞 규칙으로는 돌아가지 않는다 */
export function rulesByMonth(rules: RuleSet, from: Date = new Date()): (month: number) => RuleSet {
  const cache = new Map<number, RuleSet>();
  return (m) => {
    let v = cache.get(m);
    if (!v) {
      const then = getRuleSet(new Date(from.getFullYear(), from.getMonth() + m, Math.min(28, from.getDate())), true);
      v = m > 0 && then.effectiveFrom > rules.effectiveFrom ? then : rules;
      cache.set(m, v);
    }
    return v;
  };
}

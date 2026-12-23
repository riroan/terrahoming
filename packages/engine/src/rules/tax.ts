/**
 * 1주택 세금 규칙 (2026년 귀속 기준).
 * 금액 단위 만원, 비율 %.
 *
 * 2027년부터 바뀌는 것 (국회 의결, 2026.12 보도):
 * - 실거주 1주택 종부세 기본공제 12억 → 14억, 비거주 1주택은 12억 유지
 * - 종부세 공정시장가액비율 법정 하한 60% → 70%
 * 시행령이 나오면 2027 규칙을 따로 추가한다.
 */
export interface Bracket {
  /** 이 금액 이하 구간 (null이면 상한 없음) */
  upTo: number | null;
  ratePct: number;
}

export interface TaxRules {
  id: string;
  label: string;
  /** 양도소득세 */
  capitalGains: {
    /** 1세대 1주택 비과세 고가주택 기준 (양도가액) */
    exemptPriceLimit: number;
    minHoldYears: number;
    /** 취득 당시 조정대상지역이면 필요한 거주 기간 */
    minResideYearsIfAdjusted: number;
    basicDeduction: number;
    brackets: Bracket[];
    /** 지방소득세 (양도세의 %) */
    localTaxPct: number;
    /** 보유 1년 미만, 1~2년 단기 세율 (주택) */
    shortTermPct: { underOne: number; underTwo: number };
    /** 1세대 1주택 장기보유특별공제 (2년 이상 거주 시): 보유·거주 각 연 %, 각 최대 % */
    ltdOneHome: { holdPerYear: number; holdMax: number; holdFromYears: number; residePerYear: number; resideMax: number; resideFromYears: number };
    /** 일반 장기보유특별공제 (거주 2년 미만) */
    ltdGeneral: { perYear: number; max: number; fromYears: number };
  };
  /** 재산세 (주택) */
  property: {
    /** 1주택 공정시장가액비율: [공시가격 상한, 비율] */
    fairRatio: Array<[number | null, number]>;
    /** 1주택 특례세율 적용 공시가격 상한 */
    specialRateLimit: number;
    /** 과세표준 구간별 누진 (기본 세율) */
    standard: Bracket[];
    /** 1주택 특례세율 */
    special: Bracket[];
    /** 지방교육세 (재산세의 %) */
    eduPct: number;
    /** 도시지역분 (과세표준의 %) */
    cityPct: number;
  };
  /** 종합부동산세 (1세대 1주택) */
  comprehensive: {
    deduction: number;
    /** 실거주 1주택 기본공제 (없으면 deduction과 같음) */
    residentDeduction?: number;
    /** 1세대 1주택 과세 기준선: 공시가격이 이 이하면 거주 여부와 관계없이 종부세가 없다 (없으면 공제액이 곧 기준선) */
    taxThreshold?: number;
    fairRatioPct: number;
    brackets: Bracket[];
    /** 농어촌특별세 (종부세의 %) */
    ruralPct: number;
    /** 1세대 1주택 고령자 세액공제: [만 나이 이상, %] */
    seniorCredit: Array<[number, number]>;
    /** 1세대 1주택 장기보유 세액공제: [보유 연수 이상, %] */
    longHoldCredit: Array<[number, number]>;
    /** 두 공제 합산 한도 (%) */
    creditMaxPct: number;
  };
  /** 공동주택 공시가격 ÷ 시세 기본 가정 (%) */
  assessedRatioPct: number;
  /** 발표·의결됐지만 시행령 전이라 가정이 섞인 규칙 */
  provisional?: boolean;
  verify: string[];
}

export const TAX_2026: TaxRules = {
  id: 'tax2026',
  label: '2026년 귀속 세법',
  capitalGains: {
    exemptPriceLimit: 120_000,
    minHoldYears: 2,
    minResideYearsIfAdjusted: 2,
    basicDeduction: 250,
    brackets: [
      { upTo: 1_400, ratePct: 6 },
      { upTo: 5_000, ratePct: 15 },
      { upTo: 8_800, ratePct: 24 },
      { upTo: 15_000, ratePct: 35 },
      { upTo: 30_000, ratePct: 38 },
      { upTo: 50_000, ratePct: 40 },
      { upTo: 100_000, ratePct: 42 },
      { upTo: null, ratePct: 45 },
    ],
    localTaxPct: 10,
    shortTermPct: { underOne: 70, underTwo: 60 },
    ltdOneHome: { holdPerYear: 4, holdMax: 40, holdFromYears: 3, residePerYear: 4, resideMax: 40, resideFromYears: 2 },
    ltdGeneral: { perYear: 2, max: 30, fromYears: 3 },
  },
  property: {
    fairRatio: [
      [30_000, 43],
      [60_000, 44],
      [null, 45],
    ],
    specialRateLimit: 90_000,
    standard: [
      { upTo: 6_000, ratePct: 0.1 },
      { upTo: 15_000, ratePct: 0.15 },
      { upTo: 30_000, ratePct: 0.25 },
      { upTo: null, ratePct: 0.4 },
    ],
    special: [
      { upTo: 6_000, ratePct: 0.05 },
      { upTo: 15_000, ratePct: 0.1 },
      { upTo: 30_000, ratePct: 0.2 },
      { upTo: null, ratePct: 0.35 },
    ],
    eduPct: 20,
    cityPct: 0.14,
  },
  comprehensive: {
    deduction: 120_000,
    fairRatioPct: 60,
    brackets: [
      { upTo: 30_000, ratePct: 0.5 },
      { upTo: 60_000, ratePct: 0.7 },
      { upTo: 120_000, ratePct: 1.0 },
      { upTo: 250_000, ratePct: 1.3 },
      { upTo: 500_000, ratePct: 1.5 },
      { upTo: 940_000, ratePct: 2.0 },
      { upTo: null, ratePct: 2.7 },
    ],
    ruralPct: 20,
    seniorCredit: [[60, 20], [65, 30], [70, 40]],
    longHoldCredit: [[5, 20], [10, 40], [15, 50]],
    creditMaxPct: 80,
  },
  assessedRatioPct: 69,
  verify: ['property.fairRatio', 'assessedRatioPct', 'comprehensive.brackets'],
};

/**
 * 2027년 귀속: 종부세법 개정안 2026-12-02 본회의 가결 (실거주 1주택 공제 14억, 비거주 12억 유지, 공정시장가액비율 하한 70%).
 * 세율은 정부안(과표 6~12억 1.0→1.3%, 12~25억 1.3→1.5%, 25~50억 1.5→2.0%)을 따랐다. 6~12억 구간은 입법예고문으로 확인했고
 * 나머지 구간과 실제 공정시장가액비율(시행령)은 보도 기준 가정이다. 시행령이 나오면 확인하고 provisional을 끈다.
 */
export const TAX_2027_PROVISIONAL: TaxRules = {
  ...TAX_2026,
  id: 'tax2027-provisional',
  label: '2027년 귀속 (시행령 전 가정)',
  comprehensive: {
    ...TAX_2026.comprehensive,
    deduction: 120_000,
    residentDeduction: 140_000,
    // 비거주도 공시 14억 이하는 비과세, 넘으면 12억을 빼고 과세 (본회의 가결 보도 다수, 조문 대조 전)
    taxThreshold: 140_000,
    fairRatioPct: 70,
    brackets: [
      { upTo: 30_000, ratePct: 0.5 },
      { upTo: 60_000, ratePct: 0.7 },
      { upTo: 120_000, ratePct: 1.3 },
      { upTo: 250_000, ratePct: 1.5 },
      { upTo: 500_000, ratePct: 2.0 },
      { upTo: 940_000, ratePct: 2.0 },
      { upTo: null, ratePct: 2.7 },
    ],
  },
  provisional: true,
  verify: [...TAX_2026.verify, 'comprehensive.residentDeduction', 'comprehensive.taxThreshold', 'comprehensive.fairRatioPct'],
};

/**
 * 지금 집을 사면 처음 내는 보유세의 규칙. 해가 바뀌면 2027년 기준으로 (여러 화면이 같은 값을 보이게 한곳에서 고른다).
 */
export const taxRulesOn = (date: Date = new Date()): TaxRules => (date.getFullYear() >= 2027 ? TAX_2027_PROVISIONAL : TAX_2026);

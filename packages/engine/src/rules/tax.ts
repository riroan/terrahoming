/**
 * 1주택 세금 규칙 (2026년 귀속 기준).
 * 금액 단위 만원, 비율 %.
 *
 * 2026-12-02 본회의 의결, 12-22 공포된 개정 (보도 여러 곳 대조, 조문은 직접 대조하지 못함):
 * - 종부세: 2027년 실거주 공제 14억(비거주 12억)·공정시장가액비율 하한 70%·세율 인상, 2028년 주택 수 구분 없는 0.5~5.0% 세율표
 * - 종부세 세액공제: 보유 → 거주 기준. 2027년은 보유 공제 절반과 거주 공제 중 큰 쪽, 2028년부터 거주만. 고령자 공제와 합쳐 800만(2027)·600만(2028~) 한도
 * - 양도세: 장기보유특별공제가 2028년 보유 2%+거주 6%(한도 20억), 2029년부터 거주 8%(한도 10억). 2027년까지 양도는 지금 그대로
 * - 양도세 기본공제: 2027년 양도분부터 10년 이상 거주·양도가 30억 이하 1주택은 250만 → 2,500만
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
    /** 오래 산 1세대 1주택의 기본공제 (비과세 요건을 갖추고 이만큼 거주, 양도가 이 금액 이하) */
    longResident?: { minResideYears: number; maxSalePrice: number; basicDeduction: number };
    brackets: Bracket[];
    /** 지방소득세 (양도세의 %) */
    localTaxPct: number;
    /** 보유 1년 미만, 1~2년 단기 세율 (주택) */
    shortTermPct: { underOne: number; underTwo: number };
    /** 1세대 1주택 장기보유특별공제 (2년 이상 거주 시): 보유·거주 각 연 %, 각 최대 % */
    ltdOneHome: { holdPerYear: number; holdMax: number; holdFromYears: number; residePerYear: number; resideMax: number; resideFromYears: number };
    /** 일반 장기보유특별공제 (거주 2년 미만). 거주 공제(residePerYear)가 있으면 보유·거주 중 큰 쪽 */
    ltdGeneral: { perYear: number; max: number; fromYears: number; residePerYear?: number; resideMax?: number };
    /** 장기보유특별공제 금액 한도 (없으면 한도 없음) */
    ltdMaxAmount?: number;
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
    /** 부부 공동명의 1주택을 각자 과세할 때 한 사람의 공제 (실거주·비거주) */
    jointDeduction: { resident: number; other: number };
    /** 각자 과세할 때 한 사람 몫의 공시가격이 이 이하면 거주 여부와 관계없이 종부세가 없다 (없으면 공제액이 곧 기준선) */
    jointThreshold?: number;
    fairRatioPct: number;
    brackets: Bracket[];
    /** 농어촌특별세 (종부세의 %) */
    ruralPct: number;
    /** 1세대 1주택 고령자 세액공제: [만 나이 이상, %] */
    seniorCredit: Array<[number, number]>;
    /** 1세대 1주택 장기보유 세액공제: [보유 연수 이상, %] */
    longHoldCredit: Array<[number, number]>;
    /** 1세대 1주택 장기거주 세액공제: [거주 연수 이상, %]. 있으면 보유 공제와 비교해 큰 쪽을 쓴다 */
    longResideCredit?: Array<[number, number]>;
    /** 두 공제 합산 한도 (%) */
    creditMaxPct: number;
    /** 두 공제 합산 금액 한도 (1년, 없으면 한도 없음) */
    creditMaxAmount?: number;
  };
  /** 공동주택 공시가격 ÷ 시세 기본 가정: [시세 미만, %], 마지막은 상한 없음(null) */
  assessedRatio: Array<[number | null, number]>;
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
    jointDeduction: { resident: 90_000, other: 90_000 },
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
  // 2026·2027년 공동주택 시세반영률 (국토부 2027년 부동산 가격공시 추진방안, 2026.11.20 중앙부동산가격공시위원회): 평균 69%, 15억 이상은 75.3%
  assessedRatio: [[90_000, 68.1], [150_000, 69.2], [null, 75.3]],
  verify: ['property.fairRatio', 'property.special (2027년 연장 법안 국회 계류, 2026.12.25)', 'comprehensive.brackets'],
};

/**
 * 2027년 귀속. 세율은 의결안 보도(1·2주택 과표 6~12억 1.3%, 12~25억 1.5%, 25~50억 2.0%, 50~94억 2.7%, 94억 초과 3.5%)를 따랐다.
 * 실제 공정시장가액비율은 시행령으로 정해 법정 하한 70%로 가정한다. 시행령이 나오면 확인하고 provisional을 끈다.
 */
export const TAX_2027_PROVISIONAL: TaxRules = {
  ...TAX_2026,
  id: 'tax2027-provisional',
  label: '2027년 귀속 (시행령 전 가정)',
  capitalGains: { ...TAX_2026.capitalGains, longResident: { minResideYears: 10, maxSalePrice: 300_000, basicDeduction: 2_500 } },
  comprehensive: {
    ...TAX_2026.comprehensive,
    deduction: 120_000,
    residentDeduction: 140_000,
    // 비거주도 공시 14억 이하는 비과세, 넘으면 12억을 빼고 과세 (본회의 가결 보도 다수, 조문 대조 전)
    taxThreshold: 140_000,
    // 본회의 가결 보도 여러 곳 (비거주는 정부안 4억이 아니라 6억)
    jointDeduction: { resident: 90_000, other: 60_000 },
    // 1세대 1주택자가 아닌 개인(각자 과세하는 부부 포함)은 9억을 넘어야 납세의무가 있다 (종부세법 7조, 2026.12.22 공포. 세무법인 해설)
    jointThreshold: 90_000,
    fairRatioPct: 70,
    brackets: [
      { upTo: 30_000, ratePct: 0.5 },
      { upTo: 60_000, ratePct: 0.7 },
      { upTo: 120_000, ratePct: 1.3 },
      { upTo: 250_000, ratePct: 1.5 },
      { upTo: 500_000, ratePct: 2.0 },
      { upTo: 940_000, ratePct: 2.7 },
      { upTo: null, ratePct: 3.5 },
    ],
    longHoldCredit: [[5, 10], [10, 20], [15, 25]],
    longResideCredit: [[5, 20], [10, 40], [15, 50]],
    creditMaxAmount: 800,
  },
  provisional: true,
  verify: [...TAX_2026.verify, 'comprehensive.residentDeduction', 'comprehensive.taxThreshold', 'comprehensive.jointDeduction', 'comprehensive.fairRatioPct'],
};

/** 2028년: 종부세 단일 세율표·거주 공제만, 양도세 공제 보유 2%+거주 6% (한도 20억) */
export const TAX_2028_PROVISIONAL: TaxRules = {
  ...TAX_2027_PROVISIONAL,
  id: 'tax2028-provisional',
  label: '2028년 귀속 (시행령 전 가정)',
  capitalGains: {
    ...TAX_2027_PROVISIONAL.capitalGains,
    ltdOneHome: { ...TAX_2026.capitalGains.ltdOneHome, holdPerYear: 2, holdMax: 20, residePerYear: 6, resideMax: 60 },
    ltdGeneral: { perYear: 1, max: 15, fromYears: 3, residePerYear: 2, resideMax: 30 },
    ltdMaxAmount: 200_000,
  },
  comprehensive: {
    ...TAX_2027_PROVISIONAL.comprehensive,
    brackets: [
      { upTo: 30_000, ratePct: 0.5 },
      { upTo: 60_000, ratePct: 0.7 },
      { upTo: 120_000, ratePct: 1.3 },
      { upTo: 250_000, ratePct: 2.0 },
      { upTo: 500_000, ratePct: 3.0 },
      { upTo: 940_000, ratePct: 4.0 },
      { upTo: null, ratePct: 5.0 },
    ],
    longHoldCredit: [],
    creditMaxAmount: 600,
  },
};

/** 2029년부터: 양도세 공제가 거주 연 8%만 (한도 10억) */
export const TAX_2029_PROVISIONAL: TaxRules = {
  ...TAX_2028_PROVISIONAL,
  id: 'tax2029-provisional',
  label: '2029년 귀속 (시행령 전 가정)',
  capitalGains: {
    ...TAX_2028_PROVISIONAL.capitalGains,
    ltdOneHome: { ...TAX_2026.capitalGains.ltdOneHome, holdPerYear: 0, holdMax: 0, residePerYear: 8, resideMax: 80 },
    ltdGeneral: { perYear: 0, max: 0, fromYears: 3, residePerYear: 2, resideMax: 30 },
    ltdMaxAmount: 100_000,
  },
};

/** 그 날의 세금 규칙 (보유세는 그해, 양도세는 그날 판다고 볼 때). 여러 화면이 같은 값을 보이게 한곳에서 고른다 */
export const taxRulesOn = (date: Date = new Date()): TaxRules => {
  const y = date.getFullYear();
  return y >= 2029 ? TAX_2029_PROVISIONAL : y === 2028 ? TAX_2028_PROVISIONAL : y === 2027 ? TAX_2027_PROVISIONAL : TAX_2026;
};

/**
 * date에 산 집의 k번째(0부터) 보유세에 쓰는 규칙. 보유세는 6월 1일 소유자에게 매기므로
 * 6월 2일 뒤에 사면 첫 고지서는 다음 해 것이다
 */
export const holdingRulesOn = (date: Date = new Date(), k = 0): TaxRules => {
  const past = date.getMonth() > 5 || (date.getMonth() === 5 && date.getDate() > 1);
  return taxRulesOn(new Date(date.getFullYear() + (past ? 1 : 0) + k, 5, 1));
};

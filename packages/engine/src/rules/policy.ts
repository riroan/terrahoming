/**
 * 주택구입 정책대출 (주택도시기금 디딤돌, 주택금융공사 보금자리론).
 * 금액 단위 만원. 2025.6.27 대책 이후 한도 기준.
 * 공식 원문(기금e든든, 한국주택금융공사)과 대조하지 못한 값이 많아 verify에 모두 적었다.
 */
export interface PolicyProduct {
  id: 'newborn' | 'didimdol' | 'bogeumjari';
  name: string;
  provider: string;
  /** 부부합산 연소득 상한 */
  income: {
    base: number;
    firstTime?: number;
    newlywed?: number;
    dualIncome?: number;
    /**
     * 신혼 맞벌이가 합산 상한을 넘어도 한 사람 소득이 이 이하면 그 사람이 신청할 수 있다 (2026.10.19 신청분부터, '결혼 페널티' 완화).
     * 상환 능력(DTI)은 신청하는 사람 소득으로만 본다. ratePct: 이 길로 받을 때 금리가 따로 높으면 그 가정 금리
     */
    oneSpouse?: { limit: number; ratePct?: number };
  };
  /** 주택가격 상한 */
  priceLimit: { base: number; newlywed?: number };
  /** 대출 한도 */
  cap: { base: number; firstTime?: number; newlywed?: number };
  /** 순자산 상한 (없으면 심사 안 함). 해마다 가계금융복지조사 결과로 1월에 바뀐다: [신청하는 해, 상한], 빠른 해부터 */
  netAssetLimit?: Array<[number, number]>;
  /** 무주택만 가능한지 (보금자리론은 처분조건부 1주택 가능) */
  noHomeOnly: boolean;
  /** 출생 2년 이내 자녀 필요 */
  requiresNewborn: boolean;
  /** 전용면적 상한 (㎡, 없으면 제한 없음) */
  maxAreaM2?: number;
  /** 미혼 단독세대주 조건 (없으면 따로 보지 않음) */
  single?: { minAge: number; cap: number; capFirstTime?: number; priceLimit: number; maxAreaM2: number };
  /** 대략의 금리 범위 (안내용) */
  rateNote: string;
  /** 비교 계산용 가정 금리 (rateNote 범위의 가운데쯤, 실제 금리는 소득·만기·우대에 따라 다름) */
  typicalRatePct: number;
  notes: string[];
  officialSite: string;
}

/**
 * 기금 구입자금 대출의 순자산 상한 (신청하는 해).
 * 2027년: 주택도시기금 공지 보도(2026.12.15, 국제뉴스) — 2027.1.1 이후 신규 접수분부터 5.11억 → 5.39억. 보도는 신생아 특례를 예로 들었고,
 * 일반 디딤돌도 같은 기준(소득 4분위 평균 순자산)을 써 와서 같이 올린다. 기금e든든 원문과는 대조하지 못했다
 */
const PURCHASE_NET_ASSET: Array<[number, number]> = [
  [2026, 51_100],
  [2027, 53_900],
];

export const POLICY_PRODUCTS: PolicyProduct[] = [
  {
    id: 'newborn',
    name: '신생아 특례 디딤돌',
    provider: '주택도시기금',
    income: { base: 13_000, dualIncome: 20_000 },
    priceLimit: { base: 90_000 },
    cap: { base: 40_000 },
    netAssetLimit: PURCHASE_NET_ASSET,
    noHomeOnly: true,
    requiresNewborn: true,
    maxAreaM2: 85,
    rateNote: '연 1%대 후반~4%대, 소득과 만기에 따라 다름',
    typicalRatePct: 3.0,
    notes: ['대출 신청일 기준 2년 안에 출산(입양)한 무주택 가구', '수도권은 전용 85㎡ 이하', '대출받고 1개월 안에 전입해 살아야 함'],
    officialSite: '기금e든든 (enhuf.molit.go.kr)',
  },
  {
    id: 'didimdol',
    name: '디딤돌 대출',
    provider: '주택도시기금',
    // 한 사람 기준이면 만기별 최고 금리에 0.3%p를 더한다 (기금 공지 2026.10.16을 옮긴 2차 자료, 원문 대조 전)
    income: { base: 6_000, firstTime: 7_000, newlywed: 8_500, oneSpouse: { limit: 6_000, ratePct: 4.4 } },
    priceLimit: { base: 50_000, newlywed: 60_000 },
    cap: { base: 20_000, firstTime: 24_000, newlywed: 32_000 },
    netAssetLimit: PURCHASE_NET_ASSET,
    noHomeOnly: true,
    requiresNewborn: false,
    maxAreaM2: 85,
    // 미혼 단독세대주: 만 30세 이상, 한도 1.5억(생애최초 2억), 집값 3억·전용 60㎡ 이하 (주택금융공사 안내, 2026년 12월 확인)
    single: { minAge: 30, cap: 15_000, capFirstTime: 20_000, priceLimit: 30_000, maxAreaM2: 60 },
    rateNote: '연 2%대 중반~4%대 초반, 소득과 만기에 따라 다름 (2026년 12월)',
    typicalRatePct: 3.3,
    notes: ['전용 85㎡ 이하', '대출받고 1개월 안에 전입해 살아야 함', '신혼은 혼인 7년 이내', '미혼 단독세대주는 만 30세부터, 한도 1.5억(생애최초 2억)·집값 3억·전용 60㎡ 이하'],
    officialSite: '기금e든든 (enhuf.molit.go.kr)',
  },
  {
    id: 'bogeumjari',
    name: '보금자리론',
    provider: '한국주택금융공사',
    // 한 사람 7,000만: 한국주택금융공사 2026.9.28 발표 (언론 보도 다수)
    income: { base: 7_000, newlywed: 8_500, oneSpouse: { limit: 7_000 } },
    priceLimit: { base: 60_000 },
    // 생애최초 4.2억 (다자녀·전세사기 피해자 4억은 화면에서 묻지 않아 뺐다)
    cap: { base: 36_000, firstTime: 42_000 },
    noHomeOnly: false,
    requiresNewborn: false,
    // 2026년 12월 아낌e-보금자리론 연 5.0~5.3% (우대금리 최대 1.0%p 별도), 2026년 여섯 번 인상 (언론 보도)
    rateNote: '연 4%대 후반~5%대 고정금리 (2026년 12월, 우대금리 별도)',
    typicalRatePct: 5.0,
    notes: ['처분조건부 1주택도 가능', '만기까지 고정금리', '신혼은 자녀가 하나면 합산 9,000만, 둘이면 1억까지'],
    officialSite: '한국주택금융공사 (hf.go.kr)',
  },
];

export const POLICY_VERIFY = ['income', 'priceLimit', 'cap', 'netAssetLimit', 'single', 'rateNote', 'typicalRatePct'];

/** 정책대출 심사에서 보는 총부채상환비율(DTI) %: 이 대출 원리금과 다른 대출 이자가 연소득에서 차지하는 비율 */
export const POLICY_DTI_PCT = 60;

/** 정책대출의 LTV: 생애최초는 지방 80%, 그 밖은 70% */
export const POLICY_LTV = { firstTimeLocal: 80, default: 70 };

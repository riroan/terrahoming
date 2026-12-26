import type { PolicyCheck } from './policy';
/**
 * 금액 단위는 모두 "만원"이다. (9억 = 90_000)
 * 비율은 % 숫자다. (40% = 40)
 */

/** 주택 소재지 구분 */
export type Region =
  /** 투기과열지구·조정대상지역 (서울 25개구, 경기 일부) */
  | 'regulated'
  /** 수도권(서울·경기·인천) 중 비규제지역 */
  | 'metro'
  /** 비수도권 비규제지역 */
  | 'local';

/** 매수 시점의 주택 보유 상태 */
export type OwnerStatus =
  /** 무주택 + 생애최초 주택구입 */
  | 'firstTime'
  /** 무주택 (생애최초 아님) */
  | 'noHome'
  /** 1주택, 기존 주택 처분 조건부 */
  | 'oneHomeDispose'
  /** 1주택, 기존 주택 유지 (매수 후 2주택) */
  | 'oneHomeKeep'
  /** 2주택 이상 보유 (매수 후 3주택 이상) */
  | 'multiHome';

/** 주담대 금리 유형 */
export type RateType =
  | 'variable'
  /** 혼합형: 일정 기간 고정 후 변동 */
  | 'mixed'
  /** 주기형: 일정 주기마다 금리 재산정 */
  | 'periodic'
  /** 전 기간 고정 */
  | 'fixed';

export type Lender = 'bank' | 'nonBank';

export interface StressRule {
  /** 스트레스 금리 (%) */
  ratePct: number;
  /** 기본 적용비율 (%) */
  basePct: number;
}

/** 출시 전 원문 대조가 필요한 값의 경로 */
export type VerifyPath = string;

export interface RuleSet {
  id: string;
  /** 이 규칙이 적용되기 시작하는 날짜 (YYYY-MM-DD, 포함) */
  effectiveFrom: string;
  /** 적용이 끝나는 날짜 (YYYY-MM-DD, 포함). 없으면 다음 규칙 전까지 */
  effectiveTo?: string;
  /** 아직 발표되지 않은 가정 기반 규칙이면 true */
  provisional: boolean;
  label: string;
  sources: string[];
  /** 주택구입 목적 주담대 LTV (%) */
  ltv: Record<Region, Record<OwnerStatus, number>>;
  /** 서민·실수요자 우대 LTV: 무주택 세대주이고 부부합산 소득과 집값이 이 이하면 이 지역에서 pct까지 */
  lowMidLtv: { region: Region; pct: number; maxPrice: number; maxIncome: number };
  /** 시가 구간별 주담대 총액 한도. [시가 상한(포함), 한도] 오름차순, 마지막은 상한 없음(null) */
  capTiers: Array<[number | null, number]>;
  /** 총액 한도가 적용되는 지역 */
  capRegions: Region[];
  /** DSR 산정 시 인정하는 최장 만기 (년) */
  maxTermYears: Record<Region, number>;
  /** DSR 심사 소득: 1년 새 이만큼(%) 넘게 오르면 최근 몇 년 평균으로 본다 (없으면 최근 1년 소득). 낮은 비율부터. 3년이면 2년 평균과 견줘 적은 쪽 */
  incomeAveraging?: Array<{ overPct: number; years: number }>;
  /** DSR 한도 (%) */
  dsrLimitPct: Record<Lender, number>;
  /** 주담대 스트레스 금리 */
  mortgageStress: Record<Region, StressRule>;
  /** 금리 유형별 적용비율 (%) */
  rateTypeRatioPct: Record<RateType, number>;
  /** 지역별로 다른 유형별 적용비율 (예: 지방은 2단계 유지라 2단계 비율). 없으면 rateTypeRatioPct */
  rateTypeRatioPctByRegion?: Partial<Record<Region, Record<RateType, number>>>;
  creditLoan: {
    /** 이 잔액을 넘으면 신용대출에도 스트레스 금리 적용 (만원) */
    stressThreshold: number;
    stressRatePct: number;
    /** DSR 산정 시 신용대출 원금 분할 상환 기간 (년) */
    dsrTermYears: number;
  };
  /** 생애최초 취득세 감면 */
  /** 생애최초 취득세 감면. 인구감소지역은 한도가 더 크다 (2026.1.1부터) */
  firstTimeTaxRelief: { maxPrice: number; maxRelief: number; maxReliefDepopulated?: number; /** 전용 60㎡ 이하 연립·다세대·도시형생활주택(아파트 제외): 집값이 이 이하면 이 한도까지 */ smallHome?: { maxRelief: number; maxPrice: Record<Region, number> } };
  /** 출산·양육 주택 취득세 감면 (지방세특례제한법 36조의5): 집값이 이 이하면 이 한도까지. 생애최초 감면과 겹치면 큰 쪽만 */
  birthTaxRelief: { maxPrice: number; maxRelief: number; /** 이날까지 낳은 아이 */ bornBy: string; beforeBirthYears: number; afterBirthYears: number; liveMonths: number; keepYears: number };
  /** 원문 대조가 끝나지 않은 값의 경로 */
  verify: VerifyPath[];
}

/** 정책대출 자격을 볼 때만 쓰는 가구 조건 */
export interface PolicyHousehold {
  /** 혼인 7년 이내 신혼 */
  newlywed: boolean;
  /** 2년 이내 출산 */
  newborn: boolean;
  /** 맞벌이 */
  dualIncome: boolean;
  /** 맞벌이 둘 중 적은 쪽 연소득 (모르면 비워 둔다). 신혼은 합산 상한을 넘어도 한 사람 기준으로 될 수 있다 */
  lowerIncome?: number;
  /** 미성년 자녀 수 */
  children?: number;
  /** 서울이 아닌 것을 알면 false (방공제가 적다). 규제지역은 모르면 서울로 본다 */
  seoul?: boolean;
  /** 가구 순자산 (부동산·금융자산 − 부채) */
  netAssets: number;
  /** 미혼 단독세대주이면 만 나이 (아니면 비워 둔다) */
  singleAge?: number;
}

export interface BorrowerInput {
  region: Region;
  owner: OwnerStatus;
  /** 무주택 세대주이고 부부합산 연소득이 서민·실수요자 기준 이하 (본인이 확인) */
  lowMid?: boolean;
  /** 연소득 (세전, 만원). 최근 1년 */
  annualIncome: number;
  /** 그 전 1년의 연소득 (만원). 0이거나 없으면 크게 오르지 않은 것으로 본다 (DSR 심사 소득을 평균으로 보는 규칙용) */
  incomeBefore?: number;
  /** 2년 전 1년의 연소득 (만원). 3년 평균을 낼 때 쓴다 */
  incomeBefore2?: number;
  /** 주담대 금리 (%) */
  ratePct: number;
  /** 희망 만기 (년) */
  termYears: number;
  rateType: RateType;
  lender: Lender;
  /** 기존 신용대출 잔액 (만원) */
  creditBalance: number;
  /** 기존 신용대출 금리 (%) */
  creditRatePct: number;
  /** 그 밖의 대출 연 원리금 (만원) */
  otherAnnualDebt: number;
  /** 은행 주담대 대신 쓸 정책대출. 금리는 ratePct에 그 대출 금리를 넣는다 */
  policyLoan?: {
    id: string;
    household: PolicyHousehold;
    /** 순자산을 따로 넣지 않아 보유 현금으로 어림했는지 (현금을 바꿔 보면 순자산도 따라간다) */
    assetsFromCash?: boolean;
    /** 정책대출을 못 받을 때와 중도금 집단대출에 쓸 은행 주담대 조건 */
    bank?: Pick<BorrowerInput, 'ratePct' | 'rateType' | 'lender'>;
  };
  /** 스스로 정한 주담대 월 상환 상한 (만원). 0이거나 없으면 따지지 않는다 */
  maxMonthlyPayment?: number;
  /** 대출 없이 산다 */
  noLoan?: boolean;
}

/** 중도금을 내는 방법: 무이자 대출 / 이자를 입주 때 한꺼번에(후불제) / 이자를 매달 / 내 돈 */
export type MiddleWay = 'free' | 'deferred' | 'monthly' | 'cash';
export interface PresaleTerms {
  /** 계약부터 입주까지 */
  days: number;
  depositPct: number;
  middlePct: number;
  way: MiddleWay;
  /** 중도금 대출이 나오는 만큼 (분양가의 %). 없으면 중도금 전부 */
  loanPct?: number;
}

export interface PurchaseInput extends BorrowerInput {
  /** 매매가 (만원) */
  price: number;
  /** 보유 현금 (만원) */
  cash: number;
  /** 전용 85㎡ 초과 여부 */
  over85: boolean;
  /** 인구감소지역 주택 (생애최초 취득세 감면 한도 300만) */
  depopulated?: boolean;
  /** 전용 60㎡ 이하 연립·다세대·도시형생활주택 (생애최초 취득세 감면 한도 300만, 집값 상한 있음) */
  smallHome?: boolean;
  /** 아파트가 아닌 집 (빌라·연립·단독). 토지거래허가와 디딤돌 방공제가 아파트와 다르다 */
  villa?: boolean;
  /** 분양 대금을 내는 조건. presale일 때만 쓰고, 중도금 대출 이자를 필요 현금에 넣는다 */
  presaleTerms?: PresaleTerms;
  /** 출산 1년 전 ~ 5년 뒤 사이에 산다 (출산·양육 취득세 감면) */
  birthRelief?: boolean;
  /** 이사·입주 청소·간단한 수리 등 잔금 무렵 따로 드는 돈 (만원, 선택) */
  movingCost?: number;
  /** 인테리어: 부분·전체 수리 (평당 비용은 COST_RULES.interiorPerPyeong). 없으면 안 함 */
  interior?: 'partial' | 'full';
  /** 전용면적 ㎡ (인테리어 비용 계산용, 없으면 84) */
  areaM2?: number;
  /** 분양(청약)으로 산다: 시행사와 직접 계약해 중개보수가 없다 */
  presale?: boolean;
}

/** budget: 스스로 정한 월 상환 상한으로 정해지는 대출액 */
export type LimitKind = 'ltv' | 'cap' | 'dsr' | 'budget';

export interface LimitItem {
  kind: LimitKind;
  /** 한도 금액. 해당 없으면 Infinity */
  amount: number;
}

export interface LoanLimitResult {
  ruleSetId: string;
  ltvPct: number;
  limits: Record<LimitKind, number>;
  /** 최종 대출 가능액 (100만원 단위 내림) */
  loan: number;
  binding: LimitKind;
  /** 실제 계산에 쓴 만기 (규제 최장 만기로 제한) */
  termYears: number;
  /** 스트레스 가산금리 (%p) */
  stressAddPct: number;
  /** DSR 심사 금리 = 대출금리 + 가산금리 */
  dsrRatePct: number;
  dsrLimitPct: number;
  /** DSR 심사 소득: 보통 연소득 그대로, 크게 올랐으면 최근 years년 평균 */
  dsrIncome: { amount: number; years: number };
  /** 기존 대출 연 원리금 (신용대출 포함) */
  existingAnnualDebt: number;
  /** 새 주담대에 쓸 수 있는 연 원리금 여력 */
  annualRoom: number;
  /** 대출 실행 후 DSR (%) */
  dsrAfterPct: number;
  creditStressApplied: boolean;
  /** 정책대출로 계산했으면 그 자격 심사 (limits의 dsr과 dsr로 시작하는 값은 DTI 기준) */
  policy?: PolicyCheck;
}

export interface CostBreakdown {
  acquisitionTax: {
    ratePct: number;
    base: number;
    localEducation: number;
    ruralSpecial: number;
    relief: number;
    /** 어느 감면인지 (없으면 null) */
    reliefKind: 'firstTime' | 'birth' | null;
    total: number;
  };
  brokerage: number;
  /** 법무비·채권 할인·인지세 등 추정 */
  misc: number;
  /** 이사·입주 비용 (사용자 입력, 없으면 0) */
  moving: number;
  /** 인테리어 (선택, 없으면 0) */
  interior: number;
  total: number;
}

export interface PurchaseResult extends LoanLimitResult {
  price: number;
  costs: CostBreakdown;
  /** 필요한 총 현금 = 매매가 − 대출 + 부대비용 */
  cashNeeded: number;
  /** 필요 현금에 넣은 분양 중도금 대출 이자 (분양이 아니거나 무이자면 0) */
  middleInterest: number;
  /** 보유 현금 − 필요 현금 (음수면 부족) */
  cashGap: number;
  /** 월 상환액 (원리금균등, 실제 금리) */
  monthlyPayment: number;
  /** 금리 2%p 상승 시 월 상환액. 금리가 처음 다시 정해질 때 기준 (만기까지 고정이면 그대로) */
  monthlyPaymentPlus2: number;
}

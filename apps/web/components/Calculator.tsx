'use client';

import { useOtherTab } from '@/lib/otherTab';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PanelBoundary } from './ErrorBoundary';
import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  calcPurchase,
  presaleSchedule,
  capitalGainsOnSale,
  taxRulesOn,
  checkPolicyLoans,
  districtsOf,
  formatManwon as won,
  GYEONGGI_OTHER,
  getRuleSetById,
  rulesByMonth,
  rulesAtClosing,
  INCOME_AVERAGING_GRACE,
  annualPayment,
  MARKET_MORTGAGE_RATE,
  type OldHome,
  LOCAL_DEFERRAL_END_ID,
  RULE_SETS,
  getRuleSet,
  leaseTiming,
  type RuleSet,
  maxAffordablePrice,
  priceWall,
  priceCliffs,
  readiness,
  requiredMonthlySaving,
  PROVINCES,
  regionOf,
  placeOf,
  type LimitKind,
  type OwnerStatus,
  type Province,
  type PurchaseInput,
  type RateType,
  COST_RULES,
  DEAL_RULES,
  pctBeside,
  dsrIncome,
  lowMidOk,
  householdOf,
  maxPolicyPrices,
  withBankLoan,
  withCash,
  type PolicyCheck,
  policyPlan, grossFromNet, isVilla, householdTakeHome, payrollRulesOn, regionTerm,
  type PresaleTerms,
} from '@terrahoming/engine';
import { Help, MoneyInput, NumberInput, Select, districtOptions, panel, YEARLY_MAX, focusNext } from './ui';
import { BuyVsInvestPanel } from './panelInvest';
import { peekKept, putKept, useKept } from '@/lib/kept';
import { dropMapRent, getDecideShared, setDecideShared, type DecideShared } from '@/lib/decideShared';
import type { SaleTimingValue } from './SaleTiming';
import { OwnershipPanel } from './ownershipPanel';
import { MoveUpPanel } from './moveUpPanel';
import { TenantPurchasePanel } from './tenantPurchasePanel';
import { SaleOrder } from './saleOrder';
import { ComparePanel, LeversPanel, RepaymentPanel, SAVINGS_ASSUME, SavingsPanel, SchedulePanel, type Scenario } from './panels';
import { QuickStart } from './QuickStart';
import { PriceHint, scrollToOpenComplexOnReturn } from './marketData';
import { DECIDE_HANDOFF_KEY, type DecideHandoff } from '@/lib/handoff';
import { track } from './Usage';
import { isoDay } from '@/lib/dealDates';
import { cleanParents, parentsTotal, type ParentsCash } from '@/lib/parentsCash';
import { cleanPolicyLoan, limitJosa, limitName, policyProduct } from '@/lib/policyLoan';
import { DEFAULT_INPUT, MAP_BASIS_KEY, type MapBasis } from '@/lib/mapBasis';
import { FundingPanel, RefinancePanel, SubscriptionPanel } from './panels4';
import { BudgetPanel, FundingPlanPanel, GLOSSARY, GlossaryList, OffersPanel, VisitNotesPanel } from './panels5';
import { cliffText } from '@/lib/cliffText';
import { CashLadder, wallText, ChecklistPanel, DEAL_DATES_EVENT, addDealDays, fmtDealDate, loadDealDates, needsPermit, PrepayPanel, ProgressLog, RateShockPanel, ReadinessStrip, RegionComparePanel } from './panels3';
import { DEFAULT_HOUSEHOLD, DEFAULT_SALE, HoldingPanel, PolicyPanel, RentVsBuyPanel, SalePanel, type Household, type SaleState, singleAgeOf, unborn, eulReul, euroRo } from './panels2';
import { putSharedDates, sharedDates, type SharedDates } from '@/lib/dealDates';
import { cleanTerms, presaleDays, putPresaleTerms, usePresaleTerms, withPresaleTerms } from '@/lib/presaleTerms';
import { useMe } from './Account';

type Mode = 'forward' | 'reverse';

/** 지역을 바꾼다. 만기를 그 지역 최장으로 두고 있었으면 새 지역의 최장으로 따라간다 (지방은 40년까지 인정) */
const inRegion = (input: PurchaseInput, region: PurchaseInput['region']): PurchaseInput => ({ ...input, region, termYears: Math.min(regionTerm(input, getRuleSet(new Date())), getRuleSet(new Date()).maxTermYears[region]) });

type Tab = 'names' | 'levers' | 'policy' | 'funding' | 'subscription' | 'sale' | 'schedule' | 'repay' | 'holding' | 'budget' | 'rent' | 'savings' | 'checklist' | 'visits' | 'compare' | 'offers' | 'fundplan' | 'invest' | 'tenant';

interface State {
  input: PurchaseInput;
  province: Province;
  district: string;
  mode: Mode;
  scenario2027: boolean;
  /** 갈아타기: 기존 집 매도 정보 */
  sale: SaleState;
  /** 정책대출 가구 조건 */
  household: Household;
  /** 잔금일에 돌려받을 지금 집 전세 보증금 */
  leaseDeposit: number;
  /** 계산에 더한 부모님 지원 */
  parents?: ParentsCash;
  /** 은행 주담대 대신 쓸 정책대출 (은행 주담대 조건은 input에 그대로 둔다) */
  policy?: { id: string; /** 직접 넣은 금리 (안 넣었으면 상품의 가정 금리) */ ratePct?: number };
}

/** 비우면 계산하지 않는 필수 칸 */
type InputField = 'price' | 'cash' | 'annualIncome' | 'ratePct';
type ReqField = InputField | 'policyRate';
/** 2027년부터 DSR 심사 소득을 평균으로 보는 기준 (안내용) */
const INCOME_AVERAGING = getRuleSet(new Date(2027, 0, 2)).incomeAveraging;
const averageText = (years: number) => (years > 2 ? `최근 2년과 ${years}년 평균 중 적은 쪽` : `최근 ${years}년 평균`);
const REQ_NAME: Record<ReqField, string> = { price: '매매가', cash: '보유 현금', annualIncome: '연소득', ratePct: '주담대 금리', policyRate: '정책대출 금리' };

/** 저장하거나 링크로 받은 빈칸 목록 (모르는 이름은 버린다) */
const blankOf = (list: unknown): Partial<Record<ReqField, true>> =>
  Array.isArray(list) ? Object.fromEntries(list.filter((k) => (Object.keys(REQ_NAME) as unknown[]).includes(k)).map((k) => [k as ReqField, true as const])) : {};

const DEFAULT_STATE: State = {
  leaseDeposit: 0,
  input: DEFAULT_INPUT,
  province: 'seoul',
  district: '노원구',
  mode: 'forward',
  scenario2027: false,
  sale: DEFAULT_SALE,
  household: DEFAULT_HOUSEHOLD,
};

/** 저장된 가구 조건에서 깨진 칸을 고친다 */
function cleanHousehold(saved: Partial<Household>): Household {
  const h = { ...DEFAULT_HOUSEHOLD, ...saved } as unknown as Record<string, unknown>;
  for (const k of ['newlywed', 'newborn', 'dualIncome', 'single'] as const) if (k in h && typeof h[k] !== 'boolean') h[k] = false;
  if (h.dueDate !== undefined && !(typeof h.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(h.dueDate))) delete h.dueDate;
  for (const k of ['netAssets', 'age', 'lowerIncome', 'children'] as const) if (h[k] !== undefined && h[k] !== null && !(typeof h[k] === 'number' && Number.isFinite(h[k]) && h[k] >= 0)) h[k] = k === 'netAssets' ? null : undefined;
  return h as unknown as Household;
}

/** 저장한 조건의 기존 집 대출: DSR에 넣었는지, 금리, 남은 기간 */
function cleanOldLoan(v: unknown): Pick<NonNullable<Scenario['own']>, 'oldLoan'> | null {
  const x = v as Partial<Record<'inDebt' | 'ratePct' | 'termYears', unknown>> | null | undefined;
  const ok = (n: unknown, max: number): n is number => typeof n === 'number' && n >= 0 && n <= max;
  return x && ok(x.inDebt, 1) && ok(x.ratePct, 100) && ok(x.termYears, 50) ? { oldLoan: { inDebt: x.inDebt, ratePct: x.ratePct, termYears: x.termYears } } : null;
}

/** 저장된 비교 목록. 가져온 파일로 들어온 것도 숫자 칸을 검증한다. 목록이 아니면 null */
function readScenarios(): Scenario[] | null {
  const list = JSON.parse(localStorage.getItem(SCENARIO_KEY) ?? '[]') as unknown;
  if (!Array.isArray(list)) return null;
  return list
    .filter((sc): sc is Scenario => typeof sc === 'object' && sc !== null && typeof (sc as Scenario).input === 'object' && (sc as Scenario).input !== null)
    .slice(0, 6)
    .map((sc) => {
      const inp: PurchaseInput = { ...cleanNumbers({ ...DEFAULT_STATE.input, ...sc.input }, DEFAULT_STATE.input), owner: toSupportedOwner(sc.input.owner), policyLoan: cleanPolicyLoan(sc.input.policyLoan) };
      // 금리 유형·대출 기관도 지금 상태와 같은 기준으로 검증한다
      if (!RATE_TYPES.some(([t]) => t === inp.rateType)) inp.rateType = DEFAULT_STATE.input.rateType;
      if (inp.lender !== 'bank' && inp.lender !== 'nonBank') inp.lender = DEFAULT_STATE.input.lender;
      // 판 돈을 더하기 전 현금과 기존 집: 깨졌으면 버리고 예전 방식으로 읽는다
      const cash = sc.own?.cash;
      const own = typeof cash === 'number' && Number.isFinite(cash) && cash >= 0 ? { cash, ...(typeof sc.own?.otherAnnualDebt === 'number' && sc.own.otherAnnualDebt >= 0 ? { otherAnnualDebt: sc.own.otherAnnualDebt } : {}), ...(SALE_TIMINGS.includes(sc.own?.saleTiming as SaleTimingValue) ? { saleTiming: sc.own!.saleTiming } : {}), ...(cleanOldLoan(sc.own?.oldLoan) ?? {}), ...(sc.own?.sale && typeof sc.own.sale === 'object' ? { sale: cleanSale(sc.own.sale) } : {}), ...(inp.policyLoan && sc.own?.household && typeof sc.own.household === 'object' ? { household: cleanHousehold(sc.own.household), policyRate: typeof sc.own.policyRate === 'number' && sc.own.policyRate >= 0 && sc.own.policyRate <= YEARLY_MAX ? sc.own.policyRate : undefined } : {}), parents: cleanParents(sc.own?.parents) } : undefined;
      return { ...sc, name: String(sc.name ?? ''), input: inp, own };
    });
}

/**
 * 도구 화면은 표와 그래프가 많아 무겁다. 조건을 치는 동안에는 입력 칸과 위 결과를 먼저 그리고 도구는 그다음에 그린다.
 * now: 도구 안의 입력 칸 값을 계산기가 들고 있으면(기존 집 매도, 정책대출) 글자가 늦지 않게 바로 그린다
 */
function Later({ now, children }: { now: boolean; children: ReactNode }) {
  const later = useDeferredValue(children);
  return now ? children : later;
}

/** 지금은 매수 후 1주택이 되는 경우만 다룬다 (다주택은 이후 단계) */
const OWNERS: Array<[OwnerStatus, string]> = [
  ['firstTime', '무주택, 생애최초 구입'],
  ['noHome', '무주택 (생애최초 아님)'],
  ['oneHomeDispose', '1주택, 기존 집 팔고 갈아타기'],
];
const SUPPORTED_OWNERS = new Set<OwnerStatus>(OWNERS.map(([o]) => o));
/** 지원하지 않는 보유 상태(예전에 저장된 다주택 조건)는 처분조건부 1주택으로 바꾼다 */
const toSupportedOwner = (o: OwnerStatus): OwnerStatus => (SUPPORTED_OWNERS.has(o) ? o : 'oneHomeDispose');
const RATE_TYPES: Array<[RateType, string]> = [
  ['variable', '변동형'],
  ['mixed', '혼합형 (5년 고정 후 변동)'],
  ['periodic', '주기형 (5년 주기)'],
  ['fixed', '전 기간 고정'],
];
const TABS: Array<[Tab, string]> = [
  ['levers', '한도 늘리기'],
  ['policy', '정책대출'],
  ['offers', '은행 견적 비교'],
  ['funding', '부모님 지원'],
  ['subscription', '청약 가점'],
  ['sale', '기존 집 팔기'],
  ['schedule', '돈 내는 일정'],
  ['tenant', '세 낀 집 사기'],
  ['fundplan', '자금조달계획서'],
  ['repay', '상환 계획'],
  ['names', '단독·공동명의'],
  ['holding', '보유 비용'],
  ['budget', '한 달 살림'],
  ['rent', '전월세 vs 매수'],
  ['invest', '매수 vs 주식'],
  ['savings', '저축 로드맵'],
  ['checklist', '매수 절차'],
  ['visits', '임장 노트'],
  ['compare', '조건 비교'],
];
type Group = 'loan' | 'money' | 'decide' | 'ready';
const GROUPS: Array<[Group, string, Tab[]]> = [
  ['loan', '대출', ['levers', 'policy', 'offers', 'repay']],
  ['money', '돈 마련', ['savings', 'funding', 'sale', 'schedule', 'tenant', 'fundplan']],
  ['decide', '따져 보기', ['holding', 'budget', 'names', 'rent', 'invest', 'compare']],
  ['ready', '살 준비', ['subscription', 'checklist', 'visits']],
];
/** 이보다 싼 최대 매매가는 살 집이 없다고 본다 (규제 수치가 아닌 화면 기준) */
const MIN_REALISTIC_PRICE = 5_000;
/** 집값(역산 결과)에 기대는 도구 */
const PRICE_TABS: Tab[] = ['levers', 'policy', 'offers', 'funding', 'repay', 'schedule', 'tenant', 'fundplan', 'holding', 'budget', 'names', 'rent', 'invest', 'savings'];
/** 링크에 같이 담는 도구 값: 지금 집 vs 새 집의 기간과 지금 대출 */
const SHARED_DEFAULTS = { 'moveup.years': 10, 'moveup.extra': 0, 'moveup.rate': MARKET_MORTGAGE_RATE.pct, 'moveup.term': 20, 'schedule.oldLoanInDebt': 1 };
const SHARED_TOOLS = Object.keys(SHARED_DEFAULTS) as Array<keyof typeof SHARED_DEFAULTS>;
const SALE_TIMINGS: SaleTimingValue[] = ['sellFirst', 'sold', 'buyFirst'];
const groupOf = (t: Tab): Group => GROUPS.find(([, , ts]) => ts.includes(t))![0];
const REGION_NAME = { regulated: '규제지역', metro: '수도권 비규제', local: '지방' } as const;
const STORAGE_KEY = 'homeready.calculator.v2';
/** 비워 둔 필수 칸 (새로고침해도 예시값이 다시 보이지 않게) */
export const BLANK_KEY = 'homeready.blank.v1';
const SCENARIO_KEY = 'homeready.scenarios.v1';

/** blank: 비워 둔 필수 칸 (받는 사람에게 예시값이 넣은 값처럼 보이지 않게) */
function encodeState(s: State & { blank?: string[]; presaleTerms?: PresaleTerms; dates?: SharedDates | null; saleTiming?: SaleTimingValue; tools?: Record<string, unknown> }): string {
  const json = JSON.stringify(s);
  return btoa(String.fromCharCode(...new TextEncoder().encode(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function decodeState(code: string): Partial<State> | null {
  try {
    const b64 = code.replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)) as Partial<State>;
  } catch {
    return null;
  }
}
/** 숫자 칸은 유한한 0 이상의 수만 받고, 아니면(음수·문자 등) 기본값으로 둔다 (가져온 파일·공유 링크·옛 저장값) */
function cleanNumbers<T extends object>(v: T, base: T): T {
  const out = { ...v } as Record<string, unknown>;
  for (const [k, d] of Object.entries(base)) {
    const x = out[k];
    if (typeof d === 'number') out[k] = typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : d;
    else if (typeof d === 'boolean' && typeof x !== 'boolean') out[k] = d;
  }
  return out as T;
}
/** 예전 버전(c366f2c 전)의 기존 집 예시값. 화면을 열기만 해도 저장돼 갈아타기를 고르면 넣지 않은 6억·4억 등이 현금에 더해졌다 */
const LEGACY_SALE_EXAMPLE = { salePrice: 60_000, acquisitionCost: 40_000, holdYears: 5, resideYears: 5, loanBalance: 15_000, adjustedAtPurchase: false } as const;
const isLegacySaleExample = (x: unknown) =>
  !!x && typeof x === 'object' && !('missing' in x) && Object.entries(LEGACY_SALE_EXAMPLE).every(([k, v]) => (x as Record<string, unknown>)[k] === v);
function cleanSale(x: Partial<SaleState>): SaleState {
  const s = cleanNumbers({ ...DEFAULT_SALE, missing: undefined, ...x } as SaleState, DEFAULT_SALE);
  s.missing = Array.isArray(s.missing) ? s.missing.filter((m) => ['acquisitionCost', 'holdYears', 'resideYears'].includes(m)) : undefined;
  return s;
}
function merge(saved: Partial<State> | null): State {
  if (!saved || typeof saved !== 'object') return DEFAULT_STATE;
  // 넣은 적 없는 예전 예시값이면 지금 기본값(비어 있음, 넣으라고 안내)으로 바꾼다
  if (isLegacySaleExample(saved.sale)) saved = { ...saved, sale: undefined };
  const s: State = { ...DEFAULT_STATE, ...saved, input: { ...DEFAULT_STATE.input, ...(saved.input ?? {}) }, sale: saved.sale ?? DEFAULT_SALE, household: { ...DEFAULT_HOUSEHOLD, ...(saved.household ?? {}) } };
  s.input = cleanNumbers(s.input, DEFAULT_STATE.input);
  s.sale = cleanSale(s.sale);
  if (typeof s.leaseDeposit !== 'number' || !Number.isFinite(s.leaseDeposit) || s.leaseDeposit < 0) s.leaseDeposit = DEFAULT_STATE.leaseDeposit;
  if (![10, 20, 30, 40].includes(s.input.termYears)) s.input.termYears = DEFAULT_STATE.input.termYears;
  if (!RATE_TYPES.some(([t]) => t === s.input.rateType)) s.input.rateType = DEFAULT_STATE.input.rateType;
  if (s.mode !== 'forward' && s.mode !== 'reverse') s.mode = DEFAULT_STATE.mode;
  if (s.input.lender !== 'bank' && s.input.lender !== 'nonBank') s.input.lender = DEFAULT_STATE.input.lender;
  if (s.input.interior !== 'partial' && s.input.interior !== 'full') delete s.input.interior;
  if (s.input.areaM2 !== undefined && !(typeof s.input.areaM2 === 'number' && Number.isFinite(s.input.areaM2) && s.input.areaM2 > 0)) delete s.input.areaM2;
  if (s.input.presale !== undefined && typeof s.input.presale !== 'boolean') delete s.input.presale;
  if (s.input.smallHome === true) s.input.villa = true; // 빌라 칸이 생기기 전에 저장한 값
  for (const k of ['lowMid', 'smallHome', 'villa', 'birthRelief', 'noLoan'] as const) if (s.input[k] !== undefined && typeof s.input[k] !== 'boolean') delete s.input[k];
  if (typeof s.scenario2027 !== 'boolean') s.scenario2027 = DEFAULT_STATE.scenario2027;
  s.household = cleanHousehold(s.household);
  s.parents = cleanParents(s.parents);
  // 모르는 시·도나 시·구는 기본값으로 (구는 비워 두면 시·도 기준)
  if (!PROVINCES.some(([k]) => k === s.province)) {
    s.province = DEFAULT_STATE.province;
    s.district = DEFAULT_STATE.district;
  } else if (typeof s.district !== 'string' || (s.district && !districtsOf(s.province).includes(s.district))) {
    s.district = '';
  }
  delete s.input.policyLoan; // 계산할 때 policy와 household로 만든다
  s.policy = s.policy && policyProduct(s.policy.id) ? { id: s.policy.id, ...(typeof s.policy.ratePct === 'number' && s.policy.ratePct >= 0 && s.policy.ratePct <= YEARLY_MAX ? { ratePct: s.policy.ratePct } : {}) } : undefined;
  s.input.region = regionOf(s.province, s.district);
  s.input.owner = toSupportedOwner(s.input.owner);
  return s;
}
function placeName(p: Province, d: string) {
  const prov = PROVINCES.find(([k]) => k === p)?.[1] ?? '';
  if (p === 'gyeonggi' && d === GYEONGGI_OTHER) return '경기';
  if (p === 'other') return d || '지방';
  if (!d) return prov;
  return p === 'seoul' || p === 'gyeonggi' ? `${prov} ${d}` : prov;
}

/** 계산기에서 옮겨 '살까 말까' 탭에서만 보이는 도구 */
const DECIDE_TABS: Tab[] = ['rent', 'invest'];
/** 보던 도구: 다른 화면에 다녀오거나 새로고침해도 그 도구로 돌아온다 (브라우저 탭을 닫으면 처음으로) */
const TAB_KEY = 'homeready.tab';

/** view='decide': '살까 말까' 탭. 계산기와 같은 조건(저장값)을 쓰되 매매가·현금·소득만 보이고 두 비교 도구만 그린다 */
export default function Calculator({ view = 'calc' }: { view?: 'calc' | 'decide' } = {}) {
  const router = useRouter();
  const [state, setState] = useState<State>(DEFAULT_STATE);
  // 비운 필수 칸. 칸을 비워도 계산 값은 그대로라, 그 값이 어떤 경로로든(입력·되돌리기·불러오기·적용) 바뀌면 빈칸 표시를 푼다
  const [blank, setBlank] = useState<Partial<Record<ReqField, true>>>({});
  const [prevInput, setPrevInput] = useState(state.input);
  if (prevInput !== state.input) {
    setPrevInput(state.input);
    const changed = (Object.keys(blank) as ReqField[]).filter((k) => k !== 'policyRate' && prevInput[k] !== state.input[k]);
    if (changed.length) setBlank((b) => Object.fromEntries(Object.entries(b).filter(([k]) => !changed.includes(k as ReqField))));
  }
  // 예시값으로 되돌리면 입력 칸을 새로 그려 빈칸 표시를 지운다
  const [formKey, setFormKey] = useState(0);
  const [loaded, setLoaded] = useState(false);
  // 서버에서는 빠른 시작을 그려 두고, 돌아온 사람은 <head>의 스크립트가 그리기 전에 숨긴다 (늦게 끼어들어 화면이 밀리지 않게)
  const [firstVisit, setFirstVisit] = useState(true);
  const [tab, setTab] = useState<Tab>('levers');
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  // 알림의 되돌리기처럼 나중에 실행되는 함수가 최신 목록을 보게
  const scenariosRef = useRef(scenarios);
  scenariosRef.current = scenarios;
  const [toast, setToastRaw] = useState('');
  // 계산 조건을 바꾸는 알림에는 '되돌리기'를 붙인다 (바꾸기 전 상태)
  const [undoState, setUndoState] = useState<State | null>(null);
  // 되돌리기를 건 바로 그 변경은 건너뛰고, 그 뒤 다른 변경이 생기면 되돌리기를 거둔다 (나중 입력이 사라지지 않게)
  const undoArmed = useRef(false);
  // 되돌리기를 건 버튼 (되돌린 뒤 포커스를 돌려준다)
  const undoOrigin = useRef<HTMLElement | null>(null);
  // 되돌릴 때 조건과 함께 돌려놓을 빈칸 목록 (안 그러면 비워 둔 칸에 예시값이 내 값처럼 나온다)
  const undoBlank = useRef<Partial<Record<ReqField, true>>>({});
  // 첫 방문에서 불러오기로 빠른 시작을 닫았으면, 되돌릴 때 빠른 시작도 돌려놓는다
  const undoFirstVisit = useRef(false);
  // 알림에 마우스나 포커스가 있으면 사라지지 않게
  const [toastHold, setToastHold] = useState(false);
  // 알림의 바로 가기 버튼 (결과 보기, 돌아가기 등)
  const [toastAction, setToastAction] = useState<{ label: string; run: () => void } | null>(null);
  /** 되돌릴 때 같이 되돌릴 전월세 (지도에서 넘어와 바뀐 경우) */
  const undoRent = useRef<Pick<DecideShared, 'deposit' | 'monthlyRent' | 'fromMap'> | null>(null);
  /** 되돌릴 때 같이 되돌릴 분양 납부 조건 */
  const [datesKey, setDatesKey] = useState(0);
  const undoTerms = useRef<(() => void) | null>(null);
  const setToast = (msg: string, undo?: State, action?: { label: string; run: () => void }, blankBefore = blank) => {
    undoArmed.current = Boolean(undo);
    undoBlank.current = blankBefore;
    undoFirstVisit.current = false;
    undoRent.current = null;
    undoTerms.current = null;
    if (undo) undoOrigin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setUndoState(undo ?? null);
    setToastAction(action ?? null);
    setToastRaw(msg);
  };
  const showResult = { label: '결과 보기', run: () => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) };
  useEffect(() => {
    if (undoArmed.current) {
      undoArmed.current = false;
      return;
    }
    setUndoState(null);
  }, [state]);
  const [rentPrefill, setRentPrefill] = useState<{ deposit: number; monthlyRent: number; label: string; n: number; type?: 'apt' | 'villa' } | null>(null);
  /** 지도에서 고른 전월세를 두 비교에 넣는다 (받을 때 한 번만) */
  const [, setStay] = useKept('rent.stay', false);
  const prefillRent = (p: { deposit: number; monthlyRent: number; label: string; type?: 'apt' | 'villa' }) => {
    setRentPrefill({ ...p, n: 1 });
    setStay(false); // 고른 전세가 '지금 집에 계속 살기'에 가려지지 않게
    setDecideShared({ deposit: p.deposit, monthlyRent: p.monthlyRent, fromMap: true });
  };
  const resultRef = useRef<HTMLElement>(null);
  const toolsRef = useRef<HTMLElement>(null);
  const lastInGroup = useRef<Partial<Record<Group, Tab>>>({});
  const [resultVisible, setResultVisible] = useState(true);

  useEffect(() => {
    const el = resultRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setResultVisible(!!e?.isIntersecting), { threshold: 0.05 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // 글자를 입력하는 동안에는 아래 요약 막대를 숨긴다 (휴대폰에서 자판 위로 떠서 입력칸을 가린다)
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const isField = (t: EventTarget | null) =>
      t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || (t instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'range'].includes(t.type));
    const on = (e: FocusEvent) => isField(e.target) && setTyping(true);
    const off = (e: FocusEvent) => isField(e.target) && !isField(e.relatedTarget) && setTyping(false);
    document.addEventListener('focusin', on);
    document.addEventListener('focusout', off);
    return () => {
      document.removeEventListener('focusin', on);
      document.removeEventListener('focusout', off);
    };
  }, []);

  // 이미 열어 둔 화면의 주소 칸에 공유 링크를 붙여 넣으면 화면은 그대로고 #만 바뀐다: 새로 불러 아래에서 읽게 한다
  useEffect(() => {
    const onHash = (e: HashChangeEvent) => {
      if (new URL(e.newURL).hash.startsWith('#s=')) window.location.reload();
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // 링크로 받은 조건 → 저장된 조건 → 기본값 순서
  useEffect(() => {
    const hash = window.location.hash.match(/^#s=(.+)$/);
    let saved: Partial<State> | null = hash ? decodeState(hash[1]!) : null;
    let first = false;
    // 저장된 빈칸 목록. 공유 링크로 연 조건에는 쓰지 않고, 되돌려 내 조건으로 돌아갈 때만 쓴다
    let savedBlank: Partial<Record<ReqField, true>> = {};
    try {
      savedBlank = blankOf(JSON.parse(localStorage.getItem(BLANK_KEY) ?? '[]'));
    } catch {
      /* 깨진 목록은 버린다 */
    }
    let nextBlank: Partial<Record<ReqField, true>> = {};
    if (hash && saved) {
      const { blank: sent, presaleTerms: sentTerms, dates: sentDates, saleTiming: sentTiming, tools: sentTools, ...rest } = saved as Partial<State> & { tools?: unknown; blank?: unknown; presaleTerms?: unknown; dates?: unknown; saleTiming?: unknown };
      saved = rest;
      nextBlank = blankOf(sent);
      // 내 조건이 있으면 되돌릴 수 있게 하고, 주소에서 링크 값을 지워 새로고침해도 링크 값으로 돌아가지 않게 한다
      let own: Partial<State> | null = null;
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        own = raw ? (JSON.parse(raw) as Partial<State>) : null;
      } catch {
        own = null;
      }
      setToast(own ? '공유받은 조건을 불러왔어요. 되돌리면 내 조건으로 돌아가요.' : '공유받은 조건을 불러왔어요.', own ? merge(own) : undefined, undefined, savedBlank);
      const t = cleanTerms(sentTerms);
      const d = sentDates ? sharedDates(sentDates) : null;
      const timing = SALE_TIMINGS.find((k) => k === sentTiming);
      const oldTiming = peekKept('schedule.saleTiming') as string | undefined;
      const tools = sentTools && typeof sentTools === 'object' ? SHARED_TOOLS.map((k) => [k, (sentTools as Record<string, unknown>)[k]] as const).filter((x): x is readonly [(typeof SHARED_TOOLS)[number], number] => typeof x[1] === 'number' && x[1] >= 0 && x[1] <= 10_000) : [];
      const oldTools = tools.map(([k]) => [k, peekKept(k) as number | undefined] as const);
      const backs = [t && putPresaleTerms(t, merge(saved).input.region), d && putSharedDates(d), timing && (putKept('schedule.saleTiming', timing), () => putKept('schedule.saleTiming', oldTiming)), tools.length > 0 && (tools.forEach(([k, v]) => putKept(k, v)), () => oldTools.forEach(([k, v]) => putKept(k, v)))];
      // 저장한 조건이 없던 사람도 날짜가 바뀌었으면 되돌릴 수 있게
      if (!own && d) setToast('공유받은 조건과 날짜를 불러왔어요.', DEFAULT_STATE, undefined, savedBlank);
      if (!own && d) undoFirstVisit.current = true;
      undoTerms.current = () => backs.forEach((f) => f && f());
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    if (!saved) {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        saved = raw ? (JSON.parse(raw) as Partial<State>) : null;
        first = !raw;
        // 저장된 조건이 없으면(첫 방문) 빈칸 목록도 쓰지 않는다
        if (raw) nextBlank = savedBlank;
      } catch {
        saved = null;
      }
    }
    setFirstVisit(first);
    // 깨진 공유 링크로 처음 온 사람도 빠른 시작이 보이게 (<head> 스크립트는 #s= 만 보고 숨긴다)
    document.documentElement.classList.toggle('hr-returning', !first);
    let next = merge(saved);
    // 시세 지도에서 '이 값으로 살 수 있나 보기'로 온 경우: 저장된 조건에 그 매매가만 넣는다
    const fromMap = window.location.hash.match(/^#price=(\d+)(?:&area=([\d.]+))?(?:&name=([^&]*))?(&presale=1)?(?:&place=([^&]*))?(?:&jeonse=(\d+))?(&type=villa)?/);
    if (fromMap) {
      const price = Number(fromMap[1]);
      const area = Number(fromMap[2] ?? 0);
      let name = '';
      try {
        name = decodeURIComponent(fromMap[3] ?? '').slice(0, 40);
      } catch {
        name = '';
      }
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      // 화면 이동은 주소에 #이 있으면 맨 위로 올리지 않는다 (지도에서 내려간 만큼 내려간 채로 열린다)
      window.scrollTo({ top: 0, behavior: 'instant' });
      if (price > 0 && price < 10_000_000) {
        const before = next;
        // 분양 지도에서 왔으면 중개보수를 빼고, 실거래 지도에서 왔으면 다시 넣는다
        next = { ...next, mode: 'forward', input: { ...next.input, price, presale: Boolean(fromMap[4]), villa: Boolean(fromMap[7]) || undefined, smallHome: (Boolean(fromMap[7]) && area > 0 && area <= 60) || undefined, ...(area > 0 ? { over85: area > 85, areaM2: area } : {}) } };
        // 그 집이 있는 지역으로 맞춘다 (지역마다 LTV·규제가 다르다)
        let place = '';
        try {
          place = decodeURIComponent(fromMap[5] ?? '').slice(0, 300);
        } catch {
          place = '';
        }
        const pl = place ? placeOf(place) : null;
        if (pl) next = { ...next, province: pl.province, district: pl.district ?? '', input: inRegion(next.input, regionOf(pl.province, pl.district ?? '')) };
        const blankBefore = nextBlank;
        nextBlank = { ...nextBlank };
        delete nextBlank.price;
        // 그 단지 같은 면적 전세 중앙값이 오면 전월세 vs 매수 탭을 그 값으로 채운다
        const jeonse = Number(fromMap[6] ?? 0);
        const withJeonse = jeonse > 0 && jeonse < price;
        if (withJeonse) {
          const pf = { deposit: jeonse, monthlyRent: 0, label: `${name ? `${name} ` : ''}${area > 0 ? `전용 ${Math.floor(area)}㎡ ` : ''}최근 12개월 전세 중앙값`, type: 'apt' as const };
          try {
            sessionStorage.setItem(DECIDE_HANDOFF_KEY, JSON.stringify({ prefill: pf } satisfies DecideHandoff));
          } catch {
            /* 무시 */
          }
        } else {
          // 앞서 고른 다른 집의 전월세가 이 집 비교에 섞이지 않게
          try {
            sessionStorage.removeItem(DECIDE_HANDOFF_KEY);
          } catch {
            /* 무시 */
          }
          dropMapRent();
        }
        setToast(`${name ? `${name} ` : ''}${won(price)}짜리 집을 살 수 있는지 ${pl ? `${placeName(next.province, next.district)} 기준으로 ` : ''}계산했어요.${withJeonse ? ` '살까 말까' 탭의 전월세 vs 매수에 이 단지 전세 ${won(jeonse)}을 넣어 뒀어요.` : ''}`, first ? undefined : before, undefined, blankBefore);
      }
    }
    if (view === 'decide') {
      // 지도에서 넘겨준 전월세 (한 번만)
      try {
        const h = JSON.parse(sessionStorage.getItem(DECIDE_HANDOFF_KEY) ?? 'null') as DecideHandoff | null;
        sessionStorage.removeItem(DECIDE_HANDOFF_KEY);
        if (h?.prefill && typeof h.prefill.deposit === 'number') prefillRent({ ...h.prefill, monthlyRent: Number(h.prefill.monthlyRent) || 0 });
        const r = h?.rent;
        if (r && typeof r.deposit === 'number' && r.deposit > 0) {
          // 시세 지도 구 시세의 '매수와 비교': 같은 단지·면적 매매가가 있으면 그 가격으로 사는 경우와 비교한다
          const before = next;
          const blankBefore = nextBlank;
          const sale = typeof r.salePrice === 'number' && r.salePrice > 0 && r.salePrice < 10_000_000 ? r.salePrice : null;
          const monthly = Number(r.monthlyRent) || 0;
          const rent = `${String(r.aptName).slice(0, 40)} ${monthly > 0 ? `월세 ${won(r.deposit)}/${won(monthly)}` : `전세 ${won(r.deposit)}`}`;
          if (sale) next = { ...next, mode: 'forward', input: { ...next.input, price: sale, villa: r.type === 'villa' || undefined, smallHome: (r.type === 'villa' && Number(r.areaM2) > 0 && Number(r.areaM2) <= 60) || undefined, over85: Number(r.areaM2) > 85, ...(Number(r.areaM2) > 0 ? { areaM2: Number(r.areaM2) } : {}), presale: undefined } };
          const pl = r.place ? placeOf(String(r.place).slice(0, 300)) : null;
          if (pl) next = { ...next, province: pl.province, district: pl.district ?? '', input: inRegion(next.input, regionOf(pl.province, pl.district ?? '')) };
          if (sale) {
            nextBlank = { ...nextBlank };
            delete nextBlank.price;
          }
          const label = sale
            ? r.estimatedFromRatio
              ? `${rent}, 같은 단지 매매가가 없어 구 전세가율 ${Math.round(r.estimatedFromRatio * 100)}%로 어림한 매매가 ${won(sale)}`
              : `${rent}, 같은 단지 매매 중앙값 ${won(sale)}`
            : `${rent} (같은 단지 매매가 없어 위 매매가 기준)`;
          const { deposit: oldDeposit, monthlyRent: oldRent, fromMap: oldFromMap } = getDecideShared();
          prefillRent({ deposit: r.deposit, monthlyRent: monthly, label, type: r.type === 'villa' ? 'villa' : 'apt' });
          // 매매가·모드·지역이 바뀌었으면 알리고 되돌릴 수 있게 한다
          const changed = JSON.stringify(before.input) !== JSON.stringify(next.input) || before.mode !== next.mode || before.district !== next.district;
          setToast(
            sale && sale !== before.input.price ? `매매가를 ${won(sale)}으로 바꿔 전월세 vs 매수에서 비교했어요.` : sale && before.mode !== 'forward' ? "'이 집 살 수 있나'로 바꿔 전월세 vs 매수에서 비교했어요." : '전월세 vs 매수에서 비교했어요.',
            changed ? before : undefined,
            h?.back === 'map' ? { label: '시세 지도로', run: () => { scrollToOpenComplexOnReturn(); router.push('/map'); } } : undefined,
            blankBefore,
          );
          if (changed) undoRent.current = { deposit: oldDeposit, monthlyRent: oldRent, fromMap: oldFromMap };
        }
      } catch {
        /* 무시 */
      }
    }
    setState(next);
    setBlank(nextBlank);
    // 불러온 값을 바뀐 값으로 보고 빈칸 표시를 지우지 않게 한다
    setPrevInput(next.input);
    try {
      setScenarios(readScenarios() ?? []);
      const last = view === 'calc' ? sessionStorage.getItem(TAB_KEY) : null;
      if (TABS.some(([t]) => t === last)) setTab(last as Tab);
    } catch {
      /* 무시 */
    }
    setLoaded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 화면이 바뀌는 그 순간 저장한다: 그린 뒤로 미루면(useEffect) 바로 새로고침하거나 닫을 때 마지막 값을 잃는다
  useLayoutEffect(() => {
    // 첫 방문에서 아무것도 안 바꿨으면 저장하지 않는다 (새로고침해도 빠른 시작이 다시 나오게)
    if (!loaded || (firstVisit && state === DEFAULT_STATE)) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* 무시 */
    }
  }, [state, loaded, firstVisit]);
  useLayoutEffect(() => {
    // 조건을 저장하지 않는 동안(첫 방문 그대로)에는 빈칸 목록도 저장하지 않는다
    if (!loaded || (firstVisit && state === DEFAULT_STATE)) return;
    try {
      const keys = Object.keys(blank);
      if (keys.length) localStorage.setItem(BLANK_KEY, JSON.stringify(keys));
      else localStorage.removeItem(BLANK_KEY);
    } catch {
      /* 무시 */
    }
  }, [blank, loaded, firstVisit, state]);

  // 다른 탭·창에서 바꾼 조건을 따라간다. 안 그러면 옛 조건을 든 이 탭이 다음에 저장할 때 통째로 덮어쓴다
  const pull = () => {
    if (!loaded) return;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const next = merge(JSON.parse(raw) as Partial<State>);
      const keys = blankOf(JSON.parse(localStorage.getItem(BLANK_KEY) ?? '[]'));
      const blankChanged = Object.keys(keys).sort().join() !== Object.keys(blank).sort().join();
      if (JSON.stringify(next) === JSON.stringify(state) && !blankChanged) return;
      setState(next);
      setPrevInput(next.input);
      setBlank(keys);
      if (blankChanged) setFormKey((k) => k + 1);
      setFirstVisit(false);
    } catch {
      /* 깨진 값이면 지금 조건을 둔다 */
    }
  };
  useOtherTab(STORAGE_KEY, pull);
  useOtherTab(BLANK_KEY, pull);
  useOtherTab(SCENARIO_KEY, () => {
    try {
      const list = readScenarios();
      if (list) setScenarios(list);
    } catch {
      /* 무시 */
    }
  });
  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(SCENARIO_KEY, JSON.stringify(scenarios));
    } catch {
      /* 무시 */
    }
  }, [scenarios, loaded]);

  useEffect(() => {
    if (!toast || toastHold) return;
    const t = setTimeout(() => setToast(''), undoState || toastAction ? 7000 : 2600);
    return () => clearTimeout(t);
  }, [toast, undoState, toastAction, toastHold]);
  // 매도 안내 알림은 빈 칸을 다 채우면 더 띄워 둘 이유가 없다
  const SALE_TOAST = '기존 집 판 돈을 더해 최대 매매가를 계산했어요.';
  useEffect(() => {
    if (toast.startsWith(SALE_TOAST) && !(state.sale?.missing?.length)) setToast('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.sale?.missing?.length, toast]);
  const undo = () => {
    if (!undoState) return;
    const first = undoFirstVisit.current;
    if (undoRent.current) {
      setDecideShared(undoRent.current);
      setRentPrefill(null);
    }
    if (undoTerms.current) {
      undoTerms.current();
      setDatesKey((k) => k + 1);
    }
    setState(undoState);
    // 돌려놓는 값을 바뀐 값으로 보고 빈칸 표시를 지우지 않게 한다
    setPrevInput(undoState.input);
    const back = undoBlank.current;
    setBlank(back);
    if (first || Object.keys({ ...back, ...blank }).some((k) => back[k as ReqField] !== blank[k as ReqField])) setFormKey((k) => k + 1);
    if (first) {
      setFirstVisit(true);
      // 공유 링크로 처음 왔으면 <head> 스크립트가 빠른 시작을 가려 두었다
      document.documentElement.classList.remove('hr-returning');
      // 예시 그대로로 돌아가면 저장도 지운다 (새로고침해도 빠른 시작이 나오게)
      if (undoState === DEFAULT_STATE) {
        try {
          localStorage.removeItem(STORAGE_KEY);
          localStorage.removeItem(BLANK_KEY);
        } catch {
          /* 무시 */
        }
      }
    }
    setToast('되돌렸어요.');
    setToastHold(false);
    const el = undoOrigin.current;
    // 누른 버튼이 사라졌으면(알림의 되돌리기 등) 결과 카드로 포커스를 둔다
    if (el?.isConnected && el !== document.body) el.focus();
    else resultRef.current?.focus({ preventScroll: true });
  };
  // 키보드로는 알림까지 가기 멀어서 Ctrl+Z(⌘Z)로도 되돌린다. 입력 칸 안에서는 브라우저 기본 동작을 둔다
  // 알림 버튼이 '되돌리기'(조건 비교 삭제)여도 같은 단축키로 실행한다
  const undoAction = toastAction?.label === '되돌리기' ? toastAction : null;
  useEffect(() => {
    if (!undoState && !undoAction) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z' || e.shiftKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      e.preventDefault();
      if (undoState) undo();
      else undoAction?.run();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const { input: rawInput, mode, scenario2027, province, district, sale } = state;
  // 오늘 날짜의 규칙 (미리 그린 화면과 맞추려고 처음엔 2026년 하반기, 화면이 뜬 뒤 오늘 기준으로 바꾼다)
  const [current, setCurrent] = useState<RuleSet>(() => getRuleSetById('2026H2'));
  useEffect(() => setCurrent(getRuleSet()), []);
  // '유예 종료 가정'을 켜면 지방 주담대 스트레스 DSR 유예가 끝났다고 보는 가정 규칙으로
  const todayRules = scenario2027 && rawInput.region === 'local' && !current.provisional ? getRuleSetById(LOCAL_DEFERRAL_END_ID) : current;
  const switching = rawInput.owner === 'oneHomeDispose';
  // 넣지 않은 매도 칸이 있으면 양도차익 0(양도세 없음)으로 보고 계산한다 (화면에도 그렇게 알린다)
  const [dealDates, setDealDates] = useState<ReturnType<typeof loadDealDates> | null>(null);
  // 파는 날의 세금 규칙: 새 집 잔금 무렵에 판다고 본다 (이미 팔았다고 골랐거나 잔금일이 지났으면 오늘)
  const [saleTiming] = useKept<SaleTimingValue>('schedule.saleTiming', 'sellFirst', SALE_TIMINGS);
  const presaleTerms = usePresaleTerms(rawInput.region, rawInput.noLoan);
  const saleTaxAt = useCallback((months: number) => {
    const now = new Date();
    const then = months > 0 ? new Date(now.getFullYear(), now.getMonth() + months, 1) : now;
    if (!dealDates || saleTiming === 'sold') return taxRulesOn(then);
    const balance = rawInput.presale ? addDealDays(dealDates.presaleContract, presaleDays(dealDates.presaleContract, dealDates.moveIn)) : addDealDays(dealDates.contract, dealDates.balanceDays);
    return taxRulesOn(balance > then ? balance : then);
  }, [dealDates, saleTiming, rawInput.presale]);
  const saleRules = useMemo(() => saleTaxAt(0), [saleTaxAt]);
  const saleResult = useMemo(() => capitalGainsOnSale(sale.missing?.length ? { ...sale, acquisitionCost: sale.salePrice } : sale, saleRules), [sale, saleRules]);
  const saleNet = switching && sale.include && sale.salePrice > 0 ? saleResult.netProceeds : 0;
  const saleCash = Math.max(0, saleNet);
  // 팔아도 대출을 다 못 갚으면 모자란 만큼은 보유 현금에서 나간다 (현금보다 크면 음수로 두어 부족한 돈에 다 잡히게)
  const saleShort = Math.max(0, -saleNet);
  // 갈아타기면 기존 집을 팔고 남는 돈을 보유 현금에 더해 계산한다
  const leaseDeposit = Math.max(0, state.leaseDeposit ?? 0);
  const parentsCash = parentsTotal(state.parents);
  // 지금 대출의 금리·남은 기간은 '지금 집 vs 새 집'과 같은 값
  const [oldRate] = useKept('moveup.rate', MARKET_MORTGAGE_RATE.pct);
  const [oldTerm] = useKept('moveup.term', 20);
  /** 아직 안 판 기존 집: 기다리는 사이 집값을 따라 오르고 대출은 준다 */
  const oldHome = useMemo<OldHome | undefined>(
    () => (saleCash > 0 && saleTiming !== 'sold' ? { sale: sale.missing?.length ? { ...sale, acquisitionCost: sale.salePrice } : sale, gainUnknown: Boolean(sale.missing?.length), ratePct: oldRate, termYears: oldTerm, livingThere: leaseDeposit <= 0 && sale.resideYears > 0, taxAt: saleTaxAt } : undefined),
    [saleCash, saleTiming, sale, oldRate, oldTerm, saleTaxAt, leaseDeposit],
  );
  /** 기존 집 대출의 1년 원리금 어림 */
  const oldYearly = Math.round(annualPayment(sale.loanBalance, oldRate, oldTerm));
  // 먼저 살 때만 DSR에 더한다. 넣은 값(기타 대출)은 그대로 두어, 먼저 파는 것으로 바꾸거나 금리·기간을 고치면 따라간다
  const [oldInDebt, setOldInDebt] = useKept('schedule.oldLoanInDebt', 1);
  const oldDebt = oldInDebt === 1 && saleTiming === 'buyFirst' && switching ? oldYearly : 0;
  const bankInput = useMemo<PurchaseInput>(
    () => (saleCash + saleShort + leaseDeposit + parentsCash + oldDebt > 0 ? { ...rawInput, cash: rawInput.cash + saleCash - saleShort + leaseDeposit + parentsCash, otherAnnualDebt: rawInput.otherAnnualDebt + oldDebt } : rawInput),
    [rawInput, saleCash, saleShort, leaseDeposit, parentsCash, oldDebt],
  );
  const presaleDaysNow = dealDates ? presaleDays(dealDates.presaleContract, dealDates.moveIn) : presaleDays('', '');
  // 정책대출을 골랐으면 그 대출의 금리와 가구 조건으로, 아니면 은행 주담대로 계산한다
  const { policy, household } = state;
  const input = useMemo<PurchaseInput>(() => {
    const presaleTermsOn = { days: presaleDaysNow, depositPct: presaleTerms.depositPct, middlePct: presaleTerms.middlePct, way: presaleTerms.way, loanPct: presaleTerms.loanPct };
    if (!policy) return { ...bankInput, presaleTerms: presaleTermsOn };
    const { newlywed, newborn, dualIncome, lowerIncome, children, netAssets } = household;
    const { ratePct, rateType, lender } = bankInput;
    const next: PurchaseInput = {
      ...bankInput,
      presaleTerms: presaleTermsOn,
      rateType: 'fixed',
      lender: 'bank',
      policyLoan: { id: policy.id, bank: { ratePct, rateType, lender }, assetsFromCash: netAssets === null, household: { newlywed, newborn, dualIncome, lowerIncome, children, seoul: province === 'seoul', netAssets: netAssets ?? Math.max(0, bankInput.cash), singleAge: singleAgeOf(household) } },
    };
    // 금리를 직접 넣지 않았으면 상품의 가정 금리 (한 사람 소득으로 받으면 높아지는 것도 따라간다)
    return { ...next, ratePct: policy.ratePct ?? checkPolicyLoans(householdOf(next)!).find((c) => c.product.id === policy.id)!.ratePct };
  }, [bankInput, policy, household, province, presaleDaysNow, presaleTerms.depositPct, presaleTerms.middlePct, presaleTerms.way, presaleTerms.loanPct]);
  // 잔금일 무렵의 확정 규칙 (오늘 규칙이 그때까지 이어지면 null). 가정 규칙은 일정 화면에서 알리기만 한다
  const datedClosing = useMemo(() => {
    if (!dealDates || !current.effectiveTo) return null;
    const on = addDealDays(dealDates.contract, dealDates.balanceDays);
    if (isoDay(on) <= current.effectiveTo) return null;
    const next = getRuleSet(on, true);
    return next.id === current.id || next.provisional ? null : next;
  }, [dealDates, current]);
  const closingRules = todayRules === current ? datedClosing : null;
  // 잔금 때 규칙이 더 불리하면 계산기 전체가 그 규칙을 쓴다 (화면마다 다른 규칙으로 말하지 않게)
  const { rules, cut: rulesCut } = useMemo(() => rulesAtClosing(todayRules, closingRules, input, mode === 'reverse' ? 'price' : 'loan'), [input, mode, todayRules, closingRules]);
  const result = useMemo(() => {
    if (mode === 'reverse') {
      const { price: _ignored, ...rest } = input;
      return maxAffordablePrice(rest, rules);
    }
    return calcPurchase(input, rules);
  }, [input, mode, rules]);
  const hidden = (t: Tab) => (view === 'decide' ? !DECIDE_TABS.includes(t) : DECIDE_TABS.includes(t) || (t === 'sale' && !switching) || (t === 'subscription' && switching) || (t === 'names' && Boolean(state.household.single) && !state.household.newlywed) || (t === 'tenant' && Boolean(input.presale)));
  const visibleTabs = TABS.filter(([t]) => !hidden(t));
  const activeTab: Tab = hidden(tab) ? (view === 'decide' ? 'rent' : 'levers') : tab;
  const groupTabCount = visibleTabs.filter(([t]) => groupOf(t) === groupOf(activeTab)).length;
  // 사용 집계: 처음 연 탭은 빼고 사용자가 고른 도구만 센다
  const seenTab = useRef<Tab | null>(null);
  useEffect(() => {
    if (!loaded || view !== 'calc') return;
    if (seenTab.current !== null && seenTab.current !== activeTab) {
      track('view', `tab:${activeTab}`);
      try {
        sessionStorage.setItem(TAB_KEY, activeTab);
      } catch {
        /* 무시 */
      }
    }
    seenTab.current = activeTab;
  }, [activeTab, loaded, view]);
  lastInGroup.current[groupOf(activeTab)] = activeTab;
  // 아래 탭은 역산 모드에서는 찾은 최대 매매가를 기준으로 계산
  // 매 렌더마다 새 객체면 아래 탭들의 계산(useMemo)이 매번 다시 돈다
  const effectiveInput = useMemo<PurchaseInput>(() => (mode === 'reverse' ? { ...input, price: result.price } : input), [mode, input, result.price]);
  /** 모으는 계산은 기존 집을 먼저 판다고 보니 그 집 대출 원리금을 뺀다 */
  const planInput = useMemo<PurchaseInput>(() => (oldDebt > 0 ? { ...effectiveInput, otherAnnualDebt: Math.max(0, effectiveInput.otherAnnualDebt - oldDebt) } : effectiveInput), [effectiveInput, oldDebt]);
  /** 정책대출을 골랐어도 은행 주담대로 견주거나, 정책대출을 쓸 수 없는 도구에 */
  const bankEffective = useMemo<PurchaseInput>(() => (policy ? { ...bankInput, price: effectiveInput.price } : effectiveInput), [policy, bankInput, effectiveInput]);
  // 정책대출 탭은 '빌리면 얼마까지'를 견주는 곳이라 대출 없이 사는 계산이어도 빌리는 것으로 본다
  const loanInput = useMemo<PurchaseInput>(() => (bankEffective.noLoan ? { ...bankEffective, noLoan: undefined } : bankEffective), [bankEffective]);
  const loanResult = useMemo(() => (policy || loanInput !== bankEffective ? calcPurchase(loanInput, rules) : result), [policy, loanInput, bankEffective, rules, result]);
  const maxPrice = useMemo(() => {
    // 실거래가·임장 노트는 기존 집(중개보수 있음)을 보므로 분양 여부는 뺀다
    if (mode === 'reverse' && !input.presale) return result.price;
    const { price: _ignored, presale: _presale, ...rest } = input;
    return maxAffordablePrice(rest, rules).price;
  }, [input, mode, rules, result.price]);
  // 시세 지도가 같은 조건(보증금·판 돈을 더한 현금, 고른 규칙)으로 계산하게 저장한다. 필수 칸이 비었거나 첫 방문 그대로면 지운다
  useEffect(() => {
    if (!loaded) return;
    try {
      if ((firstVisit && state === DEFAULT_STATE) || blank.cash || blank.annualIncome) localStorage.removeItem(MAP_BASIS_KEY);
      else {
        const { price: _drop, ...rest } = input;
        const basis: MapBasis = { input: rest, rulesId: rules.id, household: state.household };
        localStorage.setItem(MAP_BASIS_KEY, JSON.stringify(basis));
      }
    } catch {
      /* 무시 */
    }
  }, [loaded, firstVisit, state, input, rules.id, blank.cash, blank.annualIncome]);
  // 역산에서 매매가가 0이면 대출 규제가 아니라 현금이 취득세·부대비용에도 못 미치는 것이다
  // 역산 매매가가 현실적인 집값(5천만)에 못 미치면 대출 규제가 아니라 현금이 모자란 것이다 (0원이면 계약금·취득세에도 못 미침)
  // 대출이 막힌 경우(LTV 0, 소득 0)는 '대출 불가'로 둔다
  const cashTooLow = mode === 'reverse' && result.price < MIN_REALISTIC_PRICE && result.ltvPct > 0 && input.annualIncome > 0;
  const badge = cashTooLow ? '현금 부족' : input.noLoan ? '대출 없이' : result.loan <= 0 ? '대출 불가' : `${limitName(result.binding, result.policy)}${limitJosa(result.binding, result.policy)} 결정`;
  // '돈 내는 일정'에 넣은 계약일·잔금까지 일수·전월세 만기로, 잔금일에 보증금을 못 받는지 본다
  useEffect(() => {
    const read = () => setDealDates(loadDealDates(input));
    read();
    window.addEventListener(DEAL_DATES_EVENT, read);
    return () => window.removeEventListener(DEAL_DATES_EVENT, read);
    // 매수 절차 탭은 계약일을 따로 저장하니 탭을 옮길 때도 다시 읽는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, needsPermit(input)]);
  /** 지금 넣은 날짜로 사는 전월세 보증금이 잔금일보다 늦으면 받는 날 */
  const leaseRefundLate = useMemo(() => {
    if (!dealDates?.leaseEnd || !/^\d{4}-\d{2}-\d{2}$/.test(dealDates.leaseEnd)) return null;
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const b = addDealDays(dealDates.contract, dealDates.balanceDays);
    const balance = `${b.getFullYear()}-${String(b.getMonth() + 1).padStart(2, '0')}-${String(b.getDate()).padStart(2, '0')}`;
    const t = leaseTiming(dealDates.leaseEnd, balance, today);
    return (t.balanceMinusRefund ?? 0) < 0 ? t.refundOn : null;
  }, [dealDates]);
  // 분양은 입주가 몇 년 뒤라 그때 전월세 만기는 다시 정해진다
  const leaseLateOn = input.presale ? null : leaseRefundLate;
  /** 현금에 들어 있지만 잔금일에는 없는 돈: 만기가 늦은 보증금, 먼저 사고 나중에 팔 때 판 돈 */
  const lateCash = (leaseLateOn ? leaseDeposit : 0) + (saleTiming === 'buyFirst' ? saleCash : 0);
  /** 총액으로는 되지만 잔금일에는 모자란다 */
  const lateRefund = result.cashGap >= 0 && result.cashGap < lateCash;
  /** 잔금일에 모자라는 돈 (늦게 들어올 돈까지 빼고) */
  const shortAtClosing = Math.max(0, lateCash - result.cashGap);
  // 지금 조건으로 받을 수 있는 정책대출이 하나라도 있으면 준비 단계에서 정책대출로 안내한다
  const policyInput = {
    owner: input.owner,
    region: input.region,
    price: effectiveInput.price,
    householdIncome: input.annualIncome,
    newlywed: state.household.newlywed,
    newborn: state.household.newborn,
    dualIncome: state.household.dualIncome,
    lowerIncome: state.household.lowerIncome,
    children: state.household.children,
    seoul: province === 'seoul',
    presale: input.presale,
    apartment: !isVilla(input),
    netAssets: state.household.netAssets ?? Math.max(0, input.cash),
    areaM2: input.over85 ? 85.01 : undefined,
    singleAge: singleAgeOf(state.household),
  };
  const policyChecks = checkPolicyLoans(policyInput);
  const policyAny = policyChecks.some((c) => c.eligible);
  const ready = readiness(effectiveInput, result, { policyPossible: policyAny, lateCash });
  // 현금이 모자라는 단계면 결과 안내에 '5년 안에 모으려면 매달 얼마' (저축 로드맵과 같은 가정)
  const saveHint = useMemo(() => {
    // 분양은 5년이 아니라 입주까지 모아야 한다: '분양 대금 나눠 내기'와 날짜별 일정이 따로 말한다
    if (mode !== 'forward' || effectiveInput.presale || (ready.stage !== 2 && ready.stage !== 3) || !(effectiveInput.price > 0)) return null;
    const monthly = requiredMonthlySaving(planInput, { ...SAVINGS_ASSUME, idleCash: leaseDeposit, oldHome, rulesAt: rulesByMonth(rules) }, 60, rules);
    const mi = effectiveInput.annualIncome / 12;
    const pct = mi > 0 ? Math.round((monthly / mi) * 100) : null;
    // 월급의 열 배를 넘는 비율은 알려 줘도 쓸 데가 없다
    return { years: 5, monthly, pctOfIncome: pct !== null && pct < 1_000 ? pct : null };
  }, [mode, ready.stage, effectiveInput, leaseDeposit, rules, oldHome, planInput]);
  const extraCount = [input.creditBalance > 0, rawInput.otherAnnualDebt > 0, input.lender !== 'bank', !input.noLoan && (input.maxMonthlyPayment ?? 0) > 0, Boolean(input.noLoan), (input.movingCost ?? 0) > 0, Boolean(input.interior), (input.incomeBefore ?? 0) > 0].filter(Boolean).length;
  // 1년 새 소득이 크게 오른 사람: 몇 년 평균으로 심사하는지 (2년 전 소득은 3년 평균일 때만 묻는다)
  const averaged = dsrIncome(input, { incomeAveraging: INCOME_AVERAGING });
  const pastYears = dsrIncome({ ...input, incomeBefore2: input.incomeBefore }, { incomeAveraging: INCOME_AVERAGING }).years;
  // 불러올 때와 폼을 새로 채울 때(빠른 시작 등)만 값 유무로 펼친다 (입력하다 0이 돼도 접히지 않게)
  const extraBox = useRef<HTMLDetailsElement>(null);
  const extraRef = useRef(extraCount);
  extraRef.current = extraCount;
  useEffect(() => {
    if (loaded && extraBox.current) extraBox.current.open = extraRef.current > 0;
  }, [loaded, formKey]);
  const missingFields = (Object.keys(blank) as ReqField[]).filter((k) => (k !== 'price' || mode === 'forward') && (k !== 'ratePct' || !policy) && (k !== 'policyRate' || Boolean(policy)));
  /** 빈칸이면 null (입력 칸이 다시 그려져도 빈칸으로, 증감 버튼은 0부터) */
  const shownValue = (k: InputField) => (blank[k] ? null : state.input[k]);
  const blocked = missingFields.length > 0;
  const req = (k: ReqField) => ({ required: true, onClear: () => setBlank((b) => ({ ...b, [k]: true })) });
  /** 정책대출로 살 수 있는 가장 비싼 집 (분양가는 고를 수 없어 뺀다) */
  const policyMax = mode === 'reverse' && !policy && !blocked && !input.presale ? maxPolicyPrices(effectiveInput, policyInput, rules)[0] : undefined;

  /** 같은 값을 다시 넣어도 빈칸 표시를 푼다 (값이 바뀌면 위에서 푼다) */
  /** 이 정책대출로 계산한다. price를 주면 그 집값으로 */
  const choosePolicy = (c: PolicyCheck, price?: number) => {
    fill(price !== undefined ? ['price', 'policyRate'] : ['policyRate']);
    // 같은 대출이면 직접 넣은 금리를 둔다
    setState((st) => ({ ...st, policy: st.policy?.id === c.product.id ? st.policy : { id: c.product.id }, ...(price !== undefined ? { mode: 'forward' as const } : {}), input: { ...st.input, noLoan: undefined, ...(price !== undefined ? { price } : {}) } }));
    setToast(`${price !== undefined ? `${won(price)} 집을 ` : ''}${c.product.name}${euroRo(c.product.name)} 계산했어요.`, state, showResult);
  };
  const dropPolicy = () => {
    fill(['policyRate']);
    setState((st) => ({ ...st, policy: undefined }));
    setToast('은행 주담대로 계산했어요.', state);
  };
  const fill = (keys: string[]) => {
    if (keys.some((k) => k in blank)) setBlank((b) => Object.fromEntries(Object.entries(b).filter(([k]) => !keys.includes(k))));
  };
  const set = <K extends keyof PurchaseInput>(key: K, value: PurchaseInput[K]) => {
    fill([key]);
    setState((s) => ({ ...s, input: { ...s.input, [key]: value } }));
  };
  const patch = (p: Partial<PurchaseInput>) => {
    fill(Object.keys(p));
    setState((s) => ({ ...s, input: { ...s.input, ...p } }));
  };
  /** moneger(같은 Google 로그인)의 자산·수입·대출로 채운다. 되돌리기 가능 */
  const [moneger, setMoneger] = useState(false);
  const me = useMe();
  const importMoneger = async () => {
    setMoneger(true);
    try {
      const res = await fetch('/api/moneger');
      const body = await res.json().catch(() => ({}));
      if (res.status === 404 && body.error === 'not_linked') return setToast('moneger에 같은 Google 계정이 연결돼 있지 않아요. moneger 설정 > 계정에서 연결해 주세요.');
      if (!res.ok) return setToast('moneger에서 불러오지 못했어요. 잠시 뒤 다시 해 주세요.');
      const before = state;
      if (state.household.dualIncome && body.monthlyNet > 0) body.annualIncome = grossFromNet(body.monthlyNet, payrollRulesOn(), state.household);
      // moneger에 대출이 없으면 직접 넣은 신용대출은 둔다 (첫 방문의 예시값만 비운다)
      const p: Partial<PurchaseInput> = {
        cash: body.cash,
        ...(body.loans > 0
          ? { creditBalance: body.creditBalance, creditRatePct: body.creditRatePct || state.input.creditRatePct }
          : firstVisit && state.input.creditBalance === DEFAULT_STATE.input.creditBalance
            ? { creditBalance: 0 }
            : {}),
      };
      if (body.annualIncome) p.annualIncome = body.annualIncome;
      // 첫 방문: 빠른 시작을 마친 것처럼 '살 수 있는 최대 매매가'를 보여 준다. 손대지 않은 예시 집값·지역은 내 값인 척 남기지 않는다
      const first = firstVisit;
      const examplePrice = first && state.input.price === DEFAULT_STATE.input.price;
      const examplePlace = first && state.province === DEFAULT_STATE.province && state.district === DEFAULT_STATE.district;
      const noIncome = first && !body.annualIncome && state.input.annualIncome === DEFAULT_STATE.input.annualIncome;
      setState((s) => ({
        ...s,
        ...(examplePrice ? { mode: 'reverse' as const } : {}),
        ...(examplePlace ? { district: '' } : {}),
        input: { ...s.input, ...p, ...(examplePlace ? { region: regionOf(s.province, '') } : {}) },
      }));
      setBlank(({ cash: _c, annualIncome: _a, ...rest }) => ({ ...rest, ...(examplePrice ? { price: true as const } : {}), ...(noIncome ? { annualIncome: true as const } : {}) }));
      setFormKey((k) => k + 1);
      const parts = `현금 ${won(body.parts.cash)}·예적금 ${won(body.parts.savings)}·투자 ${won(body.parts.investment)}`;
      const income = body.annualIncome ? `, 세전 연소득 ${won(body.annualIncome)}(최근 ${body.incomeMonths}개월 실수령으로 어림)` : '';
      const loans = body.loans ? `, 대출 ${body.loans}건 ${won(body.creditBalance)}은 신용대출 칸에 (전세대출이나 기존 집 주담대면 지워 주세요)` : '';
      setToast(`moneger에서 불러왔어요: ${parts}${income}${loans}.${noIncome ? ' 수입 기록이 없어 연소득은 직접 넣어 주세요.' : ''}`, before);
      if (first) {
        undoFirstVisit.current = true;
        setFirstVisit(false);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        resultRef.current?.focus({ preventScroll: true });
      }
    } finally {
      setMoneger(false);
    }
  };
  const setPlace = (p: Province, d?: string) =>
    setState((s) => {
      // 시·군·구는 '아직 몰라요'로 시작 (경기는 모르면 규제지역 기준)
      const dist = d ?? '';
      return { ...s, province: p, district: dist, input: inRegion(s.input, regionOf(p, dist)) };
    });

  const finite = (Object.keys(result.limits) as LimitKind[]).map((k) => result.limits[k]).filter(Number.isFinite);
  const maxLimit = Math.max(1, ...finite);
  const monthlyIncome = input.annualIncome / 12;
  const burden = monthlyIncome > 0 ? (result.monthlyPayment / monthlyIncome) * 100 : 0;
  const ownCash = Math.max(0, result.price - result.loan);
  const place = placeName(province, district);
  /** 처음 그대로인 예시 조건인지 */
  const isExample = province === DEFAULT_STATE.province && district === DEFAULT_STATE.district && (Object.keys(DEFAULT_STATE.input) as Array<keyof PurchaseInput>).every((k) => rawInput[k] === DEFAULT_STATE.input[k]);

  /** 서민·실수요자 우대 LTV를 물어볼 조건인지 (무주택 세대주·부부합산 소득은 본인이 확인) */
  const lowMidAsk = lowMidOk({ ...input, lowMid: true }, rules);
  /** 소형 연립·다세대 감면을 물어볼 집값인지 */
  const birth = rules.birthTaxRelief;
  const birthAsk = input.owner !== 'oneHomeKeep' && input.owner !== 'multiHome' && (Boolean(input.birthRelief) || (result.price > 0 && result.price <= birth.maxPrice));
  /** 토지거래허가·디딤돌 방공제(수도권)와 보금자리론 LTV(생애최초가 아닐 때)가 아파트와 다르다 */
  const villaAsk = input.region !== 'local' || input.owner !== 'firstTime' || isVilla(input);
  const smallHomeAsk = input.owner === 'firstTime' && !input.over85 && (Boolean(input.smallHome) || (result.price > 0 && result.price <= (rules.firstTimeTaxRelief.smallHome?.maxPrice[input.region] ?? 0)));
  /** LTV가 막을 때 지금보다 LTV가 높아지는 길만 권한다 */
  const ltvTips = [
    ...(input.owner === 'noHome' && rules.ltv[input.region].firstTime > result.ltvPct ? [`생애최초 우대(LTV ${rules.ltv[input.region].firstTime}%) 대상인지`] : []),
    ...(lowMidAsk && !input.lowMid && effectiveInput.price <= rules.lowMidLtv.maxPrice ? [`서민·실수요자 우대(무주택 세대주·부부합산 ${won(rules.lowMidLtv.maxIncome)} 이하, LTV ${rules.lowMidLtv.pct}%) 대상인지`] : []),
    ...(input.region !== 'local' && rules.ltv.local[input.owner] > result.ltvPct ? [`비규제지역(지방은 LTV ${rules.ltv.local[input.owner]}%)도`] : []),
  ];

  const pol = result.policy;
  /** 신생아 특례인데 아직 태어나지 않았고, 잡은 잔금일(분양은 입주일)이 대출이 나올 수 있는 날(심사 한 달)보다 빠르면 그날 */
  const bornBy = (() => {
    if (pol?.product.id !== 'newborn' || !unborn(state.household)) return undefined;
    const from = isoDay(addDealDays(state.household.dueDate!, 30));
    const on = dealDates && (input.presale ? dealDates.moveIn : isoDay(addDealDays(dealDates.contract, dealDates.balanceDays)));
    return on && on >= from ? undefined : from;
  })();
  const why: Record<LimitKind, string> = pol ? {
    ltv: `집값 대비 비율(LTV ${pol.ltvPct}%)이 막고 있어요.${pol.room > 0 ? ` 수도권 아파트라 최우선변제금 ${won(pol.room)}도 뺐어요.` : ''}`,
    cap: `${pol.product.name} 한도(${won(pol.cap)})가 막고 있어요. 소득이 늘어도 한도는 더 늘지 않아요.`,
    dsr: `소득 대비 상환액(DTI ${pol.dtiPct}%)이 막고 있어요. 다른 대출을 갚거나 소득이 늘면 커져요.`,
    budget: '직접 정한 월 상환 상한이 대출을 정하고 있어요.',
  } : {
    ltv:
      result.ltvPct === 0
        ? '이 지역에서 지금 보유 상태로는 주택구입 목적 주담대가 나오지 않아요.'
        : `집값 대비 비율(LTV)이 막고 있어요. 현금을 더 모으거나 ${ltvTips.join(', ') || '집값을 낮춘 대안을'} 검토해 보세요.`,
    cap: '수도권·규제지역의 시가 구간별 총액 한도가 막고 있어요. 소득이 늘어도 한도는 더 늘지 않아요.',
    dsr: '소득 대비 상환액(DSR)이 막고 있어요. 아래 "한도 늘리기"에서 방법별로 얼마나 늘어나는지 확인해 보세요.',
    budget: '직접 정한 월 상환 상한이 대출을 정하고 있어요. 규제로는 더 빌릴 수 있지만 매달 부담을 지키는 쪽이에요.',
  };

  /** go: 안내를 읽고 바로 열 도구 탭 */
  const notes: Array<{ tone: 'ok' | 'bad' | 'tip'; text: string; go?: [Tab, string]; run?: [() => void, string] }> = [];
  if (pol && !pol.eligible) notes.push({ tone: 'bad', text: `지금 조건으로는 ${pol.product.name}${eulReul(pol.product.name)} 받을 수 없어요. ${pol.reasons.join('. ')}.`, run: [dropPolicy, '은행 주담대로 보기'] });
  const soldLater = saleTiming === 'buyFirst' && saleCash > 0;
  const lateNames = [leaseLateOn && '보증금', soldLater && '판 돈'].filter(Boolean).join('·');
  if (lateCash > 0 && result.cashGap < lateCash && !cashTooLow)
    notes.push({
      tone: 'bad',
      text: leaseLateOn
        ? `보증금 ${won(leaseDeposit)}을 ${fmtDealDate(addDealDays(leaseLateOn, 0))}에 돌려받아 지금 잡은 잔금일에는 쓸 수 없어요. ${soldLater ? `먼저 사면 기존 집 판 돈 ${won(saleCash)}도 없어 ` : ''}그날 모두 ${won(shortAtClosing)} 모자라요. ${soldLater ? '' : '잔금일을 그 뒤로 늦추거나 집주인과 반환일을 맞추세요.'}`.trim()
        : `먼저 사면 잔금 때 기존 집 판 돈 ${won(saleCash)}이 없어 모두 ${won(shortAtClosing)} 모자라요.`,
      go: ['schedule', '돈 내는 일정'],
    });
  if (rulesCut > 0 && !cashTooLow)
    notes.push({
      tone: 'tip',
      text: `대출은 잔금 무렵 규칙(${rules.label})으로 심사해서 그 기준으로 계산했어요. 오늘 규칙이면 ${mode === 'reverse' ? `최대 ${won(result.price + rulesCut)}까지예요` : `대출이 ${won(rulesCut)} 더 나와요`}.`,
      go: ['schedule', '날짜 바꾸기'],
    });
  // 소득 평균 때문에 준 것이면, 예고된 날까지 계약금을 냈을 때 예전 기준일 수 있다
  if (!input.presale && rules.incomeAveraging && (input.incomeBefore ?? 0) > 0 && dealDates && dealDates.contract <= INCOME_AVERAGING_GRACE && calcPurchase({ ...effectiveInput, incomeBefore: 0, incomeBefore2: 0 }, rules).loan - result.loan >= 100)
    notes.push({ tone: 'tip', text: `${fmtDealDate(addDealDays(INCOME_AVERAGING_GRACE, 0))}까지 계약금을 내면 지난 소득과 평균하지 않는 예전 기준을 쓸 수 있다고 예고됐지만, 아직 확정 전이에요.` });
  if (mode === 'forward' && !lateRefund)
    notes.push(
      result.cashGap >= 0
        ? lateCash > 0 && result.cashGap - lateCash < result.monthlyPayment * 6
          ? { tone: 'bad', text: `잔금일에는 ${won(result.cashGap - lateCash)}원만 남아요. ${lateNames} ${won(lateCash)}은 그 뒤에 들어오니 그때까지 쓸 비상금을 따로 두세요.`, go: ['schedule', '돈 내는 일정'] }
          : { tone: 'ok', text: `현금으로 살 수 있어요. 잔금 후 ${won(result.cashGap)}이 남아요. 월 상환액 6개월치(${won(result.monthlyPayment * 6)}) 이상은 비상금으로 남겨 두세요.` }
        : { tone: 'bad', text: lateCash > 0 ? `${lateNames}이 다 들어와도 현금이 ${won(-result.cashGap)} 부족해요.` : `현금이 ${won(-result.cashGap)} 부족해요.`, ...(input.noLoan ? { run: [() => set('noLoan', undefined), '대출 받고 계산'] as [() => void, string] } : result.binding === 'budget' ? { run: [() => { set('maxMonthlyPayment', 0); setToast('월 상환 상한을 풀었어요.', state); }, '월 상환 상한 풀기'] as [() => void, string] } : { go: (input.presale ? ['schedule', '입주까지 매달 모을 돈 보기'] : oldDebt > 0 && calcPurchase(planInput, rules).cashGap >= 0 ? ['schedule', '먼저 팔기와 견주기'] : ['savings', '언제 살 수 있는지 보기']) as [Tab, string] }) },
    );
  if (input.noLoan && (mode === 'reverse' || result.cashGap >= 0)) notes.push({ tone: 'tip', text: '대출 없이 계산하고 있어요.', run: [() => set('noLoan', undefined), '대출 받고 계산'] });
  // 현금이 넉넉히 남으면 한도만큼 다 빌리지 않아도 된다 (비상금 6개월치는 남긴다)
  if (mode === 'forward' && !input.presale && !((input.maxMonthlyPayment ?? 0) > 0) && result.loan > 0) {
    const less = Math.floor((result.cashGap - lateCash - result.monthlyPayment * 6) / 100) * 100;
    const enough = Math.max(0, result.loan - less);
    if (less >= 3_000 && less >= result.loan * 0.2) {
      const pay = Math.ceil(annualPayment(enough, input.ratePct, result.termYears) / 12);
      const saved = (annualPayment(result.loan, input.ratePct, result.termYears) - annualPayment(enough, input.ratePct, result.termYears)) / 12;
      notes.push({ tone: 'tip', text: enough > 0 ? `한도까지 빌리지 않아도 돼요. 대출을 ${won(enough)}으로 줄이면 월 상환이 ${won(Math.round(saved))} 줄고 비상금 6개월치도 남아요.` : '대출 없이도 살 수 있어요. 비상금 6개월치도 남아요.', ...(enough <= 0 ? { run: [() => { set('noLoan', true); setToast('대출 없이 사는 것으로 계산했어요.', state); }, '대출 없이 계산'] as [() => void, string] } : { run: [() => { set('maxMonthlyPayment', pay); setToast(`월 상환 상한을 ${won(pay)}으로 넣었어요.`, state); }, '이만큼만 빌리기'] as [() => void, string] }) });
    }
  }
  if (mode === 'reverse') {
    // 현금이 남는데도 더 비싼 집이 안 되는 까닭 (15억 같은 총액 한도 구간)
    const w = priceWall(input, result.price, rules);
    if (w && result.cashGap >= 1_000) notes.push({ tone: 'tip', text: wallText(w) });
  }
  // 규제지역 무주택은 은행 주담대(LTV 40%)보다 정책대출이 훨씬 많이 나오기도 한다
  if (birthAsk && state.household.newborn && !input.birthRelief) notes.push({ tone: 'tip', text: `아이를 낳은 가구는 취득세를 ${won(birth.maxRelief)}까지 깎아 줘요.`, run: [() => set('birthRelief', true), '감면 반영'] });
  /** 가구를 아직 안 넣었으면, 미혼 1인 가구일 때 조건이 더 좁은 상품은 그렇다고 알린다 */
  const h0 = state.household;
  const askSolo = !h0.single && !h0.newlywed && !h0.newborn && !h0.dualIncome && !((h0.children ?? 0) > 0) && input.owner !== 'oneHomeDispose';
  const soloOut = (id: string, price: number) => askSolo && !checkPolicyLoans({ ...policyInput, price, singleAge: 40 }).find((c) => c.product.id === id)?.eligible;
  if (policyMax && policyMax.price >= result.price + 500) notes.push({ tone: 'tip', text: `${policyMax.check.product.name}${euroRo(policyMax.check.product.name)}는 최대 ${won(policyMax.price)} 집까지 살 수 있어요 (대출 ${won(policyMax.loan)}, 월 상환 ${won(policyMax.monthly)}).${soloOut(policyMax.check.product.id, policyMax.price) ? ' 혼자 사는 미혼이면 이 집값은 안 돼요.' : ''}`, run: [() => choosePolicy(policyMax.check), '이 대출로 계산'] });
  if (mode === 'forward' && !pol && result.cashGap < 0 && !input.presale) {
    const plan = policyChecks.filter((c) => c.eligible).map((c) => policyPlan(c, effectiveInput, rules)).filter((x) => x.cashNeeded <= effectiveInput.cash).sort((a, b) => a.monthly - b.monthly)[0];
    if (plan) notes.push({ tone: 'tip', text: `${plan.check.product.name}${euroRo(plan.check.product.name)} ${won(plan.loan)}을 빌리면 지금 현금으로 살 수 있어요 (월 상환 ${won(plan.monthly)}).${soloOut(plan.check.product.id, result.price) ? ' 혼자 사는 미혼이면 이 집값은 안 돼요.' : ''}`, run: [() => choosePolicy(plan.check), '이 대출로 계산'] });
  }
  if (burden > 40) notes.push({ tone: 'bad', text: '월 상환액이 월소득의 40%를 넘어요. 금리가 오르면 부담이 커져요.' });
  if (pol && result.termYears < input.termYears) notes.push({ tone: 'ok', text: `정책대출은 ${result.termYears}년 만기로 계산했어요.` });
  else if (result.termYears < input.termYears) notes.push({ tone: 'bad', text: `이 지역 주담대는 만기를 ${result.termYears}년까지만 인정해서 ${result.termYears}년으로 계산했어요.` });
  if (bornBy) notes.push({ tone: 'bad', text: `신생아 특례는 아이가 태어난 뒤에 신청할 수 있어요. ${input.presale ? '입주' : '잔금일을'} ${fmtDealDate(addDealDays(bornBy, 0))} ${input.presale ? '전이면 다른 대출을 알아봐야 해요.' : '뒤로 잡으세요.'}` });
  if (pol?.eligible && pol.product.moveInMonths) notes.push({ tone: 'ok', text: `대출받고 ${pol.product.moveInMonths}개월 안에 전입해 살아야 해요.` });
  if (!pol && !input.noLoan && input.owner === 'firstTime' && input.region !== 'local') notes.push({ tone: 'ok', text: `생애최초 우대 LTV ${rules.ltv[input.region].firstTime}%를 적용했어요. 수도권·규제지역은 6개월 안에 전입해야 해요.` });
  if (!input.noLoan && lowMidOk(input, rules) && result.price <= rules.lowMidLtv.maxPrice) notes.push({ tone: 'ok', text: `서민·실수요자 우대 LTV ${rules.lowMidLtv.pct}%를 적용했어요. 은행이 무주택 세대주인지와 부부합산 소득을 확인해요.` });
  if (input.owner === 'oneHomeDispose' && !input.noLoan) notes.push({ tone: 'ok', text: `기존 주택을 정해진 기한(보통 6개월) 안에 판다는 조건으로 계산했어요.${input.region === 'local' ? '' : ' 새 집에는 대출받고 6개월 안에 전입해야 해요.'}` });
  if ((pol ? !pol.product.moveInMonths : input.owner === 'noHome') && input.region !== 'local' && result.loan > 0) notes.push({ tone: 'ok', text: '수도권·규제지역은 주담대를 받고 6개월 안에 전입해야 해요.' });
  if (input.owner === 'oneHomeDispose' && sale.loanBalance > 0 && saleTiming !== 'sold') {
    // 다른 빚을 넣어 두었어도 먼저 산다고 골랐으면 늘 알린다 (빠뜨리면 한도가 1억 가까이 부풀 수 있다)
    if (input.noLoan) {
      // 새 대출이 없으면 심사할 DSR도 없다
    } else if (saleTiming === 'buyFirst') {
      const law = pol ? 'DTI' : 'DSR';
      const what = `기존 집 대출(${won(sale.loanBalance)})의 원리금(연 ${won(oldYearly)}쯤, 금리 ${oldRate}%·남은 ${oldTerm}년으로 어림)`;
      // 예전 안내대로 '기타 대출'에 손으로 넣어 둔 사람은 두 번 빠진다
      const twice = oldDebt > 0 && rawInput.otherAnnualDebt >= oldYearly * 0.8;
      if (twice) notes.push({ tone: 'bad', text: `먼저 사는 동안 남는 ${what}을 ${law}에 넣어 계산했어요. '기타 대출 연 원리금'에 이미 넣었다면 빼세요.`, run: [() => setOldInDebt(0), '빼기'] });
      else if (oldDebt > 0) notes.push({ tone: 'tip', text: `먼저 사는 동안 남는 ${what}을 ${law}에 넣어 계산했어요.`, run: [() => setOldInDebt(0), '빼기'] });
      else notes.push({ tone: rawInput.otherAnnualDebt >= oldYearly * 0.8 ? 'ok' : 'bad', text: `먼저 사면 ${what}도 ${law}에 들어가요.${rawInput.otherAnnualDebt >= oldYearly * 0.8 ? " '기타 대출 연 원리금'에 든 것으로 봤어요." : ' 넣으면 한도가 줄어요.'}`, run: [() => setOldInDebt(1), '넣어서 계산'] });
    }
    else notes.push({ tone: 'tip', text: `기존 집 대출(${won(sale.loanBalance)})은 새 대출을 받기 전에 갚는다고 봤어요. 먼저 사면 그 원리금도 ${pol ? 'DTI' : 'DSR'}에 들어가 한도가 줄어요.`, ...(saleCash > 0 && !input.presale ? { go: ['schedule', '먼저 사기와 견주기'] as [Tab, string] } : {}) });
  }
  if (saleCash > 0 && saleTiming !== 'buyFirst') notes.push({ tone: 'ok', text: '기존 집 판 돈을 새 집 잔금 전에 받는다고 보고 계산했어요. 먼저 사고 나중에 팔면 잔금에 쓸 수 없어요.' });
  if (!pol && input.region === 'local' && input.termYears < rules.maxTermYears.local && result.binding === 'dsr') notes.push({ tone: 'ok', text: `지방 주담대는 만기 ${rules.maxTermYears.local}년까지 인정돼요. 만기를 늘리면 DSR 한도가 커져요.` });
  if (result.creditStressApplied) notes.push({ tone: 'bad', text: `신용대출이 ${won(rules.creditLoan.stressThreshold)}을 넘어 신용대출에도 스트레스 금리 ${rules.creditLoan.stressRatePct}%를 더했어요.` });
  if (input.region === 'regulated' && input.creditBalance > DEAL_RULES.creditLoanRecall.over) notes.push({ tone: 'bad', text: `신용대출이 ${won(DEAL_RULES.creditLoanRecall.over)}을 넘으면 받은 지 ${DEAL_RULES.creditLoanRecall.months / 12}년 안에는 규제지역 집을 살 수 없어요. 그 안에 사면 신용대출을 갚아야 해요.` });
  // 조금만 깎으면 대출 한도·부대비용이 계단식으로 바뀌는 경계 (협상 포인트). 분양가는 깎을 수 없다
  if (mode === 'forward' && input.price > 0 && !input.presale)
    for (const c of priceCliffs(input, rules).slice(0, 2)) {
      notes.push({ tone: 'tip', text: `협상 포인트: ${won(c.drop)} 낮춰 ${cliffText(c)}` });
    }
  // 집값 상한만 조금 넘어 못 받는 정책대출: 그 값으로 맞추면 대상이 되는지
  if (mode === 'forward' && input.price > 0 && !input.presale && !pol && !input.noLoan)
    for (const c of policyChecks) {
      // 디딤돌은 소득이 낮으면 집값 3억까지 최우선변제금을 빼지 않는다
      const free = c.product.roomDeduction?.exempt.price;
      if (c.eligible && c.roomDeduction && free && free < input.price && free >= input.price * 0.9) {
        const at = checkPolicyLoans({ ...policyInput, price: free }).find((x) => x.product.id === c.product.id);
        if (at && !at.roomDeduction && at.amount > c.amount) notes.push({ tone: 'tip', text: `협상 포인트: ${won(input.price - free)} 낮춰 ${won(free)} 이하로 맞추면 ${c.product.name} 한도가 ${won(at.amount - c.amount)} 늘어요.`, go: ['policy', '조건 보기'] });
      }
      if (c.eligible || c.priceLimit >= input.price || c.priceLimit < input.price * 0.9) continue;
      const atLimit = checkPolicyLoans({ ...policyInput, price: c.priceLimit }).find((x) => x.product.id === c.product.id);
      if (atLimit?.eligible) notes.push({ tone: 'tip', text: `협상 포인트: ${won(input.price - c.priceLimit)} 낮춰 ${won(c.priceLimit)} 이하로 맞추면 ${c.product.name} 대상이 돼요.`, go: ['policy', '조건 보기'] });
    }
  if (!pol && input.region === 'local' && !scenario2027 && !current.provisional && current.mortgageStress.local.basePct < 100 && current.effectiveTo) {
    // 다음 확정 규칙도 유예면 그 끝까지 (예: 2026년 하반기에 보면 2027년 6월 30일까지)
    // 바로 이어지는(다음 날 시작하는) 확정 규칙이 같은 비율이면 그 끝까지 따라간다
    const base = current.mortgageStress.local.basePct;
    let until = current.effectiveTo;
    for (;;) {
      const d = new Date(`${until}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + 1);
      const next = RULE_SETS.find((r) => !r.provisional && r.effectiveFrom === d.toISOString().slice(0, 10) && r.mortgageStress.local.basePct === base);
      if (!next?.effectiveTo) break;
      until = next.effectiveTo;
    }
    notes.push({ tone: 'ok', text: `지방 주담대는 ${until.slice(0, 4)}년 ${Number(until.slice(5, 7))}월 ${Number(until.slice(8, 10))}일까지 스트레스 금리를 ${base === 50 ? '절반만' : `${base}%만`} 반영해요. 유예 종료 가정을 켜서 차이를 확인해 보세요.` });
  }

  /** 메신저로 보낼 때 링크 앞에 붙는 한 줄 요약 */
  const shareSummary = () =>
    mode === 'reverse'
      ? `${place}에서 현금 ${won(input.cash)}·연소득 ${won(input.annualIncome)}이면 최대 ${won(result.price)}짜리 집까지 (${input.noLoan ? '대출 없이' : `${pol ? pol.product.name : '대출'} ${won(result.loan)}, 월 상환 ${won(result.monthlyPayment)}`}${lateCash > 0 ? `, 잔금일 뒤에 들어올 ${lateNames} ${won(lateCash)} 포함` : ''}). 내 집 준비 계산 결과예요.`
      : `${place} ${won(input.price)}짜리 집: ${input.noLoan ? '대출 없이' : `${pol ? pol.product.name : '대출'} ${won(result.loan)}`}, 필요한 현금 ${won(result.cashNeeded)}${input.noLoan ? '' : `, 월 상환 ${won(result.monthlyPayment)}`}, 현금 ${lateRefund ? `잔금일에 ${won(shortAtClosing)} 모자람` : result.cashGap >= 0 ? `여유 ${won(result.cashGap)}${lateCash > 0 ? ` (잔금일에는 ${won(result.cashGap - lateCash)})` : ''}` : `부족 ${won(shortAtClosing)}`}. 내 집 준비 계산 결과예요.`;
  const share = async () => {
    const url = `${window.location.origin}${window.location.pathname}#s=${encodeState({ ...state, ...(Object.keys(blank).length ? { blank: Object.keys(blank) } : {}), ...(effectiveInput.presale ? { presaleTerms: effectiveInput.presaleTerms } : {}), ...(switching ? { saleTiming, tools: Object.fromEntries(SHARED_TOOLS.map((k) => [k, peekKept(k) ?? SHARED_DEFAULTS[k]])) } : {}), dates: sharedDates() })}`;
    // 휴대폰(앱으로 설치한 경우 포함)에서는 공유 시트로 바로 보낸다
    if (typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ title: '내 집 준비 계산', text: shareSummary(), url });
        return;
      } catch (e) {
        // 사용자가 닫았으면 아무것도 하지 않는다
        if (e instanceof DOMException && e.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setToast('지금 조건이 담긴 링크를 복사했어요.');
    } catch {
      window.history.replaceState(null, '', url);
      setToast('주소창의 링크를 복사해 공유하세요.');
    }
  };

  const saveScenario = (name: string) =>
    setScenarios((list) =>
      list.length >= 6
        ? list
        : [
            ...list,
            {
              id: `${Date.now()}`,
              // 같은 이름이 있으면 번호를 붙여 표에서 구분되게 한다
              name: (() => {
                let n = name;
                for (let k = 2; list.some((x) => x.name === n); k++) n = `${name} (${k})`;
                return n;
              })(),
              input: effectiveInput, scenario2027, place, province, district, leaseDeposit, own: { cash: rawInput.cash, ...(oldDebt > 0 ? { otherAnnualDebt: rawInput.otherAnnualDebt } : {}), parents: state.parents, ...(switching ? { sale, saleTiming, oldLoan: { inDebt: oldInDebt, ratePct: oldRate, termYears: oldTerm } } : {}), ...(policy ? { household: state.household, policyRate: policy.ratePct } : {}) },
            },
          ],
    );

  // '살까 말까' 탭 위: 비교할 집과 내 돈 (나머지 조건은 계산기에 저장된 값)
  // 처음 온 사람에게는 아직 손대지 않은 칸이 예시값이라고 알린다 (결론을 내 얘기로 읽지 않게)
  const sample = firstVisit
    ? ([['price', '매매가'], ['cash', '보유 현금'], ['annualIncome', '연소득']] as const).filter(([k]) => !(k === 'price' && mode === 'reverse') && rawInput[k] === DEFAULT_STATE.input[k] && !blank[k]).map(([, label]) => label)
    : [];
  const decideHeader = (
    <section className={`${panel} grid gap-3`} aria-label="비교할 집과 내 돈">
      {sample.length > 0 && (
        <p data-sample className="rounded-lg bg-stone px-3 py-2 text-sm" role="note">
          <b>{sample.join(', ')}</b>{eulReul(sample.at(-1)!) === '을' ? '은' : '는'} 예시값이에요. 내 값으로 바꿔 보세요.
        </p>
      )}
      <div className="grid grid-cols-1 gap-x-3.5 gap-y-3 sm:grid-cols-3">
        {mode === 'reverse' ? (
          <div className="sm:col-span-1">
            <span className="mb-1 block text-sm text-mute">매매가</span>
            <p className="num text-lg font-bold">{won(result.price)}</p>
            <button id="decide-forward" type="button" onClick={() => { setState((s) => ({ ...s, mode: 'forward', input: { ...s.input, price: Math.round(result.price) } })); focusNext('#price'); }} className="min-h-11 text-left text-[13px] text-mute underline">
              &apos;얼마짜리까지 되나&apos;의 최대 매매가예요. 다른 가격으로 비교하기
            </button>
          </div>
        ) : (
          <MoneyInput id="price" label="매매가" value={shownValue('price')} onChange={(v) => set('price', v)} {...req('price')} noSteps />
        )}
        <MoneyInput id="cash" label="보유 현금" value={shownValue('cash')} onChange={(v) => set('cash', v)} {...req('cash')} noSteps />
        <MoneyInput id="income" label="세전 연소득" value={shownValue('annualIncome')} onChange={(v) => set('annualIncome', v)} {...req('annualIncome')} noSteps />
      </div>
      {parentsCash > 0 && <p className="text-[13px] text-ok">+ 부모님 지원 {won(parentsCash)}원 (합계 {won(input.cash)}원으로 계산 중)</p>}
      {mode === 'forward' && !blocked && (
        <button type="button" onClick={() => { setState((s) => ({ ...s, mode: 'reverse' })); focusNext('#decide-forward'); }} className="min-h-11 justify-self-start text-[13px] font-bold underline underline-offset-2">
          살 수 있는 최대 매매가로 비교
        </button>
      )}
      <p className="text-[13px] text-mute">
        {placeName(province, district)} · {OWNERS.find(([o]) => o === input.owner)?.[1]} · {pol?.product.name ?? '주담대'} 금리 {input.ratePct}%{!blocked && ` · 대출 ${won(result.loan)}`}
        {' '}
        <Link href="/" className="font-bold text-ink underline underline-offset-2">계산기에서 조건 바꾸기</Link>
      </p>
    </section>
  );

  // '살까 말까': 탭 없이 두 비교를 위아래로
  const decideBody = blocked ? (
    <p className="rounded-lg bg-stone px-4 py-6 text-[15px]" role="note">
      위에서 <b>{missingFields.map((k) => REQ_NAME[k]).join(', ')}</b> 칸을 채우면 비교해요.
    </p>
  ) : cashTooLow ? (
    <p className="rounded-lg bg-stone px-4 py-6 text-[15px]" role="note">
      지금 현금으로는 살 수 있는 집값이 나오지 않아 비교하지 않아요. 매매가를 넣어 비교해 보세요.
    </p>
  ) : (
    <div className="grid gap-8">
      {switching && (
        <section aria-labelledby="decide-move-h" className="border-b border-line pb-8">
          <h2 id="decide-move-h" className="mb-3 text-lg font-bold">지금 집 vs 새 집</h2>
          {sale.salePrice > 0 ? (
            <PanelBoundary key="move">
              <MoveUpPanel input={effectiveInput} result={result} old={{ value: sale.salePrice, loan: sale.loanBalance, stayCash: input.cash - saleNet }} gap={result.cashGap + (sale.include ? 0 : saleResult.netProceeds)} />
            </PanelBoundary>
          ) : (
            <p className="text-sm text-mute">
              <Link href="/" onClick={() => { try { sessionStorage.setItem('homeready.tab', 'sale'); } catch { /* 무시 */ } }} className="font-bold text-ink underline underline-offset-4">계산기에 기존 집 매도가를 넣으면</Link> 지금 집에 계속 살 때와 비교해요.
            </p>
          )}
        </section>
      )}
      <section aria-labelledby="decide-rent-h">
        <h2 id="decide-rent-h" className="mb-3 text-lg font-bold">전월세 vs 매수</h2>
        <PanelBoundary key="rent">
          <RentVsBuyPanel key={rentPrefill?.n ?? 0} input={effectiveInput} result={result} district={district} prefill={rentPrefill ?? undefined} leaseDeposit={leaseDeposit} dualIncome={state.household.dualIncome} lowerIncome={state.household.lowerIncome} />
        </PanelBoundary>
      </section>
      <section aria-labelledby="decide-invest-h" className="border-t border-line pt-8">
        <h2 id="decide-invest-h" className="mb-3 text-lg font-bold">매수 vs 주식</h2>
        <PanelBoundary key="invest">
          <BuyVsInvestPanel input={effectiveInput} result={result} prefill={rentPrefill ?? undefined} dualIncome={state.household.dualIncome} lowerIncome={state.household.lowerIncome} linked onUseMax={mode === 'forward' ? () => setState((s) => ({ ...s, mode: 'reverse' })) : undefined} />
        </PanelBoundary>
      </section>
    </div>
  );

  return (
    // data-ready: 저장된 조건을 불러온 뒤 (테스트가 입력 전에 기다린다)
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5" data-ready={loaded ? 'true' : undefined}>
      {loaded && <p className="hidden text-xs text-mute print:block">{new Date().toLocaleDateString('ko-KR')} 출력 · {rules.label} · 참고용 추정치</p>}
      {view === 'calc' && firstVisit && (
        <div data-quickstart>
        <QuickStart
          onSkip={() => { setFirstVisit(false); resultRef.current?.focus({ preventScroll: true }); }}
          onDone={(v) => {
            // 묻지 않은 칸은 예시값이면 비우고, 아래에서 이미 고쳤으면 그 값을 둔다
            const cleared = Object.fromEntries((['creditBalance', 'otherAnnualDebt', 'incomeBefore', 'incomeBefore2'] as const).filter((k) => state.input[k] === DEFAULT_STATE.input[k]).map((k) => [k, 0]));
            setState((s) => ({
              ...s,
              policy: undefined,
              parents: undefined,
              leaseDeposit: v.leaseDeposit,
              // 갈아타기: 시세와 남은 대출만 받고, 취득가는 모르니 시세로 두어 양도차익 0(비과세)으로 시작한다
              sale: v.sale ? { ...s.sale, salePrice: v.sale.salePrice, acquisitionCost: v.sale.salePrice, loanBalance: v.sale.loanBalance, include: true, missing: ['acquisitionCost', 'holdYears', 'resideYears'] } : s.sale,
              mode: 'reverse',
              province: v.province,
              district: v.district,
              // 지방은 만기를 40년까지 인정하니 최대 매매가를 볼 때 그 만기로 시작한다
              input: { ...s.input, region: regionOf(v.province, v.district), owner: v.owner, cash: v.cash, annualIncome: v.annualIncome, ...cleared, ...(v.credit > 0 ? { creditBalance: v.credit } : {}), ...(v.otherDebt > 0 ? { otherAnnualDebt: v.otherDebt } : {}), ...(s.input.termYears === DEFAULT_STATE.input.termYears ? { termYears: rules.maxTermYears[regionOf(v.province, v.district)] } : {}) },
            }));
            setFirstVisit(false);
            // 집값은 묻지 않았으니 예시값(9억)을 남기지 않고 비워 둔다 ('이 집 살 수 있나'로 바꾸면 채우라고 알린다)
            if (state.input.price === DEFAULT_STATE.input.price) setBlank((b) => ({ ...b, price: true }));
            setFormKey((k) => k + 1);
            // 결과가 바로 화면에 보이니 알림은 다음 할 일이 있을 때(기존 집 매도)만 띄운다
            if (v.sale)
              setToast(
                SALE_TOAST + ' 양도세는 \'기존 집 팔기\'에서 취득가·보유 기간을 넣으면 정확해져요.',
                undefined,
                { label: '기존 집 팔기', run: () => { setToast(''); setTab('sale'); toolsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } },
              );
            window.scrollTo({ top: 0, behavior: 'smooth' });
            resultRef.current?.focus({ preventScroll: true });
          }}
        />
        </div>
      )}
      {/* 빠른 시작을 마치기 전 아래 결과는 예시 (돌아온 사람은 빠른 시작과 함께 숨는다) */}
      {view === 'calc' && firstVisit && (
        <p data-quickstart className="-mb-2 text-sm font-bold text-mute">{isExample ? '아래는 예시 조건(서울 9억)으로 계산한 결과예요.' : '아래는 지금 칸에 있는 조건으로 계산한 결과예요.'} 위에 내 조건을 넣으면 바뀌어요.</p>
      )}
      {view === 'decide' ? decideHeader : (
      <>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        {/* 입력 */}
        <section key={formKey} className={`${panel} grid grid-cols-1 content-start gap-x-3.5 gap-y-3 sm:grid-cols-2`}>
          <div className="sm:col-span-2">
            <span className="mb-1 block text-sm text-mute">계산 방식</span>
            <div className="flex gap-1.5">
              {(
                [
                  ['forward', '이 집 살 수 있나'],
                  ['reverse', '얼마짜리까지 되나'],
                ] as const
              ).map(([m, t]) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={mode === m}
                  onClick={() => setState((s) => ({ ...s, mode: m }))}
                  className={`min-h-11 flex-1 whitespace-nowrap rounded-lg border px-1.5 text-[14px] sm:px-3 sm:text-[15px] ${mode === m ? 'border-ink bg-ink text-stone' : 'border-line bg-stone'}`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <Select id="province" label="시·도" value={province} options={PROVINCES} onChange={(p) => setPlace(p)} />
          {districtsOf(province).length > 0 ? (
            <Select
              id="district"
              label={province === 'other' ? '지역' : '시·군·구'}
              value={district}
              options={districtOptions(province)}
              onChange={(d) => setPlace(province, d)}
            />
          ) : (
            <div className="flex items-end pb-2 text-sm text-mute">{province === 'incheon' ? '인천은 전역 비규제예요.' : '비수도권은 비규제(지방) 기준이에요.'}</div>
          )}
          <div className="sm:col-span-2 -mt-1 flex flex-wrap items-center gap-2 text-sm">
            <span className={`rounded-full px-2.5 py-0.5 font-bold ${input.region === 'regulated' ? 'bg-brick-soft text-brick' : 'bg-ok/15 text-ok'}`}>{REGION_NAME[input.region]}</span>
            <Help term={REGION_NAME[input.region]}>
              {input.region === 'regulated' && '투기과열지구·조정대상지역. 토지거래허가구역이면 들어가 살아야 해서 새로 전세를 끼고 살 수 없어요.'}
              {input.region === 'metro' && `LTV ${rules.ltv.metro[input.owner]}%, 단 수도권이라 시가별 총액 한도가 적용돼요.`}
              {input.region === 'local' && `LTV ${rules.ltv.local[input.owner]}%, 총액 한도 없음, 만기 ${rules.maxTermYears.local}년까지 인정.`}
            </Help>
          </div>

          <Select
            id="owner"
            label="주택 보유 상태"
            value={input.owner}
            options={OWNERS}
            onChange={(v) => set('owner', v)}
            className="sm:col-span-2"
            help={
              <Help term="주택 보유 상태">
                지금은 집을 산 뒤 1주택이 되는 경우만 계산해요. 생애최초는 본인과 배우자 모두 주택을 가진 적이 없어야 하고, 상속·증여로 가졌던 적이 있어도 인정되지 않아요.
                갈아타기는 기존 집을 정해진 기한 안에 판다는 조건으로 대출을 받아요.
              </Help>
            }
          />
          {mode === 'forward' && (
            <div>
              <MoneyInput id="price" label="매매가" value={shownValue('price')} onChange={(v) => set('price', v)} {...req('price')} />
              <PriceHint
                district={district}
                onPick={(price, over85) => {
                  patch({ price, over85, villa: undefined, smallHome: undefined, ...(input.areaM2 !== undefined && input.areaM2 > 85 !== over85 ? { areaM2: undefined } : {}) });
                  setToast(`${district} 시세 ${won(price)}으로 계산했어요.`, state);
                }}
              />
            </div>
          )}
          <div>
            <MoneyInput id="cash" label="보유 현금" value={shownValue('cash')} onChange={(v) => set('cash', v)} {...req('cash')} help={<Help term="보유 현금">계약금부터 잔금, 취득세까지 쓸 수 있는 돈이에요. 지금 사는 집의 전세 보증금은 아래 칸에 따로 넣으세요.</Help>} />
            {/* moneger 연결 값이 있고 로그인했을 때만 (없는 곳에서 누르면 '잠시 뒤 다시'로 잘못 안내했다).
                알기 전에는 자리만 잡아 둬, 운영(로그인·연결 값 있음)에서 버튼이 뒤늦게 끼어들며 아래 칸을 밀지 않게 */}
            {me === undefined && <span aria-hidden className="mt-1 block min-h-11 print:hidden" />}
            {me?.moneger && (
              <button type="button" onClick={() => void importMoneger()} disabled={moneger} className="mt-1 min-h-11 text-left text-[13px] font-bold text-ink underline disabled:opacity-40 print:hidden">
                {moneger ? 'moneger에서 불러오는 중…' : 'moneger에서 자산·소득 불러오기'}
              </button>
            )}
            {parentsCash > 0 && (
              <button type="button" onClick={() => { setTab('funding'); toolsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} className="mt-1 block text-left text-[13px] text-ok underline">
                + 부모님 지원 {won(parentsCash)}원{leaseDeposit + saleCash + saleShort > 0 ? '' : `, 합계 ${won(input.cash)}원으로 계산 중`}
              </button>
            )}
            {saleCash > 0 && (
              <button type="button" onClick={() => { setTab('sale'); toolsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} className="mt-1 text-left text-[13px] text-ok underline">
                + 기존 집 팔고 남는 돈 {won(saleCash)}원{leaseDeposit > 0 ? '' : `, 합계 ${won(input.cash)}원으로 계산 중`}
                {sale.missing?.length ? ' (양도세는 아직 반영 전)' : ''}
              </button>
            )}
            {saleShort >= 1 && (
              <button type="button" onClick={() => { setTab('sale'); toolsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} className="mt-1 text-left text-[13px] font-bold text-brick underline">
                − 기존 집을 팔아도 모자란 돈 {won(saleShort)}원{leaseDeposit > 0 ? '' : input.cash < 0 ? `, 현금이 ${won(-input.cash)}원 모자란 채로 계산 중` : `, ${won(input.cash)}원으로 계산 중`}
              </button>
            )}
            {switching && sale.salePrice === 0 && (
              <button type="button" onClick={() => { setTab('sale'); toolsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} className="mt-1 text-left text-[13px] font-bold text-ink underline">
                기존 집 매도가를 넣으면 판 돈을 보유 현금에 더해요
              </button>
            )}
            {saleCash > 0 && (
              // 처분조건부는 사고 나서 6개월 안에 팔아도 되지만, 그러면 판 돈이 새 집 잔금에 늦는다
              <p className="mt-0.5 text-[13px] text-mute">기존 집 잔금을 새 집 잔금보다 먼저 받아야 이 돈을 잔금에 쓸 수 있어요. 먼저 사고 나중에 팔 계획이면 &apos;돈 내는 일정&apos;에서 확인하세요.</p>
            )}
          </div>
          <div>
            <MoneyInput
              id="leaseDeposit"
              label="돌려받을 전·월세 보증금"
              value={leaseDeposit}
              onChange={(v) => setState((st) => ({ ...st, leaseDeposit: Math.max(0, v) }))}
              help={<Help term="전세 보증금">선택 사항. 지금 전세나 월세로 살고 있다면 보증금을 넣으세요. 새 집 잔금일에 돌려받아 잔금에 보탠다고 보고, 계약금·중도금은 보유 현금으로 내야 해요. 전세대출이 있으면 갚을 몫을 뺀 금액을 넣으세요.</Help>}
            />
            {leaseDeposit > 0 && (leaseLateOn ? (
              <button type="button" onClick={() => { setTab('schedule'); toolsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} className="mt-1 text-left text-[13px] font-bold text-brick underline">
                보증금은 {fmtDealDate(addDealDays(leaseLateOn, 0))}에 돌려받아 잔금일에 쓸 수 없어요 · 돈 내는 일정 보기
              </button>
            ) : (
              <button type="button" onClick={() => setTab('schedule')} className="mt-1 text-left text-[13px] text-ok underline">
                합계 {won(input.cash)}원으로 계산 중 · 돈 내는 일정 보기
              </button>
            ))}
          </div>
          <MoneyInput
            id="income"
            label="연소득 (세전)"
            value={shownValue('annualIncome')}
            onChange={(v) => set('annualIncome', v)}
            {...req('annualIncome')}
            steps={[100, 1_000]}
            help={<Help term="DSR">모든 대출의 1년 원리금 ÷ 연소득. 은행은 40%까지 허용해요. 사업소득은 매출이 아니라 소득금액증명원의 소득금액을 넣으세요. 부부가 공동 차주면 합산 소득을 쓸 수 있어요. 모든 대출을 합쳐 1억 이하면 DSR 규제는 받지 않지만 은행이 소득을 따로 심사해요.{INCOME_AVERAGING && ` 2027년부터는 1년 새 소득이 ${INCOME_AVERAGING.map((x) => `${x.overPct}% 넘게 오르면 ${averageText(x.years)}`).join(', ')} 소득으로 심사해요. 크게 올랐다면 '다른 대출·추가 조건'에 1년 전 연소득을 넣으세요.`}</Help>}
          />
          {/* 휴대폰에서는 금리와 만기를 한 줄에 */}
          <div className="grid grid-cols-2 items-start gap-x-3.5 sm:contents">
            <div>
              {policy ? (
                <NumberInput key="policy-rate" id="rate" max={YEARLY_MAX} label={`${policyProduct(policy.id)!.name} 금리`} unit="%" value={blank.policyRate ? null : input.ratePct} step={0.05} onChange={(v) => { fill(['policyRate']); setState((st) => (st.policy ? { ...st, policy: { ...st.policy, ratePct: v } } : st)); }} {...req('policyRate')} />
              ) : (
                <NumberInput id="rate" max={YEARLY_MAX} label="주담대 금리" unit="%" value={shownValue('ratePct')} step={0.05} onChange={(v) => set('ratePct', v)} {...req('ratePct')} />
              )}
              {input.ratePct > DEAL_RULES.legalMaxRatePct && (
                <p className="mt-1 text-[13px] font-bold text-brick" role="alert">
                  법정 최고금리(연 {DEAL_RULES.legalMaxRatePct}%)보다 높아요. 연 금리를 %로 넣었는지 확인하세요.
                </p>
              )}
            </div>
            <Select
              id="term"
              label="만기"
              value={String(input.termYears)}
              options={[['40', '40년'], ['30', '30년'], ['20', '20년'], ['10', '10년']] as const}
              onChange={(v) => set('termYears', Number(v))}
            />
          </div>
          {!policy && <Select
            id="rateType"
            label="금리 유형"
            value={input.rateType}
            options={RATE_TYPES}
            onChange={(v) => set('rateType', v)}
            help={<Help term="스트레스 DSR">한도를 계산할 때만 미래 금리 상승분을 더해 보는 제도예요. 실제 이자에는 붙지 않아요. 고정금리 기간이 길수록 덜 더해요.</Help>}
          />}
          {/* 대부분 비워 두는 칸은 접어 둔다 (값이 있으면 펼친 채로) */}
          <details ref={extraBox} className="sm:col-span-2">
            <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-bold">
              다른 대출·추가 조건{extraCount > 0 && <span className="text-[13px] font-normal text-mute">{extraCount}개 넣음</span>}
            </summary>
            <div className="grid grid-cols-1 gap-x-3.5 gap-y-3 pt-1 sm:grid-cols-2">
            <MoneyInput id="credit" label="기존 신용대출 잔액" value={input.creditBalance} onChange={(v) => set('creditBalance', v)} steps={[500, 1_000]} />
            <NumberInput id="creditRate" max={YEARLY_MAX} label="신용대출 금리" unit="%" value={input.creditRatePct} step={0.1} onChange={(v) => set('creditRatePct', v)} />
            <MoneyInput id="other" label="기타 대출 연 원리금" value={state.input.otherAnnualDebt} onChange={(v) => set('otherAnnualDebt', v)} steps={[100, 500]} help={<Help term="기타 대출">자동차 할부, 학자금 대출 등 1년 동안 갚는 원금과 이자의 합이에요.</Help>} />
            {!policy && <Select
              id="lender"
              label="금융권"
              value={input.lender}
              options={[['bank', `은행 (DSR ${rules.dsrLimitPct.bank}%)`], ['nonBank', `2금융권 (DSR ${rules.dsrLimitPct.nonBank}%)`]] as const}
              onChange={(v) => set('lender', v)}
            />}
            {INCOME_AVERAGING && !policy && (
              <div className="grid content-start gap-3">
                <MoneyInput id="incomeBefore" label="1년 전 연소득" value={input.incomeBefore ?? 0} onChange={(v) => set('incomeBefore', v)} steps={[100, 1_000]} help={<Help term="1년 전 연소득">선택 사항. 승진·이직으로 소득이 크게 올랐을 때만 넣으세요. {INCOME_AVERAGING.map((x) => `${x.overPct}% 넘게 올랐으면 ${averageText(x.years)}`).join(', ')} 소득으로 대출 한도를 정해요(2027년부터). 금감원 예고안은 {fmtDealDate(addDealDays(INCOME_AVERAGING_GRACE, 0))}까지 계약금을 냈으면 예전 기준이에요. 부부 합산이면 은행이 각자 따로 따져서 실제와 다를 수 있어요.</Help>} />
                {pastYears > 2 && <MoneyInput id="incomeBefore2" label="2년 전 연소득" value={input.incomeBefore2 ?? 0} onChange={(v) => set('incomeBefore2', v)} steps={[100, 1_000]} />}
                {(input.incomeBefore ?? 0) > 0 && (
                  <p className="text-[13px] text-mute" role="status">
                    {averaged.years > 1
                      ? `${rules.incomeAveraging ? '' : '2027년부터 '}DSR 심사 소득 ${won(averaged.amount)} (최근 ${averaged.years}년 평균)`
                      : '크게 오르지 않아 연소득 그대로 심사해요.'}
                  </p>
                )}
              </div>
            )}
            <label className="flex min-h-11 cursor-pointer items-center gap-2 sm:col-span-2">
              <input type="checkbox" className="h-5 w-5 shrink-0 accent-brick" checked={Boolean(input.noLoan)} onChange={(e) => patch({ noLoan: e.target.checked || undefined })} />
              대출 없이 사기
            </label>
            {!input.noLoan && <MoneyInput id="maxMonthly" label="월 상환 상한" value={input.maxMonthlyPayment ?? 0} onChange={(v) => set('maxMonthlyPayment', v)} steps={[10, 50]} help={<Help term="월 상환 상한">선택 사항. 매달 이만큼까지만 갚겠다는 내 기준이에요. 넣으면 규제 한도보다 적게 빌리도록 대출과 최대 매매가를 계산해요. 0이면 따지지 않아요.</Help>} />}
            <MoneyInput id="moving" label="이사·입주 비용" value={input.movingCost ?? 0} onChange={(v) => set('movingCost', v)} steps={[100, 500]} help={<Help term="이사·입주 비용">선택 사항. 이삿짐센터, 입주 청소, 도배·간단한 수리처럼 잔금 무렵 현금으로 나가는 돈이에요. 넣으면 필요한 현금과 살 수 있는 최대 매매가에 반영돼요.</Help>} />
            <Select
              id="interior"
              label="인테리어"
              value={input.interior ?? 'none'}
              options={[['none', '안 함'], ['partial', `부분 수리 (평당 ${COST_RULES.interiorPerPyeong.partial}만)`], ['full', `전체 수리 (평당 ${COST_RULES.interiorPerPyeong.full}만)`]] as const}
              onChange={(v) => set('interior', v === 'none' ? undefined : v)}
            />
            {input.interior && <NumberInput id="areaM2" label="전용면적" unit="㎡" value={Math.round((input.areaM2 ?? 84) * 100) / 100} step={1} min={1} onChange={(v) => patch({ areaM2: v, over85: v > 85, ...(v > 60 ? { smallHome: undefined } : {}) })} />}
            </div>
          </details>
          <label className="flex min-h-11 items-center gap-2 text-[15px] sm:col-span-2">
            <input type="checkbox" className="h-5 w-5 shrink-0 accent-brick" checked={input.over85} onChange={(e) => {
              const on = e.target.checked;
              // 넣어 둔 면적과 어긋나면 그 면적은 지운다
              patch({ over85: on, ...(on ? { smallHome: undefined } : {}), ...(input.areaM2 !== undefined && input.areaM2 > 85 !== on ? { areaM2: undefined } : {}) });
            }} />
            전용 85㎡ 초과 (농어촌특별세 추가)
          </label>
          <label className="flex min-h-11 items-center gap-2 text-[15px] sm:col-span-2">
            <input type="checkbox" className="h-5 w-5 shrink-0 accent-brick" checked={Boolean(input.presale)} onChange={(e) => set('presale', e.target.checked || undefined)} />
            분양(청약)으로 사요 (중개보수 없음)
          </label>
          {input.owner === 'firstTime' && input.region !== 'regulated' && (
            <label className="flex min-h-11 items-center gap-2 text-[15px] sm:col-span-2">
              <input type="checkbox" className="h-5 w-5 shrink-0 accent-brick" checked={Boolean(input.depopulated)} onChange={(e) => set('depopulated', e.target.checked)} />
              인구감소지역 주택 (생애최초 취득세 감면 300만 원까지)
              <Help term="인구감소지역">행정안전부가 정한 인구감소지역(지방 시·군 대부분과 경기 가평·연천, 인천 강화·옹진 등)의 주택을 생애최초로 사면 2026년부터 취득세를 최대 300만 원까지 감면해요.</Help>
            </label>
          )}
          {birthAsk && (
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[15px] sm:col-span-2">
              <input type="checkbox" className="h-5 w-5 shrink-0 accent-brick" checked={Boolean(input.birthRelief)} onChange={(e) => set('birthRelief', e.target.checked || undefined)} />
              아이를 낳았거나 곧 낳아요 (취득세 감면 {won(birth.maxRelief)}까지)
              <Help term="출산 가구 취득세 감면">{`출산 ${birth.beforeBirthYears}년 전부터 ${birth.afterBirthYears}년 뒤까지 ${won(birth.maxPrice)} 이하 집을 사서 1가구 1주택이 되면 받아요(${birth.bornBy.slice(0, 4)}년까지 낳은 아이). 생애최초 감면과 겹치면 큰 쪽만 받아요. 아이와 ${birth.liveMonths}개월 안에 들어가 살고 ${birth.keepYears}년 안에 팔거나 세놓으면 돌려내요. 법령 원문 대조 전이라 신고 전에 구청에 확인하세요.`}</Help>
            </label>
          )}
          {villaAsk && (
            <label className="flex min-h-11 items-center gap-2 text-[15px] sm:col-span-2">
              <input type="checkbox" className="h-5 w-5 shrink-0 accent-brick" checked={isVilla(input)} onChange={(e) => patch(e.target.checked ? { villa: true } : { villa: undefined, smallHome: undefined })} />
              아파트가 아니에요 (빌라·연립·단독)
            </label>
          )}
          {smallHomeAsk && rules.firstTimeTaxRelief.smallHome && (
            <label className="flex min-h-11 items-center gap-2 text-[15px] sm:col-span-2">
              <input type="checkbox" className="h-5 w-5 shrink-0 accent-brick" checked={Boolean(input.smallHome)} onChange={(e) => patch({ smallHome: e.target.checked || undefined, ...(e.target.checked ? { villa: true } : {}) })} />
              전용 60㎡ 이하 빌라 (취득세 감면 {won(rules.firstTimeTaxRelief.smallHome.maxRelief)}까지)
              <Help term="소형 빌라 감면">아파트가 아닌 연립·다세대·도시형생활주택을 생애최초로 살 때예요. 집값이 수도권 {won(rules.firstTimeTaxRelief.smallHome.maxPrice.metro)}, 지방 {won(rules.firstTimeTaxRelief.smallHome.maxPrice.local)} 이하여야 해요. 그 밖의 집은 {won(rules.firstTimeTaxRelief.maxRelief)}까지예요.</Help>
            </label>
          )}
          {smallHomeAsk && input.smallHome && result.price > (rules.firstTimeTaxRelief.smallHome?.maxPrice[input.region] ?? 0) && (
            <p className="-mt-2 pl-7 text-[13px] text-mute sm:col-span-2" role="status">집값이 {won(rules.firstTimeTaxRelief.smallHome!.maxPrice[input.region])}을 넘어 {won(rules.firstTimeTaxRelief.maxRelief)}까지만 감면돼요.</p>
          )}
          {lowMidAsk && (
            <label className="flex min-h-11 items-center gap-2 text-[15px] sm:col-span-2">
              <input type="checkbox" className="h-5 w-5 shrink-0 accent-brick" checked={Boolean(input.lowMid)} onChange={(e) => set('lowMid', e.target.checked || undefined)} />
              무주택 세대주, 부부합산 {won(rules.lowMidLtv.maxIncome)} 이하 (LTV {rules.lowMidLtv.pct}%)
              <Help term="서민·실수요자">규제지역에서도 LTV를 {rules.lowMidLtv.pct}%까지 받아요. 세대원 모두 무주택이고 집값이 {won(rules.lowMidLtv.maxPrice)} 이하여야 해요. 9억까지로 적은 자료도 있으니 은행에 확인하세요.</Help>
            </label>
          )}
          {lowMidAsk && input.lowMid && result.price > rules.lowMidLtv.maxPrice && (
            <p className="-mt-2 pl-7 text-[13px] text-mute sm:col-span-2" role="status">집값이 {won(rules.lowMidLtv.maxPrice)}을 넘어 적용되지 않았어요.</p>
          )}
          {current.provisional ? (
            // 현행 규칙 기한이 지났는데 새 규칙이 아직 반영되지 않았을 때
            <p className="rounded-lg bg-warn/10 px-3 py-2 text-[13px] text-ink sm:col-span-2" role="note">
              새 규제가 아직 앱에 반영되지 않아 지방 주담대 스트레스 금리 유예가 끝났다고 가정해 계산해요.
            </p>
          ) : input.region === 'local' && (
            <label className="flex min-h-11 items-center gap-2 text-[15px] sm:col-span-2">
              <input type="checkbox" className="h-5 w-5 shrink-0 accent-brick" checked={scenario2027} onChange={(e) => setState((s) => ({ ...s, scenario2027: e.target.checked }))} />
              {(() => {
                // 수치는 규칙에서 (지금 규칙 → 유예 종료 가정 규칙)
                const end = getRuleSetById(LOCAL_DEFERRAL_END_ID);
                const pct = (r: RuleSet) => +((r.mortgageStress.local.ratePct * r.mortgageStress.local.basePct) / 100).toFixed(2);
                return `유예 종료 가정: 지방 주담대 스트레스 ${pct(current)}% → ${pct(end)}% (${end.effectiveFrom.slice(0, 4)}년 ${Number(end.effectiveFrom.slice(5, 7))}월 이후 미정)`;
              })()}
            </label>
          )}
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 sm:col-span-2">
            <button type="button" onClick={() => { setState(DEFAULT_STATE); if (Object.keys(blank).length) { setBlank({}); setFormKey((k) => k + 1); } setToast('예시값으로 바꿨어요.', state); }} className="min-h-11 rounded-lg border border-line px-4 hover:border-ink print:hidden">
              예시값으로 바꾸기
            </button>
            <p className="flex items-center gap-0.5 text-[13px] text-mute">
              {rules.label} 기준{rules.provisional ? ' (발표 전 가정)' : ''}
              <Help term="계산 기준">
                참고용 추정치예요. 실제 한도는 은행 심사(소득 인정 방식, 담보 평가액, 신용점수)에 따라 달라져요.
                {rules.verify.length > 0 && ' 일부 수치(생애최초 취득세 감면 등)는 법령 원문 대조 전이에요.'}
              </Help>
            </p>
          </div>
          <details className="text-[13px] text-mute sm:col-span-2">
            <summary className="flex min-h-11 cursor-pointer items-center">근거 자료 {rules.sources.length}개</summary>
            <ul className="grid gap-1 pb-2 pl-4 list-disc">
              {rules.sources.map((src) => (
                <li key={src}>{src}</li>
              ))}
            </ul>
          </details>
        </section>

        {/* 결과: 모바일에서는 위로, 넓은 화면에서는 오른쪽에 붙어 따라온다. 키보드 순서는 입력 → 결과 */}
        <section ref={resultRef} id="result" tabIndex={-1} aria-label="계산 결과" className={`${panel} focus:outline-none order-first lg:order-none lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:self-start lg:overflow-y-auto print:static print:max-h-none print:overflow-visible`}>
          {/* 결과 전체를 다시 읽지 않도록 짧은 요약만 알린다 */}
          <p role="status" className="sr-only">{!loaded ? '' : blocked ? `필수 항목을 채우면 계산해요: ${missingFields.map((k) => REQ_NAME[k]).join(', ')}` : `${mode === 'reverse' ? '최대 매매가' : input.noLoan ? '필요한 현금' : '최대 주담대'} ${won(mode === 'reverse' ? result.price : input.noLoan ? result.cashNeeded : result.loan)}원`}</p>
          {blocked ? (
            <div className="py-6">
              <h2 className="text-sm font-normal text-mute">{mode === 'reverse' ? '살 수 있는 최대 매매가' : '받을 수 있는 최대 주담대'}</h2>
              <p className="mt-2 text-[17px] font-bold">필수 항목을 채우면 계산해요.</p>
              <ul className="mt-2 grid gap-1 text-[15px]">
                {missingFields.map((k) => (
                  <li key={k}>
                    <button type="button" onClick={() => document.getElementById(k === 'annualIncome' ? 'income' : k === 'ratePct' || k === 'policyRate' ? 'rate' : k)?.focus()} className="min-h-11 text-brick underline underline-offset-2">
                      {REQ_NAME[k]} 넣기
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
          <>
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
            <div>
              {/* '이 집 살 수 있나'의 답을 맨 위에 */}
              {mode === 'forward' && result.price > 0 && (
                <p className={`mb-2 w-fit rounded-full px-3 py-1 text-[15px] font-bold ${result.cashGap >= 0 && !lateRefund ? 'bg-ok/15 text-ok' : 'bg-brick-soft text-brick'}`}>
                  <span className="num">{won(result.price)}</span> 집, {lateRefund ? (leaseLateOn ? '잔금일을 늦춰야 해요' : '잔금 때 돈이 모자라요') : result.cashGap >= 0 ? '살 수 있어요' : <>현금 <span className="num">{won(shortAtClosing)}</span> 부족해요</>}
                </p>
              )}
              <h2 className="text-sm font-normal text-mute">{mode === 'reverse' ? '살 수 있는 최대 매매가' : input.noLoan ? '대출 없이 살 때 필요한 현금' : '받을 수 있는 최대 주담대'}</h2>
              <p className="num text-[clamp(34px,11vw,40px)] sm:text-[clamp(40px,6vw,64px)] font-extrabold leading-none tracking-tight">
                {won(mode === 'reverse' ? result.price : input.noLoan ? result.cashNeeded : result.loan)}
                <span className="ml-1 text-[0.42em] font-bold">원</span>
              </p>
              <p className="mt-2 text-sm text-mute">
                {place} · {REGION_NAME[input.region]}
                {mode === 'reverse' && ` · 이때 대출 ${won(result.loan)}`}
              </p>
              {pol && (
                <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm">
                  <b>{pol.product.name}{euroRo(pol.product.name)} 계산 중</b>
                  <button type="button" onClick={dropPolicy} className="min-h-9 font-bold text-brick underline underline-offset-4 print:hidden">은행 주담대로 보기</button>
                  <button type="button" onClick={() => { setTab('policy'); toolsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} className="min-h-9 font-bold underline underline-offset-4 print:hidden">조건 보기</button>
                </p>
              )}
              {cashTooLow && (
                <p className="mt-1 text-sm font-bold text-brick">
                  {result.price > 0 ? `${won(MIN_REALISTIC_PRICE)}원짜리 집도 사기 어려운 현금이에요.` : '대출을 받아도 계약금·취득세 같은 현금 몫이 모자라요.'} 보유 현금을 넣었는지 확인해 보세요.
                </p>
              )}
              {mode === 'reverse' && result.price > 0 && !cashTooLow && input.region === 'regulated' && (
                <button
                  type="button"
                  onClick={() => { try { localStorage.setItem('homeready.map.onlyFits.v1', 'true'); } catch { /* 무시 */ } router.push('/map'); }}
                  className="mt-1 min-h-9 text-sm font-bold text-brick underline underline-offset-4 print:hidden"
                >
                  이 가격으로 살 수 있는 동네 보기
                </button>
              )}
            </div>
            <span className="flex items-center gap-0.5">
              <span className="rounded-full bg-brick-soft px-3 py-1 text-sm font-bold text-brick">
                {badge}
              </span>
              {!cashTooLow && <Help term="한도 결정 요인">{input.noLoan ? '대출을 받지 않고 현금으로만 사는 계산이에요. 규제 한도는 아래에 참고로 보여 줘요.' : why[result.binding]}</Help>}
            </span>
          </div>

          <div className="mt-4 grid gap-2.5">
            {(Object.keys(result.limits) as LimitKind[]).filter((k) => k !== 'budget' || (!input.noLoan && Number.isFinite(result.limits.budget))).map((k) => {
              const v = result.limits[k];
              const bind = k === result.binding;
              const label = k === 'ltv' ? `LTV ${result.ltvPct}%` : k === 'dsr' ? `${limitName(k, pol)} ${result.dsrLimitPct}%` : k === 'budget' ? '상환 상한' : limitName(k, pol);
              return (
                <div key={k} className="grid grid-cols-[5.5em_minmax(0,1fr)_6.5em] items-center gap-3 text-sm sm:grid-cols-[7em_minmax(0,1fr)_7em]">
                  <span className={bind ? 'font-extrabold text-brick' : ''}>{label}</span>
                  <div className="h-5 overflow-hidden rounded bg-line/60">
                    <div
                      className={`h-full rounded transition-[width] duration-300 ${bind ? 'bg-brick' : 'bg-ink/30'}`}
                      style={{ width: `${Number.isFinite(v) ? (v / maxLimit) * 100 : 0}%` }}
                    />
                  </div>
                  <span className="num text-right">{Number.isFinite(v) ? won(Math.floor(v / 100) * 100) : '해당 없음'}</span>
                </div>
              );
            })}
          </div>

          <h2 className="mt-5 text-base font-bold">집값을 치르는 돈</h2>
          <div className="my-2 flex h-7 overflow-hidden rounded-md text-[12px] font-bold text-panel" aria-hidden>
            {([[result.loan, 'bg-brick'], [ownCash, 'bg-ink'], [result.costs.total + result.middleInterest, 'bg-ink/35']] as const).map(([v, bg]) => {
              const sum = result.loan + ownCash + result.costs.total + result.middleInterest;
              const pct = sum > 0 ? (v / sum) * 100 : 0;
              return (
                <div key={bg} className={`${bg} grid place-items-center transition-[flex-grow] duration-300`} style={{ flexGrow: v }}>
                  {/* 좁은 조각에는 숫자를 넣지 않는다 */}
                  {pct >= 12 && bg !== 'bg-ink/35' && `${Math.round(pct)}%`}
                </div>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-mute">
            <span><i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm bg-brick" />주담대 {won(result.loan)}</span>
            <span><i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm bg-ink" />내 돈으로 낼 몫 {won(ownCash)}</span>
            <span><i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm bg-ink/35" />세금·{result.costs.brokerage > 0 ? '중개·' : ''}법무{result.costs.moving > 0 ? '·이사' : ''}{result.costs.interior > 0 ? '·인테리어' : ''}{result.middleInterest > 0 ? '·중도금 이자' : ''} {won(result.costs.total + result.middleInterest)}</span>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {[
              ['필요한 총 현금', won(result.cashNeeded), ''],
              // 살 수 있는 집이 없으면 남는 현금은 '여유'가 아니다
              cashTooLow ? ['지금 현금', won(input.cash), ''] : [result.cashGap >= 0 ? '현금 여유' : '현금 부족', won(result.cashGap >= 0 ? result.cashGap : shortAtClosing), lateRefund ? '' : result.cashGap >= 0 ? 'text-ok' : 'text-brick'],
              ['월 상환액', won(result.monthlyPayment), ''],
              ['금리 +2%p면 월 상환', won(result.monthlyPaymentPlus2), ''],
              // 준비 점검(월소득 대비 부담)을 통과하지 못하면 빨갛게
              ['월 상환 ÷ 월소득', pctBeside(burden, 35), ready.checks.find((c) => c.id === 'burden')?.ok === false ? 'text-brick' : ''],
              pol ? ['대출 금리', `${input.ratePct}%`, ''] : ['스트레스 가산', `+${result.stressAddPct.toFixed(2)}%p`, ''],
            ].map(([k, v, tone]) => (
              <div key={k} className="rounded-xl bg-stone/70 px-2.5 py-2.5 sm:px-3">
                <b className={`num block whitespace-normal text-base leading-snug min-[360px]:text-lg sm:text-xl ${tone}`}>{v}</b>
                <span className="text-[13px] text-mute">{k}</span>
              </div>
            ))}
          </div>

          {input.presale && (() => {
            // 분양: 계약금은 지금 내 돈으로, 중도금은 보통 집단대출(규제지역은 일부만), 입주 때 주담대로 잔금과 중도금 대출을 갚는다
            const { depositPct, middlePct, way, loanPct, usualLoanPct } = presaleTerms;
            const usual = depositPct === DEAL_RULES.presaleDepositPct && middlePct === DEAL_RULES.presaleMiddlePct;
            const days = presaleDaysNow;
            const ps = presaleSchedule(
              result,
              input.cash,
              { days, depositPct, middlePct, way, ratePct: bankInput.ratePct, loanPct },
            );
            const middle = (result.price * Math.min(middlePct, 100 - depositPct)) / 100;
            const deposit = ps.steps[0]!.amount;
            const ownMiddle = Math.round(middle - ps.middleLoan);
            const cashAtMoveIn = Math.max(0, result.cashNeeded - deposit - ownMiddle - (way === 'monthly' ? ps.middleInterest : 0));
            // 돌려받을 보증금과 기존 집 판 돈은 나중에 들어와 계약금·중도금에는 못 쓴다 (이미 받았다고 고른 판 돈은 쓴다)
            const early = Math.max(0, rawInput.cash - saleShort + parentsCash + (saleTiming === 'sold' ? saleCash : 0));
            const left = early - deposit;
            const laterNote = early < input.cash && <span className="block text-mute">{leaseDeposit > 0 ? '돌려받을 보증금은' : '기존 집 판 돈은'} 나중에 들어와서 뺐어요.</span>;
            return (
              <div className="mt-3 rounded-xl border border-line px-3 py-2.5 text-sm" role="note" aria-label="분양 대금 나눠 내기">
                <p className="font-bold">
                  분양 대금 나눠 내기{' '}
                  <span className="font-normal text-mute">({usual ? '흔한' : '일정에 넣은'} 비율 {depositPct}·{middlePct}·{Math.max(0, 100 - depositPct - middlePct)}{usual ? ', 공고마다 달라요' : ''})</span>
                </p>
                <ol className="mt-1 grid gap-1">
                  <li>
                    ① 계약 때 계약금 <b className="num">{won(deposit)}</b>:{' '}
                    {left >= 0 ? <span className="text-ok">지금 현금으로 낼 수 있어요</span> : <b className="text-brick">지금 현금보다 {won(-left)} 많아요</b>}
                    {left < 0 && laterNote}
                  </li>
                  <li>
                    ② 중도금 <b className="num">{won(middle)}</b>:{' '}
                    {ownMiddle > 0 ? (
                      <>
                        {way === 'cash' ? '대출 없이' : <>대출은 {loanPct === usualLoanPct ? '보통 ' : ''}분양가의 {loanPct}%인 {won(ps.middleLoan)}까지예요. 나머지</>} <b className="num">{won(ownMiddle)}</b>은 입주 전에 내 돈으로 내요
                        {left >= 0 && left < ownMiddle && <b className="text-brick"> (지금 현금으로는 {won(ownMiddle - left)} 모자라요)</b>}
                        {left >= 0 && left < ownMiddle && laterNote}
                      </>
                    ) : (
                      '보통 중도금 집단대출로 내요'
                    )}
                    {ps.middleInterest > 0 && <span className="block text-mute">{way === 'monthly' ? <>입주까지 이자 약 {won(ps.middleInterest)}을 매달 나눠 내요 (금리 {bankInput.ratePct}%·{Math.round(days / 30.44)}개월 어림)</> : <>이자후불제면 입주 때 이자 약 {won(ps.middleInterest)}도 내요 (금리 {bankInput.ratePct}%·입주까지 {Math.round(days / 30.44)}개월 어림, 무이자면 없음)</>}</span>}
                  </li>
                  <li>
                    ③ 입주 때 잔금 <b className="num">{won(result.price - deposit - middle)}</b>: {result.loan > 0 && <>주담대 <b className="num">{won(result.loan)}</b>과 </>}내 돈 <b className="num">{won(cashAtMoveIn)}</b>(취득세{way === 'deferred' && ps.middleInterest > 0 ? '·미뤄 둔 이자' : ''} 등 포함)으로 잔금을 내고 중도금 대출을 갚아요
                  </li>
                </ol>
                {left >= 0 && result.cashGap < 0 && <p className="mt-1 text-mute">계약금은 되지만 입주({dealDates?.moveIn ? `${+dealDates.moveIn.slice(0, 4)}년 ${+dealDates.moveIn.slice(5, 7)}월` : '보통 2~3년 뒤'}) 전까지 {won(-result.cashGap)}을 더 마련해야 해요.</p>}
                <button type="button" onClick={() => { setTab('schedule'); toolsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} className="mt-1 min-h-10 text-left text-[13px] font-bold underline underline-offset-2">
                  날짜별로 보기
                </button>
              </div>
            );
          })()}
          {notes.some((n) => n.tone === 'bad') && (
            <div className="mt-3 grid gap-1.5">
              {notes
                .filter((n) => n.tone === 'bad')
                .map((n) => (
                  <p key={n.text} className="border-l-[3px] border-brick bg-brick-soft px-3 py-1.5 text-sm">
                    {n.text}
                    {n.go && (
                      <>
                        {' '}
                        <button type="button" onClick={() => { setTab(n.go![0]); toolsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} className="-my-2 py-2 font-bold underline underline-offset-4">
                          {n.go[1]}
                        </button>
                      </>
                    )}
                    {n.run && (
                      <>
                        {' '}
                        <button type="button" onClick={() => { n.run![0](); focusNext('#result'); }} className="-my-2 py-2 font-bold underline underline-offset-4">
                          {n.run[1]}
                        </button>
                      </>
                    )}
                  </p>
                ))}
            </div>
          )}
          {notes
            .filter((n) => n.tone === 'tip')
            // 너무 많으면 결과가 묻히니 3개까지만
            .slice(0, 3)
            .map((n) => (
              <p key={n.text} className="mt-2 border-l-[3px] border-ok bg-ok/10 px-3 py-1.5 text-sm">
                {n.text}
                {n.go && (
                      <>
                        {' '}
                        <button type="button" onClick={() => { setTab(n.go![0]); toolsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} className="-my-2 py-2 font-bold underline underline-offset-4">
                          {n.go[1]}
                        </button>
                      </>
                    )}
                    {n.run && (
                      <>
                        {' '}
                        <button type="button" onClick={() => { n.run![0](); focusNext('#result'); }} className="-my-2 py-2 font-bold underline underline-offset-4">
                          {n.run[1]}
                        </button>
                      </>
                    )}
              </p>
            ))}
          {notes.some((n) => n.tone === 'ok') && (
            <p className="mt-2 flex items-center gap-0.5 text-[13px] text-mute">
              계산에 반영한 조건 {notes.filter((n) => n.tone === 'ok').length}가지
              <Help term="반영한 조건">
                {notes
                  .filter((n) => n.tone === 'ok')
                  .map((n) => (
                    <span key={n.text} className="block py-0.5">
                      · {n.text}
                    </span>
                  ))}
              </Help>
            </p>
          )}

          <details className="mt-3 text-sm">
            <summary className="flex min-h-11 cursor-pointer items-center font-bold">계산 과정 보기</summary>
            <div className="space-y-2 text-mute">
              <p>① LTV: {won(result.price)} × {result.ltvPct}%{pol && pol.room > 0 && ` − 최우선변제금 ${won(pol.room)}`} = <b className="text-ink">{won(result.limits.ltv)}</b></p>
              <p>② {limitName('cap', pol)}: {Number.isFinite(result.limits.cap) ? <b className="text-ink">{won(result.limits.cap)}</b> : '지방은 없음'}</p>
              <p>
                ③ {limitName('dsr', pol)}: {result.dsrIncome.years > 1 ? `심사 소득 ${won(result.dsrIncome.amount)}(최근 ${result.dsrIncome.years}년 평균)` : `연소득 ${won(result.dsrIncome.amount)}`} × {result.dsrLimitPct}% − 기존 대출 연 {pol ? '원리금·이자' : '원리금'} {won(result.existingAnnualDebt)} = 상환 여력 {won(result.annualRoom)}.
                {pol ? `금리 ${input.ratePct}%` : `심사 금리 ${result.dsrRatePct.toFixed(2)}%(대출금리 + 스트레스 ${result.stressAddPct.toFixed(2)}%p)`}, {result.termYears}년 원리금균등 →{' '}
                <b className="text-ink">{won(result.limits.dsr)}</b>
              </p>
              {!input.noLoan && Number.isFinite(result.limits.budget) && (
                <p>
                  ④ 월 상환 상한: 매달 {won(input.maxMonthlyPayment ?? 0)} 이하, 금리 {input.ratePct}%·{result.termYears}년 원리금균등 → <b className="text-ink">{won(result.limits.budget)}</b>
                </p>
              )}
              <p>
                {input.noLoan ? (
                  <>④ 최종: 대출 없이 사기로 해서 <b className="text-ink">0만</b></>
                ) : (
                  <>{Number.isFinite(result.limits.budget) ? '⑤ 최종: 넷 중' : '④ 최종: 셋 중'} 가장 낮은 값 <b className="text-ink">{won(result.loan)}</b>, 대출 후 {limitName('dsr', pol)} {result.dsrAfterPct.toFixed(1)}%</>
                )}
              </p>
              <p>
                취득세 {result.costs.acquisitionTax.ratePct}%(교육세·농특세 포함) {won(result.costs.acquisitionTax.total)}
                {result.costs.acquisitionTax.relief > 0 && ` (${result.costs.acquisitionTax.reliefKind === 'birth' ? '출산 가구' : '생애최초'} 감면 ${won(result.costs.acquisitionTax.relief)} 반영)`} · {input.presale ? '중개보수 없음(분양)' : `중개보수(부가세 포함) ${won(result.costs.brokerage)}`} · 법무·인지세·기타 추정 {won(result.costs.misc)}
                {result.costs.moving > 0 && ` · 이사·입주 ${won(result.costs.moving)}`}
                {result.costs.interior > 0 && ` · 인테리어 ${won(result.costs.interior)}`}
                {result.middleInterest > 0 && ` · 중도금 대출 이자 ${won(result.middleInterest)}`}
              </p>
            </div>
          </details>

          {/* 휴대폰에서는 버튼 둘이 한 줄을 반씩, 글자 링크 셋이 다음 줄 (제멋대로 꺾이지 않게) */}
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-3 print:hidden">
            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:gap-3">
            <button type="button" onClick={share} className="min-h-11 rounded-lg border border-ink px-2 sm:px-4 text-sm font-bold hover:bg-ink hover:text-stone">
              조건 링크 복사
            </button>
            <button type="button" onClick={() => { toolsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); toolsRef.current?.focus({ preventScroll: true }); }} className="min-h-11 rounded-lg border border-line px-2 sm:px-4 text-sm hover:border-ink">
              도구 {visibleTabs.length}가지<span className="max-[359px]:hidden"> 보기</span> <span aria-hidden>↓</span>
            </button>
            </div>
            <div className="flex w-full flex-wrap justify-between gap-x-1 sm:w-auto sm:gap-x-3">
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(shareSummary());
                  setToast('결과 요약을 복사했어요. 메신저에 붙여 넣으세요.');
                } catch {
                  setToast('복사하지 못했어요. 브라우저 권한을 확인해 주세요.');
                }
              }}
              className="min-h-11 px-1 text-sm text-mute underline underline-offset-4 hover:text-ink"
            >
              요약 복사
            </button>
            <button type="button" onClick={() => { saveScenario(place + ' ' + won(effectiveInput.price)); setTab('compare'); setToast('비교 목록에 추가했어요.'); }} disabled={scenarios.length >= 6} className="min-h-11 px-1 text-sm text-mute underline underline-offset-4 hover:text-ink disabled:opacity-40">
              {/* 꽉 차면 왜 못 누르는지 버튼에 적는다 (지우는 곳은 '조건 비교') */}
              {scenarios.length >= 6 ? '비교 목록이 꽉 찼어요 (6개)' : '비교에 추가'}
            </button>
            <button type="button" onClick={() => window.print()} className="min-h-11 px-1 text-sm text-mute underline underline-offset-4 hover:text-ink">
              인쇄·PDF 저장
            </button>
            </div>
          </div>
          </>
          )}
        </section>
      </div>

      {!blocked && (
      <>
      <CashLadder
        input={input}
        rules={rules}
        extraNote={saleCash + leaseDeposit + parentsCash > 0 ? `보유 현금에 ${[parentsCash > 0 && `부모님 지원 ${won(parentsCash)}`, leaseDeposit > 0 && `돌려받을 보증금 ${won(leaseDeposit)}`, saleCash > 0 && `기존 집 판 돈 ${won(saleCash)}`].filter(Boolean).join(', ')}을 더한 금액이에요.` : undefined}
      />

      {!cashTooLow && <ReadinessStrip r={ready} late={lateCash > 0} saveHint={saveHint} policyRelevant={policyAny && !policy} maxPrice={mode === 'reverse' && result.price > 0 ? result.price : undefined} onForward={() => { setState((s) => ({ ...s, mode: 'forward' })); setTimeout(() => { const el = document.getElementById('price'); el?.scrollIntoView({ block: 'center' }); el?.focus({ preventScroll: true }); }, 0); }} onGo={(t) => { setTab(t); toolsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} />}
      </>
      )}
      </>
      )}

      {/* 계획 도구 */}
      <section ref={toolsRef} tabIndex={-1} aria-label="도구" className={`${panel} scroll-mt-4 focus:outline-none`}>
        {view === 'calc' && (
        <div className="mb-2 grid grid-cols-4 gap-1 rounded-xl bg-stone p-1 print:hidden" role="group" aria-label="도구 묶음">
          {GROUPS.map(([g, label, ts]) => {
            const on = groupOf(activeTab) === g;
            return (
              <button
                key={g}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  const first = ts.find((t) => !hidden(t));
                  if (first) setTab(lastInGroup.current[g] && !hidden(lastInGroup.current[g]!) ? lastInGroup.current[g]! : first);
                }}
                className={`min-h-11 whitespace-nowrap rounded-lg px-0.5 text-[14px] tracking-tight min-[360px]:px-1 min-[360px]:text-[15px] min-[360px]:tracking-normal ${on ? 'bg-panel font-bold shadow-sm' : 'text-mute hover:text-ink'}`}
              >
                {label}
              </button>
            );
          })}
        </div>
        )}
        {view === 'calc' && (
        <div
          role="tablist"
          aria-label="계획 도구"
          // 휴대폰에서는 탭 수에 맞춘 격자(4개면 2×2, 3개면 한 줄 세 칸)로 꺾이는 모양을 고르게, 넓으면 한 줄
          className={`-mx-1 mb-5 grid gap-1 border-b border-line pb-3 sm:flex sm:flex-wrap print:hidden ${groupTabCount >= 4 ? 'grid-cols-2' : groupTabCount === 3 ? 'grid-cols-3' : 'grid-flow-col justify-start'}`}
          onKeyDown={(e) => {
            // 화살표·Home·End로 같은 묶음 안의 탭을 옮긴다 (WAI-ARIA 탭 패턴)
            const ts = visibleTabs.filter(([t]) => groupOf(t) === groupOf(activeTab)).map(([t]) => t);
            const i = ts.indexOf(activeTab);
            const next = e.key === 'ArrowRight' ? ts[(i + 1) % ts.length] : e.key === 'ArrowLeft' ? ts[(i - 1 + ts.length) % ts.length] : e.key === 'Home' ? ts[0] : e.key === 'End' ? ts[ts.length - 1] : undefined;
            if (!next) return;
            e.preventDefault();
            setTab(next);
            requestAnimationFrame(() => document.getElementById(`tab-${next}`)?.focus());
          }}
        >
          {visibleTabs.filter(([t]) => groupOf(t) === groupOf(activeTab)).map(([t, label]) => (
            <button
              key={t}
              role="tab"
              type="button"
              id={`tab-${t}`}
              aria-selected={activeTab === t}
              aria-controls={`panel-${t}`}
              tabIndex={activeTab === t ? 0 : -1}
              onClick={() => setTab(t)}
              className={`min-h-11 flex-none rounded-full px-2 text-[15px] sm:px-4 ${activeTab === t ? 'bg-ink font-bold text-stone' : 'text-mute hover:text-ink'}`}
            >
              {label}
              {t === 'compare' && scenarios.length > 0 && <span className="num ml-1.5 text-xs">{scenarios.length}</span>}
            </button>
          ))}
        </div>
        )}
        {view === 'decide' ? decideBody : (
        <div role="tabpanel" id={`panel-${activeTab}`} aria-labelledby={`tab-${activeTab}`}>
          {/* 종이에는 탭 줄이 없으니 무슨 도구인지 제목으로 적는다 */}
          <p className="mb-3 hidden font-bold print:block">{visibleTabs.find(([t]) => t === activeTab)?.[1]}</p>
          {blocked ? (
            <p className="rounded-lg bg-stone px-4 py-6 text-[15px]" role="note">
              위 입력에서 <b>{missingFields.map((k) => REQ_NAME[k]).join(', ')}</b> 칸을 채우면 도구도 다시 계산해요.
            </p>
          ) : cashTooLow && PRICE_TABS.includes(activeTab) ? (
            // 살 수 있는 집값이 0원이면 이 도구들은 0원짜리 집을 두고 '살 수 있다'고 계산하게 된다
            <p className="rounded-lg bg-stone px-4 py-6 text-[15px]" role="note">
              지금 현금으로는 살 수 있는 집값이 나오지 않아 이 도구는 계산하지 않아요. 위 &apos;보유 현금별로 살 수 있는 집값&apos; 표에서 현금이 얼마면 되는지 보거나, 저축 계획은 &apos;이 집 살 수 있나&apos;에 목표 집값을 넣고 보세요.
            </p>
          ) : (
          <Later now={activeTab === 'sale' || activeTab === 'policy'}>
          <PanelBoundary key={activeTab}>
          {activeTab === 'levers' && <LeversPanel reverse={mode === 'reverse'} input={effectiveInput} ownCash={Math.max(0, rawInput.cash - saleShort + parentsCash)} rules={rules} result={result} onApply={(p) => { patch(p.cash !== undefined ? { ...p, cash: Math.max(0, rawInput.cash + (p.cash - effectiveInput.cash)) } : p); setToast('적용했어요. 위 결과가 바뀌었어요.', state); // 누른 줄이 사라지므로 포커스를 도구 영역에 둔다
            requestAnimationFrame(() => { if (document.activeElement === document.body) toolsRef.current?.focus({ preventScroll: true }); }); }} />}
          {activeTab === 'policy' && <PolicyPanel input={loanInput} rules={rules} seoul={province === 'seoul'} result={loanResult} chosen={policy?.id} chosenRate={policy?.ratePct} onChoose={choosePolicy} onDrop={dropPolicy} household={state.household} onHousehold={(h) => setState((st) => ({ ...st, household: h }))} />}
          {activeTab === 'sale' && <SalePanel sale={sale} result={saleResult} rules={saleRules} onChange={(next) => setState((st) => ({ ...st, sale: next }))} />}
          {activeTab === 'holding' && <HoldingPanel input={effectiveInput} result={result} />}
          {activeTab === 'offers' && <OffersPanel input={effectiveInput} result={result} rules={rules} />}
          {activeTab === 'budget' && <BudgetPanel oldLoan={oldDebt > 0} input={effectiveInput} result={result} rules={rules} dualIncome={state.household.dualIncome} lowerIncome={state.household.lowerIncome} />}
          {activeTab === 'invest' && <BuyVsInvestPanel input={effectiveInput} result={result} prefill={rentPrefill ?? undefined} dualIncome={state.household.dualIncome} lowerIncome={state.household.lowerIncome} />}
          {activeTab === 'rent' && <RentVsBuyPanel key={rentPrefill?.n ?? 0} input={effectiveInput} result={result} district={district} prefill={rentPrefill ?? undefined} leaseDeposit={leaseDeposit} dualIncome={state.household.dualIncome} lowerIncome={state.household.lowerIncome} />}
          {activeTab === 'fundplan' && <FundingPlanPanel leaseLate={Boolean(leaseLateOn)} input={effectiveInput} result={result} saleCash={saleCash} leaseDeposit={leaseDeposit} parents={state.parents} />}
          {activeTab === 'names' && <OwnershipPanel input={effectiveInput} result={result} />}
          {activeTab === 'tenant' && policy && <p className="mb-3 rounded-lg bg-stone px-3 py-2 text-sm" role="note">이 도구는 {policyProduct(policy.id)!.name}이 아니라 은행 주담대로 계산해요.</p>}
          {activeTab === 'tenant' && <TenantPurchasePanel input={bankEffective} rules={rules} leaseDeposit={leaseDeposit} saleCash={saleCash} onSchedule={() => setTab('schedule')} />}
          {activeTab === 'schedule' && <SchedulePanel key={datesKey} rules={rules} takeHome={input.annualIncome > 0 ? householdTakeHome(input.annualIncome, state.household, payrollRulesOn()).net : 0} input={effectiveInput} result={result} lateCash={leaseDeposit} saleCash={saleCash} oldLoan={switching ? sale.loanBalance : 0} order={(lateLease) => <SaleOrder input={planInput} rules={todayRules} closing={closingRules} saleCash={saleCash} lateLease={lateLease} oldYearly={oldYearly} oldEntered={oldInDebt !== 1} />} bornBy={bornBy} rulesEnd={rules.effectiveTo} rulesLabel={rules.label} />}
          {activeTab === 'repay' && (
            <div className="grid gap-8">
              <RepaymentPanel input={effectiveInput} result={result} />
              <div className="border-t border-line pt-6"><RateShockPanel input={effectiveInput} result={result} /></div>
              <div className="border-t border-line pt-6"><PrepayPanel input={effectiveInput} result={result} /></div>
              <div className="border-t border-line pt-6"><RefinancePanel key={Math.round(result.loan)} input={effectiveInput} result={result} /></div>
            </div>
          )}
          {activeTab === 'funding' && (
            <FundingPanel
              newborn={Boolean(state.household.newborn)}
              input={input}
              result={result}
              applied={state.parents}
              maxWith={mode === 'reverse' ? (add) => { const { price: _p, ...rest } = input; return maxAffordablePrice(withCash(rest, input.cash - parentsCash + add), rules).price; } : undefined}
              onApply={(add) => {
                setState((st) => ({ ...st, parents: add }));
                setToast(add ? `부모님 지원 ${won(parentsTotal(add))}원을 더해 계산했어요.` : '부모님 지원을 뺐어요.', state);
              }}
            />
          )}
          {activeTab === 'subscription' && <SubscriptionPanel knownAge={singleAgeOf(state.household)} kids={state.household.children} firstTime={input.owner === 'firstTime'} ownedBefore={input.owner === 'noHome'} />}
          {activeTab === 'checklist' && <ChecklistPanel key={datesKey} input={effectiveInput} renting={leaseDeposit > 0} />}
          {activeTab === 'visits' && (
            <VisitNotesPanel
              // 이 집 모드에서도 지금 조건으로 살 수 있는 최대 매매가와 비교한다
              maxPrice={maxPrice}
              cliffsFor={(p) => priceCliffs({ ...input, presale: undefined, price: p }, rules)}
              onUsePrice={(price, name) => {
                fill(['price']);
                // 임장 노트의 집은 일반 매매라 분양으로 두지 않는다 (중개보수가 빠진다)
                setState((st) => ({ ...st, mode: 'forward', input: { ...st.input, price, presale: undefined, villa: undefined, smallHome: undefined, areaM2: undefined, over85: false } }));
                setToast(`${name} ${won(price)}짜리 집을 살 수 있는지 계산했어요.`, state, showResult);
              }}
            />
          )}
          {activeTab === 'savings' && (
            <>
              {/* 진행 기록의 필요 현금은 위 저축 목표와 같은 집값 기준 ('얼마짜리까지 되나'의 최대 매매가는 늘 지금 현금에 맞는 값이라 견줄 게 없다) */}
              <SavingsPanel key={mode} input={planInput} rules={rules} household={input.presale || policy ? undefined : policyInput} dualIncome={state.household.dualIncome} lowerIncome={state.household.lowerIncome} lateCash={lateCash} idleCash={leaseDeposit} oldHome={oldHome} soldLater={saleTiming === 'buyFirst' ? saleCash : 0} moveInMonths={input.presale ? Math.round(presaleDaysNow / 30.44) : undefined} onSchedule={() => setTab('schedule')} reverse={mode === 'reverse'}>
                {(needed, stage) => <ProgressLog cash={input.cash} needed={needed} stage={stage} />}
              </SavingsPanel>
            </>
          )}
          {activeTab === 'compare' && <RegionComparePanel input={input} rules={rules} />}
          {activeTab === 'compare' && (
            <ComparePanel
              leaseLate={Boolean(leaseRefundLate)}
              buyFirst={saleTiming === 'buyFirst'}
              rules={current}
              closing={datedClosing}
              scenarios={scenarios}
              current={{ name: `${place} ${won(effectiveInput.price)}` }}
              onSave={saveScenario}
              onLoad={(s) => {
                // 예전에 저장한 조건은 현금에 매도 대금·보증금이 이미 들어 있어 따로 더하지 않는다
                setState((st) => ({ ...st, sale: s.own ? (s.own.sale ?? st.sale) : { ...st.sale, include: false }, leaseDeposit: s.leaseDeposit ?? 0, policy: s.input.policyLoan ? { id: s.input.policyLoan.id, ratePct: s.own?.policyRate } : undefined, household: s.own?.household ?? st.household, parents: s.own?.parents, input: { ...withBankLoan(s.input), villa: isVilla(s.input) || undefined, presaleTerms: undefined, ...(s.own?.otherAnnualDebt !== undefined ? { otherAnnualDebt: s.own.otherAnnualDebt } : {}), cash: s.own ? s.own.cash : Math.max(0, s.input.cash - (s.leaseDeposit ?? 0)), owner: toSupportedOwner(s.input.owner) }, scenario2027: s.scenario2027, province: s.province, district: s.district, mode: 'forward' }));
                // 저장한 조건은 다 채운 값이다. 비워 둔 칸의 숨은 값과 같아도 빈칸으로 두지 않는다
                if (Object.keys(blank).length) {
                  setBlank({});
                  setFormKey((k) => k + 1);
                }
                setToast(`"${s.name}" 조건을 불러왔어요.`, state);
                const t = withPresaleTerms(s.input).presaleTerms;
                const backs = [s.input.presale && t && putPresaleTerms(t, s.input.region)];
                // 저장할 때의 파는 순서와 기존 집 대출을 DSR에 넣었는지도 함께 (한도가 달라진다)
                if (s.own?.saleTiming) {
                  const o = s.own.oldLoan;
                  const kept = { 'schedule.saleTiming': s.own.saleTiming, ...(o ? { 'schedule.oldLoanInDebt': o.inDebt, 'moveup.rate': o.ratePct, 'moveup.term': o.termYears } : {}) };
                  const before = Object.keys(kept).map((k) => [k, peekKept(k) as string | number | undefined] as const);
                  Object.entries(kept).forEach(([k, v]) => putKept(k, v));
                  backs.push(() => before.forEach(([k, v]) => putKept(k, v)));
                }
                undoTerms.current = () => backs.forEach((f) => f && f());
              }}
              onRemove={(id) => {
                const i = scenarios.findIndex((x) => x.id === id);
                const gone = scenarios[i];
                if (!gone) return;
                setScenarios((l) => l.filter((x) => x.id !== id));
                // 그사이 새로 저장한 조건은 두고 지운 것만 제자리에 되돌린다
                const restore = () => {
                  // 그사이 6개가 찼으면 되살릴 자리가 없다
                  if (scenariosRef.current.length >= 6) {
                    setToast('비교 목록이 꽉 차서(6개) 되돌릴 수 없어요. 하나를 지운 뒤 다시 저장하세요.');
                    return;
                  }
                  setScenarios((l) => (l.some((x) => x.id === gone.id) || l.length >= 6 ? l : [...l.slice(0, i), gone, ...l.slice(i)]));
                  setToast('되돌렸어요.');
                  // 알림 버튼이 사라지니 되살린 조건의 삭제 버튼으로 포커스를 옮긴다
                  setTimeout(() => document.querySelector<HTMLElement>(`[data-remove="${gone.id}"]`)?.focus(), 50);
                };
                setToast(`"${gone.name}"${eulReul(gone.name)} 비교 목록에서 지웠어요.`, undefined, { label: '되돌리기', run: restore });
              }}
            />
          )}
          </PanelBoundary>
          </Later>
          )}
        </div>
        )}
      </section>

      {view === 'calc' && (
        <section aria-labelledby="glossary-h" className="rounded-2xl border border-line bg-panel p-5 print:hidden">
          <details>
            <summary id="glossary-h" className="flex min-h-11 cursor-pointer items-center text-lg font-bold">용어 사전 ({GLOSSARY.length}개)</summary>
            <div className="mt-3">
              <GlossaryList />
            </div>
          </details>
        </section>
      )}

      {!resultVisible && !firstVisit && !blocked && !typing && (
        <button
          type="button"
          onClick={() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          className="fixed inset-x-0 bottom-0 z-10 print:hidden flex items-center justify-between gap-2 border-t border-line bg-panel/95 px-4 py-3 min-[360px]:gap-3 text-left backdrop-blur lg:hidden"
          style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}
        >
          <span>
            <span className="block text-xs text-mute">{mode === 'reverse' ? '최대 매매가' : input.noLoan ? '필요한 현금' : '최대 주담대'}</span>
            <b className="num text-base min-[360px]:text-xl">{won(mode === 'reverse' ? result.price : input.noLoan ? result.cashNeeded : result.loan)}원</b>
          </span>
          <span className="ml-auto text-right text-[13px] min-[360px]:text-sm">
            <span className="block font-bold text-brick">{badge}</span>
            <span className="num text-mute">{cashTooLow ? '현금을 더 모아야 해요' : lateRefund ? `잔금일에 ${won(shortAtClosing)} 부족` : result.cashGap >= 0 ? `현금 여유 ${won(result.cashGap)}` : `현금 부족 ${won(shortAtClosing)}`}</span>
          </span>
          {/* 누르면 위의 결과로 올라간다는 표시 */}
          <svg aria-hidden width="18" height="18" viewBox="0 0 16 16" className="-mr-1 flex-none text-mute">
            <path d="m4 10 4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      )}

      {toast && (
        <div
          role="status"
          onMouseEnter={() => setToastHold(true)}
          onMouseLeave={() => setToastHold(false)}
          onFocus={() => setToastHold(true)}
          onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setToastHold(false)}
          className="print:hidden fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-20 mx-auto flex max-w-md lg:bottom-4 lg:left-4 lg:right-auto lg:mx-0 lg:w-[28rem] items-center justify-center gap-3 rounded-xl bg-ink px-4 py-2 text-sm text-stone shadow-lg">
          <span className="min-w-0 break-words py-1 text-center">{toast}</span>
          {toastAction && (
            <button
              type="button"
              onClick={() => {
                // 실행한 일이 새 알림을 띄울 수 있으니 먼저 지운다
                setToastRaw('');
                toastAction.run();
              }}
              className="min-h-11 shrink-0 rounded-lg px-1 font-bold text-stone underline underline-offset-2"
            >
              {toastAction.label}
            </button>
          )}
          {undoState && (
            <button
              type="button"
              onClick={undo}
              aria-keyshortcuts="Control+Z"
              className="min-h-11 shrink-0 rounded-lg px-2 font-bold text-stone underline underline-offset-2"
            >
              되돌리기
              <span aria-hidden className="ml-1 hidden text-xs font-normal no-underline opacity-70 lg:inline">Ctrl+Z</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

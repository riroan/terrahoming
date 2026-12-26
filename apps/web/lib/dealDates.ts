import { DEAL_RULES, DEFAULT_SCHEDULE, isVilla, type PurchaseInput } from '@terrahoming/engine';

/** 계약일·잔금일·입주일: 매수 절차, 돈 내는 일정, 분양 지도가 같은 곳에 둔다 */
export const DEAL_DATES_KEY = 'homeready.checklist.v1';
export const DEAL_DATES_EVENT = 'homeready:dealdates';
/** 지금 사는 집 (역전세 점검용): 구, 전용면적, 단지 이름 */
export type CurrentHome = { district: string; areaM2: number; name: string };

export interface DealDates {
  contract: string;
  balanceDays: number;
  leaseEnd: string;
  /** 분양: 계약일과 입주 예정일. 일반 매매 날짜와 섞이지 않게 따로 둔다 */
  presaleContract: string;
  moveIn: string;
  /** 위 두 날짜를 가져온 분양 공고 */
  presaleId: string;
  home: CurrentHome;
}

export function addDays(iso: string, d: number) {
  const t = new Date(iso + 'T00:00:00');
  t.setDate(t.getDate() + d);
  return t;
}

const day = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : '');

/** 기기 시간대의 YYYY-MM-DD */
export const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** 오늘부터 n일 뒤, 주말이면 다음 월요일 */
function weekdayAfter(n: number) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  if (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + (d.getDay() === 6 ? 2 : 1));
  return isoDay(d);
}

type PermitInput = Pick<PurchaseInput, 'region' | 'villa' | 'smallHome'>;
/** 토지거래허가가 필요할 수 있는 집인지 (규제지역 아파트. 빌라라고 표시했으면 아니다) */
export const needsPermit = (i: PermitInput) => i.region === 'regulated' && !isVilla(i);

/** 저장한 날짜. 계약일을 넣지 않았으면 2주 뒤로 (규제지역은 허가 심사가 업무일 15일이라 4주 뒤로) 본다 */
export function loadDealDates(input?: PermitInput): DealDates {
  let saved: Partial<Record<keyof DealDates, unknown>> = {};
  try {
    const v: unknown = JSON.parse(localStorage.getItem(DEAL_DATES_KEY) ?? '{}');
    // null 같은 깨진 값이면 화면 전체가 열리지 않으므로 객체일 때만 쓴다
    if (v && typeof v === 'object') saved = v;
  } catch {
    /* 무시 */
  }
  const h = (saved.home && typeof saved.home === 'object' ? saved.home : {}) as Partial<CurrentHome>;
  return {
    contract: day(saved.contract) || weekdayAfter(input && needsPermit(input) ? 28 : 14),
    balanceDays: Number(saved.balanceDays) > 0 ? Number(saved.balanceDays) : DEFAULT_SCHEDULE.balanceDays,
    leaseEnd: day(saved.leaseEnd),
    presaleContract: day(saved.presaleContract) || weekdayAfter(14),
    moveIn: day(saved.moveIn),
    presaleId: typeof saved.presaleId === 'string' ? saved.presaleId : '',
    home: { district: typeof h.district === 'string' ? h.district : '', areaM2: typeof h.areaM2 === 'number' && h.areaM2 > 0 ? h.areaM2 : 84, name: typeof h.name === 'string' ? h.name : '' },
  };
}

export function saveDealDates(patch: Partial<DealDates>) {
  try {
    const cur = JSON.parse(localStorage.getItem(DEAL_DATES_KEY) ?? '{}') as Record<string, unknown>;
    localStorage.setItem(DEAL_DATES_KEY, JSON.stringify({ ...cur, ...patch }));
    // 계산기 본문(보증금 칸 아래 안내)도 바로 다시 읽게 알린다
    window.dispatchEvent(new Event(DEAL_DATES_EVENT));
  } catch {
    /* 무시 */
  }
}

/** 링크에 담아 보내는 날짜. 지금 사는 집 이름·구와 분양 공고는 넣지 않는다 */
export type SharedDates = Pick<DealDates, 'contract' | 'leaseEnd' | 'presaleContract' | 'moveIn'> & { balanceDays: number };
const rawDates = (): Record<string, unknown> => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(DEAL_DATES_KEY) ?? '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};
/** 넣은 날짜만 (넣지 않은 칸은 빈 글자. 받는 쪽도 그날 기준 기본값으로 본다) */
export function sharedDates(v: unknown = rawDates()): SharedDates | null {
  if (!v || typeof v !== 'object') return null;
  const d = v as Record<string, unknown>;
  const n = Number(d.balanceDays);
  const out = { contract: day(d.contract), leaseEnd: day(d.leaseEnd), presaleContract: day(d.presaleContract), moveIn: day(d.moveIn), balanceDays: n >= 30 && n <= 180 && n !== DEFAULT_SCHEDULE.balanceDays ? Math.round(n) : 0 };
  // 매수 절차를 열기만 해도 기본 일수가 저장되니 그것만으로는 넣은 것으로 보지 않는다. 넣은 날짜가 하나도 없으면 받는 사람 날짜를 건드리지 않는다
  return Object.values(out).some(Boolean) ? out : null;
}
/** 받은 날짜를 넣는다. 돌려주는 함수를 부르면 넣기 전으로 돌아간다 */
export function putSharedDates(d: SharedDates): () => void {
  const b = rawDates();
  // 되돌릴 때 그사이 체크한 매수 절차 등은 두고 날짜만 돌린다
  const before = Object.fromEntries(['contract', 'leaseEnd', 'presaleContract', 'moveIn', 'balanceDays', 'presaleId'].map((k) => [k, b[k] ?? (k === 'balanceDays' ? 0 : '')])) as Partial<DealDates>;
  // 보낸 사람이 넣은 묶음(매매 날짜, 분양 날짜)만 통째로 바꾼다. 섞이면 보낸 사람 보증금에 받는 사람 만기가 붙어 결과가 달라진다
  saveDealDates({
    ...(d.contract || d.leaseEnd || d.balanceDays ? { contract: d.contract, leaseEnd: d.leaseEnd, balanceDays: d.balanceDays || DEFAULT_SCHEDULE.balanceDays } : {}),
    ...(d.presaleContract || d.moveIn ? { presaleContract: d.presaleContract, moveIn: d.moveIn, presaleId: '' } : {}),
  });
  return () => saveDealDates(before);
}

/** 일시적 2주택으로 비과세를 받으려면 새 집을 산 뒤 언제까지 팔아야 하는지 */
export const tempTwoHomes = (i: Pick<PurchaseInput, 'region'>) =>
  i.region === 'regulated' ? `${DEAL_RULES.tempTwoHomes.bothAdjustedYears}년(기존 집이 규제지역이 아니면 ${DEAL_RULES.tempTwoHomes.years}년)` : `${DEAL_RULES.tempTwoHomes.years}년`;

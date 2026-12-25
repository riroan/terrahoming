/**
 * 청약홈 분양정보 (한국부동산원_청약홈 분양정보 조회 서비스, api.odcloud.kr).
 * 인증키는 공공데이터포털 계정 키라 국토부 실거래가와 같은 MOLIT_SERVICE_KEY를 쓴다 (활용신청만 따로).
 * 새벽 배치(lib/ingest.ts)만 부르고, 화면은 DB(presales)만 읽는다.
 */

const BASE = 'https://api.odcloud.kr/api/ApplyhomeInfoDetailSvc/v1';

/** apt: APT 분양, remndr: 무순위·잔여세대 */
export type PresaleKind = 'apt' | 'remndr';
export const PRESALE_ENDPOINTS: Record<PresaleKind, { detail: string; model: string; dateField: string }> = {
  apt: { detail: 'getAPTLttotPblancDetail', model: 'getAPTLttotPblancMdl', dateField: 'RCRIT_PBLANC_DE' },
  remndr: { detail: 'getRemndrLttotPblancDetail', model: 'getRemndrLttotPblancMdl', dateField: 'RCRIT_PBLANC_DE' },
};

export interface PresaleModel {
  /** 주택형 (예: 084.9800A) */
  type: string;
  /** 전용면적 ㎡ (주택형 앞 숫자) */
  areaM2: number;
  units: number;
  /** 분양 최고가 (만원). 없으면 null */
  price: number | null;
}

export interface Presale {
  id: string; // 주택관리번호
  pblancNo: string;
  kind: PresaleKind;
  name: string;
  address: string;
  region: string;
  units: number;
  noticeDate: string | null;
  receiptBegin: string | null;
  receiptEnd: string | null;
  winnerDate: string | null;
  contractBegin: string | null;
  contractEnd: string | null;
  moveIn: string | null; // YYYYMM
  url: string | null;
  /** 규제: '상한제,투기과열,조정' 중 해당하는 것 (무순위 응답에는 없다) */
  rules: string | null;
}

type Raw = Record<string, unknown>;
const str = (v: unknown) => (v == null ? '' : String(v).trim());
/** '2026-12-10', '20261210' → '2026-12-10' */
export const day = (v: unknown): string | null => {
  const s = str(v).replace(/[^0-9]/g, '');
  return s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null;
};
const num = (v: unknown) => {
  const n = Number(str(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};
/** 첫 번째로 값이 있는 필드 (APT와 무순위 응답의 필드 이름이 조금 다르다) */
const pick = (r: Raw, ...ks: string[]) => ks.map((k) => r[k]).find((v) => str(v) !== '');

export function parseDetail(r: Raw, kind: PresaleKind): Presale | null {
  const id = str(r.HOUSE_MANAGE_NO);
  const name = str(r.HOUSE_NM);
  if (!id || !name) return null;
  return {
    id,
    pblancNo: str(r.PBLANC_NO),
    kind,
    name: name.slice(0, 200),
    address: str(r.HSSPLY_ADRES).slice(0, 300),
    region: str(pick(r, 'SUBSCRPT_AREA_CODE_NM')).slice(0, 40),
    units: num(r.TOT_SUPLY_HSHLDCO),
    noticeDate: day(r.RCRIT_PBLANC_DE),
    receiptBegin: day(pick(r, 'RCEPT_BGNDE', 'SUBSCRPT_RCEPT_BGNDE', 'GNRL_RCEPT_BGNDE')),
    receiptEnd: day(pick(r, 'RCEPT_ENDDE', 'SUBSCRPT_RCEPT_ENDDE', 'GNRL_RCEPT_ENDDE')),
    winnerDate: day(r.PRZWNER_PRESNATN_DE),
    contractBegin: day(pick(r, 'CNTRCT_CNCLS_BGNDE')),
    contractEnd: day(pick(r, 'CNTRCT_CNCLS_ENDDE')),
    moveIn: str(r.MVN_PREARNGE_YM).replace(/[^0-9]/g, '').slice(0, 6) || null,
    url: str(pick(r, 'PBLANC_URL', 'HMPG_ADRES')).slice(0, 500) || null,
    // 분양가상한제·투기과열지구는 Y/N, 조정대상지역은 Y(과열)/D(위축). 'Y'만 규제로 본다
    rules: ([['PARCPRC_ULS_AT', '상한제'], ['SPECLT_RDN_EARTH_AT', '투기과열'], ['MDAT_TRGET_AREA_SECD', '조정']] as const).filter(([k]) => str(r[k]).toUpperCase() === 'Y').map(([, t]) => t).join(',') || null,
  };
}

export function parseModel(r: Raw): PresaleModel | null {
  const type = str(r.HOUSE_TY);
  if (!type) return null;
  const areaM2 = Number.parseFloat(type) || num(r.SUPLY_AR);
  const price = num(r.LTTOT_TOP_AMOUNT);
  return { type: type.slice(0, 30), areaM2: Math.round(areaM2 * 100) / 100, units: num(r.SUPLY_HSHLDCO) + num(r.SPSPLY_HSHLDCO), price: price > 0 ? price : null };
}

/** 카카오 주소 검색에 넣기 좋게: '… 일원', 괄호, '외 N필지' 등을 뗀다 */
export function addressForGeocode(a: string): string {
  return a
    .replace(/\(.*?\)/g, ' ')
    // '일원'·'일대'는 떨어져 있거나 번지·동 이름 뒤에 붙었을 때만 (강남구 일원동·일원로는 이름이다)
    .replace(/(?:(?:\s+|(?<=[\d동읍면리가]))(?:일원|일대)(?=[\s,.]|$)|\s*외\s*\d+\s*필지|번지).*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 블록·지구 주소라 정확한 자리를 못 찾을 때 쓰는 대략의 자리: '…로 45'(도로명+번호)까지, 아니면 동·읍·면까지, 아니면 시·군·구.
 * '경기도 광명시 소하동 광명 구름산지구 A6BL' → '경기도 광명시 소하동'
 */
export function areaForGeocode(a: string): string {
  const t = addressForGeocode(a).split(' ');
  const road = t.findIndex((w, i) => i >= 1 && /(로|길)$/.test(w) && /^\d+(-\d+)?$/.test(t[i + 1] ?? ''));
  if (road >= 0) return t.slice(0, road + 2).join(' ');
  const dong = t.findIndex((w, i) => i >= 1 && /(동|읍|면|리|가)$/.test(w));
  return t.slice(0, dong >= 0 ? dong + 1 : 2).join(' ');
}

export class ApplyhomeError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function keyParam(): string {
  const key = process.env.MOLIT_SERVICE_KEY?.trim();
  if (!key) throw new ApplyhomeError(0, 'MOLIT_SERVICE_KEY가 없습니다.');
  return key.includes('%') ? key : encodeURIComponent(key);
}

/** 호출 횟수 (배치 기록용) */
export const applyhomeCalls = { count: 0 };

async function get(path: string, params: Record<string, string>, base = BASE): Promise<{ data: Raw[]; totalCount: number }> {
  const qs = Object.entries(params).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  applyhomeCalls.count++;
  const r = await fetch(`${base}/${path}?serviceKey=${keyParam()}&${qs}`, { signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new ApplyhomeError(r.status, `청약홈 API ${r.status}`);
  const j = (await r.json()) as { data?: Raw[]; totalCount?: number; matchCount?: number };
  return { data: Array.isArray(j.data) ? j.data : [], totalCount: Number(j.matchCount ?? j.totalCount ?? 0) };
}

/** 모집공고일이 since(YYYY-MM-DD) 이후인 공고 (100건씩, 최대 maxPages쪽) */
export async function fetchPresales(kind: PresaleKind, since: string, maxPages = 10): Promise<Presale[]> {
  const ep = PRESALE_ENDPOINTS[kind];
  const out: Presale[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const { data, totalCount } = await get(ep.detail, { page: String(page), perPage: '100', [`cond[${ep.dateField}::GTE]`]: since });
    for (const r of data) {
      const p = parseDetail(r, kind);
      if (p) out.push(p);
    }
    if (data.length < 100 || page * 100 >= totalCount) break;
  }
  return out;
}

/** 한 공고의 주택형별 공급·분양가 */
export async function fetchModels(kind: PresaleKind, id: string, pblancNo: string): Promise<PresaleModel[]> {
  const ep = PRESALE_ENDPOINTS[kind];
  const params: Record<string, string> = { page: '1', perPage: '100', 'cond[HOUSE_MANAGE_NO::EQ]': id };
  if (pblancNo) params['cond[PBLANC_NO::EQ]'] = pblancNo;
  const { data } = await get(ep.model, params);
  return data.map(parseModel).filter((m): m is PresaleModel => m !== null);
}

/**
 * 당첨 결과 (한국부동산원_청약홈 청약접수 경쟁률 및 특별공급 신청현황 조회 서비스).
 * 당첨자 발표 뒤에만 자료가 있다. 주택형별 1순위 해당지역 경쟁률과 당첨 가점(최저·최고·평균).
 */
const CMPET_BASE = 'https://api.odcloud.kr/api/ApplyhomeInfoCmpetRtSvc/v1';

export interface PresaleResult {
  type: string;
  /** 1순위 해당지역 경쟁률 (예: '12.35', 미달이면 '미달') */
  rate: string | null;
  applicants: number | null;
  /** 당첨 가점 (해당지역) */
  minScore: number | null;
  maxScore: number | null;
  avgScore: number | null;
}

const isLocal = (r: Raw) => {
  const v = str(pick(r, 'RESIDE_SENM', 'RESIDE_SECD'));
  return v === '' || v === '01' || v.includes('해당');
};
const score = (v: unknown) => {
  const n = Number.parseFloat(str(v));
  return Number.isFinite(n) && n > 0 && n <= 84 ? n : null;
};

/** 경쟁률·당첨 가점 응답 두 개를 주택형별로 합친다 (해당지역 1순위 기준) */
export function mergeResults(cmpet: Raw[], scores: Raw[]): PresaleResult[] {
  const by = new Map<string, PresaleResult>();
  const row = (type: string) => {
    let x = by.get(type);
    if (!x) by.set(type, (x = { type, rate: null, applicants: null, minScore: null, maxScore: null, avgScore: null }));
    return x;
  };
  for (const r of cmpet) {
    const type = str(r.HOUSE_TY);
    const rank = str(r.SUBSCRPT_RANK_CODE);
    if (!type || (rank && rank !== '1') || !isLocal(r)) continue;
    const x = row(type.slice(0, 30));
    const raw = str(r.CMPET_RATE);
    x.rate = !raw ? null : /^[\d.]+$/.test(raw.replace(/,/g, '')) ? raw.replace(/,/g, '') : '미달';
    x.applicants = num(r.REQ_CNT) || null;
  }
  for (const r of scores) {
    const type = str(r.HOUSE_TY);
    if (!type || !isLocal(r)) continue;
    const x = row(type.slice(0, 30));
    x.minScore = score(r.LWET_SCORE);
    x.maxScore = score(r.TOP_SCORE);
    x.avgScore = score(r.AVRG_SCORE);
  }
  return [...by.values()];
}

/** 한 공고의 경쟁률과 당첨 가점 (API 2번, 100줄이 넘으면 쪽마다 한 번 더) */
export async function fetchResults(id: string, pblancNo: string): Promise<PresaleResult[]> {
  const params: Record<string, string> = { perPage: '100', 'cond[HOUSE_MANAGE_NO::EQ]': id };
  if (pblancNo) params['cond[PBLANC_NO::EQ]'] = pblancNo;
  // 주택형 × 순위 × 지역마다 한 줄이라 큰 단지는 100줄을 넘는다
  const all = async (path: string) => {
    const out: Raw[] = [];
    for (let page = 1; page <= 5; page++) {
      const { data, totalCount } = await get(path, { page: String(page), ...params }, CMPET_BASE);
      out.push(...data);
      if (data.length < 100 || page * 100 >= totalCount) break;
    }
    return out;
  };
  return mergeResults(await all('getAPTLttotPblancCmpet'), await all('getAptLttotPblancScore'));
}

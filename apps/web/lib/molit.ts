import { dbEnabled, exec, query } from './db';
import type { RowDataPacket } from 'mysql2';
import { parseRentsXml, parseTradesXml, recentDealMonths, withLotInName, type Rent, type Trade } from '@terrahoming/engine';

/**
 * 국토교통부 아파트 매매 실거래가 (공공데이터포털).
 * 키는 MOLIT_SERVICE_KEY 환경 변수로 받는다 (인코딩/디코딩 키 모두 가능).
 * 같은 구·월 조회는 메모리에 둔다 (DB가 있으면 30분, 없으면 국토부를 아끼려고 12시간, 지난달 이전 자료는 3일).
 */
const ENDPOINTS = {
  trade: 'https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade',
  rent: 'https://apis.data.go.kr/1613000/RTMSDataSvcAptRent/getRTMSDataSvcAptRent',
  // 연립다세대(빌라). 응답 모양은 아파트와 같고 단지명이 mhouseNm이다
  villaTrade: 'https://apis.data.go.kr/1613000/RTMSDataSvcRHTrade/getRTMSDataSvcRHTrade',
  villaRent: 'https://apis.data.go.kr/1613000/RTMSDataSvcRHRent/getRTMSDataSvcRHRent',
} as const;
export type Kind = keyof typeof ENDPOINTS;
export const KINDS = Object.keys(ENDPOINTS) as Kind[];
type Row<K extends Kind> = K extends 'trade' | 'villaTrade' ? Trade : Rent;
export type HouseType = 'apt' | 'villa';
export const parseHouseType = (v: string | null): HouseType => (v === 'villa' ? 'villa' : 'apt');
export const tradeKind = (t: HouseType) => (t === 'villa' ? 'villaTrade' : 'trade');
const rentKind = (t: HouseType) => (t === 'villa' ? 'villaRent' : 'rent');
const isTradeKind = (k: Kind) => k === 'trade' || k === 'villaTrade';
const ROWS = 1000;
const MAX_PAGES = 5;
const TTL_CURRENT = 12 * 3600_000;
const TTL_PAST = 3 * 24 * 3600_000;
/** DB가 있으면 다시 읽는 값이 싸다. 새벽 배치가 받은 자료가 반나절 늦게 보이지 않게 짧게 */
const TTL_DB = 30 * 60_000;
/**
 * 메모리에 두는 거래 줄 수 상한. 달 개수(2000)로만 자르면 여러 구를 둘러볼 때 서버가 500MB를 넘었다 (파드 한도 512Mi).
 * 한 줄이 약 0.4KB라 15만 줄이면 60MB쯤이다. 넘으면 가장 오래 안 쓴 달부터 버리고, 다시 필요하면 DB에서 읽는다
 */
const MAX_CACHED_ROWS = 150_000;
const FAIL_TTL = 60_000;
/** DB가 끊긴 동안의 실패는 잠깐만 기억한다: DB가 돌아오면 바로 다시 보이게 (국토부가 '한도 초과'라고 해도 DB에는 자료가 있다) */
const FAIL_TTL_DB = 5_000;
/** DB를 못 읽어 국토부에 물었다가 난 오류 */
const dbDownErrors = new WeakSet<Error>();
/** 키 미등록·권한 없음·호출 한도 초과는 금방 안 풀리므로 30분 기억한다 */
const FAIL_TTL_AUTH = 30 * 60_000;
export const isAuthError = (msg: string) => /NOT[ _]REGISTERED|ACCESS[ _]DENIED|LIMITED[ _]NUMBER|EXCEEDS|API (401|403|429)\b|오류: (20|22|30|31) /.test(msg);

export class MarketError extends Error {
  constructor(public code: 'no_key' | 'upstream', message: string) {
    super(message);
  }
}

export const hasKey = () => Boolean(process.env.MOLIT_SERVICE_KEY?.trim());

function keyParam(): string {
  const key = process.env.MOLIT_SERVICE_KEY?.trim();
  if (!key) throw new MarketError('no_key', 'MOLIT_SERVICE_KEY가 없습니다.');
  // 인코딩 키(%가 들어 있음)는 그대로, 디코딩 키는 인코딩해서 보낸다
  return key.includes('%') ? key : encodeURIComponent(key);
}

/** ok: 마지막으로 성공한 값 (새로 받다 실패하면 이걸 대신 준다) */
const cache = new Map<string, { at: number; ttl: number; value: Promise<unknown[]>; ok?: unknown[]; okAt?: number }>();

/** 오래 안 쓴 달부터 버려 줄 수를 상한 안으로. 받는 중인 달은 줄 수를 아직 모르므로 받은 뒤 다시 부른다 */
function prune() {
  let rows = 0;
  for (const e of cache.values()) rows += e.ok?.length ?? 0;
  for (const [k, e] of cache) {
    if (rows <= MAX_CACHED_ROWS && cache.size <= 2000) return;
    if (!e.ok) continue;
    rows -= e.ok.length;
    cache.delete(k);
  }
}

/** API 호출 횟수 (배치 기록과 부하 확인용) */
export const apiCalls = { count: 0 };

/**
 * DB에서 읽은 달 자료를 잠깐 들고 있는다. 지도에서 같은 구 단지를 여럿 눌러 보면 카드마다 같은 달 24개를 읽고 파싱했다.
 * 메모리를 지키려고 개수로 자르고(가장 오래 안 쓴 것부터), 10분 지나면 다시 읽는다.
 * 같은 프로세스에서 저장하면 바로 지우지만, 새벽 배치는 따로 도는 CronJob이라 웹 파드에는 최대 10분 늦게 보인다.
 */
export const DB_MONTH_CACHE = { max: 48, ttlMs: 10 * 60_000 };
const dbMonths = new Map<string, { at: number; value: { rows: unknown[]; fetchedAt: number } }>();

type DbMonth = { rows: unknown[]; fetchedAt: number };
type Waiting = { args: [string, string, string]; done: Array<{ ok: (v: DbMonth | null) => void; fail: (e: unknown) => void }> };
/** 한 번에 읽는 달 수 (한 달이 수백 KB라 너무 크게 묶지 않는다) */
const DB_BATCH = 24;
let waiting = new Map<string, Waiting>();
/**
 * 같은 순간에 찾는 달들을 모아 쿼리 하나로 읽는다. 구 하나를 열면 24~48달이 필요해 달마다 따로 물으면
 * 몇 명만 겹쳐도 연결 4개의 대기열(50)이 넘쳐 화면이 비고 국토부까지 불렀다.
 */
function readMonthBatched(kind: string, lawd: string, ymd: string): Promise<DbMonth | null> {
  return new Promise((ok, fail) => {
    if (!waiting.size) setImmediate(flushMonths);
    const key = `${kind}:${lawd}:${ymd}`;
    const w = waiting.get(key) ?? { args: [kind, lawd, ymd], done: [] };
    w.done.push({ ok, fail });
    waiting.set(key, w);
  });
}
function flushMonths() {
  const all = [...waiting];
  waiting = new Map();
  for (let i = 0; i < all.length; i += DB_BATCH) {
    const part = new Map(all.slice(i, i + DB_BATCH));
    query<RowDataPacket>(
      `SELECT kind, lawd, ymd, rows_json, fetched_at FROM molit_months WHERE (kind, lawd, ymd) IN (${[...part].map(() => '(?, ?, ?)').join(', ')})`,
      [...part.values()].flatMap((w) => w.args),
    ).then(
      (rows) => {
        for (const r of rows) {
          const key = `${r.kind}:${r.lawd}:${r.ymd}`;
          const w = part.get(key);
          if (!w) continue;
          part.delete(key);
          try {
            const v = { rows: JSON.parse(r.rows_json as string) as unknown[], fetchedAt: new Date(r.fetched_at as Date).getTime() };
            for (const d of w.done) d.ok(v);
          } catch (e) {
            for (const d of w.done) d.fail(e);
          }
        }
        for (const w of part.values()) for (const d of w.done) d.ok(null);
      },
      (e: unknown) => {
        for (const w of part.values()) for (const d of w.done) d.fail(e);
      },
    );
  }
}

/** DB에 저장된 달 자료. 없으면 null */
export async function readMonthFromDb<K extends Kind>(kind: K, lawd: string, ymd: string): Promise<{ rows: Row<K>[]; fetchedAt: number } | null> {
  const key = `${kind}:${lawd}:${ymd}`;
  const hit = dbMonths.get(key);
  if (hit && Date.now() - hit.at < DB_MONTH_CACHE.ttlMs) {
    dbMonths.delete(key);
    dbMonths.set(key, hit); // 최근에 쓴 것으로
    return hit.value as { rows: Row<K>[]; fetchedAt: number };
  }
  const value = (await readMonthBatched(kind, lawd, ymd)) as { rows: Row<K>[]; fetchedAt: number } | null;
  if (!value) return null;
  dbMonths.delete(key);
  dbMonths.set(key, { at: Date.now(), value });
  while (dbMonths.size > DB_MONTH_CACHE.max) dbMonths.delete(dbMonths.keys().next().value!);
  return value;
}

export async function saveMonthToDb(kind: Kind, lawd: string, ymd: string, rows: unknown[]): Promise<void> {
  dbMonths.delete(`${kind}:${lawd}:${ymd}`);
  await exec(
    'INSERT INTO molit_months (kind, lawd, ymd, rows_json, row_count, fetched_at) VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE rows_json = VALUES(rows_json), row_count = VALUES(row_count), fetched_at = VALUES(fetched_at)',
    [kind, lawd, ymd, JSON.stringify(rows), rows.length],
  );
}

/** 사용자 요청이 부를 수 있는 국토부 호출 수 (시간당). 배치는 따로 센다 */
const USER_FETCH_PER_HOUR = Number(process.env.USER_FETCH_PER_HOUR) || 300;
const userFetches: number[] = [];
function takeUserFetch(now = Date.now()): boolean {
  while (userFetches.length && now - userFetches[0]! > 3600_000) userFetches.shift();
  if (userFetches.length >= USER_FETCH_PER_HOUR) return false;
  userFetches.push(now);
  return true;
}

/**
 * 사용자 요청이 쓰는 경로: DB가 있으면 DB에서 읽고, 없을 때만 국토부를 한 번 불러 저장한다.
 * 저장된 자료를 새로 받는 일은 새벽 배치만 한다 (사용자 요청은 오래된 자료라도 그대로 쓴다).
 */
async function loadMonth<K extends Kind>(kind: K, lawd: string, ymd: string): Promise<{ rows: Row<K>[]; fetchedAt: number }> {
  let dbDown = false;
  if (dbEnabled()) {
    try {
      const hit = await readMonthFromDb(kind, lawd, ymd);
      if (hit) return hit;
    } catch (e) {
      dbDown = true;
      console.warn('[market] DB 읽기 실패, 국토부에서 받음:', e instanceof Error ? e.message : e);
    }
  }
  let rows: Row<K>[];
  try {
    // 사용자 요청으로 국토부를 부르는 건 시간당 상한 안에서만 (배치가 아닌 경로의 폭주 방지)
    if (dbEnabled() && !takeUserFetch()) throw new MarketError('upstream', '요청이 많아 잠시 뒤에 다시 받아요 (시간당 호출 상한)');
    rows = await fetchMonthUncached(kind, lawd, ymd);
  } catch (e) {
    if (dbDown && e instanceof Error) dbDownErrors.add(e);
    throw e;
  }
  if (dbEnabled()) await saveMonthToDb(kind, lawd, ymd, rows).catch((e) => console.warn('[market] DB 저장 실패:', e instanceof Error ? e.message : e));
  return { rows, fetchedAt: Date.now() };
}

export async function fetchMonthUncached<K extends Kind>(kind: K, lawd: string, ymd: string): Promise<Row<K>[]> {
  const out: Row<K>[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = `${ENDPOINTS[kind]}?serviceKey=${keyParam()}&LAWD_CD=${lawd}&DEAL_YMD=${ymd}&numOfRows=${ROWS}&pageNo=${page}`;
    apiCalls.count++;
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new MarketError('upstream', `${kind} API ${res.status}`);
    const text = await res.text();
    const parsed = isTradeKind(kind) ? parseTradesXml(text) : parseRentsXml(text);
    if (!parsed.ok) throw new MarketError('upstream', `${kind} API 오류: ${parsed.error}`);
    out.push(...((isTradeKind(kind) ? (parsed as ReturnType<typeof parseTradesXml>).trades : (parsed as ReturnType<typeof parseRentsXml>).rents) as Row<K>[]));
    if (page * ROWS >= parsed.totalCount) break;
  }
  return out;
}

export function fetchMonth<K extends Kind>(kind: K, lawd: string, ymd: string, now = Date.now()): Promise<Row<K>[]> {
  const k = `${kind}:${lawd}:${ymd}`;
  const hit = cache.get(k);
  if (hit && now - hit.at < hit.ttl) {
    cache.delete(k); // 최근에 쓴 것을 뒤로
    cache.set(k, hit);
    return hit.value as Promise<Row<K>[]>;
  }
  const stale = hit?.ok;
  const staleAt = hit?.okAt;
  const current = ymd >= recentDealMonths(2)[0]!; // 이번 달·지난달은 신고가 계속 들어온다
  const entry: { at: number; ttl: number; value: Promise<unknown[]>; ok?: unknown[]; okAt?: number } = {
    at: now,
    ttl: dbEnabled() ? TTL_DB : current ? TTL_CURRENT : TTL_PAST,
    ok: stale,
    okAt: staleAt,
    value: Promise.resolve([]),
  };
  entry.value = loadMonth(kind, lawd, ymd).then(
    ({ rows, fetchedAt }) => {
      entry.ok = rows;
      entry.okAt = fetchedAt;
      if (dbEnabled()) prune();
      return rows;
    },
    (e: unknown) => {
      // 실패는 1분만 기억한다 (호출 한도 초과 때 계속 두드리지 않게). 예전 값이 있으면 그걸 준다
      entry.ttl = e instanceof Error && dbDownErrors.has(e) ? FAIL_TTL_DB : e instanceof Error && isAuthError(e.message) ? FAIL_TTL_AUTH : FAIL_TTL;
      if (stale) {
        console.warn(`[market] ${k} 새로 받기 실패, 예전 자료 사용:`, e instanceof Error ? e.message : e);
        return stale;
      }
      throw e;
    },
  );
  cache.delete(k); // 최근에 쓴 것을 뒤로 (오래된 것부터 지운다)
  cache.set(k, entry);
  if (cache.size > 2000) cache.delete(cache.keys().next().value!);
  return entry.value as Promise<Row<K>[]>;
}

/**
 * 자료를 받은 시각: 배치가 매일 새로 받는 최근 석 달 가운데 가장 오래전 것 (그 앞 달은 신고가 끝나 일부러 다시 받지 않는다).
 * 못 받은 달은 빼고, 받은 달이 없으면 null
 */
export function dataAsOf(kind: Kind, lawd: string, months: number): string | null {
  let min = Infinity;
  for (const ymd of recentDealMonths(Math.min(months, 3))) {
    const at = cache.get(`${kind}:${lawd}:${ymd}`)?.okAt;
    if (at === undefined) continue;
    min = Math.min(min, at);
  }
  return Number.isFinite(min) ? new Date(min).toISOString() : null;
}

/** 동시에 n개까지만 실행 */
export async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx]!);
      }
    }),
  );
  return out;
}

/** DB에서는 필요한 달을 한꺼번에(쿼리 하나로), DB가 없으면 국토부에 무리가 가지 않게 셋씩 */
const monthsAtOnce = () => (dbEnabled() ? 12 : 3);

/**
 * 이번 달 자료가 아직 DB에 없는데(매달 1일 새벽 배치 전) 국토부도 막혔으면 이번 달만 비운다.
 * 한 달 때문에 받아 둔 열한 달까지 못 보이면 안 된다
 */
const fetchMonthOrEmpty = async <K extends Kind>(kind: K, lawd: string, ymd: string): Promise<Row<K>[]> => {
  try {
    return await fetchMonth(kind, lawd, ymd);
  } catch (e) {
    if (!dbEnabled() || ymd !== recentDealMonths(1)[0]) throw e;
    return [];
  }
};

export async function fetchTrades(lawd: string, months: number, type: HouseType = 'apt'): Promise<Trade[]> {
  const list = await pool(recentDealMonths(months), monthsAtOnce(), (ymd) => fetchMonthOrEmpty(tradeKind(type), lawd, ymd));
  return type === 'villa' ? withLotInName(list.flat()) : list.flat();
}

let lastRentWarn = 0;
/** 전월세. 활용 신청을 따로 해야 하는 API라 실패하면 null (매매 시세는 그대로 보여 준다) */
export async function fetchRentsOrNull(lawd: string, months: number, type: HouseType = 'apt'): Promise<Rent[] | null> {
  try {
    const list = await pool(recentDealMonths(months), monthsAtOnce(), (ymd) => fetchMonthOrEmpty(rentKind(type), lawd, ymd));
    return type === 'villa' ? withLotInName(list.flat()) : list.flat();
  } catch (e) {
    // 전월세 API를 신청하지 않았으면 모든 구가 실패하므로 10분에 한 번만 남긴다
    if (Date.now() - lastRentWarn > 600_000) {
      lastRentWarn = Date.now();
      console.warn(`[market] ${type === 'villa' ? '빌라 ' : ''}전월세 조회 실패 (전세 정보 없이 보여 줌)`, e instanceof Error ? e.message : e);
    }
    return null;
  }
}

export const VALID_LAWD = /^\d{5}$/;
/** 1~12 정수만. 소수를 그대로 두면 값마다 계산과 캐시가 따로 생겨, 3.0001·3.0002…로 서버 메모리를 채울 수 있었다 */
export const clampMonths = (v: string | null, def: number) => Math.min(12, Math.max(1, Math.round(Number(v)) || def));

export function errorResponse(e: unknown) {
  if (e instanceof MarketError && e.code === 'no_key') return Response.json({ error: 'no_key' }, { status: 503 });
  console.error('[market]', e);
  return Response.json({ error: 'upstream' }, { status: 502 });
}

/** 지도 첫 화면(서울 25개 구와 경기 규제지역, 최근 3개월 매매·전월세)을 미리 받는다 */
export async function warmOverview() {
  const { SEOUL_DISTRICTS } = await import('./seoulMap');
  const { GYEONGGI_DISTRICTS } = await import('./capitalMap');
  const t0 = Date.now();
  const all = [...SEOUL_DISTRICTS, ...GYEONGGI_DISTRICTS];
  const results = await pool(all, 4, (d) =>
    Promise.all([fetchTrades(d.code, 3), fetchRentsOrNull(d.code, 3)]).then(() => true, () => false),
  );
  const failed = results.filter((ok) => !ok).length;
  if (failed) console.warn(`[market] 미리 받기 ${failed}곳 실패`);
  console.log(`[market] 실거래가 미리 받기 ${all.length}곳 ${((Date.now() - t0) / 1000).toFixed(1)}초`);
}

/** 배치가 새로 받은 달은 메모리 캐시에서 빼서 다음 요청이 DB의 새 자료를 읽게 한다 */
export function forgetMonth(kind: Kind, lawd: string, ymd: string) {
  cache.delete(`${kind}:${lawd}:${ymd}`);
}

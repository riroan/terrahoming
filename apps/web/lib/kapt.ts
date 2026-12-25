/**
 * 공동주택관리정보(K-apt): 단지 세대수·동수·복도 유형·난방·주차·지하철 거리 (국토부 공공데이터 API)
 * - 단지 목록(AptListService4)으로 시군구의 단지코드를 받고, 기본·상세 정보(AptBasisInfoServiceV6)를 단지마다 한 번 받아 kapt 표에 둔다.
 * - 실거래 단지(complexes)와는 시군구 + 동 + 지번으로 짝을 맞춰 complexes에 옮겨 적는다 (지도 필터·카드가 읽는다).
 * - 등록된 단지(주로 150세대 이상 의무관리 단지)만 있어 작은 단지는 대개 비어 있다.
 */
import type { RowDataPacket } from 'mysql2';
import { exec, query } from './db';

const LIST = 'https://apis.data.go.kr/1613000/AptListService4/getSigunguAptList4';
const INFO = 'https://apis.data.go.kr/1613000/AptBasisInfoServiceV6';
/** 한 번 받은 단지는 이만큼 지나야 다시 받는다 (세대수·주차는 거의 안 바뀐다) */
const REFRESH_DAYS = 180;
/** 오류가 나거나 정보가 빈 단지는 이만큼 지나 다시 받는다 (그 단지 하나 때문에 날마다 같은 자리에서 멈추지 않게) */
const RETRY_DAYS = 7;
/** 잇달아 이만큼 실패하면 서버가 막힌 것으로 보고 그 배치에서 멈춘다 */
const MAX_FAILS = 5;
/** 키 미등록·한도 초과·기한 만료 등: 더 불러도 소용없으니 바로 멈춘다 */
const STOP_CODES = ['20', '21', '22', '30', '31', '32', '33'];
class KaptStop extends Error {}

export interface KaptRow {
  code: string;
  lawd: string;
  dong: string | null;
  jibun: string | null;
  name: string;
  households: number | null;
  buildings: number | null;
  /** 계단식·복도식·혼합식·기타 */
  hall: string | null;
  /** 지역난방·개별난방·중앙난방 등 */
  heat: string | null;
  /** 지상 + 지하 주차 대수 */
  parking: number | null;
  /** '2호선, 4호선 사당역' */
  subway: string | null;
  /** 지하철역까지 걸어서 몇 분 이내 (구간의 끝: 5·10·15·20, 20분 넘으면 99) */
  subwayMin: number | null;
  builder: string | null;
}

const num = (v: unknown) => {
  const n = Number(typeof v === 'string' ? v.replace(/,/g, '') : v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
};
const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/** '서울특별시 강남구 역삼동 761-10 대림역삼아파트' → 동 '역삼동', 지번 '761-10' (지번 바로 앞 낱말이 동·리) */
export function parseKaptAddr(addr: string): { dong: string | null; jibun: string | null } {
  const t = addr.trim().split(/\s+/);
  const i = t.findIndex((w, k) => k >= 2 && /^산?\d+(-\d+)?$/.test(w));
  return i > 0 ? { dong: t[i - 1]!, jibun: t[i]!.replace(/^산/, '') } : { dong: null, jibun: null };
}

/** '5분이내' → 5, '5~10분이내' → 10, '20분초과' → 99, 빈칸 → null */
export function subwayMinutes(v: unknown): number | null {
  if (typeof v !== 'string' || !v.trim()) return null;
  if (/초과|이상/.test(v)) return 99;
  const m = v.match(/(\d+)\s*분/g);
  return m ? Number(m[m.length - 1]!.replace(/\D/g, '')) : null;
}

/** 기본·상세 정보 응답의 item 둘을 한 줄로 */
export function toKaptRow(code: string, lawd: string, b: Record<string, unknown>, d: Record<string, unknown>): KaptRow {
  const { dong, jibun } = parseKaptAddr(String(b.kaptAddr ?? ''));
  const ground = num(d.kaptdPcnt) ?? 0;
  const under = num(d.kaptdPcntu) ?? 0;
  const line = text(d.subwayLine, 40);
  const station = text(d.subwayStation, 30);
  return {
    code,
    lawd,
    dong,
    jibun,
    name: text(b.kaptName, 100) ?? code,
    households: num(b.kaptdaCnt),
    buildings: num(b.kaptDongCnt),
    hall: text(b.codeHallNm, 10),
    heat: text(b.codeHeatNm, 10),
    parking: ground + under > 0 ? ground + under : null,
    subway: [line, station && (station.endsWith('역') ? station : `${station}역`)].filter(Boolean).join(' ') || null,
    subwayMin: subwayMinutes(d.kaptdWtimesub),
    builder: text(b.kaptBcompany, 60),
  };
}

/**
 * 응답 본문. 게이트웨이 오류(OpenAPI_ServiceResponse: 키 미등록·한도 초과·HTTP_ERROR 등, HTTP 200으로 온다)나
 * 실패 결과 코드면 'K-apt 거절'로 throw (그 배치에서 K-apt를 멈추고 다음 날 이어 받는다. 빈 단지를 저장하지 않게)
 */
export function kaptBody(j: unknown): Record<string, unknown> {
  const o = (j ?? {}) as Record<string, any>;
  const err = o.OpenAPI_ServiceResponse?.cmmMsgHeader;
  if (err) throw new (STOP_CODES.includes(String(err.returnReasonCode)) ? KaptStop : Error)(`K-apt 거절: ${err.errMsg ?? '오류'}(${err.returnReasonCode ?? ''})`);
  const code = o.response?.header?.resultCode;
  if (!o.response?.body || (code != null && !/^0+$/.test(String(code)))) throw new Error(`K-apt 거절: ${o.response?.header?.resultMsg ?? '응답 형식'}`);
  return o.response.body as Record<string, unknown>;
}
async function getBody(url: string): Promise<Record<string, unknown>> {
  const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  const t = await r.text();
  let j: unknown;
  try {
    j = JSON.parse(t);
  } catch {
    const code = t.match(/<returnReasonCode>(\d+)/)?.[1];
    throw new (r.status === 401 || r.status === 403 || STOP_CODES.includes(code ?? '') ? KaptStop : Error)(`K-apt 거절: ${t.match(/<errMsg>([^<]+)/)?.[1] ?? `HTTP ${r.status}`}`);
  }
  return kaptBody(j);
}

/** complexes 줄에서 화면에 줄 단지 정보 (K-apt에 없는 작은 단지면 빈 것) */
export const kaptOf = (r: Record<string, unknown>) =>
  r.households ? { kapt: { households: r.households, buildings: r.buildings, hall: r.hall, heat: r.heat, parking: r.parking, subway: r.subway, subwayMin: r.subway_min, builder: r.builder } } : {};

export interface KaptIngestResult { calls: number; fetched: number; matched: number; refused?: string }

/** 인코딩 키(%가 들어 있음)를 넣었으면 풀어 둔다 (URLSearchParams가 다시 인코딩한다) */
const plainKey = (k: string | undefined) => (k?.includes('%') ? decodeURIComponent(k) : k);

/** 지도 지역(시군구 코드들)의 K-apt 단지를 최대 max곳 새로 받고, 실거래 단지에 옮겨 적는다 */
export async function ingestKapt(lawds: string[], max: number, key = plainKey(process.env.MOLIT_SERVICE_KEY?.trim())): Promise<KaptIngestResult> {
  const res: KaptIngestResult = { calls: 0, fetched: 0, matched: 0 };
  if (!key || max <= 0) return res;
  const fresh = new Set(
    (await query<RowDataPacket>('SELECT kapt_code FROM kapt WHERE fetched_at > UTC_TIMESTAMP() - INTERVAL ? DAY AND (name <> kapt_code OR fetched_at < UTC_TIMESTAMP() - INTERVAL ? DAY)', [REFRESH_DAYS, REFRESH_DAYS - RETRY_DAYS - 1])).map((r) => r.kapt_code as string),
  );
  let fails = 0;
  /** 한 번 부르고, 실패하면 null. 바로 멈춰야 할 오류거나 잇달아 실패하면 throw */
  const attempt = async <T,>(f: () => Promise<T>): Promise<T | null> => {
    try {
      const v = await f();
      fails = 0;
      return v;
    } catch (e) {
      if (e instanceof KaptStop || ++fails >= MAX_FAILS) throw new KaptStop(e instanceof Error ? e.message : String(e));
      return null;
    }
  };
  try {
    const todo: Array<[string, string]> = [];
    for (const lawd of lawds) {
      if (todo.length >= max) break;
      for (let page = 1; page <= 5; page++) {
        res.calls++;
        const b = await attempt(() => getBody(`${LIST}?${new URLSearchParams({ serviceKey: key, sigunguCode: lawd, numOfRows: '1000', pageNo: String(page) })}`));
        if (!b) break; // 이 시군구는 다음 배치에
        for (const it of (b.items || []) as Array<{ kaptCode?: string }>) if (it.kaptCode && !fresh.has(it.kaptCode)) todo.push([it.kaptCode, lawd]);
        if (page * 1000 >= Number(b.totalCount ?? 0)) break;
      }
    }
    for (const [code, lawd] of todo.slice(0, max)) {
      const q = new URLSearchParams({ serviceKey: key, kaptCode: code });
      res.calls += 2;
      const got = await attempt(async () => [(await getBody(`${INFO}/getAphusBassInfoV6?${q}`)).item, (await getBody(`${INFO}/getAphusDtlInfoV6?${q}`)).item] as Array<Record<string, unknown> | undefined>);
      const [b, d] = got ?? [];
      if (!b?.kaptName || !d) {
        // 오류거나 정보가 빈 단지: 이름 자리에 코드만 적어 두고 RETRY_DAYS 뒤에 다시 받는다 (전에 받은 정보가 있으면 그대로 두고 시각만 바꾼다)
        await exec(
          `INSERT INTO kapt (kapt_code, lawd, name, fetched_at) VALUES (?, ?, ?, UTC_TIMESTAMP() - INTERVAL ? DAY) ON DUPLICATE KEY UPDATE fetched_at = VALUES(fetched_at)`,
          [code, lawd, code, REFRESH_DAYS - RETRY_DAYS],
        );
        continue;
      }
      const r = toKaptRow(code, lawd, b, d);
      await exec(
        `INSERT INTO kapt (kapt_code, lawd, dong, jibun, name, households, buildings, hall, heat, parking, subway, subway_min, builder, fetched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
         ON DUPLICATE KEY UPDATE lawd = VALUES(lawd), dong = VALUES(dong), jibun = VALUES(jibun), name = VALUES(name), households = VALUES(households), buildings = VALUES(buildings), hall = VALUES(hall), heat = VALUES(heat), parking = VALUES(parking), subway = VALUES(subway), subway_min = VALUES(subway_min), builder = VALUES(builder), fetched_at = VALUES(fetched_at)`,
        [r.code, r.lawd, r.dong, r.jibun, r.name, r.households, r.buildings, r.hall, r.heat, r.parking, r.subway, r.subwayMin, r.builder],
      );
      res.fetched++;
      await new Promise((ok) => setTimeout(ok, 300));
    }
  } catch (e) {
    // 멈춰도 아래에서 이미 받은 정보는 지도에 옮긴다. DB 오류 같은 건 그대로 올린다
    if (!(e instanceof KaptStop)) throw e;
    res.refused = e.message.startsWith('K-apt 거절') ? e.message : `K-apt 거절: ${e.message}`;
  }
  // 한 지번에 K-apt 단지가 여럿이면(분양동과 임대동, 재건축 전후) 이름이 같은 것, 없으면 세대수가 가장 많은 것 하나만
  // 실거래 단지에 옮겨 적기: 같은 시군구·지번이고 동이 같거나 ('봉담읍 동화리'처럼) 그 동으로 끝나면 같은 단지로 본다
  await exec(
    `UPDATE complexes c JOIN (
       SELECT x.lawd AS c_lawd, x.dong AS c_dong, x.jibun AS c_jibun, x.name AS c_name, k.*,
         ROW_NUMBER() OVER (PARTITION BY x.lawd, x.dong, x.jibun, x.name
           ORDER BY REPLACE(k.name, ' ', '') = REPLACE(x.name, ' ', '') DESC, COALESCE(k.households, 0) DESC, k.kapt_code) AS nth
       FROM complexes x JOIN kapt k ON k.lawd = x.lawd AND k.jibun = x.jibun AND (x.dong = k.dong OR x.dong LIKE CONCAT('% ', k.dong))
     ) k ON k.nth = 1 AND k.c_lawd = c.lawd AND k.c_dong = c.dong AND k.c_jibun = c.jibun AND k.c_name = c.name
     SET c.kapt_code = k.kapt_code, c.households = k.households, c.buildings = k.buildings, c.hall = k.hall, c.heat = k.heat, c.parking = k.parking, c.subway = k.subway, c.subway_min = k.subway_min, c.builder = k.builder`,
  );
  const [m] = await query<RowDataPacket>('SELECT COUNT(*) AS n FROM complexes WHERE kapt_code IS NOT NULL');
  res.matched = Number(m?.n ?? 0);
  return res;
}

import type { RowDataPacket } from 'mysql2';
import { dbEnabled, query } from '@/lib/db';
import { GU_CENTERS } from '@/lib/guCenters';
import { MAP_AREAS } from '@/lib/ingest';
import { json } from '@/lib/json';

export const dynamic = 'force-dynamic';

/**
 * 카카오 지도용 가격 (DB에서만 읽는다. 국토부·카카오 API는 부르지 않는다).
 * level=gu: 구별 중위 평당가, level=dong: 동별(위치는 그 동 단지 좌표의 평균), level=complex: 화면 안 단지.
 * bbox=swLat,swLng,neLat,neLng (dong·complex에서 필수)
 */
const MAX_COMPLEXES = 400;
/** 단지 단계 필터: 평형 구간(엔진 AREA_BANDS와 같은 이름), 최근 거래가 구간 (만원, 분양 지도 분양가 필터와 같은 구간) */
const BANDS = ['small', 'mid', 'large'] as const;
const HEATS: Record<string, string> = { district: '지역난방', individual: '개별난방', central: '중앙난방' };
const PRICE_RANGES: Record<string, [number, number]> ={ u3: [0, 30000], '3to6': [30000, 60000], '6to9': [60000, 90000], o9: [90000, 100_000_000] };

/** 적어 둔 이름만 (constructor·__proto__ 같은 이름으로 물려받은 값이 나오지 않게) */
const own = <T,>(o: Record<string, T>, k: string | null): T | undefined => (k !== null && Object.hasOwn(o, k) ? o[k] : undefined);

type DongItem = { id: string; name: string; lat: number; lng: number; deals: number; medianPrice: number | null; perPyeong: number | null };
const dongCache = new Map<string, { at: number; value: Promise<DongItem[]> }>();
function dongItems(type: string): Promise<DongItem[]> {
  const hit = dongCache.get(type);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.value;
  const value = query<RowDataPacket>(
    `SELECT s.lawd, s.dong, s.deals, s.median_price, s.median_per_pyeong, AVG(c.lat) AS lat, AVG(c.lng) AS lng
     FROM area_stats s JOIN complexes c ON c.lawd = s.lawd AND c.dong = s.dong AND c.lat IS NOT NULL
     WHERE s.kind = ? AND s.dong <> '' AND s.months = 3 AND s.deals > 0
     GROUP BY s.lawd, s.dong, s.deals, s.median_price, s.median_per_pyeong`,
    [type],
  ).then((rows) => rows.map((r) => ({ id: `${r.lawd}-${r.dong}`, name: r.dong as string, lat: Number(r.lat), lng: Number(r.lng), deals: r.deals as number, medianPrice: r.median_price as number | null, perPyeong: r.median_per_pyeong as number | null })));
  value.catch(() => dongCache.delete(type));
  dongCache.set(type, { at: Date.now(), value });
  return value;
}

export async function GET(req: Request) {
  if (!dbEnabled()) return Response.json({ error: 'no_db' }, { status: 503 });
  const p = new URL(req.url).searchParams;
  const level = p.get('level');
  const type = p.get('type') === 'villa' ? 'villa' : 'apt';
  const bbox = (p.get('bbox') ?? '').split(',').map(Number);
  const hasBox = bbox.length === 4 && bbox.every((x) => Math.abs(x) <= 180);
  // 같은 화면을 여러 사람이 봐도 캐시로 받게 좌표를 0.01도(약 1km)로 맞춘다
  const [s, w, n, e] = hasBox ? [Math.floor(bbox[0]! * 100) / 100, Math.floor(bbox[1]! * 100) / 100, Math.ceil(bbox[2]! * 100) / 100, Math.ceil(bbox[3]! * 100) / 100] : [0, 0, 0, 0];
  try {
    if (level === 'gu') {
      const rows = await query<RowDataPacket>(
        `SELECT s.lawd, s.deals, s.median_price, s.median_per_pyeong, AVG(c.lat) AS lat, AVG(c.lng) AS lng
         FROM area_stats s LEFT JOIN complexes c ON c.lawd = s.lawd AND c.lat IS NOT NULL
         WHERE s.kind = ? AND s.dong = '' AND s.months = 3 GROUP BY s.lawd, s.deals, s.median_price, s.median_per_pyeong`,
        [type],
      );
      const names = new Map(MAP_AREAS.map((a) => [a.code, a.name.replace(/^(서울특별시|경기도) /, '')]));
      // 언제 모은 자료인지 (배치가 통계를 다시 만든 시각)
      const [at] = await query<RowDataPacket>('SELECT MAX(updated_at) AS at FROM area_stats WHERE kind = ?', [type]);
      return ok(req, { level, updatedAt: at?.at ? new Date(at.at as Date).toISOString() : null, items: rows.filter((r) => r.lat !== null || GU_CENTERS[r.lawd as string]).map((r) => ({ id: r.lawd, name: names.get(r.lawd) ?? r.lawd, lat: Number(r.lat ?? GU_CENTERS[r.lawd as string]![0]), lng: Number(r.lng ?? GU_CENTERS[r.lawd as string]![1]), deals: r.deals, medianPrice: r.median_price, perPyeong: r.median_per_pyeong })) });
    }
    if (!hasBox) return Response.json({ error: 'bbox' }, { status: 400 });
    if (level === 'dong') {
      // 동 위치는 그 동 단지 좌표의 평균이라 표 전체를 묶어야 한다. 자료는 하루 한 번 바뀌니 묶은 결과를 10분 들고 화면 범위는 메모리에서 거른다
      const all = await dongItems(type);
      return ok(req, { level, items: all.filter((r) => r.lat >= s && r.lat <= n && r.lng >= w && r.lng <= e) });
    }
    if (level === 'complex') {
      if (type === 'villa') return ok(req, { level, items: [] }); // 빌라는 단지 좌표를 만들지 않는다
      // 건축연도: built=5|10|20 (그 햇수 안에 지음), old (20년 넘음)
      const built = p.get('built') ?? '';
      const year = new Date(Date.now() + 9 * 3600_000).getUTCFullYear();
      const where: string[] = [];
      const args: unknown[] = [];
      if (built === 'old') where.push('AND build_year < ?'), args.push(year - 20);
      else if (['5', '10', '20'].includes(built)) where.push('AND build_year >= ?'), args.push(year - Number(built));
      // 평형: 그 구간 거래가 있는 단지만, 가격·면적·날짜도 그 구간의 마지막 거래로 (구간 이름은 아래 목록에서만 골라 SQL에 넣는다)
      const band = BANDS.find((b) => b === p.get('band')) ?? null;
      const priceCol = band ? `CAST(JSON_EXTRACT(bands, '$.${band}.p') AS SIGNED)` : 'last_price';
      if (band) where.push(`AND JSON_EXTRACT(bands, '$.${band}') IS NOT NULL`);
      const range = own(PRICE_RANGES, p.get('price'));
      if (range) where.push(`AND ${priceCol} > ? AND ${priceCol} <= ?`), args.push(...range);
      // 거래가 드문 단지(나홀로 등)를 빼는 최소 거래 수 (단지 전체 12개월)
      const minDeals = Number(p.get('deals'));
      if ([5, 10, 30].includes(minDeals)) where.push('AND deals_12m >= ?'), args.push(minDeals);
      // K-apt 단지 정보 (의무관리 단지만 있어, 걸면 정보 없는 작은 단지는 빠진다)
      const hh = Number(p.get('hh'));
      if ([300, 500, 1000].includes(hh)) where.push('AND households >= ?'), args.push(hh);
      const sub = Number(p.get('sub'));
      if ([5, 10].includes(sub)) where.push('AND subway_min <= ?'), args.push(sub);
      const park = Number(p.get('park'));
      if ([1, 1.2].includes(park)) where.push('AND households > 0 AND parking >= households * ?'), args.push(park);
      if (p.get('hall') === 'stair') where.push("AND hall = '계단식'");
      const heat = own(HEATS, p.get('heat'));
      if (heat) where.push('AND heat = ?'), args.push(heat);
      const rows = await query<RowDataPacket>(
        `SELECT lawd, dong, jibun, name, lat, lng, last_price, last_area, last_date, deals_12m, median_per_pyeong, build_year, bands,
                households, buildings, hall, heat, parking, subway, subway_min, builder
         FROM complexes WHERE lat BETWEEN ? AND ? AND lng BETWEEN ? AND ? AND deals_12m > 0 ${where.join(' ')}
         ORDER BY deals_12m DESC LIMIT ${MAX_COMPLEXES}`,
        [s, n, w, e, ...args],
      );
      // 계산기로 넘길 때 지역 규제를 맞추게 시군구 전체 이름 ('경기도 성남시 분당구')
      const places = new Map(MAP_AREAS.map((a) => [a.code, a.name]));
      return ok(req, {
        level,
        truncated: rows.length >= MAX_COMPLEXES,
        items: rows.map((r) => {
          const b = band ? (r.bands as Record<string, { p: number; a: number; d: string }> | null)?.[band] : undefined;
          return { id: `${r.lawd}-${r.dong}-${r.jibun}-${r.name}`, lawd: r.lawd, jibun: r.jibun, name: r.name, dong: r.dong, lat: r.lat, lng: r.lng, lastPrice: b?.p ?? r.last_price, lastArea: b?.a ?? r.last_area, lastDate: b?.d ?? r.last_date, deals: r.deals_12m, perPyeong: r.median_per_pyeong, buildYear: r.build_year, place: places.get(r.lawd), ...(r.households ? { kapt: { households: r.households, buildings: r.buildings, hall: r.hall, heat: r.heat, parking: r.parking, subway: r.subway, subwayMin: r.subway_min, builder: r.builder } } : {}) };
        }),
      });
    }
    return Response.json({ error: 'level' }, { status: 400 });
  } catch (err) {
    console.warn('[market] 지도 조회 실패', err instanceof Error ? err.message : err);
    return Response.json({ error: 'db' }, { status: 503, headers: { 'cache-control': 'no-store' } });
  }
}

// 자료는 하루 한 번 바뀌므로 10분 캐시 (브라우저·프록시)
const ok = (req: Request, body: object) => json(req, body, { headers: { 'cache-control': 'public, max-age=600' } });

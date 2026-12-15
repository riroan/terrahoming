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
  const hasBox = bbox.length === 4 && bbox.every(Number.isFinite);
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
      const byYear = built === 'old' ? ['AND build_year < ?', year - 20] : ['5', '10', '20'].includes(built) ? ['AND build_year >= ?', year - Number(built)] : null;
      const rows = await query<RowDataPacket>(
        `SELECT lawd, dong, jibun, name, lat, lng, last_price, last_area, last_date, deals_12m, median_per_pyeong, build_year
         FROM complexes WHERE lat BETWEEN ? AND ? AND lng BETWEEN ? AND ? AND deals_12m > 0 ${byYear?.[0] ?? ''}
         ORDER BY deals_12m DESC LIMIT ${MAX_COMPLEXES}`,
        [s, n, w, e, ...(byYear ? [byYear[1]] : [])],
      );
      // 계산기로 넘길 때 지역 규제를 맞추게 시군구 전체 이름 ('경기도 성남시 분당구')
      const places = new Map(MAP_AREAS.map((a) => [a.code, a.name]));
      return ok(req, {
        level,
        truncated: rows.length >= MAX_COMPLEXES,
        items: rows.map((r) => ({ id: `${r.lawd}-${r.dong}-${r.jibun}-${r.name}`, lawd: r.lawd, jibun: r.jibun, name: r.name, dong: r.dong, lat: r.lat, lng: r.lng, lastPrice: r.last_price, lastArea: r.last_area, lastDate: r.last_date, deals: r.deals_12m, perPyeong: r.median_per_pyeong, buildYear: r.build_year, place: places.get(r.lawd) })),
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

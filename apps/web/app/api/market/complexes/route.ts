import type { RowDataPacket } from 'mysql2';
import { dbEnabled, query } from '@/lib/db';
import { MAP_AREAS } from '@/lib/ingest';
import { json } from '@/lib/json';

export const dynamic = 'force-dynamic';

/**
 * 시세 지도의 단지 이름 검색 (DB에서만 읽는다. 국토부를 부르는 /api/market/search 와 달리 좌표가 있는 단지만). 좌표가 있는 단지 중 거래가 많은 순으로 10개.
 * q: 2~30자. 단지 이름이나 동 이름. LIKE 와일드카드(%, _)는 글자 그대로 찾는다.
 */
export async function GET(req: Request) {
  if (!dbEnabled()) return Response.json({ error: 'no_db' }, { status: 503 });
  const q = (new URL(req.url).searchParams.get('q') ?? '').trim().replace(/\s+/g, ' ');
  if (q.length < 2 || q.length > 30) return Response.json({ items: [] });
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  try {
    const rows = await query<RowDataPacket>(
      `SELECT lawd, dong, jibun, name, lat, lng, last_price, last_area, last_date, deals_12m, median_per_pyeong
       FROM complexes WHERE (name LIKE ? OR dong LIKE ?) AND lat IS NOT NULL AND deals_12m > 0
       ORDER BY deals_12m DESC LIMIT 10`,
      [like, like],
    );
    const gu = new Map(MAP_AREAS.map((a) => [a.code, a.name.replace(/^(서울특별시|경기도) /, '')]));
    // 계산기로 넘길 때 지역 규제를 맞추게 시군구 전체 이름
    const places = new Map(MAP_AREAS.map((a) => [a.code, a.name]));
    return json(
      req,
      {
        items: rows.map((r) => ({ id: `${r.lawd}-${r.dong}-${r.jibun}-${r.name}`, lawd: r.lawd, jibun: r.jibun, name: r.name, gu: gu.get(r.lawd) ?? '', place: places.get(r.lawd), dong: r.dong, lat: r.lat, lng: r.lng, lastPrice: r.last_price, lastArea: r.last_area, lastDate: r.last_date, deals: r.deals_12m, perPyeong: r.median_per_pyeong })),
      },
      { headers: { 'cache-control': 'public, max-age=600' } },
    );
  } catch (err) {
    console.warn('[market] 단지 검색 실패', err instanceof Error ? err.message : err);
    return Response.json({ error: 'db' }, { status: 503, headers: { 'cache-control': 'no-store' } });
  }
}

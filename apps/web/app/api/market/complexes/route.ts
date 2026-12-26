import { searchWords } from '@terrahoming/engine';
import type { RowDataPacket } from 'mysql2';
import { dbEnabled, query } from '@/lib/db';
import { MAP_AREAS } from '@/lib/ingest';
import { json } from '@/lib/json';
import { kaptOf } from '@/lib/kapt';

export const dynamic = 'force-dynamic';

/**
 * 시세 지도의 단지 이름 검색 (DB에서만 읽는다. 국토부를 부르는 /api/market/search 와 달리 좌표가 있는 단지만). 좌표가 있는 단지 중 이름이 꼭 맞는 곳, 거래가 많은 순으로 10개.
 * q: 2~30자. 단지 이름이나 동 이름, 띄어 쓰면 구 이름과도 섞어서 ('대치 은마', '강남 래미안'). LIKE 와일드카드(%, _)는 글자 그대로 찾는다.
 */
export async function GET(req: Request) {
  if (!dbEnabled()) return Response.json({ error: 'no_db' }, { status: 503 });
  const q = (new URL(req.url).searchParams.get('q') ?? '').trim().replace(/\s+/g, ' ');
  if (q.length < 2 || q.length > 30) return Response.json({ items: [] });
  const { all, words } = searchWords(q);
  const like = (w: string) => `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  // 낱말마다: 단지명·동에 있거나, 구 이름에 있다. 엔진의 matchComplex와 같은 규칙
  const word = words.map((w) => {
    const codes = MAP_AREAS.filter((a) => a.name.replace(/\s/g, '').includes(w)).map((a) => a.code);
    return { sql: `(REPLACE(name, ' ', '') LIKE ? OR dong LIKE ?${codes.length ? ' OR lawd IN (?)' : ''})`, args: [like(w), like(w), ...(codes.length ? [codes] : [])] };
  });
  const many = words.length > 1;
  try {
    const rows = await query<RowDataPacket>(
      `SELECT lawd, dong, jibun, name, lat, lng, last_price, last_area, last_date, deals_12m, median_per_pyeong, build_year,
              households, buildings, hall, heat, parking, subway, subway_min, builder
       FROM complexes WHERE (REPLACE(name, ' ', '') LIKE ? OR dong LIKE ?${many ? ` OR (${word.map((x) => x.sql).join(' AND ')})` : ''}) AND lat IS NOT NULL AND deals_12m > 0
       ORDER BY REPLACE(name, ' ', '') = ? DESC, deals_12m DESC LIMIT 10`,
      [like(all), like(all), ...(many ? word.flatMap((x) => x.args) : []), all],
    );
    const gu = new Map(MAP_AREAS.map((a) => [a.code, a.name.replace(/^(서울특별시|경기도) /, '')]));
    // 계산기로 넘길 때 지역 규제를 맞추게 시군구 전체 이름
    const places = new Map(MAP_AREAS.map((a) => [a.code, a.name]));
    return json(
      req,
      {
        items: rows.map((r) => ({ id: `${r.lawd}-${r.dong}-${r.jibun}-${r.name}`, lawd: r.lawd, jibun: r.jibun, name: r.name, gu: gu.get(r.lawd) ?? '', place: places.get(r.lawd), dong: r.dong, lat: r.lat, lng: r.lng, lastPrice: r.last_price, lastArea: r.last_area, lastDate: r.last_date, deals: r.deals_12m, perPyeong: r.median_per_pyeong, buildYear: r.build_year, ...kaptOf(r) })),
      },
      { headers: { 'cache-control': 'public, max-age=600' } },
    );
  } catch (err) {
    console.warn('[market] 단지 검색 실패', err instanceof Error ? err.message : err);
    return Response.json({ error: 'db' }, { status: 503, headers: { 'cache-control': 'no-store' } });
  }
}

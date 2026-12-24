import { searchComplexes, type Trade } from '@terrahoming/engine';
import { SEOUL_DISTRICTS } from '@/lib/seoulMap';
import { GYEONGGI_DISTRICTS } from '@/lib/capitalMap';
import { errorResponse, fetchTrades, hasKey, parseHouseType, pool } from '@/lib/molit';
import { json } from '@/lib/json';

export const dynamic = 'force-dynamic';

/** 서울·경기 규제지역 전체에서 단지 이름으로 찾기 (최근 3개월 거래, 지도용으로 미리 받아 둔 자료) */
export async function GET(req: Request) {
  if (!hasKey()) return Response.json({ error: 'no_key' }, { status: 503 });
  const params = new URL(req.url).searchParams;
  const q = (params.get('q') ?? '').trim().slice(0, 30);
  const type = parseHouseType(params.get('type'));
  if (q.replace(/\s+/g, '').length < 2) return Response.json({ q, hits: [], partial: false });
  try {
    let failed = 0;
    const places = [...SEOUL_DISTRICTS, ...GYEONGGI_DISTRICTS];
    const groups = await pool(places, 4, async (d) => {
      try {
        return { code: d.code, place: d.name, trades: await fetchTrades(d.code, 3, type) };
      } catch {
        failed++;
        return { code: d.code, place: d.name, trades: [] as Trade[] };
      }
    });
    if (failed === places.length) throw new Error('모든 지역 조회 실패');
    return json(
      req,
      { q, hits: searchComplexes(groups, q, 20), partial: failed > 0 },
      { headers: { 'cache-control': failed ? 'no-store' : 'public, max-age=600' } },
    );
  } catch (e) {
    return errorResponse(e);
  }
}

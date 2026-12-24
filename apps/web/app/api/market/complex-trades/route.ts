import type { Trade } from '@terrahoming/engine';
import { dbEnabled } from '@/lib/db';
import { complexInfo, complexLatest, complexTrades, validComplexKey } from '@/lib/complex';
import { json } from '@/lib/json';

export const dynamic = 'force-dynamic';

const brief = (t: Trade) => ({ date: t.date, price: t.price, areaM2: t.areaM2, floor: t.floor });

/** 시세 지도 단지 카드용: 그 단지의 최근 12개월 매매 최근 순 8건과 면적별 매매·전세 중앙값 (DB에 쌓인 자료만 읽는다) */
export async function GET(req: Request) {
  if (!dbEnabled()) return Response.json({ error: 'no_db' }, { status: 503 });
  const p = new URL(req.url).searchParams;
  const key = { lawd: p.get('lawd') ?? '', dong: p.get('dong') ?? '', jibun: p.get('jibun') ?? '', name: (p.get('name') ?? '').slice(0, 100) };
  if (!validComplexKey(key)) return Response.json({ error: 'bad_request' }, { status: 400 });
  try {
    if (!(await complexInfo(key))) return Response.json({ error: 'not_found' }, { status: 404, headers: { 'cache-control': 'public, max-age=600' } });
    // 관심 단지 목록: 마지막 거래 하나만
    if (p.get('latest') === '1') {
      const hit = await complexLatest(key);
      return json(req, { trades: hit ? [brief(hit)] : [] }, { headers: { 'cache-control': 'public, max-age=600' } });
    }
    const { trades, areas } = await complexTrades(key);
    return json(req, { trades: trades.slice(0, 8).map(brief), areas, count: trades.length }, { headers: { 'cache-control': 'public, max-age=600' } });
  } catch (err) {
    console.warn('[market] 단지 거래 조회 실패', err instanceof Error ? err.message : err);
    return Response.json({ error: 'db' }, { status: 503, headers: { 'cache-control': 'no-store' } });
  }
}

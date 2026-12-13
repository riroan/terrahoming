import { complexAreaStats, recentDealMonths, type Rent, type Trade } from '@terrahoming/engine';
import { dbEnabled } from '@/lib/db';
import { MAP_AREAS } from '@/lib/ingest';
import { readMonthFromDb } from '@/lib/molit';
import { json } from '@/lib/json';

export const dynamic = 'force-dynamic';

/** 시세 지도 단지 카드용: 그 단지의 최근 12개월 매매 최근 순 8건과 면적별 매매·전세 중앙값 (DB에 쌓인 자료만 읽는다) */
export async function GET(req: Request) {
  if (!dbEnabled()) return Response.json({ error: 'no_db' }, { status: 503 });
  const p = new URL(req.url).searchParams;
  const [lawd, dong, jibun, name] = ['lawd', 'dong', 'jibun', 'name'].map((k) => p.get(k) ?? '');
  if (!MAP_AREAS.some((a) => a.code === lawd) || !dong || !jibun || !name) return Response.json({ error: 'bad_request' }, { status: 400 });
  try {
    const ymds = recentDealMonths(12);
    const [months, rentMonths] = await Promise.all([
      Promise.all(ymds.map((ymd) => readMonthFromDb('trade', lawd!, ymd))),
      Promise.all(ymds.map((ymd) => readMonthFromDb('rent', lawd!, ymd))),
    ]);
    const all = months
      .flatMap((m) => (m?.rows ?? []) as Trade[])
      .filter((t) => t.dong === dong && t.jibun === jibun && t.aptName.slice(0, 100) === name)
      .sort((a, b) => b.date.localeCompare(a.date));
    // 전월세는 지번이 빠진 행도 있어 지번이 있을 때만 맞춰 본다
    const rents = rentMonths
      .flatMap((m) => (m?.rows ?? []) as Rent[])
      .filter((r) => r.dong === dong && r.aptName.slice(0, 100) === name && (!r.jibun || r.jibun === jibun));
    const trades = all.slice(0, 8).map((t) => ({ date: t.date, price: t.price, areaM2: t.areaM2, floor: t.floor }));
    return json(req, { trades, areas: complexAreaStats(all, rents) }, { headers: { 'cache-control': 'public, max-age=600' } });
  } catch (err) {
    console.warn('[market] 단지 거래 조회 실패', err instanceof Error ? err.message : err);
    return Response.json({ error: 'db' }, { status: 503, headers: { 'cache-control': 'no-store' } });
  }
}

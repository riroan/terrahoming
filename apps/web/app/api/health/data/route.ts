import type { RowDataPacket } from 'mysql2/promise';
import { dbEnabled, query } from '@/lib/db';

export const dynamic = 'force-dynamic';

/** 이보다 오래되면 새벽 배치가 늦어진 것 (매일 04:10에 돈다) */
const STALE_HOURS = 36;

/**
 * 자료 신선도 (바깥 감시용): 마지막으로 끝난 배치와 아파트 매매 자료를 받은 시각 (배치가 돌아도 국토부에서 못 받으면 오래된 것).
 * 늦어졌으면 503이라 감시 도구가 상태 코드만 봐도 알 수 있다. DB가 없으면 404.
 * 쿠버네티스 살아 있음 확인(/healthz)과는 따로 둔다 (DB가 느려도 파드를 다시 띄우지 않게)
 */
export async function GET() {
  if (!dbEnabled()) return new Response('Not Found', { status: 404 });
  try {
    const [run] = await query<RowDataPacket>('SELECT MAX(finished_at) AS at FROM ingest_runs');
    const [stats] = await query<RowDataPacket>("SELECT MAX(updated_at) AS at FROM area_stats WHERE kind = 'apt'");
    const iso = (v: unknown) => (v ? new Date(v as Date).toISOString() : null);
    const statsAt = iso(stats?.at);
    const stale = !statsAt || Date.now() - Date.parse(statsAt) > STALE_HOURS * 3_600_000;
    return Response.json({ ingestFinishedAt: iso(run?.at), statsUpdatedAt: statsAt, stale }, { status: stale ? 503 : 200, headers: { 'cache-control': 'no-store' } });
  } catch {
    return Response.json({ error: 'db' }, { status: 503, headers: { 'cache-control': 'no-store' } });
  }
}

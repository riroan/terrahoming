import type { RowDataPacket } from 'mysql2';
import { dbEnabled, query } from '@/lib/db';
import { json } from '@/lib/json';

export const dynamic = 'force-dynamic';

/**
 * 분양 지도용 공고 (DB에서만 읽는다. 청약홈·카카오 API는 새벽 배치만 부른다).
 * 최근 90일 안에 공고했거나 아직 계약이 끝나지 않은 공고 중 좌표가 있는 것. 전국이어도 수백 건이라 한 번에 준다.
 */
export async function GET(req: Request) {
  if (!dbEnabled()) return Response.json({ error: 'no_db' }, { status: 503 });
  try {
    const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
    const from = new Date(Date.now() + 9 * 3600_000 - 90 * 86_400_000).toISOString().slice(0, 10);
    const rows = await query<RowDataPacket>(
      `SELECT id, kind, name, address, region, units, notice_date, receipt_begin, receipt_end, winner_date, contract_begin, contract_end, move_in, url, rules, models_json, results_json, min_price, max_price, lat, lng
       FROM presales WHERE lat IS NOT NULL AND (notice_date >= ? OR contract_end >= ? OR receipt_end >= ?) ORDER BY notice_date DESC LIMIT 1000`,
      [from, today, today],
    );
    const upd = await query<RowDataPacket>('SELECT MAX(updated_at) AS at FROM presales');
    const items = rows.map((r) => ({
      id: r.id as string,
      kind: r.kind as string,
      name: r.name as string,
      address: r.address as string,
      region: r.region as string,
      units: r.units as number,
      noticeDate: r.notice_date as string | null,
      receiptBegin: r.receipt_begin as string | null,
      receiptEnd: r.receipt_end as string | null,
      winnerDate: r.winner_date as string | null,
      contractBegin: r.contract_begin as string | null,
      contractEnd: r.contract_end as string | null,
      moveIn: r.move_in as string | null,
      url: r.url as string | null,
      rules: r.rules ? (r.rules as string).split(',') : [],
      models: r.models_json ? (JSON.parse(r.models_json as string) as unknown[]) : [],
      results: r.results_json ? (JSON.parse(r.results_json as string) as unknown[]) : [],
      minPrice: r.min_price as number | null,
      maxPrice: r.max_price as number | null,
      lat: r.lat as number,
      lng: r.lng as number,
    }));
    return json(req, { items, updatedAt: upd[0]?.at ? new Date(upd[0].at as Date).toISOString() : null }, { headers: { 'cache-control': 'public, max-age=600' } });
  } catch (e) {
    console.warn('[presales]', e instanceof Error ? e.message : e);
    return Response.json({ error: 'db' }, { status: 503 });
  }
}

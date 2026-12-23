import { randomBytes } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import type { NextRequest } from 'next/server';
import { currentUser } from '@/lib/auth';
import { readBody } from '@/lib/readBody';
import { dbEnabled, exec, query } from '@/lib/db';
import { allow, clientIp } from '@/lib/rateLimit';
import { TRANSFER_HOURS, TRANSFER_MAX_CHARS } from '@/lib/transfer';

export const dynamic = 'force-dynamic';

/** 한꺼번에 맡아 두는 덩어리 수 상한 (아무나 표를 채우지 못하게) */
const MAX_ROWS = 300;
const noStore = { 'cache-control': 'no-store' };

/** 암호문을 하루 맡고 id를 준다. 서버는 키가 없어 내용을 읽을 수 없다 */
export async function POST(req: NextRequest) {
  if (!dbEnabled()) return Response.json({ error: 'no_db' }, { status: 503, headers: noStore });
  // 한 사람이 한 시간에 10번까지 (기기를 옮기는 데는 넉넉하다). 로그인이 없으면 접속한 곳마다
  const user = await currentUser(req).catch(() => null);
  if (!allow('transfer', user ? `u${user.id}` : clientIp(req), 10, 3_600_000)) return Response.json({ error: 'too_many' }, { status: 429, headers: noStore });
  const text = await readBody(req, TRANSFER_MAX_CHARS + 100);
  if (text === null) return Response.json({ error: 'too_big' }, { status: 413, headers: noStore });
  let data: unknown;
  try {
    data = (JSON.parse(text) as { data?: unknown }).data;
  } catch {
    data = null;
  }
  if (typeof data !== 'string' || !/^[A-Za-z0-9_-]{40,}$/.test(data) || data.length > TRANSFER_MAX_CHARS) return Response.json({ error: 'bad' }, { status: 400, headers: noStore });
  try {
    await exec('DELETE FROM transfers WHERE expires_at < UTC_TIMESTAMP()');
    const [n] = await query<RowDataPacket>('SELECT COUNT(*) AS n FROM transfers');
    if (Number(n?.n ?? 0) >= MAX_ROWS) return Response.json({ error: 'busy' }, { status: 503, headers: noStore });
    const id = randomBytes(16).toString('base64url');
    await exec(`INSERT INTO transfers (id, data, expires_at) VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL ${TRANSFER_HOURS} HOUR)`, [id, data]);
    return Response.json({ id, hours: TRANSFER_HOURS }, { headers: noStore });
  } catch (err) {
    console.warn('[transfer] 저장 실패', err instanceof Error ? err.message : err);
    return Response.json({ error: 'db' }, { status: 503, headers: noStore });
  }
}

/** 맡긴 암호문 (만료되면 404) */
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get('id') ?? '';
  if (!dbEnabled() || !/^[A-Za-z0-9_-]{22}$/.test(id)) return Response.json({ error: 'not_found' }, { status: 404, headers: noStore });
  try {
    const [r] = await query<RowDataPacket>('SELECT data FROM transfers WHERE id = ? AND expires_at >= UTC_TIMESTAMP()', [id]);
    return r ? Response.json({ data: r.data }, { headers: noStore }) : Response.json({ error: 'not_found' }, { status: 404, headers: noStore });
  } catch {
    return Response.json({ error: 'db' }, { status: 503, headers: noStore });
  }
}

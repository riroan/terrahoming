import { timingSafeEqual } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { readBody } from '@/lib/readBody';
import { dbEnabled, exec, query } from '@/lib/db';
import { allow, clientIp } from '@/lib/rateLimit';
import { USAGE_DAILY_LABELS, errorLabel, usageDay, usagePage, viewLabel } from '@/lib/usage';

export const dynamic = 'force-dynamic';

const done = () => new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });

/** 화면·도구 열람 1번 또는 화면 오류 1번을 날짜별 합계에 더한다. DB가 없으면 버린다 */
export async function POST(req: Request) {
  // 이름은 300자까지 보낸다 (한글이면 한 글자에 3바이트)
  const text = await readBody(req, 2_000);
  // 한 곳에서 10분에 200번까지 (그 이상은 조용히 버린다)
  if (!text || !dbEnabled() || !allow('usage', clientIp(req), 200, 600_000)) return done();
  let body: { kind?: unknown; page?: unknown; label?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return done();
  }
  const kind = body.kind === 'view' || body.kind === 'error' ? body.kind : null;
  const label = kind === 'view' ? viewLabel(body.label) : kind === 'error' ? errorLabel(body.label) : null;
  if (!kind || !label || typeof body.page !== 'string') return done();
  const page = usagePage(body.page);
  const day = usageDay();
  try {
    // 처음 보는 이름이면 그날 이름 수가 상한 안일 때만 더한다
    const known = await query<RowDataPacket>('SELECT 1 FROM usage_daily WHERE day = ? AND kind = ? AND page = ? AND label = ?', [day, kind, page, label]);
    if (known.length === 0) {
      const n = await query<RowDataPacket>('SELECT COUNT(*) AS n FROM usage_daily WHERE day = ?', [day]);
      if (Number(n[0]?.n ?? 0) >= USAGE_DAILY_LABELS) return done();
    }
    await exec('INSERT INTO usage_daily (day, kind, page, label, count) VALUES (?, ?, ?, ?, 1) ON DUPLICATE KEY UPDATE count = count + 1', [day, kind, page, label]);
  } catch (err) {
    console.warn('[usage] 저장 실패', err instanceof Error ? err.message : err);
  }
  return done();
}

/**
 * 최근 며칠 합계 (운영자만): USAGE_TOKEN을 쿠버네티스 secret에 두고 Authorization: Bearer 로 부른다. 없으면 404.
 * 예: curl -H "Authorization: Bearer $USAGE_TOKEN" https://…/api/usage?days=7
 */
export async function GET(req: Request) {
  const token = process.env.USAGE_TOKEN?.trim();
  const got = Buffer.from(req.headers.get('authorization') ?? '');
  const want = Buffer.from(`Bearer ${token ?? ''}`);
  if (!token || !dbEnabled() || got.length !== want.length || !timingSafeEqual(got, want)) return new Response('Not Found', { status: 404 });
  const days = Math.min(90, Math.max(1, Number(new URL(req.url).searchParams.get('days')) || 7));
  const since = usageDay(Date.now() - (days - 1) * 86_400_000);
  const rows = await query<RowDataPacket>(
    'SELECT kind, page, label, SUM(count) AS count FROM usage_daily WHERE day >= ? GROUP BY kind, page, label ORDER BY kind, count DESC',
    [since],
  );
  return Response.json({ since, rows: rows.map((r) => ({ kind: r.kind, page: r.page, label: r.label, count: Number(r.count) })) }, { headers: { 'cache-control': 'no-store' } });
}

import type { NextRequest } from 'next/server';
import { SESSION_COOKIE, currentUser, signOut } from '@/lib/auth';

export const dynamic = 'force-dynamic';
const noStore = { 'cache-control': 'no-store' };

/** 로그인한 사용자 (없으면 user: null) */
export async function GET(req: NextRequest) {
  try {
    const user = await currentUser(req);
    return Response.json({ user: user && { email: user.email, name: user.name } }, { headers: noStore });
  } catch {
    return Response.json({ user: null }, { headers: noStore });
  }
}

/** 로그아웃 */
export async function DELETE(req: NextRequest) {
  await signOut(req).catch(() => {});
  return Response.json({ ok: true }, { headers: { ...noStore, 'set-cookie': `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax` } });
}

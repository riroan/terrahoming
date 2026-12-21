import type { NextRequest } from 'next/server';
import { SESSION_COOKIE, currentUser, signOut } from '@/lib/auth';

export const dynamic = 'force-dynamic';
const noStore = { 'cache-control': 'no-store' };

/** 로그인한 사용자 (없으면 user: null) */
export async function GET(req: NextRequest) {
  try {
    const user = await currentUser(req);
    // moneger 불러오기는 서버에 연결 값이 있고 로그인했을 때만 쓸 수 있다 (버튼을 보일지)
    const moneger = Boolean(user && process.env.MONEGER_URL && process.env.MONEGER_TOKEN);
    return Response.json({ user: user && { email: user.email, name: user.name }, moneger }, { headers: noStore });
  } catch {
    return Response.json({ user: null, moneger: false }, { headers: noStore });
  }
}

/** 로그아웃 */
export async function DELETE(req: NextRequest) {
  await signOut(req).catch(() => {});
  return Response.json({ ok: true }, { headers: { ...noStore, 'set-cookie': `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax` } });
}

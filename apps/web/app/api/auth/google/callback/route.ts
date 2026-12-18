import { NextResponse, type NextRequest } from 'next/server';
import { NEXT_COOKIE, SESSION_COOKIE, STATE_COOKIE, appOrigin, exchangeCode, safeNext, secure, signIn } from '@/lib/auth';
import { dbEnabled } from '@/lib/db';

export const dynamic = 'force-dynamic';

/** Google에서 돌아오는 곳. 처음 보는 Google 계정이면 가입, 아니면 로그인하고 보던 화면으로 */
export async function GET(req: NextRequest) {
  const go = (path: string) => {
    const res = NextResponse.redirect(`${appOrigin(req)}${path}`);
    for (const name of [STATE_COOKIE, NEXT_COOKIE]) res.cookies.set({ name, value: '', path: '/api/auth/google', maxAge: 0 });
    return res;
  };
  const state = req.nextUrl.searchParams.get('state');
  const code = req.nextUrl.searchParams.get('code');
  if (!dbEnabled() || !state || !code || state !== req.cookies.get(STATE_COOKIE)?.value) return go('/login?error=1');
  try {
    const google = await exchangeCode(req, code);
    if (!google) return go('/login?error=1');
    const { token, maxAge } = await signIn(google);
    const res = go(safeNext(req.cookies.get(NEXT_COOKIE)?.value));
    res.cookies.set({ name: SESSION_COOKIE, value: token, httpOnly: true, secure: secure(), sameSite: 'lax', path: '/', maxAge });
    return res;
  } catch (err) {
    console.warn('[auth] Google 로그인 실패', err instanceof Error ? err.message : err);
    return go('/login?error=1');
  }
}

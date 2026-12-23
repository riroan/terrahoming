import { NextResponse, type NextRequest } from 'next/server';
import { NEXT_COOKIE, SESSION_COOKIE, STATE_COOKIE, exchangeCode, safeNext, secure, signIn } from '@/lib/auth';
import { dbEnabled } from '@/lib/db';

export const dynamic = 'force-dynamic';

/** Google에서 돌아오는 곳. 처음 보는 Google 계정이면 가입, 아니면 로그인하고 보던 화면으로 */
export async function GET(req: NextRequest) {
  const go = (path: string) => {
    // 경로만 준다: 주소를 요청 헤더(X-Forwarded-Host)로 만들면 꾸민 헤더로 다른 사이트에 보낼 수 있었다
    const res = new NextResponse(null, { status: 307, headers: { location: path, 'cache-control': 'no-store' } });
    for (const name of [STATE_COOKIE, NEXT_COOKIE]) res.cookies.set({ name, value: '', path: '/api/auth/google', maxAge: 0 });
    return res;
  };
  const next = safeNext(req.cookies.get(NEXT_COOKIE)?.value);
  // 취소하거나 실패해도 보던 화면을 잊지 않게 next를 로그인 화면에 돌려준다
  const fail = () => go(`/login?error=1${next === '/' ? '' : `&next=${encodeURIComponent(next)}`}`);
  const state = req.nextUrl.searchParams.get('state');
  const code = req.nextUrl.searchParams.get('code');
  if (!dbEnabled() || !state || !code || state !== req.cookies.get(STATE_COOKIE)?.value) return fail();
  try {
    const google = await exchangeCode(req, code);
    if (!google) return fail();
    const { token, maxAge } = await signIn(google);
    const res = go(next);
    res.cookies.set({ name: SESSION_COOKIE, value: token, httpOnly: true, secure: secure(), sameSite: 'lax', path: '/', maxAge });
    return res;
  } catch (err) {
    console.warn('[auth] Google 로그인 실패', err instanceof Error ? err.message : err);
    return fail();
  }
}

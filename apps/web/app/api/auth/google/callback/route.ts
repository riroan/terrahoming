import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, STATE_COOKIE, appOrigin, exchangeCode, secure, signIn } from '@/lib/auth';
import { dbEnabled } from '@/lib/db';

export const dynamic = 'force-dynamic';

/** Google에서 돌아오는 곳. 처음 보는 Google 계정이면 가입, 아니면 로그인하고 '내 데이터'로 */
export async function GET(req: NextRequest) {
  const go = (hash: string) => {
    const res = NextResponse.redirect(`${appOrigin(req)}/${hash}`);
    res.cookies.set({ name: STATE_COOKIE, value: '', path: '/api/auth/google', maxAge: 0 });
    return res;
  };
  const state = req.nextUrl.searchParams.get('state');
  const code = req.nextUrl.searchParams.get('code');
  if (!dbEnabled() || !state || !code || state !== req.cookies.get(STATE_COOKIE)?.value) return go('?login=failed#my-data');
  try {
    const google = await exchangeCode(req, code);
    if (!google) return go('?login=failed#my-data');
    const { token, maxAge } = await signIn(google);
    const res = go('#my-data');
    res.cookies.set({ name: SESSION_COOKIE, value: token, httpOnly: true, secure: secure(), sameSite: 'lax', path: '/', maxAge });
    return res;
  } catch (err) {
    console.warn('[auth] Google 로그인 실패', err instanceof Error ? err.message : err);
    return go('?login=failed#my-data');
  }
}

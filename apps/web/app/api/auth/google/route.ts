import { NextResponse, type NextRequest } from 'next/server';
import { NEXT_COOKIE, STATE_COOKIE, authUrl, newState, safeNext, secure } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/** Google 로그인 시작. state를 쿠키에 두고 콜백에서 비교한다 (CSRF 방지). ?next= 는 로그인 뒤 돌아갈 화면 */
export function GET(req: NextRequest) {
  const state = newState();
  const res = NextResponse.redirect(authUrl(req, state));
  // Lax: Google에서 돌아오는 최상위 GET에는 실린다
  const cookie = { httpOnly: true, secure: secure(), sameSite: 'lax' as const, path: '/api/auth/google', maxAge: 600 };
  res.cookies.set({ ...cookie, name: STATE_COOKIE, value: state });
  res.cookies.set({ ...cookie, name: NEXT_COOKIE, value: safeNext(req.nextUrl.searchParams.get('next')) });
  return res;
}

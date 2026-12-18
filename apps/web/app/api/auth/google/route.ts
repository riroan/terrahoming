import { NextResponse, type NextRequest } from 'next/server';
import { STATE_COOKIE, authUrl, newState, secure } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/** Google 로그인 시작. state를 쿠키에 두고 콜백에서 비교한다 (CSRF 방지) */
export function GET(req: NextRequest) {
  const state = newState();
  const res = NextResponse.redirect(authUrl(req, state));
  // Lax: Google에서 돌아오는 최상위 GET에는 실린다
  res.cookies.set({ name: STATE_COOKIE, value: state, httpOnly: true, secure: secure(), sameSite: 'lax', path: '/api/auth/google', maxAge: 600 });
  return res;
}

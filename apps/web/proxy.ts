import { NextResponse, type NextRequest } from 'next/server';
import { currentUser, loginRequired } from '@/lib/auth';
import { allow, clientIp } from '@/lib/rateLimit';

/**
 * 로그인해야 쓸 수 있다. 로그인 안 했으면 화면은 /login 으로, API는 401.
 * GOOGLE_CLIENT_ID 가 없는 곳(로컬·e2e)은 예전처럼 그냥 쓴다.
 */
export async function proxy(req: NextRequest) {
  if (!loginRequired()) return NextResponse.next();
  // ponytail: DB가 안 되면 막지 않고 들여보낸다 (데이터는 브라우저에 있고 시세는 공개 자료라, 잠기는 쪽이 더 나쁘다)
  const user = await currentUser(req).catch(() => 'db-down' as const);
  const { pathname, search } = req.nextUrl;
  if (user) {
    // Google 계정이면 누구나 들어오므로 API는 사람마다 1분에 600번까지 (지도를 계속 움직여도 넉넉하다)
    if (pathname.startsWith('/api/') && !allow('api', user === 'db-down' ? clientIp(req) : `u${user.id}`, 600, 60_000))
      return NextResponse.json({ error: 'too_many' }, { status: 429, headers: { 'retry-after': '60' } });
    return NextResponse.next();
  }
  if (pathname.startsWith('/api/')) return NextResponse.json({ error: 'login_required' }, { status: 401 });
  const login = new URL('/login', req.url);
  if (pathname + search !== '/') login.searchParams.set('next', pathname + search);
  return NextResponse.redirect(login);
}

export const config = {
  // 로그인 전에도 필요한 것: 로그인 화면·로그인 왕복, 상태 확인, 사용 집계(보기는 USAGE_TOKEN으로 따로 막고, 세기는 로그인 화면 오류도 받는다), 정적 파일, 홈 화면 앱(PWA) 파일, 검색·공유 미리보기
  matcher: [
    '/((?!login|api/auth/|api/health|api/usage|healthz|_next/|fonts/|icon|apple-icon|manifest\\.webmanifest|sw\\.js|robots\\.txt|sitemap\\.xml|opengraph-image|favicon\\.ico).*)',
  ],
};

'use client';

/**
 * 열어 둔 채 로그인 세션이 끝나면 API가 401(login_required)을 돌려준다 (proxy.ts).
 * 그때 화면마다 '불러오지 못했어요'로 남지 않게 로그인 화면으로 보내고, 로그인 뒤 보던 화면으로 돌아오게 한다.
 * 같은 사이트 /api/ 응답만 본다 (로그인 왕복·사용 집계는 뺀다).
 * 화면들이 첫 효과에서 바로 API를 부르므로 컴포넌트 효과가 아니라 이 파일을 읽을 때 한 번 건다.
 */
function install() {
  const w = window as Window & { __hrSessionGuard?: boolean };
  if (w.__hrSessionGuard) return;
  w.__hrSessionGuard = true;
  const orig = window.fetch.bind(window);
  let gone = false;
  window.fetch = async (...args: Parameters<typeof fetch>) => {
    const res = await orig(...args);
    if (res.status === 401 && !gone) {
      const raw = args[0] instanceof Request ? args[0].url : String(args[0]);
      const u = new URL(raw, location.href);
      if (u.origin === location.origin && u.pathname.startsWith('/api/') && !u.pathname.startsWith('/api/auth/') && u.pathname !== '/api/usage') {
        const body = (await res.clone().json().catch(() => null)) as { error?: string } | null;
        if (body?.error === 'login_required') {
          gone = true;
          location.assign(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
        }
      }
    }
    return res;
  };
}

if (typeof window !== 'undefined') install();

export function SessionGuard() {
  return null;
}

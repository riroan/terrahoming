'use client';

import { useEffect, useState } from 'react';
import { Help } from './ui';

const btn = 'min-h-11 px-2 text-sm text-mute underline underline-offset-4 hover:text-ink';

/** Google 로그인 (선택). 계산기 데이터는 그대로 이 기기에만 있다 */
export function Account() {
  const [user, setUser] = useState<{ email: string } | null | undefined>(undefined);

  useEffect(() => {
    fetch('/api/auth/me')
      .then((r) => r.json() as Promise<{ user: { email: string } | null }>)
      .then((d) => setUser(d.user))
      .catch(() => setUser(null));
  }, []);

  if (user === undefined) return null;
  return (
    <span className="flex flex-wrap items-center gap-x-2">
      <span className="flex items-center gap-0.5 text-sm text-mute">
        {user ? user.email : '로그인 안 함'}
        <Help term="Google 로그인">Google 계정의 이메일과 이름만 서버에 저장하고, 입력한 조건과 기록은 그대로 이 브라우저에만 있어요. 내 자산으로 살 수 있는 집이 생기면 알려 주는 기능처럼 서버가 나를 알아야 하는 기능에 써요.</Help>
      </span>
      {user ? (
        <button
          type="button"
          className={btn}
          onClick={() => void fetch('/api/auth/me', { method: 'DELETE' }).then(() => location.assign('/login'))}
        >
          로그아웃
        </button>
      ) : (
        <a href="/api/auth/google" className={`${btn} inline-flex items-center`}>Google로 로그인</a>
      )}
    </span>
  );
}

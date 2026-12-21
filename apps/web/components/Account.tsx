'use client';

import { useEffect, useState } from 'react';
import { Help } from './ui';

const btn = 'min-h-11 flex-none whitespace-nowrap px-1 text-sm text-mute underline underline-offset-4 hover:text-ink';

type Me = { user: { email: string } | null; moneger: boolean };
let mePromise: Promise<Me> | null = null;
/** 로그인한 사용자와 moneger 사용 가능 여부. 한 화면에서 여러 곳이 써도 한 번만 부른다 */
export function useMe(): Me | undefined {
  const [me, setMe] = useState<Me | undefined>(undefined);
  useEffect(() => {
    mePromise ??= fetch('/api/auth/me')
      .then((r) => r.json() as Promise<Partial<Me>>)
      .then((d) => ({ user: d.user ?? null, moneger: Boolean(d.moneger) }))
      .catch(() => ({ user: null, moneger: false }));
    let live = true;
    void mePromise.then((m) => live && setMe(m));
    return () => {
      live = false;
    };
  }, []);
  return me;
}

/** Google 로그인 (선택). 계산기 데이터는 그대로 이 기기에만 있다 */
export function Account() {
  const me = useMe();
  const user = me === undefined ? undefined : me.user;

  if (user === undefined) return null;
  return (
    // 한 줄: 동그라미·이메일(길면 말줄임)·ⓘ 왼쪽, 로그아웃 오른쪽
    <span className="flex w-full min-w-0 items-center gap-x-2">
      <span className="flex min-w-0 flex-1 items-center gap-1.5 text-sm text-mute">
        {user && (
          // 이메일 첫 글자로 만든 작은 동그라미
          <span aria-hidden className="flex size-6 flex-none items-center justify-center rounded-full bg-ink text-[12px] font-bold uppercase text-stone">
            {user.email.slice(0, 1)}
          </span>
        )}
        <span className="min-w-0 truncate" title={user?.email}>{user ? user.email : '로그인 안 함'}</span>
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

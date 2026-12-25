'use client';

/**
 * 여러 곳이 같이 읽는 저장값의 알림. 다른 탭·창이 key를 바꾸면 forget으로 기억해 둔 값을 버리고 다시 읽게 한다.
 * 아무도 안 보고 있던 동안(지도에 가 있던 동안)이나 뒤로 가기로 되살아난 화면은 알림을 못 받으므로, 다시 보기 시작할 때도 버린다
 */
export function sharedStore(key: string, forget: () => void) {
  const subs = new Set<() => void>();
  const notify = () => {
    for (const f of subs) f();
  };
  const reload = () => {
    forget();
    notify();
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === key || e.key === null) reload();
  };
  const onShow = (e: PageTransitionEvent) => {
    if (e.persisted) reload();
  };
  const subscribe = (f: () => void) => {
    if (subs.size === 0) {
      window.addEventListener('storage', onStorage);
      window.addEventListener('pageshow', onShow);
      forget();
    }
    subs.add(f);
    return () => {
      subs.delete(f);
      if (subs.size > 0) return;
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pageshow', onShow);
    };
  };
  return { subscribe, notify };
}

'use client';

import { useEffect, useRef } from 'react';

/**
 * 같은 앱을 연 다른 탭·창이 저장값을 바꾸면 다시 읽는다.
 * 안 그러면 옛 목록을 들고 있던 탭이 다음에 저장할 때 다른 탭에서 적은 것을 지운다.
 */
export function useOtherTab(key: string, reload: () => void) {
  const run = useRef(reload);
  run.current = reload;
  useEffect(() => {
    // key가 null이면 전체 삭제
    const changed = (e: StorageEvent) => (e.key === key || e.key === null) && run.current();
    // 뒤로 가기로 되살아난 화면은 멈춰 있던 동안의 알림을 못 받는다
    const shown = (e: PageTransitionEvent) => e.persisted && run.current();
    window.addEventListener('storage', changed);
    window.addEventListener('pageshow', shown);
    return () => {
      window.removeEventListener('storage', changed);
      window.removeEventListener('pageshow', shown);
    };
  }, [key]);
}

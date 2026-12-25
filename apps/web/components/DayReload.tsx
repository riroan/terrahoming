'use client';

import { useEffect } from 'react';
import { todayKst } from '@/lib/today';

/**
 * 홈 화면에 둔 앱은 며칠씩 켜져 있기도 하다. 날이 바뀐 뒤 돌아오면 한 번 새로 열어
 * 대출·세금 규칙, 시세, 도구 속 날짜를 오늘 것으로 맞춘다 (넣은 값은 저장돼 있어 남는다). 보고 있는 동안에는 새로 열지 않는다
 */
export function DayReload() {
  useEffect(() => {
    const opened = todayKst();
    const back = () => {
      if (document.visibilityState === 'visible' && navigator.onLine && todayKst() !== opened) window.location.reload();
    };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('pageshow', back);
    return () => {
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('pageshow', back);
    };
  }, []);
  return null;
}

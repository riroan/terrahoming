import { useEffect, useState } from 'react';
import { todayKst } from './today';

/** 오늘(한국 날짜). 홈 화면에 둔 앱은 밤새 켜져 있기도 해서, 다시 보거나 날이 바뀌면 새 날짜로 바꾼다 */
export function useToday(): string {
  const [today, setToday] = useState(todayKst);
  useEffect(() => {
    const check = () => setToday(todayKst());
    check();
    const t = setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pageshow', check);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pageshow', check);
    };
  }, []);
  return today;
}

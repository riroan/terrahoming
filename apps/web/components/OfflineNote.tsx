'use client';

import { useEffect, useState } from 'react';

/**
 * 오프라인이면 화면 위에 알린다: 서비스 워커가 저장해 둔 화면과 시세를 보여 주므로 최신이 아닐 수 있다.
 * 계산은 브라우저에서 하므로 그대로 된다
 */
export function OfflineNote() {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const sync = () => setOffline(!navigator.onLine);
    sync();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);
  if (!offline) return null;
  return (
    <p
      role="status"
      className="sticky top-0 z-[60] bg-ink px-4 py-2 text-center text-[13px] text-stone print:hidden"
      style={{ paddingTop: 'max(8px, env(safe-area-inset-top))' }}
    >
      오프라인이에요. 저장해 둔 화면과 시세를 보여 줘요.
    </p>
  );
}

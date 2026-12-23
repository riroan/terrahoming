'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/** 불러오기에 실패했을 때: 무엇이 안 됐는지와 다시 불러오기 버튼. 끊겼던 인터넷이 돌아오면 스스로 다시 부른다 */
export function Retry({ children, onRetry, className = '' }: { children: ReactNode; onRetry: () => void; className?: string }) {
  const run = useRef(onRetry);
  run.current = onRetry;
  useEffect(() => {
    const f = () => run.current();
    window.addEventListener('online', f);
    return () => window.removeEventListener('online', f);
  }, []);
  return (
    <div role="status" className={`flex flex-wrap items-center gap-x-3 gap-y-2 text-sm ${className}`}>
      <p>{children}</p>
      <button type="button" onClick={onRetry} className="min-h-11 flex-none rounded-lg border border-line bg-panel px-4 font-bold text-ink hover:border-ink">
        다시 불러오기
      </button>
    </div>
  );
}

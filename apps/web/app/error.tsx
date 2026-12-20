'use client';

import Link from 'next/link';
import { StandalonePage } from '@/components/BrandMark';

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <StandalonePage>
      <h1 className="mt-5 text-[clamp(28px,8vw,34px)] font-extrabold leading-tight tracking-tight">문제가 생겼어요</h1>
      <p className="mt-2 text-mute">입력한 값은 이 브라우저에 그대로 저장돼 있어요. 다시 시도하면 대개 돌아와요.</p>
      <div className="mt-7 flex flex-wrap gap-2">
        <button type="button" onClick={reset} className="min-h-12 rounded-xl bg-ink px-5 font-bold text-stone">
          다시 시도
        </button>
        <Link href="/" className="inline-flex min-h-12 items-center rounded-xl border border-line bg-panel px-5 hover:bg-stone">
          계산기로 가기
        </Link>
      </div>
    </StandalonePage>
  );
}

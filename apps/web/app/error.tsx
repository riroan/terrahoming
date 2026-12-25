'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useTransition } from 'react';
import { StandalonePage } from '@/components/BrandMark';
import { track } from '@/components/Usage';

const RELOADED_KEY = 'homeready.chunkReload';

/** 새 버전이 배포돼 이 화면의 옛 파일이 서버에서 사라진 경우 */
const isMissingFile = (error: Error) => error.name === 'ChunkLoadError' || /loading (css )?chunk|failed to load chunk/i.test(error.message);

/** 새로 열면 풀리므로 한 번은 알아서 연다. 그래도 안 되면(1분 안에 또) 아래 화면을 보여 준다 */
function reloadOnce() {
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED_KEY) ?? 0) < 60_000) return;
    sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
  } catch {
    return; // 몇 번 열었는지 적어 둘 수 없으면 끝없이 새로 열 수 있어 하지 않는다
  }
  location.reload();
}

export default function Error({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    // 여기서 잡은 오류는 window의 error 이벤트로 오지 않아 직접 센다
    track('error', `page: ${error.message}`);
    if (isMissingFile(error) && navigator.onLine) reloadOnce();
  }, [error]);
  const router = useRouter();
  const [pending, start] = useTransition();
  // reset은 화면만 다시 그린다. 서버에서 난 오류(단지 페이지에서 DB가 잠깐 끊긴 때)는 서버에 다시 물어야 풀린다
  const retry = () =>
    start(() => {
      router.refresh();
      reset();
    });
  return (
    <StandalonePage>
      <h1 className="mt-5 text-[clamp(28px,8vw,34px)] font-extrabold leading-tight tracking-tight">문제가 생겼어요</h1>
      <p className="mt-2 text-mute">입력한 값은 이 브라우저에 그대로 저장돼 있어요. 다시 시도하면 대개 돌아와요.</p>
      <div className="mt-7 flex flex-wrap gap-2">
        <button type="button" onClick={retry} disabled={pending} className="min-h-12 rounded-xl bg-ink px-5 font-bold text-stone disabled:opacity-60">
          {pending ? '다시 여는 중…' : '다시 시도'}
        </button>
        <Link href="/" className="inline-flex min-h-12 items-center rounded-xl border border-line bg-panel px-5 hover:bg-stone">
          계산기로 가기
        </Link>
      </div>
    </StandalonePage>
  );
}

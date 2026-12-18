import type { Metadata } from 'next';

export const metadata: Metadata = { title: '로그인 · 테라호밍', robots: { index: false } };

/** 로그인해야 쓸 수 있다 (proxy.ts). Google 계정이면 누구나 */
export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  const href = `/api/auth/google${next ? `?next=${encodeURIComponent(next)}` : ''}`;
  return (
    <main className="mx-auto max-w-[640px] px-6 pt-24">
      <p className="text-sm font-bold text-brick">테라호밍</p>
      <h1 className="mt-1 text-3xl font-extrabold tracking-tight">이 집, 내가 살 수 있을까</h1>
      <p className="mt-3 text-mute">Google 계정으로 로그인하면 쓸 수 있어요.</p>
      {error && (
        <p role="alert" className="mt-4 text-brick">
          로그인하지 못했어요. 다시 해 주세요.
        </p>
      )}
      {/* Link가 아니라 a: 서버 리디렉션(Google)으로 가야 해서 */}
      <a href={href} className="mt-6 inline-flex min-h-11 items-center rounded-lg bg-ink px-5 font-bold text-stone">
        Google로 로그인
      </a>
      <p className="mt-4 text-sm text-mute">
        Google 계정의 이메일과 이름만 서버에 저장해요. 입력한 조건과 기록은 지금처럼 이 브라우저에만 있어요.
      </p>
    </main>
  );
}

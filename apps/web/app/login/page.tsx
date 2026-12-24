import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { SESSION_COOKIE, safeNext, userOfToken } from '@/lib/auth';
import { OPEN_GRAPH } from '@/lib/share';
import { PageIcon, StandalonePage } from '@/components/BrandMark';
import { KeepTransferHash } from '@/components/KeepTransferHash';

/**
 * 로그인해야 쓰는 곳이라 링크를 보내면 미리보기는 늘 이 화면에서 읽어 간다.
 * 빌드 때 SITE_URL을 안 넣었으면 접속한 주소로 이미지 주소를 만든다 (안 그러면 localhost:3000이 나간다)
 */
export async function generateMetadata(): Promise<Metadata> {
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host');
  const url = process.env.SITE_URL || (host && `${h.get('x-forwarded-proto') ?? 'http'}://${host}`);
  // 이미지를 여기서 다시 적어야 이 주소로 나간다 (파일로 둔 opengraph-image는 레이아웃의 주소를 쓴다)
  const image = { url: '/opengraph-image.png', width: 1200, height: 630 };
  return {
    title: '로그인 · 테라호밍',
    robots: { index: false },
    ...(url && URL.canParse(url) && { metadataBase: new URL(url), openGraph: { ...OPEN_GRAPH, images: image }, twitter: { card: 'summary_large_image', images: image } }),
  };
}

/** 로그인하면 쓸 수 있는 것 (맨 위 메뉴의 세 화면) */
const FEATURES: Array<{ title: string; body: string; href: string }> = [
  {
    title: '이 집 살 수 있나',
    body: '대출 한도와 필요한 현금, 모자란 돈을 바로 계산해요.',
    href: '/',
  },
  {
    title: '시세 지도',
    body: '서울·경기 실거래가와 분양 공고를 지도에서 봐요.',
    href: '/map',
  },
  {
    title: '살까 말까',
    body: '같은 돈으로 전월세·주식과 비교해요.',
    href: '/decide',
  },
];

/** Google 'G' 표시 (Google 로그인 버튼 안내에 맞춘 네 색) */
function GoogleMark() {
  return (
    <svg aria-hidden width="18" height="18" viewBox="0 0 48 48">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.9 6.2C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-17.2z" />
      <path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C.9 16.5 0 20.1 0 24s.9 7.5 2.6 10.8l7.9-6.2z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.2C6.6 42.6 14.6 48 24 48z" />
    </svg>
  );
}

/** 로그인해야 쓸 수 있다 (proxy.ts). Google 계정이면 누구나 */
export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  // 이미 로그인했으면 보던 화면으로 (DB가 안 되면 로그인 화면을 그대로 보인다)
  const user = await userOfToken((await cookies()).get(SESSION_COOKIE)?.value).catch(() => null);
  if (user) redirect(safeNext(next));
  const href = `/api/auth/google${next ? `?next=${encodeURIComponent(next)}` : ''}`;
  return (
    <StandalonePage>
      <KeepTransferHash />
        <h1 className="mt-5 text-[clamp(28px,8vw,34px)] font-extrabold leading-tight tracking-tight">이 집, 내가 살 수 있을까</h1>
        <p className="mt-2 text-mute">내 집 마련을 준비하는 사람을 위한 계산기예요.</p>

        <section className="mt-7 rounded-2xl border border-line bg-panel p-5 sm:p-6">
          <ul className="grid gap-4" aria-label="할 수 있는 것">
            {FEATURES.map((f) => (
              <li key={f.title} className="flex gap-3">
                <span className="mt-0.5 flex size-9 flex-none items-center justify-center rounded-xl bg-stone text-brick">
                  <PageIcon href={f.href} />
                </span>
                <span>
                  <b className="block text-[15px]">{f.title}</b>
                  <span className="text-sm text-mute">{f.body}</span>
                </span>
              </li>
            ))}
          </ul>

          {error && (
            <p role="alert" className="mt-5 rounded-lg border-l-4 border-brick bg-brick-soft px-3 py-2 text-sm text-ink">
              로그인하지 못했어요. 다시 해 주세요.
            </p>
          )}
          {/* Link가 아니라 a: 서버 리디렉션(Google)으로 가야 해서 */}
          <a
            href={href}
            className="mt-6 flex min-h-12 w-full items-center justify-center gap-3 rounded-xl border border-line bg-panel px-5 font-bold shadow-sm hover:bg-stone focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            <GoogleMark />
            Google로 로그인
          </a>
          <p className="mt-3 text-center text-[13px] text-mute">Google 계정이면 누구나 쓸 수 있어요.</p>
        </section>

        <p className="mt-5 flex gap-2 text-[13px] leading-relaxed text-mute">
          <svg aria-hidden width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="mt-0.5 flex-none">
            <rect x="3" y="7" width="10" height="7" rx="1.5" />
            <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
          </svg>
          <span>서버에는 Google 계정의 이메일과 이름만 저장해요. 입력한 조건과 기록은 이 브라우저에만 있어요.</span>
        </p>
    </StandalonePage>
  );
}

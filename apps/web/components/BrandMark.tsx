/** 앱 아이콘과 같은 집 모양 (app/icon.svg). 서버·클라이언트 어디서나 쓴다 */
export function BrandMark({ size = 24 }: { size?: number }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 512 512" className="flex-none">
      <rect width="512" height="512" rx="112" fill="var(--color-brick)" />
      <path d="M256 104 92 236h52v172h224V236h52z" fill="#fff" />
      <rect x="214" y="290" width="84" height="118" rx="10" fill="var(--color-brick)" />
    </svg>
  );
}

/** 로그인·오류·없는 페이지처럼 메뉴 없이 혼자 서는 화면의 틀 */
export function StandalonePage({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center px-[max(16px,env(safe-area-inset-left))] py-10">
      <div className="w-full max-w-[420px]">
        <div className="flex items-center gap-2.5">
          <BrandMark size={36} />
          <p className="text-lg font-bold text-brick">테라호밍</p>
        </div>
        {children}
      </div>
    </main>
  );
}

/** 세 화면(계산기·시세 지도·살까 말까) 아이콘. 메뉴와 로그인 화면이 같이 쓴다 */
const PAGE_ICON_PATHS: Record<string, string> = {
  '/': 'M3 9.5 10 4l7 5.5M5 8v8h10V8',
  '/map': 'M3 5.5 7.5 4l5 2L17 4.5v10L12.5 16l-5-2L3 15.5zM7.5 4v10M12.5 6v10',
  '/decide': 'M4 14l4-4 3 3 5-6M12 7h4v4',
};

export function PageIcon({ href, size = 20 }: { href: string; size?: number }) {
  const d = PAGE_ICON_PATHS[href];
  if (!d) return null;
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="flex-none">
      <path d={d} />
    </svg>
  );
}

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

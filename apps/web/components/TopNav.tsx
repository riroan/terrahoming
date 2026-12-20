'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';

/** 맨 위 화면 목록. 화면이 늘면 여기에 한 줄 더한다 */
const PAGES: Array<{ href: string; label: string; hint: string }> = [
  { href: '/', label: '계산기', hint: '이 집 살 수 있나, 대출·돈 마련' },
  { href: '/map', label: '시세 지도', hint: '실거래가·분양 공고 지도' },
  { href: '/decide', label: '살까 말까', hint: '전월세·주식과 비교' },
];

const isOn = (href: string, path: string) => (href === '/' ? path === '/' : path.startsWith(href));

/** 맨 위 메뉴: 왼쪽에 지금 화면 이름, 오른쪽에 햄버거 버튼. 누르면 화면 목록이 펼쳐진다 */
export function TopNav() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const current = PAGES.find((p) => isOn(p.href, path));

  // 화면이 바뀌면 닫는다
  useEffect(() => setOpen(false), [path]);

  // 바깥을 누르거나 Esc면 닫는다 (Esc는 버튼으로 초점을 돌려 준다)
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={box} className="relative z-50 mb-5 flex items-center justify-between gap-3 print:hidden">
      <Link href="/" className="flex min-h-11 items-center gap-2 text-[15px]">
        {/* 앱 아이콘과 같은 집 모양 */}
        <svg aria-hidden width="24" height="24" viewBox="0 0 512 512" className="flex-none">
          <rect width="512" height="512" rx="112" fill="var(--color-brick)" />
          <path d="M256 104 92 236h52v172h224V236h52z" fill="#fff" />
          <rect x="214" y="290" width="84" height="118" rx="10" fill="var(--color-brick)" />
        </svg>
        <span className="-ml-0.5 font-bold text-brick">테라호밍</span>
        {current && current.href !== '/' && <span className="text-mute">· {current.label}</span>}
      </Link>
      <button
        ref={button}
        type="button"
        aria-label="메뉴"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((o) => !o)}
        className="flex size-11 items-center justify-center rounded-xl hover:bg-panel"
      >
        <svg aria-hidden width="22" height="22" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          {open ? <path d="M4 4l10 10M14 4L4 14" /> : <path d="M3 5h12M3 9h12M3 13h12" />}
        </svg>
      </button>
      {open && (
        <nav
          id={listId}
          aria-label="화면"
          className="absolute right-0 top-full mt-2 w-[min(320px,calc(100vw-32px))] rounded-2xl border border-line bg-panel p-2 shadow-lg"
        >
          <ul>
            {PAGES.map((p) => {
              const on = isOn(p.href, path);
              return (
                <li key={p.href}>
                  <Link
                    href={p.href}
                    aria-current={on ? 'page' : undefined}
                    onClick={() => setOpen(false)}
                    className={`flex min-h-12 flex-col justify-center rounded-xl px-4 py-2 ${on ? 'bg-stone' : 'hover:bg-stone/60'}`}
                  >
                    <span className={`text-[15px] ${on ? 'font-bold' : ''}`}>{p.label}</span>
                    <span aria-hidden className="text-[13px] text-mute">{p.hint}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      )}
    </div>
  );
}

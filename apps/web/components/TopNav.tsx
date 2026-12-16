'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** 맨 위 탭: 계산기 / 시세 지도 (지도는 아무것도 입력하지 않아도 바로 본다) / 살까 말까 (전월세·주식과 비교) */
export function TopNav() {
  const path = usePathname();
  const tabs: Array<[string, string]> = [
    ['/', '계산기'],
    ['/map', '시세 지도'],
    ['/decide', '살까 말까'],
  ];
  return (
    <nav aria-label="화면" className="mb-5 flex gap-1 rounded-xl bg-stone p-1 sm:inline-flex print:hidden">
      {tabs.map(([href, label]) => {
        const on = href === '/' ? path === '/' : path.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={on ? 'page' : undefined}
            className={`flex min-h-11 flex-1 items-center justify-center rounded-lg px-2 text-[15px] min-[360px]:px-5 sm:flex-none ${on ? 'bg-panel font-bold shadow-sm' : 'text-mute hover:text-ink'}`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

import type { Metadata, Viewport } from 'next';
import './fonts.css';
import './globals.css';
import { RegisterSW } from '@/components/RegisterSW';
import { UsageTracker } from '@/components/Usage';
import { SessionGuard } from '@/components/SessionGuard';
import { OfflineNote } from '@/components/OfflineNote';
import { DayReload } from '@/components/DayReload';
import { ScrollKeeper } from '@/components/ScrollKeeper';
import { RestFonts } from '@/components/RestFonts';
import { APP_FONT } from '@/lib/fontFiles';
import { DESCRIPTION, OPEN_GRAPH } from '@/lib/share';

export const metadata: Metadata = {
  // 공유 미리보기 이미지의 절대 주소용. 이미지 빌드 때 SITE_URL(예: https://terrahoming.example.com)을 넘긴다
  metadataBase: process.env.SITE_URL ? new URL(process.env.SITE_URL) : undefined,
  title: '테라호밍 · 이 집, 내가 살 수 있을까',
  description: DESCRIPTION,
  openGraph: OPEN_GRAPH,
  twitter: { card: 'summary_large_image' },
  applicationName: '테라호밍',
  appleWebApp: { capable: true, title: '테라호밍', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#e7e4df' },
    { media: '(prefers-color-scheme: dark)', color: '#171513' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // hr-returning: 저장된 조건이나 공유 링크가 있으면 빠른 시작을 그리기 전에 숨긴다
    <html lang="ko" suppressHydrationWarning>
      <head>
        {/* 글꼴 한 파일을 CSS보다 먼저 받기 시작한다 (글자가 바뀌어 보이는 시간을 줄인다) */}
        <link rel="preload" href={APP_FONT} as="font" type="font/woff2" crossOrigin="anonymous" />
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{var k='homeready.pendingHash',h=sessionStorage.getItem(k);if(h&&location.pathname==='/'){sessionStorage.removeItem(k);if(!location.hash)history.replaceState(null,'',location.pathname+location.search+h)}}catch(e){}" +
                "try{if(location.hash.indexOf('#s=')===0||localStorage.getItem('homeready.calculator.v2'))document.documentElement.classList.add('hr-returning')}catch(e){}",
          }}
        />
      </head>
      <body className="font-sans antialiased">
        <ScrollKeeper />
        <DayReload />
        <OfflineNote />
        {children}
        <RegisterSW />
        <RestFonts />
        <UsageTracker />
        <SessionGuard />
      </body>
    </html>
  );
}

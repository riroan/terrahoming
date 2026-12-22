import type { Metadata } from 'next';
import { MapView } from '@/components/MapView';
import { TopNav } from '@/components/TopNav';

export const metadata: Metadata = { title: '시세 지도 | 테라호밍' };

export default function MapPage() {
  return (
    <main className="mx-auto max-w-[1240px] pt-8 pb-[calc(2rem+env(safe-area-inset-bottom))] pl-[max(16px,env(safe-area-inset-left))] pr-[max(16px,env(safe-area-inset-right))] sm:pt-12 [@media(max-height:500px)]:pt-4! sm:pl-[max(2rem,env(safe-area-inset-left))] sm:pr-[max(2rem,env(safe-area-inset-right))]">
      {/* 지도는 상태 확인 → 카카오 SDK → 자료를 차례로 기다린다. 자바스크립트가 준비되기 전에 첫 단계를 시작해 둔다 */}
      <link rel="preload" href="/api/market/status" as="fetch" crossOrigin="anonymous" />
      <link rel="preconnect" href="https://dapi.kakao.com" />
      <TopNav />
      <h1 className="sr-only">시세 지도</h1>
      <MapView />
    </main>
  );
}

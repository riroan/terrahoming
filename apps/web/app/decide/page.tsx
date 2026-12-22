import type { Metadata } from 'next';
import Calculator from '@/components/Calculator';
import { TopNav } from '@/components/TopNav';

export const metadata: Metadata = { title: '살까 말까 | 테라호밍' };

/** 살까 말까: 전월세 vs 매수(비용), 매수 vs 주식(자산). 조건은 계산기와 같은 저장값을 쓴다 */
export default function DecidePage() {
  return (
    <main className="mx-auto max-w-[1240px] pt-8 pb-[calc(6rem+env(safe-area-inset-bottom))] pl-[max(16px,env(safe-area-inset-left))] pr-[max(16px,env(safe-area-inset-right))] sm:pt-12 [@media(max-height:500px)]:pt-4! sm:pl-[max(2rem,env(safe-area-inset-left))] sm:pr-[max(2rem,env(safe-area-inset-right))] lg:pb-12">
      <TopNav />
      <header className="mb-4">
        <h1 className="text-[clamp(26px,4vw,40px)] font-extrabold leading-[1.1] tracking-tight">살까, 빌려 살까</h1>
        <p className="mt-1 text-[15px] text-mute">같은 돈으로 집을 살 때와 전세·월세로 살 때를 비용과 N년 뒤 자산으로 견줘요.</p>
      </header>
      <Calculator view="decide" />
    </main>
  );
}

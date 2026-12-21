import Link from 'next/link';
import { PageIcon, StandalonePage } from '@/components/BrandMark';

const GO = [
  { href: '/', label: '계산기', hint: '이 집 살 수 있나' },
  { href: '/map', label: '시세 지도', hint: '실거래가·분양 공고' },
  { href: '/decide', label: '살까 말까', hint: '전월세·주식과 비교' },
];

export default function NotFound() {
  return (
    <StandalonePage>
      <h1 className="mt-5 text-[clamp(28px,8vw,34px)] font-extrabold leading-tight tracking-tight">찾는 페이지가 없어요</h1>
      <p className="mt-2 text-mute">주소가 바뀌었거나 잘못 입력됐어요. 아래에서 골라 주세요.</p>
      <nav aria-label="화면" className="mt-7 grid gap-2">
        {GO.map((g, i) => (
          <Link
            key={g.href}
            href={g.href}
            className={`flex min-h-14 items-center gap-3 rounded-xl border px-4 ${i === 0 ? 'border-ink bg-ink text-stone' : 'border-line bg-panel hover:bg-stone'}`}
          >
            <PageIcon href={g.href} />
            <span className="mr-auto">
              <b className="block">{g.label}</b>
              <span className={`text-sm ${i === 0 ? 'text-stone/80' : 'text-mute'}`}>{g.hint}</span>
            </span>
            <span aria-hidden>→</span>
          </Link>
        ))}
      </nav>
    </StandalonePage>
  );
}

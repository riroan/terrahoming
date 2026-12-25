import { formatManwon as won, pctBeside, type ComplexAreaStat } from '@terrahoming/engine';

/**
 * 면적별 매매·전세 중앙값 표 (단지 페이지, 지도 단지 카드). 서버 화면에서도 쓰므로 훅을 쓰지 않는다.
 * '16억 2,849만'과 '8억 927만'이 320px에서 나란히 들어가도록 건수는 금액 아래 줄에 둔다
 */
export function AreaTable({ areas, maxPrice = 0, caption }: { areas: ComplexAreaStat[]; maxPrice?: number; caption?: string }) {
  const price = (v: number | null | undefined, n: number | undefined, ok = false) =>
    v != null ? (
      <>
        <span className={ok ? 'font-bold text-ok' : ''}>{won(v)}</span>{' '}
        <span className="block text-xs text-mute">{n}건</span>
      </>
    ) : (
      '–'
    );
  return (
    <table className="num w-full text-sm max-[359px]:text-[13px]">
      {caption && <caption className="whitespace-normal pb-1 text-left text-sm text-mute">{caption}</caption>}
      <thead className="text-xs text-mute">
        <tr>
          <th scope="col" className="py-1 text-left font-normal">전용</th>
          <th scope="col" className="py-1 pl-2 text-right font-normal">매매</th>
          <th scope="col" className="py-1 pl-2 text-right font-normal">전세</th>
          <th scope="col" className="py-1 pl-2 text-right font-normal">전세가율</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {areas.map((a) => (
          <tr key={a.areaM2} className="align-top">
            <th scope="row" className="py-1.5 text-left font-normal">{a.areaM2}㎡</th>
            <td className="py-1.5 pl-2 text-right">{price(a.sale, a.saleCount, a.sale != null && maxPrice > 0 && a.sale <= maxPrice)}</td>
            <td className="py-1.5 pl-2 text-right">{price(a.jeonse, a.jeonseCount)}</td>
            <td className={`py-1.5 pl-2 text-right ${a.sale && a.jeonse && a.jeonse / a.sale >= 0.8 ? 'font-bold text-brick' : ''}`}>
              {a.sale && a.jeonse ? pctBeside((a.jeonse / a.sale) * 100, 80) : '–'}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** 거래 한 줄. 금액이 길면 날짜·면적·층이 항목 사이에서 줄을 바꾼다 (금액과 겹치지 않게) */
export function DealRow({ d, ok = false, className = 'py-2' }: { d: { date: string; areaM2: number; floor: number; price: number }; ok?: boolean; className?: string }) {
  return (
    <li className={`flex items-baseline justify-between gap-2 ${className}`}>
      <span className="min-w-0 whitespace-normal text-mute max-[359px]:text-[13px]">
        <span className="whitespace-nowrap">{d.date.slice(2).replace(/-/g, '.')} ·</span> <span className="whitespace-nowrap">{+d.areaM2.toFixed(1)}㎡ ·</span> <span className="whitespace-nowrap">{d.floor}층</span>
      </span>
      <b className={`flex-none ${ok ? 'text-ok' : ''}`}>{won(d.price)}</b>
    </li>
  );
}

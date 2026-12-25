import { formatManwon as won } from '@terrahoming/engine';

export type SaleTimingValue = 'sellFirst' | 'sold' | 'buyFirst';

/** 갈아타기: 기존 집 판 돈이 언제 들어오나 (일반 매매·분양 일정이 같이 쓴다) */
export function SaleTiming({ saleCash, value, onChange }: { saleCash: number; value: SaleTimingValue; onChange: (v: SaleTimingValue) => void }) {
  return (
    <fieldset className="grid gap-0.5">
      <legend className="mb-1 text-sm text-mute">기존 집 판 돈 {won(saleCash)}은 언제 들어오나요</legend>
      {(
        [
          ['sellFirst', '먼저 팔고 사기 (그 집 잔금 때 받음)'],
          ['sold', '이미 팔아서 돈을 받았어요'],
          ['buyFirst', '먼저 사고 나중에 팔기 (판 돈 빼고 보기)'],
        ] as const
      ).map(([v, t]) => (
        <label key={v} className="flex min-h-11 cursor-pointer items-center gap-2 text-[15px]">
          <input type="radio" name="sale-timing" checked={value === v} onChange={() => onChange(v)} className="h-5 w-5 shrink-0 accent-ink" />
          <span className="min-w-0">{t}</span>
        </label>
      ))}
    </fieldset>
  );
}

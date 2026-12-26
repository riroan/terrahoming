'use client';

import { useMemo } from 'react';
import { formatManwon as won, holdingRulesOn, holdingTax, MARKET_MORTGAGE_RATE, moveUpCompare, type PurchaseInput, type PurchaseResult } from '@terrahoming/engine';
import { setDecideShared, useDecideShared } from '@/lib/decideShared';
import { useKept } from '@/lib/kept';
import { Help, NumberInput, YEARLY_MAX } from './ui';

/** 갈아타기: 지금 집에 계속 살 때와 팔고 새 집으로 옮길 때 n년 뒤 순자산 */
export function MoveUpPanel({ input, result, old, gap }: {
  input: PurchaseInput;
  result: PurchaseResult;
  /** 지금 집. stayCash는 팔지 않을 때 가진 현금 */
  old: { value: number; loan: number; stayCash: number };
  /** 팔고 옮긴 뒤 남는 현금 (모자라면 음수) */
  gap: number;
}) {
  const { growth } = useDecideShared();
  const [years, setYears] = useKept('moveup.years', 10);
  const [extra, setExtra] = useKept('moveup.extra', 0);
  const [oldRate, setOldRate] = useKept('moveup.rate', MARKET_MORTGAGE_RATE.pct);
  const [oldTerm, setOldTerm] = useKept('moveup.term', 20);
  const [returnPct, setReturn] = useKept('rent.opportunity', 3);
  const r = useMemo(() => {
    const tax = (k: number, price: number) => holdingTax(price, undefined, holdingRulesOn(undefined, k), { resident: true, holdYears: k }).total;
    return moveUpCompare(
      { value: old.value, loan: old.loan, ratePct: oldRate, termYears: oldTerm, growthPct: growth, cash: Math.max(0, old.stayCash), holdingTax: tax },
      { value: result.price, loan: result.loan, ratePct: input.ratePct, termYears: result.termYears, growthPct: growth + extra, cash: Math.max(0, gap), holdingTax: tax },
      { years, returnPct },
    );
  }, [input, result, old.value, old.loan, old.stayCash, gap, growth, extra, oldRate, oldTerm, years, returnPct]);
  const moveWins = r.moveAdvantage >= 0;
  const dMonthly = Math.round(r.move.firstMonthly) - Math.round(r.stay.firstMonthly);
  const need = r.breakEvenGrowthPct;
  const rows: Array<[string, number, number]> = [
    ['집값', r.stay.value, r.move.value],
    ['남은 대출', -r.stay.balance, -r.move.balance],
    ['모은 돈', r.stay.savings, r.move.savings],
  ];
  const cell = (v: number) => (Math.round(v) < 0 ? `−${won(-v)}` : won(v));
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="grid grid-cols-2 content-start items-end gap-x-2 gap-y-3">
        <NumberInput id="mu-years" label="살 기간" unit="년" value={years} step={1} onChange={(v) => setYears(Math.max(1, Math.min(30, Math.round(v))))} />
        <NumberInput id="mu-growth" max={YEARLY_MAX} label="집값 연 상승률" unit="%" value={growth} step={0.5} min={-10} onChange={(v) => setDecideShared({ growth: v })} />
        <NumberInput id="mu-extra" max={YEARLY_MAX} label="새 집이 더 오르면" unit="%p" value={extra} step={0.5} min={-10} onChange={setExtra} />
        <NumberInput id="mu-return" max={YEARLY_MAX} label="내 돈 수익률" unit="%" value={returnPct} step={0.5} onChange={setReturn} />
        {old.loan > 0 && <NumberInput id="mu-rate" max={YEARLY_MAX} label="지금 대출 금리" unit="%" value={oldRate} step={0.1} onChange={setOldRate} />}
        {old.loan > 0 && <NumberInput id="mu-term" label="남은 대출 기간" unit="년" value={oldTerm} step={1} onChange={(v) => setOldTerm(Math.max(1, Math.min(50, Math.round(v))))} />}
      </div>
      <div>
        <p className="flex items-center gap-0.5 text-sm text-mute">
          {years}년 뒤 순자산
          <Help term="지금 집과 새 집 비교">순자산은 집값에서 남은 대출을 빼고 모은 돈을 더한 값이에요. 달마다 덜 나가는 쪽이 그 차이를 모아 굴린다고 봤어요. 옮길 때 드는 양도세·중개보수·취득세는 넣었고, {years}년 뒤에 집을 파는 세금은 넣지 않았어요.</Help>
        </p>
        <p className="text-[clamp(26px,3.6vw,40px)] font-extrabold leading-tight">
          {moveWins ? '갈아타는 쪽이' : '지금 집이'} <span className="num text-brick">{won(Math.abs(r.moveAdvantage))}원</span> 많아요
        </p>
        {need !== null && (
          <p className="mt-2 text-[15px]">
            새 집이 매년 <b className="num">{Math.abs(need).toFixed(Math.abs(need - growth - extra) < 0.05 ? 2 : 1)}%</b> {need < 0 ? '넘게 내리지만 않으면' : '넘게 오르면'} 갈아타는 쪽이 나아요 (지금 집은 매년 {growth}%).
          </p>
        )}
        {gap < 0 && (
          <p className="mt-2 border-l-[3px] border-brick bg-brick-soft px-3 py-1.5 text-sm" role="note">
            지금 현금으로는 새 집({won(result.price)})을 사기에 {won(-gap)} 모자라요. 그 돈이 있다고 보고 비교해서 갈아타는 쪽이 그만큼 좋게 나와요.
          </p>
        )}
        <table className="mt-4 w-full border-collapse text-sm">
          <thead>
            <tr className="border-b-2 border-ink text-right text-[13px] text-mute">
              <th className="py-1.5 text-left">{years}년 뒤</th>
              <th className="py-1.5">지금 집</th>
              <th className="py-1.5">새 집</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([k, a, b]) => (
              <tr key={k} className="border-b border-line">
                <td className="py-1.5">{k}</td>
                <td className="num py-1.5 text-right">{cell(a)}</td>
                <td className="num py-1.5 text-right">{cell(b)}</td>
              </tr>
            ))}
            <tr className="border-b border-line font-bold">
              <td className="py-1.5">순자산</td>
              <td className="num py-1.5 text-right">{cell(r.stay.net)}</td>
              <td className="num py-1.5 text-right">{cell(r.move.net)}</td>
            </tr>
          </tbody>
        </table>
        <p className="mt-3 text-sm">
          매달 나가는 돈은 {won(r.stay.firstMonthly)}에서 <b className="num">{won(r.move.firstMonthly)}</b>{Math.abs(dMonthly) >= 1 && <>으로 {won(Math.abs(dMonthly))} {dMonthly > 0 ? '늘어요' : '줄어요'}</>} (원리금 + 보유세).
        </p>
      </div>
    </div>
  );
}

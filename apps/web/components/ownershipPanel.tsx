'use client';

import { useMemo } from 'react';
import { formatManwon as won, GIFT_2026, holdingRulesOn, ownershipCompare, taxRulesOn, type PurchaseInput, type PurchaseResult } from '@terrahoming/engine';
import { setDecideShared, useDecideShared } from '@/lib/decideShared';
import { useKept } from '@/lib/kept';
import { Check, savedHoldingAge, useAssessedRatio } from './panels2';
import { Help, MoneyInput, NumberInput, Select, YEARLY_MAX } from './ui';

const LOAN_BY = { me: 0, both: 50, spouse: 100 } as const;
type LoanBy = keyof typeof LOAN_BY;

/** 부부가 한 채를 살 때 한 사람 이름으로 살지 나눠 가질지: n년 동안 내는 세금 비교 */
export function OwnershipPanel({ input, result }: { input: PurchaseInput; result: PurchaseResult }) {
  const [share, setShare] = useKept('names.share', 50);
  const [spouseCash, setSpouseCash] = useKept('names.spouseCash', 0);
  const [loanBy, setLoanBy] = useKept<LoanBy>('names.loanBy', 'both', ['me', 'both', 'spouse']);
  const [years, setYears] = useKept('names.years', 10);
  const [resident, setResident] = useKept('holding.resident', true);
  const [, , ratio] = useAssessedRatio(result.price);
  const { growth } = useDecideShared();
  const x = useMemo(() => {
    const now = new Date();
    return ownershipCompare({
      price: result.price, costs: result.costs.total - result.costs.interior - result.costs.moving, loan: result.loan, sharePct: share, spouseCash, spouseLoanPct: LOAN_BY[loanBy], years, priceGrowthPct: growth,
      assessedRatioPct: ratio, resident, adjusted: input.region === 'regulated', age: savedHoldingAge() ?? undefined,
      holdingRules: (k) => holdingRulesOn(now, k), saleRules: taxRulesOn(new Date(now.getFullYear() + years, now.getMonth(), now.getDate())),
    });
  }, [result, share, spouseCash, loanBy, years, growth, ratio, resident, input.region]);
  const { single, joint } = x;
  const saves = Math.round(joint.total) - Math.round(single.total);
  const same = Math.abs(saves) < 1;
  const spouse6 = GIFT_2026.deduction.spouse;
  const rows: Array<[string, number, number]> = [
    ['보유세', single.holding, joint.holding],
    ['팔 때 양도세', single.sale, joint.sale],
    ['배우자 증여세', single.gift.tax, joint.gift.tax],
  ];
  const g = joint.gift;
  const notes: Array<{ bad?: boolean; title: string; body: string }> = [
    ...(g.amount >= 1
      ? [{
          bad: g.tax > 0,
          title: g.toSpouse ? `공동명의면 내가 ${won(g.amount)}을 대신 내는 셈` : `공동명의여도 배우자가 ${won(g.amount)}을 더 내는 셈`,
          body: g.tax > 0 ? `부부 사이는 10년에 ${won(spouse6)}까지만 증여세가 없어요. 지분을 낸 돈에 맞추면 줄어요.` : `부부 사이는 10년에 ${won(spouse6)}까지 증여세가 없어요. 신고해 두면 자금 출처를 설명하기 쉬워요.`,
        }]
      : []),
    ...(single.gift.amount >= 1 && single.gift.tax > 0 ? [{ bad: true, title: `내 이름으로만 사면 배우자가 ${won(single.gift.amount)}을 주는 셈`, body: `10년에 ${won(spouse6)}을 넘는 만큼 증여세가 나와요.` }] : []),
    { title: '명의는 계약할 때 정하세요', body: '나중에 배우자에게 지분을 넘기면 증여로 보고 취득세를 새로 내요.' },
    { title: '공동명의면 둘이 함께 움직여요', body: '대출받을 때도 팔 때도 두 사람의 동의와 서류가 있어야 해요.' },
  ];
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="grid content-start gap-3">
        <NumberInput id="nm-share" label="배우자 지분" unit="%" value={share} step={10} max={100} onChange={(v) => setShare(Math.max(0, Math.min(100, Math.round(v))))} />
        <MoneyInput id="nm-cash" label="집값에 보태는 배우자 돈" value={spouseCash} onChange={setSpouseCash} steps={[1_000, 5_000]} />
        {result.loan > 0 && <Select id="nm-loan" label="대출은 누가 갚나" value={loanBy} onChange={(v) => setLoanBy(v as LoanBy)} options={[['both', '둘이 반씩'], ['me', '나 혼자'], ['spouse', '배우자 혼자']]} />}
        <div className="grid grid-cols-2 gap-3">
          <NumberInput id="nm-years" label="파는 때" unit="년 뒤" value={years} step={1} onChange={(v) => setYears(Math.max(1, Math.min(30, Math.round(v))))} />
          <NumberInput id="nm-growth" max={YEARLY_MAX} label="집값 상승률" unit="%/년" value={growth} step={0.5} min={-20} onChange={(v) => setDecideShared({ growth: v })} />
        </div>
        <Check id="nm-res" label="들어가 살아요" checked={resident} onChange={setResident} />
      </div>
      <div>
        <p className="flex items-center gap-0.5 text-sm text-mute">
          {years}년 동안 내는 세금
          <Help term="단독·공동명의 비교 기준">
            취득세와 재산세는 집 전체로 매겨 명의와 상관없이 같아요. 공동명의 종부세는 각자 내는 방식과 한 사람 이름으로 보는 특례 중 적은 쪽이에요. 2027년부터 종부세·양도세가 바뀐 것으로 계산하고, 시행령 전이라 추정이에요. 10년 안에 배우자에게 이미 준 돈은 넣지 않았어요.
          </Help>
        </p>
        <p className="text-[clamp(26px,4vw,40px)] font-extrabold leading-tight">
          {same ? '명의가 달라도 세금은 같아요' : <>{saves < 0 ? '공동명의가' : '단독명의가'} <span className="num">{won(Math.abs(saves))}</span> 적어요</>}
        </p>
        <p className="mt-1 text-sm text-mute">{years}년 뒤 집값은 {won(x.salePrice)}으로 봤어요.</p>
        <table className="mt-4 w-full border-collapse text-sm">
          <thead>
            <tr className="border-b-2 border-ink text-right text-[13px] text-mute">
              <th className="py-1.5 text-left font-normal"><span className="sr-only">항목</span></th>
              <th scope="col" className="py-1.5">단독</th>
              <th scope="col" className="py-1.5">공동</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([k, a, b]) => (
              <tr key={k} className="border-b border-line">
                <th scope="row" className="py-1.5 text-left font-normal">{k}</th>
                <td className="num py-1.5 pl-2 text-right">{won(a)}</td>
                <td className="num py-1.5 pl-3 text-right">{won(b)}</td>
              </tr>
            ))}
            <tr className="font-bold">
              <th scope="row" className="py-1.5 text-left">합계</th>
              <td className={`num py-1.5 pl-2 text-right ${!same && saves > 0 ? 'text-ok' : ''}`}>{won(single.total)}</td>
              <td className={`num py-1.5 pl-3 text-right ${!same && saves < 0 ? 'text-ok' : ''}`}>{won(joint.total)}</td>
            </tr>
          </tbody>
        </table>
        <ul className="mt-4 grid gap-2 text-sm" aria-label="명의를 정할 때 확인할 것">
          {notes.map((n) => (
            <li key={n.title} className={`border-l-[3px] px-3 py-1 ${n.bad ? 'border-brick bg-brick-soft' : 'border-line'}`}>
              <b className="block">{n.title}</b>
              {n.body}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

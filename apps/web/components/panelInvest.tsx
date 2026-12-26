'use client';

import { useEffect, useMemo, useState } from 'react';
import { buyVsInvest, buyVsInvestBreakEven, comma, formatManwon as won, INVEST_TAX, holdingRulesOn, taxRulesOn, type TaxRulesAt, type BuyVsInvestInput, type InvestAccount, type PurchaseInput, type PurchaseResult } from '@terrahoming/engine';
import { Help, LineChart, MoneyInput, NumberInput, Select, YEARLY_MAX } from './ui';
import { useDecideShared } from '@/lib/decideShared';
import { useKept } from '@/lib/kept';
import { yearEndProfile } from '@/lib/yearEndProfile';
import { useAssessedRatio } from './panels2';

/* ───────── 매수 vs 주식 ───────── */
const KEY = 'homeready.buyinvest.v1';
const YEARS = [5, 10, 20, 30] as const;
/** 주식 수익률 예시 (사용자가 고르는 참고값일 뿐, 기본값은 사용자가 정한다) */
const PRESETS: Array<[string, number]> = [['예금 수준', 3], ['보수적', 5], ['지수 장기 평균', 7]];
const ACCOUNTS: ReadonlyArray<readonly [InvestAccount, string]> = [
  ['overseas', '해외주식 (일반 계좌)'],
  ['isa', 'ISA'],
  ['domestic', '국내주식'],
];
/** 지금 샀을 때 적용되는 세금 규칙: m개월 뒤에 팔 때와 k번째 보유세 (양도세·종부세가 2027~2029년에 차례로 바뀐다) */
const lawAt: TaxRulesAt = {
  sale: (m) => {
    const d = new Date();
    return taxRulesOn(new Date(d.getFullYear(), d.getMonth() + m, 1));
  },
  holding: (k) => holdingRulesOn(undefined, k),
};

interface Saved { years: number; growth: number; stock: number; account: InvestAccount; wolse: boolean; deposit: number | null; rent: number; jeonseRate: number; rentGrowth: number; /** 매달 쓸 수 있는 돈 (null이면 두 쪽 첫 달 주거비 중 큰 쪽) */ budget: number | null; budgetGrowth: number }
const DEFAULTS: Saved = { years: 10, growth: 3, stock: 7, account: 'overseas', wolse: false, deposit: null, rent: 0, jeonseRate: 4, rentGrowth: 2, budget: null, budgetGrowth: 3 };

/** 표에 넣을 짧은 차이: +1.2억, −3,200만 */
const signed = (v: number) => {
  const a = Math.abs(v);
  if (a < 50) return '0만'; // 100만 단위로 반올림해 0이면 부호를 붙이지 않는다
  return `${v >= 0 ? '+' : '−'}${a >= 10_000 ? `${+(a / 10_000).toFixed(1)}억` : `${comma(Math.round(a / 100) * 100)}만`}`;
};

export function BuyVsInvestPanel({ input, result, prefill, linked = false, onUseMax, dualIncome = false, lowerIncome }: {
  input: PurchaseInput;
  result: PurchaseResult;
  /** 지도·실거래가에서 고른 같은 단지 전세 (있으면 보증금 처음 값으로) */
  prefill?: { deposit: number; monthlyRent: number };
  /** '살까 말까'에서 위 '전월세 vs 매수'와 보증금·월세·전세대출 금리·집값 상승률을 같이 쓴다 (이 칸들은 숨긴다) */
  linked?: boolean;
  /** 현금이 모자랄 때 '살 수 있는 최대 매매가'로 바꿔 비교한다 */
  onUseMax?: () => void;
  /** 맞벌이 (연말정산은 적은 쪽 소득을 모르면 반씩 번다고 본다) */
  dualIncome?: boolean;
  lowerIncome?: number;
}) {
  const [own, setV] = useState<Saved>(DEFAULTS);
  const shared = useDecideShared();
  const [stay] = useKept('rent.stay', false);
  const [ratio, , ownRatio] = useAssessedRatio(result.price);
  const v: Saved = linked
    ? { ...own, growth: shared.growth, wolse: shared.monthlyRent > 0, rent: shared.monthlyRent, jeonseRate: shared.jeonseRate, deposit: shared.deposit }
    : own;
  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null;
      if (s && typeof s === 'object') {
        const num = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) ? x : d);
        setV({
          years: YEARS.includes(s.years as (typeof YEARS)[number]) ? (s.years as number) : DEFAULTS.years,
          growth: num(s.growth, DEFAULTS.growth),
          stock: num(s.stock, DEFAULTS.stock),
          account: ACCOUNTS.some(([k]) => k === s.account) ? (s.account as InvestAccount) : DEFAULTS.account,
          wolse: typeof s.wolse === 'boolean' ? s.wolse : DEFAULTS.wolse,
          deposit: typeof s.deposit === 'number' && s.deposit >= 0 ? s.deposit : null,
          rent: Math.max(0, num(s.rent, 0)),
          jeonseRate: num(s.jeonseRate, DEFAULTS.jeonseRate),
          rentGrowth: num(s.rentGrowth, DEFAULTS.rentGrowth),
          budget: typeof s.budget === 'number' && s.budget > 0 ? s.budget : null,
          budgetGrowth: num(s.budgetGrowth, DEFAULTS.budgetGrowth),
        });
      }
    } catch {
      /* 무시 */
    }
  }, []);
  const set = <K extends keyof Saved>(k: K, x: Saved[K]) => {
    const next = { ...own, [k]: x };
    setV(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* 무시 */
    }
  };
  // 보증금: 직접 넣은 값 → 가져온 같은 단지 전세 → 집값의 55%
  const deposit = v.deposit ?? (prefill && prefill.monthlyRent === 0 ? prefill.deposit : Math.round((result.price * 0.55) / 1000) * 1000);
  const basePlan: BuyVsInvestInput = useMemo(
    () => ({
      years: v.years,
      priceGrowthPct: v.growth,
      stockReturnPct: v.stock,
      account: v.account,
      cash: input.cash,
      ratePct: input.ratePct,
      deposit,
      monthlyRent: v.wolse ? v.rent : 0,
      jeonseLoanRatePct: v.jeonseRate,
      rentGrowthPct: v.rentGrowth,
      extraMonthlyCost: 0,
      adjustedAtPurchase: input.region === 'regulated',
      assessedRatioPct: ownRatio,
      yearEnd: shared.yearEnd ? yearEndProfile(input, result, ratio, { dualIncome, lowerIncome }) : undefined,
    }),
    [v, input, result, ratio, ownRatio, shared.yearEnd, dualIncome, lowerIncome, deposit],
  );
  // 첫 달 주거비 (쓸 수 있는 돈 처음 값과 안내용)
  const first = useMemo(() => buyVsInvest(result, { ...basePlan, years: 1 }, lawAt).firstMonth, [result, basePlan]);
  const autoBudget = Math.ceil(Math.max(first.buy, first.invest) / 10) * 10;
  const budget = v.budget ?? autoBudget;
  const plan = useMemo(() => ({ ...basePlan, monthlyBudget: budget, budgetGrowthPct: v.budgetGrowth }), [basePlan, budget, v.budgetGrowth]);
  const x = useMemo(() => buyVsInvest(result, plan, lawAt), [result, plan]);
  const be = useMemo(
    () => ({ stock: buyVsInvestBreakEven(result, plan, 'stockReturnPct', lawAt), growth: buyVsInvestBreakEven(result, plan, 'priceGrowthPct', lawAt) }),
    [result, plan],
  );
  // 민감도: 집값 상승률 ±2%p × 주식 수익률 ±2%p
  const grid = useMemo(
    () => [v.growth - 2, v.growth, v.growth + 2].map((g) => [v.stock - 2, v.stock, v.stock + 2].map((s) => buyVsInvest(result, { ...plan, priceGrowthPct: g, stockReturnPct: s }, lawAt).buyAdvantage)),
    [result, plan, v.growth, v.stock],
  );
  const buyWins = x.buyAdvantage >= 0;
  const fmtPct = (p: number) => `${p <= -0.05 ? '−' : ''}${+Math.abs(p).toFixed(1)}%`;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="grid content-start gap-3">
        <div className="grid grid-cols-2 items-end gap-2">
          {!linked && <NumberInput id="bvi-growth" max={YEARLY_MAX} label="집값 연 상승" unit="%" value={v.growth} step={0.5} onChange={(n) => set('growth', n)} />}
          <NumberInput id="bvi-stock" max={YEARLY_MAX} label="주식 연 수익률" unit="%" value={v.stock} step={0.5} onChange={(n) => set('stock', n)}
            help={<Help term="주식 수익률">배당을 다시 넣는다고 보는 연평균 수익률이에요.</Help>} />
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="주식 수익률 예시">
          {PRESETS.map(([label, p]) => (
            <button key={label} type="button" aria-pressed={v.stock === p} onClick={() => set('stock', p)} className={`min-h-9 rounded-full border px-3 text-[13px] ${v.stock === p ? 'border-ink bg-ink text-stone' : 'border-line'}`}>
              {label} {p}%
            </button>
          ))}
        </div>
        <div>
          <p className="mb-1 text-sm text-mute">비교 기간</p>
          <div className="flex gap-1.5" role="group" aria-label="비교 기간">
            {YEARS.map((y) => (
              <button key={y} type="button" aria-pressed={v.years === y} onClick={() => set('years', y)} className={`min-h-10 flex-1 rounded-lg border text-sm ${v.years === y ? 'border-ink bg-ink text-stone font-bold' : 'border-line'}`}>
                {y}년
              </button>
            ))}
          </div>
        </div>
        <Select id="bvi-account" label="주식 계좌" value={v.account} options={ACCOUNTS} onChange={(a) => set('account', a)}
          help={<Help term="주식 계좌 세금">해외주식 일반 계좌는 이익에서 연 {won(INVEST_TAX.overseas.deduction)}을 빼고 {INVEST_TAX.overseas.ratePct}%, ISA는 이익 {won(INVEST_TAX.isa.exempt)}까지 비과세·넘는 부분 {INVEST_TAX.isa.ratePct}%(납입은 연 {won(INVEST_TAX.isa.annualLimit)}, 못 채운 한도 이월, 총 {won(INVEST_TAX.isa.totalLimit)}까지이고 넘는 돈은 일반 계좌로 봐요), 국내주식은 양도세가 없다고 봐요. 마지막에 한 번 판다고 계산해요.</Help>} />
        {linked ? (
          <p className="text-sm text-mute">
            {v.wolse ? `월세 ${won(deposit)}/${won(v.rent)}` : `전세 ${won(deposit)}`} · 집값 연 {+v.growth.toFixed(1)}% · 전세대출 {+v.jeonseRate.toFixed(2)}%: {stay ? '새 집과 같은 집에 전월세로 살 때' : <>위 &lsquo;전월세 vs 매수&rsquo;와 같아요</>}
          </p>
        ) : (
          <>
        <div>
          <p className="mb-1 text-sm text-mute">집을 안 사면 사는 곳</p>
          <div className="flex gap-1.5" role="group" aria-label="집을 안 사면 사는 곳">
            {([[false, '전세'], [true, '월세']] as const).map(([w, label]) => (
              <button key={label} type="button" aria-pressed={v.wolse === w} onClick={() => set('wolse', w)} className={`min-h-10 flex-1 rounded-lg border text-sm ${v.wolse === w ? 'border-ink bg-ink text-stone font-bold' : 'border-line'}`}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <MoneyInput id="bvi-deposit" label={v.wolse ? '보증금' : '전세금'} value={deposit} onChange={(n) => set('deposit', n)} steps={[1000, 5000]} />
        {v.wolse && <MoneyInput id="bvi-rent" label="월세" value={v.rent} onChange={(n) => set('rent', n)} steps={[10, 50]} />}
          </>
        )}
        <MoneyInput
          id="bvi-budget"
          label="매달 쓸 수 있는 돈"
          value={budget}
          onChange={(n) => set('budget', n > 0 ? n : null)} // 0이나 비우면 자동(첫 달 주거비 중 큰 쪽)
          steps={[10, 50]}
          help={<Help term="매달 쓸 수 있는 돈">주거비와 저축에 쓰는 돈이에요. 두 쪽 다 이 돈에서 주거비를 내고 남는 돈을 같은 주식에 넣어요. 처음 값은 두 쪽 첫 달 주거비 중 큰 쪽이에요.</Help>}
        />
        <p className="-mt-2 text-[13px] text-mute">
          첫 달: 집을 사면 원리금·보유세 {won(Math.round(first.buy))} → 주식 {budget - first.buy >= 0 ? won(Math.round(budget - first.buy)) : `−${won(Math.round(first.buy - budget))}(꺼냄)`} · {v.wolse ? '월세' : '전세'}면 {v.wolse ? '월세·이자' : '이자'} {won(Math.round(first.invest))} → 주식 {budget - first.invest >= 0 ? won(Math.round(budget - first.invest)) : `−${won(Math.round(first.invest - budget))}(꺼냄)`}
        </p>
        <NumberInput id="bvi-bg" max={YEARLY_MAX} label="해마다 늘리기" unit="%" value={v.budgetGrowth} step={0.5} onChange={(n) => set('budgetGrowth', n)} />
        <details className="text-sm">
          <summary className="flex min-h-11 cursor-pointer items-center text-mute">{linked ? '주거비 상승' : '전세대출 금리·주거비 상승'}</summary>
          <div className="grid grid-cols-2 items-end gap-2 pb-2">
            {!linked && <NumberInput id="bvi-jrate" max={YEARLY_MAX} label="전세대출 금리" unit="%" value={v.jeonseRate} step={0.25} onChange={(n) => set('jeonseRate', n)} />}
            <NumberInput id="bvi-rg" max={YEARLY_MAX} label="주거비 연 상승" unit="%" value={v.rentGrowth} step={0.5} onChange={(n) => set('rentGrowth', n)} />
          </div>
        </details>
      </div>

      <div>
        {x.shortfall > 0 ? (
          <div className="grid justify-items-start gap-3 rounded-xl bg-stone p-4">
            <p className="text-[15px]" role="status">
              이 집을 사려면 현금이 <b className="num">{won(x.shortfall)}</b> 모자라요.
            </p>
            {onUseMax && (
              <button type="button" onClick={onUseMax} className="min-h-11 rounded-lg bg-ink px-4 text-[15px] font-bold text-stone print:hidden">
                살 수 있는 집값으로 비교
              </button>
            )}
          </div>
        ) : (
          <>
            <p className="text-sm text-mute">{v.years}년 뒤 순자산 (세금·비용을 빼고 판다고 볼 때)</p>
            <div className="mt-1 grid grid-cols-2 gap-3">
              <div className={`rounded-xl border p-3 ${buyWins ? 'border-ink' : 'border-line'}`}>
                <p className="text-sm text-mute">집을 산다</p>
                <p className="num whitespace-normal break-keep text-[clamp(20px,3vw,30px)] font-extrabold leading-tight">{won(Math.round(x.buy.net / 100) * 100)}</p>
              </div>
              <div className={`rounded-xl border p-3 ${!buyWins ? 'border-ink' : 'border-line'}`}>
                <p className="text-sm text-mute">{v.wolse ? '월세' : '전세'} 살며 주식</p>
                <p className="num whitespace-normal break-keep text-[clamp(20px,3vw,30px)] font-extrabold leading-tight">{won(Math.round(x.invest.net / 100) * 100)}</p>
              </div>
            </div>
            <p className="mt-2 text-[15px]" role="status">
              <b>{buyWins ? '집을 사는 쪽' : '주식 쪽'}이 {won(Math.round(Math.abs(x.buyAdvantage) / 100) * 100)} 많아요.</b>{' '}
              {x.crossYear === null ? (x.points.slice(1).some((p) => p.buy > p.invest) ? '중간에는 매수가 앞서는 때도 있어요.' : '기간 안에는 매수가 앞서지 못해요.') : x.crossYear <= 1 ? '' : `${x.crossYear}년째부터 매수가 앞서요.`}
            </p>
            <ul className="mt-1 grid gap-0.5 text-sm text-mute">
              {/* 매수 쪽도 주식을 가지므로 방향은 엔진이 알려 준다 */}
              {be.growth !== null && <li>집값이 연 <b className="num text-ink">{fmtPct(be.growth.at)}</b>보다 {be.growth.buyAbove ? '더 오르면 매수가' : '덜 오르면 매수가'} 유리해요 (주식 {fmtPct(v.stock)}일 때).</li>}
              {be.stock !== null && <li>주식이 연 <b className="num text-ink">{fmtPct(be.stock.at)}</b>보다 {be.stock.buyAbove ? '더 벌면 오히려 매수가 (남는 돈도 주식에 넣어서)' : '더 벌면 주식이'} 유리해요 (집값 {fmtPct(v.growth)}일 때).</li>}
            </ul>

            <div className="mt-4">
              <LineChart
                xLabels={x.points.map((p) => (p.year === 0 ? '지금' : `${p.year}년`))}
                format={(n) => won(n)}
                series={[
                  { label: '집을 산다', values: x.points.map((p) => p.buy), color: 'var(--color-brick)' },
                  { label: '주식', values: x.points.map((p) => p.invest), color: 'var(--color-ink)', dashed: true },
                ]}
              />
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="num w-full text-[13px] sm:text-sm">
                <caption className="pb-1 text-left text-mute">
                  {v.years}년 뒤 차이 (매수가 많으면 +)
                </caption>
                <thead className="text-xs text-mute">
                  <tr>
                    <th scope="col" className="text-left font-normal">집값 \ 주식</th>
                    {[v.stock - 2, v.stock, v.stock + 2].map((s) => (
                      <th key={s} scope="col" className="pl-2 text-right font-normal">{fmtPct(s)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[v.growth - 2, v.growth, v.growth + 2].map((g, gi) => (
                    <tr key={g}>
                      <th scope="row" className="py-0.5 text-left font-normal text-mute">{fmtPct(g)}</th>
                      {grid[gi]!.map((d, si) => (
                        <td key={si} className={`pl-2 text-right ${gi === 1 && si === 1 ? 'font-bold' : ''} ${d >= 0 ? 'text-ok' : 'text-brick'}`}>{signed(d)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <details className="mt-3 text-sm">
              <summary className="flex min-h-11 cursor-pointer items-center font-bold">어떻게 계산했나</summary>
              <div className="grid gap-3 sm:grid-cols-2">
                <dl className="num grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5">
                  <dt className="col-span-2 font-bold">집을 산다</dt>
                  <dt className="text-mute">{v.years}년 뒤 집값</dt><dd className="text-right">{won(Math.round(x.buy.salePrice))}</dd>
                  <dt className="text-mute">남은 대출</dt><dd className="text-right">−{won(Math.round(x.buy.loanLeft))}</dd>
                  <dt className="text-mute">양도세·매도 중개보수</dt><dd className="text-right">−{won(Math.round(x.buy.saleCost))}</dd>
                  <dt className="text-mute">낸 이자</dt><dd className="text-right">{won(Math.round(x.buy.interestPaid))}</dd>
                  <dt className="text-mute">낸 보유세</dt><dd className="text-right">{won(Math.round(x.buy.holdingTaxPaid))}</dd>
                  <dt className="text-mute">{result.middleInterest > 0 ? '취득세·중도금 이자 등' : '취득세·중개보수 등'}</dt><dd className="text-right">{won(Math.round(x.buy.oneTime))}</dd>
                  {x.buy.refund >= 1 && (<><dt className="text-mute">연말정산 환급</dt><dd className="text-right">{won(Math.round(x.buy.refund))}</dd></>)}
                  {x.buy.stockIn > 0 && (
                    <>
                      <dt className="text-mute">남는 돈 주식 (세후)</dt><dd className="text-right">{won(Math.round(x.buy.stockValue - x.buy.stockTax))}</dd>
                    </>
                  )}
                </dl>
                <dl className="num grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5">
                  <dt className="col-span-2 font-bold">{v.wolse ? '월세' : '전세'} 살며 주식</dt>
                  <dt className="text-mute">주식에 넣은 돈</dt><dd className="text-right">{won(Math.round(x.invest.stockIn))}</dd>
                  <dt className="text-mute">주식 평가액</dt><dd className="text-right">{won(Math.round(x.invest.stockValue))}</dd>
                  <dt className="text-mute">주식 세금</dt><dd className="text-right">−{won(Math.round(x.invest.stockTax))}</dd>
                  {x.invest.overflowIn > 0 && (<><dt className="text-mute">ISA 한도 넘어 일반 계좌로</dt><dd className="text-right">{won(Math.round(x.invest.overflowIn))}</dd></>)}
                  <dt className="text-mute">돌려받을 보증금</dt><dd className="text-right">{won(Math.round(x.invest.depositBack))}</dd>
                  {x.invest.jeonseLoan > 0 && (<><dt className="text-mute">갚을 전세대출</dt><dd className="text-right">−{won(Math.round(x.invest.jeonseLoan))}</dd></>)}
                  {x.invest.rentPaid > 0 && (<><dt className="text-mute">낸 월세</dt><dd className="text-right">{won(Math.round(x.invest.rentPaid))}</dd></>)}
                  {x.invest.loanInterest > 0 && (<><dt className="text-mute">낸 전세대출 이자</dt><dd className="text-right">{won(Math.round(x.invest.loanInterest))}</dd></>)}
                  {x.invest.refund >= 1 && (<><dt className="text-mute">연말정산 환급</dt><dd className="text-right">{won(Math.round(x.invest.refund))}</dd></>)}
                </dl>
              </div>
              <p className="mt-2 text-[13px] text-mute">
                두 쪽 다 매달 쓸 수 있는 돈(해마다 {v.budgetGrowth}%씩 늘림)에서 주거비를 내고 남는 돈을 같은 수익률의 주식에 넣어요. 매수는 대출 원리금·보유세, 전월세는 월세·전세대출 이자가 주거비예요. 주거비가 더 크면 주식에서 꺼내 내고, 그래도 모자라면 빚으로 보고 순자산에서 빼요. 집을 사고 남는 현금도 같은 주식에 넣어요.
                보증금은 2년마다 주거비 상승률만큼 올려 주식에서 꺼내 내요. 매수 쪽은 {v.years}년 뒤 판다고 보고 1주택 비과세 요건(보유·거주)을 따져 양도세를 빼요.
              </p>
            </details>
            <p className="mt-3 border-l-[3px] border-line px-3 py-1 text-[13px] text-mute">
              참고용 계산이에요. 주식은 해마다 크게 출렁이고, 집은 살 곳이라는 쓰임새가 있지만 쉽게 팔 수 없어요. 대출 한도는 지금 규칙, 세금은 앞으로 바뀌기로 정해진 것까지 넣은 기준이에요.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

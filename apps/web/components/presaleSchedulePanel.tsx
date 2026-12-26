'use client';

import { useEffect, useMemo, useState } from 'react';
import { DEAL_RULES, formatManwon as won, calcPurchase, maxPresalePrice, presaleSchedule, type MiddleWay, type PresaleStep, type PurchaseInput, type PurchaseResult, type RuleSet, withBankLoan } from '@terrahoming/engine';
import { useKept } from '@/lib/kept';
import { pctMonthlySaving } from '@/lib/monthlySaving';
import { presaleDays, usePresaleTerms } from '@/lib/presaleTerms';
import { downloadIcs, type DayEvent } from './ics';
import { addDays as addDealDays, loadDealDates, saveDealDates } from '@/lib/dealDates';
import { SaleTiming, type SaleTimingValue } from './SaleTiming';
import { Help, NumberInput, Select } from './ui';

const WAYS: ReadonlyArray<readonly [MiddleWay, string]> = [
  ['deferred', '이자후불제 대출'],
  ['free', '무이자 대출'],
  ['monthly', '이자를 매달 내는 대출'],
  ['cash', '내 돈으로'],
];
const isWeekend = (d: Date) => d.getDay() === 0 || d.getDay() === 6;
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayKo = (d: Date) => `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}(${'일월화수목금토'[d.getDay()]})`;
const monthKo = (d: Date) => `${d.getFullYear()}. ${d.getMonth() + 1}.`;
const paidWith = (s: PresaleStep) => [s.fromLoan > 0 && `대출 ${won(s.fromLoan)}`, (s.fromCash > 0.5 || s.fromLoan <= 0) && `내 돈 ${won(s.fromCash)}`].filter(Boolean).join(' + ');

/** 분양(청약)으로 살 때 돈 내는 일정: 계약금 → 중도금 여러 회 → 입주 때 잔금 */
export function PresaleSchedulePanel({ input, result, rules, takeHome = 0, lateCash = 0, saleCash = 0 }: { input: PurchaseInput; result: PurchaseResult; rules: RuleSet; /** 월 실수령 어림 */ takeHome?: number; lateCash?: number; saleCash?: number }) {
  const [saleTiming, setSaleTiming] = useKept<SaleTimingValue>('schedule.saleTiming', 'sellFirst', ['sellFirst', 'sold', 'buyFirst']);
  const { depositPct, setDeposit, middlePct, setMiddle, way, setWay, loanPct, setLoanPct } = usePresaleTerms(input.region, input.noLoan);
  // 중도금 집단대출은 은행 대출이라 정책대출을 골랐어도 은행 금리로
  const { ratePct } = withBankLoan(input);
  const [contract, setContract] = useState('');
  const [moveIn, setMoveIn] = useState('');
  useEffect(() => {
    const d = loadDealDates();
    setContract(d.presaleContract);
    setMoveIn(d.moveIn);
  }, []);

  const gap = contract && moveIn ? Math.round((Date.parse(moveIn) - Date.parse(contract)) / 86_400_000) : null;
  const days = presaleDays(contract, moveIn);
  const cash = input.cash - (saleTiming === 'buyFirst' ? saleCash : 0);
  const late = lateCash + (saleTiming === 'sellFirst' ? saleCash : 0);
  const s = useMemo(() => presaleSchedule(result, cash, { days, depositPct, middlePct, way, ratePct, loanPct }, late), [result, cash, days, depositPct, middlePct, way, loanPct, ratePct, late]);
  // 저축 로드맵에 넣은 월 저축액으로 입주까지 모으면 얼마짜리 분양까지 되나 (분양가가 모자랄 때만)
  const [roadmap] = useKept('savings.monthly', Math.max(50, Math.round((input.annualIncome / 12) * 0.3 / 10) * 10));
  const [byPct, setByPct] = useState<number | null>(null);
  useEffect(() => setByPct(pctMonthlySaving(input.annualIncome)), [input.annualIncome]);
  const saving = byPct ?? roadmap;
  const reach = useMemo(() => {
    if (s.monthlyToSave <= saving || saving <= 0) return null;
    return maxPresalePrice((price) => presaleSchedule(calcPurchase({ ...input, price }, rules), cash, { days, depositPct, middlePct, way, ratePct, loanPct }, late), saving, input.price);
  }, [s.monthlyToSave, saving, input, cash, late, days, depositPct, middlePct, way, ratePct, loanPct, rules]);
  const dateOf = (d: number) => addDealDays(contract, d);
  // 대출로 내는 회차는 똑같은 줄이 이어지므로 한 줄로 묶는다. 내 돈이 드는 회차는 하나씩 보여 준다
  const middles = s.steps.filter((x) => x.id === 'middle');
  const lent = middles.filter((x) => x.fromCash < 0.5);
  const rows: Array<PresaleStep & { lastDay?: number }> =
    lent.length < 2
      ? s.steps
      : s.steps.flatMap((x) =>
          !lent.includes(x)
            ? [x]
            : x === lent[0]
              ? [{ ...x, label: lent.length === middles.length ? `중도금 ${lent.length}회` : `중도금 1~${lent.length}회`, amount: x.amount * lent.length, fromLoan: x.fromLoan * lent.length, lastDay: lent.at(-1)!.day! }]
              : [],
        );
  const left = Math.round(cash - s.steps.at(-1)!.cashUsedToDate);

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="grid content-start gap-3">
        {(
          [
            ['ps-contract', '계약일 (예정)', contract, (v: string) => { setContract(v); saveDealDates({ presaleContract: v }); }],
            ['ps-movein', '입주 예정일 (공고문의 입주 예정 달)', moveIn, (v: string) => { setMoveIn(v); saveDealDates({ moveIn: v }); }],
          ] as const
        ).map(([id, label, value, set]) => (
          <div key={id}>
            <label htmlFor={id} className="mb-1 block text-sm text-mute">{label}</label>
            <input id={id} type="date" value={value} onChange={(e) => set(e.target.value)} className="min-h-11 w-full rounded-lg border border-line bg-stone px-3 text-[16px]" />
          </div>
        ))}
        {!moveIn && <p className="text-[13px] text-mute">입주일을 넣기 전에는 계약 후 {DEAL_RULES.presaleTimeline.untilMoveIn}개월로 봐요.</p>}
        {gap !== null && gap <= 0 && <p role="alert" className="text-[13px] font-bold text-brick">입주 예정일이 계약일보다 빨라요. 고치기 전에는 계약 후 {DEAL_RULES.presaleTimeline.untilMoveIn}개월로 봐요.</p>}
        {saleCash > 0 && <SaleTiming saleCash={saleCash} value={saleTiming} onChange={setSaleTiming} />}
        <NumberInput id="ps-dep" label="계약금 비율" unit="%" value={depositPct} step={5} onChange={(v) => { const d = Math.max(0, Math.min(100, v)); setDeposit(d); if (middlePct > 100 - d) setMiddle(100 - d); }} />
        <NumberInput id="ps-mid" label="중도금 비율" unit="%" value={middlePct} step={10} onChange={(v) => setMiddle(Math.max(0, Math.min(100 - depositPct, v)))} />
        {!input.noLoan && <Select
          id="ps-way"
          label="중도금은 어떻게 내나요"
          value={way}
          options={WAYS}
          onChange={setWay}
          help={<Help term="중도금 대출 이자">공고문에 적혀 있어요. 이자후불제는 이자를 미뤘다가 입주 때 한꺼번에 내요. 이자는 {input.policyLoan ? '은행 주담대' : '위에 넣은'} 금리 {ratePct}%로 어림했어요. 실제 중도금 대출 금리는 계약할 때 정해져요.</Help>}
        />}
        {way !== 'cash' && (
          <NumberInput
            id="ps-loan"
            label="중도금 대출 한도 (분양가의)"
            unit="%"
            value={loanPct}
            step={10}
            onChange={(v) => setLoanPct(Math.max(0, Math.min(100, v)))}
            help={<Help term="중도금 대출 한도">규제지역은 보통 분양가의 {DEAL_RULES.presaleMiddleLoanPct.regulated}%, 그 밖은 {DEAL_RULES.presaleMiddleLoanPct.metro}%까지 나와요. 모자라는 회차는 입주 전에 내 돈으로 내야 해요. 단지마다 다르니 공고문이나 분양사무소에서 확인하세요.</Help>}
          />
        )}
      </div>
      <div>
        <ol className="relative grid gap-0 border-l-2 border-ink pl-5">
          {rows.filter((x) => x.amount > 0).map((st) => {
            const date = contract && st.day !== null ? dateOf(st.day) : null;
            return (
              <li key={st.id + st.label} className="relative pb-5 last:pb-0">
                <span className={`absolute -left-[27px] top-1 h-3 w-3 rounded-full ${st.short > 0 ? 'bg-brick' : 'bg-ink'}`} />
                {/* 중도금은 공고마다 날이 달라 달까지만 적는다 */}
                <p className="text-sm text-mute tabular-nums">{st.day === null ? '입주까지 매달' : date ? (st.id === 'middle' ? `${monthKo(date)}${st.lastDay ? ` ~ ${monthKo(dateOf(st.lastDay))}` : ''} 무렵` : dayKo(date)) : ''}</p>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <b className="min-w-0 text-lg">{st.label}</b>
                  <span className="num ml-auto text-lg font-bold">{won(st.amount)}</span>
                </div>
                {st.id === 'deposit' && date && isWeekend(date) && <p className="text-[13px] font-bold text-brick">주말이에요. 공고문의 계약 날짜를 확인하세요.</p>}
                <p className="mt-0.5 text-sm tabular-nums">
                  {paidWith(st)}{st.lastDay ? ` (한 번에 ${won(middles[0]!.amount)})` : ''} · 누적 내 돈 {won(st.cashUsedToDate)}
                </p>
                {st.id === 'balance' && way === 'deferred' && s.middleInterest > 0 && <p className="text-[13px] text-mute">미뤄 둔 중도금 대출 이자 약 {won(s.middleInterest)} 포함</p>}
                {st.id === 'balance' && <p className="text-[13px] text-mute">대출 한도는 입주 무렵 소득과 규제로 다시 심사해요.</p>}
                {st.id === 'balance' && lateCash > 0 && <p className="text-sm text-ok">이날 돌려받는 보증금 {won(lateCash)}을 보태요.</p>}
                {st.short > 0 && (
                  <p className="mt-1 border-l-[3px] border-brick bg-brick-soft px-3 py-1 text-sm">
                    여기까지 현금이 {won(st.short)} 모자라요.
                    {st.id === 'deposit' && late > 0 && ' 보증금이나 집 판 돈은 나중에 들어오니 다른 현금으로 내야 해요.'}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
        {s.shortAtContract > 0 ? (
          <p className="mt-4 border-l-[3px] border-brick bg-brick-soft px-3 py-1.5 text-sm" role="note">
            <b>계약금부터 {won(s.shortAtContract)} 모자라요.</b> 계약일 전에 마련해야 계약할 수 있어요.
          </p>
        ) : s.monthlyToSave > 0 ? (
          <p className="mt-4 border-l-[3px] border-brick bg-brick-soft px-3 py-1.5 text-sm" role="note">
            {s.months > 1 ? (
              <>
                <b>계약 뒤 매달 {won(s.monthlyToSave)}씩 모아야 해요.</b>{' '}
                {/* 내 돈으로 내는 중도금은 입주 전에 먼저 필요해, 매달 모을 돈이 총액 ÷ 개월보다 크다 */}
                {s.monthlyToSave * s.months > s.maxShort + s.months ? `내 돈으로 내는 중도금 날짜에 맞춘 금액이에요. 모자란 돈은 모두 ${won(s.maxShort)}이에요.` : `입주까지 ${s.months}개월 동안 모두 ${won(s.maxShort)}이 더 필요해요.`}
              </>
            ) : (
              <b>입주 전까지 {won(s.maxShort)}이 더 필요해요.</b>
            )}
            {takeHome > 0 && s.monthlyToSave > takeHome * 0.5 && (
              <b className="mt-1 block text-brick">{s.monthlyToSave >= takeHome ? `월 실수령(약 ${won(takeHome)})보다 많아 이대로는 어려워요.` : `월 실수령(약 ${won(takeHome)})의 ${Math.round((s.monthlyToSave / takeHome) * 100)}%예요.`}</b>
            )}
            {reach !== null && reach > 0 && reach < input.price && <span className="mt-1 block">월 {won(saving)}씩 모으면 최대 <b className="num">{won(reach)}</b> 분양까지 돼요.</span>}
          </p>
        ) : (
          <p className="mt-4 border-l-[3px] border-ok bg-ok/10 px-3 py-1.5 text-sm">모든 단계를 지금 현금으로 낼 수 있어요. 입주 후 {won(left)}이 남아요.</p>
        )}
        {contract && (
          <button
            type="button"
            onClick={() => {
              const ev: DayEvent[] = s.steps.flatMap((st) =>
                st.day === null || st.amount <= 0 ? [] : [{ date: iso(dateOf(st.day)), title: `${st.label} ${won(st.amount)}`, description: `${paidWith(st)}.${st.id === 'middle' ? ' 날짜는 어림이에요. 분양 계약서의 납부일을 확인하세요.' : ''}` }],
              );
              ev.push({ date: iso(dateOf(DEAL_RULES.reportDays)), title: '거래 신고·자금조달계획서 기한', description: `계약일부터 ${DEAL_RULES.reportDays}일 안에 신고해야 해요. 누가 신고하는지 분양사무소에 확인하세요.` });
              ev.push({ date: iso(dateOf(days - DEAL_RULES.presaleVisit.daysBefore)), title: '사전방문(하자 확인)이 끝나는 무렵', description: `입주 ${DEAL_RULES.presaleVisit.daysBefore}일 전까지 열어요. 시행사 안내를 확인하세요.` });
              ev.push({ date: iso(dateOf(days + DEAL_RULES.acquisitionTaxDays)), title: '취득세 신고·납부 기한', description: `잔금일부터 ${DEAL_RULES.acquisitionTaxDays}일 안에 신고·납부해야 해요.` });
              const today = iso(new Date());
              downloadIcs('terrahoming-presale.ics', ev.filter((e) => e.date >= today));
            }}
            className="mt-4 min-h-11 rounded-lg border border-line px-4 text-sm hover:border-ink print:hidden"
          >
            캘린더에 일정 넣기 (.ics)
          </button>
        )}
      </div>
    </div>
  );
}

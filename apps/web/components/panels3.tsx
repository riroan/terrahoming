'use client';
import { tempTwoHomes } from '@/lib/dealDates';
import { limitJosa, limitName, policyProduct } from '@/lib/policyLoan';
import { usePresaleTerms } from '@/lib/presaleTerms';
import { DEAL_DATES_KEY as CHECK_KEY, addDays, loadDealDates, needsPermit } from '@/lib/dealDates';
import { useOtherTab } from '@/lib/otherTab';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useKept } from '@/lib/kept';
import type { SaleTimingValue } from './SaleTiming';
import { useToday } from '@/lib/useToday';
import {
  DEAL_RULES,
  LEASE_RULES,
  priceWall, type PriceWall, type RepaymentMethod, affordableByCash,
  affordableByRegion,
  regionTerm,
  isVilla,
  DEFAULT_SCHEDULE,
  formatManwon as won,
  prepay,
  rateShock,
  READINESS_STAGES,
  type PurchaseInput,
  type PurchaseResult,
  type Readiness,
  type ReadinessStage,
  type RuleSet,
  pctBeside,
} from '@terrahoming/engine';
import { Help, LineChart, MoneyInput, NumberInput, focusNext, span } from './ui';

export const RATE_TYPE_NAME = { variable: '변동형', mixed: '혼합형', periodic: '주기형', fixed: '고정형' } as const;

/** 중도상환수수료율 기본값 (%, 2025년부터 은행권 주담대는 대체로 0.5~0.9%대, 2026년 보도) */
export const PREPAY_FEE_PCT = 0.7;

/* ───────── 자산 준비 단계 ───────── */
export function ReadinessStrip({ r, late = false, onGo, policyRelevant = true, maxPrice, onForward, saveHint }: { /** 현금이 모자랄 때: n년 안에 모으려면 매달 얼마 */ saveHint?: { years: number; monthly: number; pctOfIncome: number | null } | null; /** 잔금일 뒤에 들어올 돈이 현금에 들어 있다 */ late?: boolean; r: Readiness; onGo: (tab: 'savings' | 'levers' | 'checklist' | 'policy' | 'budget') => void; /** 정책대출이 의미 있는 조건(무주택, 9억 이하)인지 */ policyRelevant?: boolean; /** '얼마짜리까지' 모드면 그 최대 매매가 (이 단계는 그 집값 기준이라 늘 살 수 있음으로 나온다) */ maxPrice?: number; onForward?: () => void }) {
  const stages = [1, 2, 3, 4, 5] as ReadinessStage[];
  const action: Record<ReadinessStage, ['savings' | 'levers' | 'checklist' | 'policy' | 'budget', string] | null> = {
    1: r.debtLimits ? ['levers', '한도 늘리기 보기'] : null,
    2: ['savings', '저축 로드맵 보기'],
    3: policyRelevant ? ['policy', '정책대출 확인'] : ['savings', '저축 로드맵 보기'],
    4: ['budget', '한 달 살림 보기'],
    5: ['checklist', '매수 절차 보기'],
  };
  const act = action[r.stage];
  return (
    <section aria-label="자산 준비 단계" className="rounded-2xl border border-line bg-panel p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-sm text-mute">
          내 집 준비 단계 <b className="num text-ink">{r.stage}/5</b>
        </p>
        <p className="text-[13px] text-mute">필요 현금의 {pctBeside(r.cashProgressPct, 100)} 확보{late ? ' (늦게 들어올 돈 포함)' : ''}</p>
      </div>
      <ol className="mt-2 grid grid-cols-5 gap-1.5" aria-hidden>
        {stages.map((s) => (
          <li key={s} className="grid gap-1">
            <span className={`h-2 rounded-full ${s < r.stage ? 'bg-ink' : s === r.stage ? 'bg-brick' : 'bg-line'}`} />
            <span className={`break-keep text-[12px] leading-tight sm:text-[13px] ${s === r.stage ? 'font-bold text-brick' : 'text-mute'}`}>{READINESS_STAGES[s]}</span>
          </li>
        ))}
      </ol>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[15px]">
          <b>{r.title}.</b> {r.next}
          {saveHint && saveHint.monthly > 0 && Number.isFinite(saveHint.monthly) && (
            <span className="mt-0.5 block text-sm text-mute">
              {saveHint.years}년 안에 모으려면 매달 <b className="num text-ink">{won(saveHint.monthly)}</b>
              {saveHint.pctOfIncome !== null ? ` (세전 월소득의 ${saveHint.pctOfIncome}%)` : ''}쯤 필요해요.
            </span>
          )}
        </p>
        {act && (
          <button type="button" onClick={() => onGo(act[0])} className="min-h-11 flex-none rounded-lg print:hidden border border-ink px-4 text-sm font-bold hover:bg-ink hover:text-stone">
            {act[1]}
          </button>
        )}
      </div>
      {maxPrice !== undefined && (
        <p className="mt-2 text-[13px] text-mute">
          최대 매매가 기준이에요. 생각하는 집값이 있으면{' '}
          {onForward ? (
            <button type="button" onClick={onForward} className="inline py-3 text-left font-bold text-ink underline underline-offset-2">
              &apos;이 집 살 수 있나&apos;로 바꿔 보세요
            </button>
          ) : (
            "'이 집 살 수 있나'로 바꿔 보세요"
          )}
          .
        </p>
      )}
      <details data-print className="mt-1 text-sm">
        <summary className="flex min-h-11 cursor-pointer items-center font-bold">준비 점검 {r.checks.length}가지 중 {r.checks.filter((c) => c.ok).length}가지 통과</summary>
        <ul className="grid gap-1.5 sm:grid-cols-2">
          {r.checks.map((c) => (
            <li key={c.id} className="flex gap-2">
              <span aria-label={c.ok ? '통과' : '미달'} className={`mt-0.5 grid h-5 w-5 flex-none place-items-center rounded-full text-[12px] font-bold ${c.ok ? 'bg-ok/15 text-ok' : 'bg-brick-soft text-brick'}`}>
                {c.ok ? '✓' : '!'}
              </span>
              <span>
                <b>{c.label}</b> <span className="text-mute">{c.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

/* ───────── 금리 오르면 ───────── */
export function RateShockPanel({ input, result }: { input: PurchaseInput; result: PurchaseResult }) {
  const s = useMemo(
    () => rateShock(result.loan, input.ratePct, result.termYears, input.rateType, input.annualIncome),
    [result.loan, input.ratePct, result.termYears, input.rateType, input.annualIncome],
  );
  const [method] = useKept<RepaymentMethod>('repay.method', 'equalPayment', ['equalPayment', 'equalPrincipal']);
  if (result.loan <= 0) return null;
  const maxBurden = Math.max(...s.rows.map((r) => r.monthly));
  return (
    <div>
      <h3 className="flex items-center gap-0.5 text-base font-bold">금리가 바뀌면<Help term="금리 변동">{s.resetYear === null
          ? '전 기간 고정금리라 금리가 바뀌어도 월 상환액은 그대로예요.'
          : s.resetYear === 0
            ? '변동형은 금리가 바뀌는 대로 월 상환액이 바로 바뀌어요.'
            : `${RATE_TYPE_NAME[input.rateType]}은 ${s.resetYear}년 뒤 남은 ${won(s.balanceAtReset)}에 새 금리가 붙어요.`}</Help></h3>
      {method === 'equalPrincipal' && <p className="mt-1 text-[13px] text-mute">원리금균등으로 갚을 때 기준이에요.</p>}
      {s.resetYear !== null && s.resetYear > 0 && (
        <p className="mt-1 text-[13px] text-mute">{s.resetYear}년 고정이 끝난 뒤 남은 대출 {won(s.balanceAtReset)}에 새 금리가 붙을 때의 월 상환액이에요.</p>
      )}
      <div className="mt-3 grid max-w-3xl gap-2">
        {s.rows.map((r) => (
          <div key={r.deltaPct} className="grid grid-cols-[4.5em_minmax(0,1fr)_7.5em] items-center gap-3 text-sm">
            <span className={r.deltaPct === 0 ? 'font-bold' : ''}>
              {r.deltaPct === 0 ? '지금' : `${r.deltaPct > 0 ? '+' : '−'}${Math.abs(r.deltaPct)}%p`}
            </span>
            <div className="h-5 overflow-hidden rounded bg-line/60">
              <div className={`h-full rounded ${r.burdenPct > 40 ? 'bg-brick' : r.deltaPct === 0 ? 'bg-ink' : 'bg-ink/35'}`} style={{ width: `${(r.monthly / maxBurden) * 100}%` }} />
            </div>
            <span className="num text-right">
              {won(r.monthly)} <span className="text-mute">{Number.isFinite(r.burdenPct) ? pctBeside(r.burdenPct, 40) : ''}</span>
            </span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-sm">
        {s.resetYear === null ? (
          '고정금리는 금리 상승 위험이 없지만, 금리가 내려도 갈아타려면 중도상환수수료가 들 수 있어요.'
        ) : s.maxRatePct === null ? (
          '금리가 30%까지 올라도 월 상환액이 월소득의 40%를 넘지 않아요.'
        ) : s.maxRatePct <= input.ratePct ? (
          <>
            지금 금리로도 월 상환액이 월소득의 40%를 넘어요. {s.maxRatePct > 0 && <>금리가 <b className="num">{s.maxRatePct.toFixed(1)}%</b> 밑이어야 40% 안이에요.</>}
          </>
        ) : (
          <>
            금리가 <b className="num">{s.maxRatePct.toFixed(1)}%</b>까지 오르면 월 상환액이 월소득의 40%가 돼요.
          </>
        )}
      </p>
    </div>
  );
}

/* ───────── 중도상환 ───────── */
export function PrepayPanel({ input, result }: { input: PurchaseInput; result: PurchaseResult }) {
  const [extra, setExtra] = useKept('prepay.extra', 50);
  const [lump, setLump] = useKept('prepay.lump', 0);
  const [lumpYear, setLumpYear] = useKept('prepay.lumpYear', 3);
  const [fee, setFee] = useKept('prepay.fee', PREPAY_FEE_PCT);
  const [free, setFree] = useKept('prepay.free', 0);
  const x = useMemo(
    () =>
      prepay({
        loan: result.loan, ratePct: input.ratePct, termYears: result.termYears,
        extraMonthly: extra, lumpSum: lump, lumpYear, feePct: fee, feeYears: 3, freePctPerYear: free,
      }),
    [result.loan, input.ratePct, result.termYears, extra, lump, lumpYear, fee, free],
  );
  const [method] = useKept<RepaymentMethod>('repay.method', 'equalPayment', ['equalPayment', 'equalPrincipal']);
  if (result.loan <= 0) return null;
  const saved = x.baseMonths - x.months;
  const years = x.baseBalances.length;
  const pad = (a: number[]) => [...a, ...Array(Math.max(0, years - a.length)).fill(0)].slice(0, years);
  return (
    <div>
      <h3 className="flex items-center gap-0.5 text-base font-bold">더 갚으면<Help term="중도상환 계산">월 상환액은 그대로 두고 만기를 줄이는 방식으로 계산해요.</Help></h3>
      {method === 'equalPrincipal' && <p className="mt-1 text-[13px] text-mute">원리금균등으로 갚을 때 기준이에요.</p>}
      <div className="mt-3 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div className="grid content-start gap-3">
          <MoneyInput id="pp-extra" label="매달 더 갚을 돈" value={extra} onChange={setExtra} steps={[10, 50]} help={<Help term="매달 더 갚을 돈">예시로 50만 원을 넣어 두었어요. 매달 여유 있게 더 낼 수 있는 금액으로 바꿔 보세요.</Help>} />
          <MoneyInput id="pp-lump" label="한 번에 갚을 돈" value={lump} onChange={setLump} steps={[1000, 5000]} />
          {lump > 0 && <NumberInput id="pp-lumpYear" label="한 번에 갚는 시점" unit="년째" value={lumpYear} step={1} onChange={(v) => setLumpYear(Math.max(1, Math.round(v)))} />}
          <NumberInput
            id="pp-fee"
            label="중도상환수수료율"
            unit="%"
            value={fee}
            step={0.1}
            onChange={(v) => setFee(Math.max(0, v))}
            help={<Help term="중도상환수수료">대출 후 3년 안에 원금을 미리 갚으면 붙어요. 남은 기간에 비례해 줄어들어 3년이 지나면 0이에요. 2025년부터 은행권 주담대는 대체로 0.5~0.9%대지만 은행·상품마다 다르니 대출 약정서를 확인하세요.</Help>}
          />
          <NumberInput
            id="pp-free"
            label="해마다 수수료 없이 갚는 한도"
            unit="%"
            value={free}
            step={5}
            onChange={(v) => setFree(Math.min(100, Math.max(0, v)))}
            help={<Help term="면제 한도">일부 상품은 해마다 원금의 10% 정도까지 수수료 없이 갚게 해 줘요. 없으면 0으로 두세요.</Help>}
          />
        </div>
        <div>
          <p className="flex items-center gap-0.5 text-sm text-mute">원래보다<Help term="갚을까 굴릴까">더 갚을 돈을 대출 금리({input.ratePct}%)보다 높은 수익률로 굴릴 자신이 없다면 갚는 쪽이 확실한 수익이에요. 다만 비상금은 먼저 남겨 두세요.</Help></p>
          <p className="text-[clamp(26px,3.6vw,40px)] font-extrabold leading-tight">
            <span className="num">{span(saved)}</span> 빨리,{' '}
            <span className="num text-brick">{won(Math.max(0, x.netSaving))}원</span> 덜 내요
          </p>
          {x.fees > 0 && <p className="text-[13px] text-mute">아낀 이자에서 중도상환수수료를 뺀 금액이에요.</p>}
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fit,minmax(8.5em,1fr))] sm:gap-3">
            {[
              ['다 갚는 시점', span(x.months)],
              ['아낀 이자', won(x.baseTotalInterest - x.totalInterest)],
              ...(x.fees > 0 ? [['중도상환수수료', won(x.fees)]] : []),
            ].map(([k, v]) => (
              // 좁은 화면 두 칸에 셋째가 혼자 남으면 한 줄을 다 쓴다
              <div key={k} className="rounded-xl bg-stone/70 px-2.5 py-2.5 max-[480px]:last:odd:col-span-full sm:px-3">
                <b className="num block whitespace-normal text-base leading-snug min-[360px]:text-lg sm:text-xl">{v}</b>
                <span className="text-[13px] text-mute">{k}</span>
              </div>
            ))}
          </div>
          <div className="mt-4">
            <LineChart
              xLabels={Array.from({ length: years }, (_, i) => (i === 0 ? '0' : `${i}년`))}
              format={(v) => won(v)}
              height={220}
              series={[
                { label: '원래 잔액', values: x.baseBalances, color: 'var(--color-ink)', dashed: true },
                { label: '더 갚을 때 잔액', values: pad(x.balances), color: 'var(--color-brick)', area: true },
              ]}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/* ───────── 매수 절차 체크리스트 ───────── */
type Item = { id: string; when: string; day: number | null; title: string; detail: string; /** 날짜를 세는 기준 (없으면 계약일) */ from?: 'moveIn' };

const fmt = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}(${'일월화수목금토'[d.getDay()]})`;
const isWeekend = (d: Date) => d.getDay() === 0 || d.getDay() === 6;
/** 은행이 열어야 하는 날 (계약금 송금, 잔금·대출 실행) */
const BANK_DAY_ITEMS = new Set(['deposit', 'balance', 'p-contract']);

/** 해가 없으면 헷갈리는 날(열 달 넘게 남았거나 두 달 넘게 지난 날)에는 연도를 붙인다 */
const fmtFar = (d: Date) => {
  const days = (d.getTime() - Date.now()) / 86_400_000;
  return `${days > 300 || days < -60 ? `${d.getFullYear()}년 ` : ''}${fmt(d)}`;
};

export { addDays as addDealDays, fmtFar as fmtDealDate, isWeekend };
export { DEAL_DATES_EVENT, loadDealDates, needsPermit, saveDealDates, type CurrentHome } from '@/lib/dealDates';

export function ChecklistPanel({ input, renting = true }: { input: PurchaseInput; /** 돌려받을 전·월세 보증금이 있는지 (없으면 보증금·이사 날짜 항목을 뺀다) */ renting?: boolean }) {
  const todayIso = useToday();
  const [saleTiming] = useKept<SaleTimingValue>('schedule.saleTiming', 'sellFirst', ['sellFirst', 'sold', 'buyFirst']);
  const [contract, setContract] = useState('');
  const [balanceDays, setBalanceDays] = useState(DEFAULT_SCHEDULE.balanceDays);
  /** 분양: 입주 예정일 (입주지정기간 첫날) */
  const [moveIn, setMoveIn] = useState('');
  /** 분양 계약일은 일반 매매 계약일과 따로 둔다 (분양 지도에서 공고를 고르면 바뀐다) */
  const [psContract, setPsContract] = useState('');
  const [ownPs, setOwnPs] = useState(false);
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [loaded, setLoaded] = useState(false);
  /** 계약일을 직접 넣었는지. 넣지 않은 기본값(2주 뒤)은 저장하지 않는다: 저장하면 날이 지나 '지남'으로 나온다 */
  const [own, setOwn] = useState(false);

  const asRead = useRef('');
  const read = () => {
    try {
      const raw = localStorage.getItem(CHECK_KEY);
      if (raw) {
        const s = JSON.parse(raw) as { contract?: string; balanceDays?: number; presaleContract?: string; done?: Record<string, boolean> };
        const d = loadDealDates(input);
        setContract(d.contract);
        setPsContract(d.presaleContract);
        setOwnPs(Boolean(s.presaleContract));
        const m = d.moveIn;
        setMoveIn(m);
        setOwn(Boolean(s.contract));
        if (s.balanceDays) setBalanceDays(s.balanceDays);
        if (s.done) setDone(s.done);
        asRead.current = JSON.stringify([s.contract || undefined, s.balanceDays, m || undefined, s.presaleContract || undefined, s.done]);
      }
    } catch {
      /* 무시 */
    }
    if (!localStorage.getItem(CHECK_KEY)) {
      setContract(loadDealDates(input).contract);
      setPsContract(loadDealDates().presaleContract);
    }
    setLoaded(true);
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(read, [needsPermit(input)]);
  useOtherTab(CHECK_KEY, read);
  useEffect(() => {
    if (!loaded) return;
    // 읽은 그대로면 다시 쓰지 않는다: 그 사이 다른 탭이 저장한 것을 옛 값으로 덮지 않게
    const mine = own && contract ? contract : undefined;
    const minePs = ownPs && psContract ? psContract : undefined;
    const now = JSON.stringify([mine, balanceDays, moveIn || undefined, minePs, done]);
    if (now === asRead.current) return;
    asRead.current = now;
    try {
      // '돈 내는 일정'이 같은 곳에 둔 전월세 만기(leaseEnd)를 지우지 않게 합쳐서 저장한다
      const cur = JSON.parse(localStorage.getItem(CHECK_KEY) ?? '{}') as Record<string, unknown>;
      localStorage.setItem(CHECK_KEY, JSON.stringify({ ...cur, contract: mine, balanceDays, moveIn: moveIn || undefined, presaleContract: minePs, done }));
    } catch {
      /* 무시 */
    }
  }, [contract, own, balanceDays, moveIn, psContract, ownPs, done, loaded]);

  const B = balanceDays;
  const defer = DEAL_RULES.permitDeferral;
  const dayKo = (iso: string) => `${+iso.slice(0, 4)}년 ${+iso.slice(5, 7)}월 ${+iso.slice(8)}일`;
  const canDefer = input.owner !== 'oneHomeDispose' && todayIso <= defer.applyUntil;
  // 계약은 허가 뒤에 하므로 계약일부터 넉 달이면 이미 늦다
  const lateForPermit = input.region === 'regulated' && B >= DEAL_RULES.permit.closeWithinMonths * 30;
  const terms = usePresaleTerms(input.region, input.noLoan);
  const presaleDeposit = Math.round((input.price * terms.depositPct) / 100);
  const visit = DEAL_RULES.presaleVisit;
  const policy = policyProduct(input.policyLoan?.id);
  const sellFirst = input.owner === 'oneHomeDispose' && saleTiming === 'sellFirst';
  const presaleItems: Item[] = [
    { id: 'p-notice', when: '접수 전', day: null, title: '공고문에서 조건 확인', detail: '당첨 발표일과 계약일, 계약금 비율, 중도금 대출 이자를 누가 내는지, 전매 제한과 실거주 의무, 재당첨 제한을 봐요.' },
    { id: 'p-cash', when: '접수 전', day: null, title: '계약금 마련', detail: `${terms.depositPct === DEAL_RULES.presaleDepositPct ? '흔한 비율' : '일정에 넣은 비율'}(${terms.depositPct}%)이면 ${won(presaleDeposit)}이에요. 당첨되고 계약을 포기해도 쓴 청약통장은 다시 못 쓰고, 재당첨 제한을 받을 수 있어요.` },
    { id: 'p-docs', when: '당첨 후', day: null, title: '자격 서류 제출', detail: '무주택 기간, 부양가족, 소득을 서류로 확인해요. 신청 때 적은 것과 다르면 당첨이 취소될 수 있어요.' },
    { id: 'p-contract', when: '계약일', day: 0, title: '분양 계약, 계약금 입금', detail: '공고문에 적힌 분양대금 계좌로만 보내요. 발코니 확장과 옵션 값은 분양가와 따로 내요.' },
    { id: 'p-report', when: `계약 후 ${DEAL_RULES.reportDays}일 안`, day: DEAL_RULES.reportDays, title: '거래 신고, 자금조달계획서', detail: `분양 계약도 신고해요. 누가 신고하는지는 분양사무소에 물어보세요. 규제지역은 금액과 관계없이, 그 밖은 ${won(DEAL_RULES.fundingPlanMinPriceNonRegulated)} 이상이면 자금조달계획서를 내요.` },
    { id: 'p-middle', when: '첫 중도금 전', day: null, title: '중도금 대출 신청', detail: `보통 분양사무소가 정한 은행에서 한꺼번에 신청해요. ${input.region === 'regulated' ? `규제지역은 분양가의 ${terms.loanPct}% 정도까지만 나와서 나머지 중도금은 입주 전에 내 돈으로 내야 해요.` : '안 되면 중도금을 내 돈으로 내야 해요.'} 계약 전에 얼마까지 되는지 물어보세요.` },
    { id: 'p-loan', from: 'moveIn', when: '입주 두 달 전', day: -60, title: '잔금 대출 상담', detail: '중도금 대출을 갚고 잔금을 낼 주담대예요. 한도는 그때 소득과 규제로 다시 심사하고, 집값은 감정가로 보는 은행이 많아요.' },
    ...(renting
      ? [{ id: 'p-jeonse', from: 'moveIn' as const, when: '입주 두 달 전', day: -60, title: '지금 사는 집 보증금·이사 날짜 맞추기', detail: `만기 ${LEASE_RULES.noticeByMonths}개월 전까지 집주인에게 나간다고 알리고, 입주 기간 안에 보증금을 돌려받게 맞춰요.` }]
      : []),
    { id: 'p-visit', from: 'moveIn', when: `입주 ${visit.daysBefore}일 전까지`, day: -visit.daysBefore, title: '사전방문에서 하자 확인', detail: `시행사가 ${visit.minDays}일 이상 열어요. 벽지, 창호, 물 새는 곳을 사진으로 남겨 접수하면 집 안 하자는 입주 전까지 고쳐 줘야 해요.` },
    { id: 'p-balance', from: 'moveIn', when: '입주지정기간 안', day: 0, title: '잔금 내고 중도금 대출 갚기', detail: '잔금을 내야 열쇠를 받아요. 입주지정기간을 넘기면 연체 이자가 붙어요. 등기는 건물 등기가 먼저 끝나야 해서 입주보다 늦을 수 있어요.' },
  ];
  /** 집을 넘겨받은 뒤 할 일: 매매는 잔금일, 분양은 입주일부터 센다 */
  const after = (base: number, from?: 'moveIn'): Item[] => [
    { id: 'move', from, when: '잔금 후 14일 안', day: base + 14, title: '전입신고', detail: '이사 후 14일 안에 주민센터나 정부24에서 해요.' },
    { id: 'tax', from, when: `잔금 후 ${DEAL_RULES.acquisitionTaxDays}일 안`, day: base + DEAL_RULES.acquisitionTaxDays, title: '취득세 신고·납부', detail: '등기 때 냈다면 끝이에요. 생애최초 감면을 받았다면 3년 안에 팔거나 임대하면 감면분을 추징당할 수 있어요. 전입 기한 등 세부 요건은 신고할 때 구청에서 확인하세요.' },
    ...(policy?.moveInMonths
      ? [{ id: 'firstMove', from, when: `잔금 후 ${policy.moveInMonths}개월 안`, day: base + 30 * policy.moveInMonths, title: `${policy.name} 전입 의무`, detail: `대출받은 날부터 ${policy.moveInMonths}개월 안에 전입해 살아야 해요.` }]
      : input.region !== 'local'
      ? [{ id: 'firstMove', from, when: '잔금 후 6개월 안', day: base + 182, title: '주담대 전입 의무', detail: '수도권·규제지역에서 주담대로 집을 샀다면 대출받은 날부터 6개월 안에 전입해야 해요.' + (from ? ' 분양은 공고한 날에 따라 다를 수 있어 은행에 확인하세요.' : '') }]
      : []),
    ...(input.owner === 'oneHomeDispose' && (saleTiming === 'buyFirst' || (from && saleTiming === 'sellFirst'))
      ? [{ id: 'sell', from, when: '잔금 후 6개월 안', day: base + 182, title: '기존 집 처분', detail: `${from ? '기존 집을 팔기로 하고 당첨됐거나 ' : ''}처분조건부로 대출을 받았다면 약정한 기한 안에 팔아야 해요. 못 팔면 대출을 회수당할 수 있어요. 양도세 비과세는 새 집을 산 뒤 ${tempTwoHomes(input)} 안에 팔아야 받아요(일시적 2주택).` }]
      : []),
  ];
  const items: Item[] = input.presale ? [...presaleItems, ...after(0, 'moveIn')] : [
    { id: 'budget', when: '계약 전', day: null, title: '예산과 대출 한도 확정', detail: '이 계산기로 한도·필요 현금을 정하고, 잔금 후 비상금이 남는지 확인해요. 부부라면 누구 이름으로 살지도 정해요.' },
    policy ? { id: 'bank', when: '계약 전', day: null, title: `${policy.name} 자격·서류 확인`, detail: `신청은 ${policy.officialSite}에서 해요. 심사에 걸리는 날을 물어보고 잔금일을 잡아요.` } :
    { id: 'bank', when: '계약 전', day: null, title: '은행 2~3곳 대출 사전 상담', detail: '금리, 실제 한도, 금리 유형, 중도상환수수료를 비교해요. 소득 인정 방식에 따라 한도가 달라져요.' },
    ...(needsPermit(input)
      ? [{ id: 'permit', when: '계약 3주 전', day: -21, title: '토지거래허가구역이면 허가 신청', detail: `허가구역 아파트는 계약 전에 구청 허가를 받아야 해요(업무일 ${DEAL_RULES.permit.reviewBusinessDays}일까지 걸려요). 허가받고 ${DEAL_RULES.permit.closeWithinMonths}개월 안에 잔금·등기를 마치고 들어가 2년 살아야 해요.${canDefer ? ` 세입자가 있는 집은 ${dayKo(defer.noHomeSince)}부터 계속 무주택이면 계약이 끝날 때까지 입주를 미룰 수 있어요 (${dayKo(defer.applyUntil)}까지 신청, 조건은 구청에서 확인).` : ' 그래서 새로 전세를 끼고 살 수 없어요.'}` }]
      : []),
    ...(sellFirst
      ? [{ id: 'sellList', when: '계약 전', day: null, title: '기존 집 팔 계약부터', detail: '판 돈으로 새 집 잔금을 내니, 기존 집 매수인을 먼저 구하고 그 집 잔금일을 새 집 잔금일과 같거나 앞서게 맞춰요.' }]
      : []),
    { id: 'registry', when: '계약 전', day: null, title: '등기부등본 확인', detail: '소유자가 매도인과 같은지, 근저당·가압류·가처분·신탁이 있는지 봐요. 계약일과 잔금일에 다시 떼요.' },
    { id: 'building', when: '계약 전', day: null, title: '건축물대장 확인', detail: '위반건축물로 표시되면 대출이 안 나올 수 있어요.' },
    { id: 'deposit', when: '계약일', day: 0, title: '계약금 송금, 계약서 작성', detail: '반드시 등기부상 소유자 명의 계좌로 보내요. 특약에 "대출 불가 시 계약 해제"와 하자 처리, 잔금일을 적어 둬요.' },
    { id: 'report', when: `계약 후 ${DEAL_RULES.reportDays}일 안`, day: DEAL_RULES.reportDays, title: '거래 신고, 자금조달계획서', detail: `보통 중개사가 신고해요. 규제지역 주택은 자금조달계획서와 증빙을, 비규제 ${won(DEAL_RULES.fundingPlanMinPriceNonRegulated)} 이상 주택은 자금조달계획서를 내요. '돈 마련 → 자금조달계획서'에서 미리 채워 볼 수 있어요.` },
    { id: 'loan', when: '잔금 한 달 전', day: B - 30, title: '대출 신청', detail: '보통 잔금 3~4주 전에 신청해요. 매매계약서, 소득 서류, 재직증명서를 준비해요.' },
    ...(renting
      ? [{ id: 'jeonse', when: '잔금 한 달 전', day: B - 30, title: '지금 사는 집 보증금·이사 날짜 맞추기', detail: `만기 ${LEASE_RULES.noticeByMonths}개월 전까지 집주인에게 나간다고 알리고, 잔금일에 보증금을 돌려받도록 날짜를 맞춰요. '돈 내는 일정'에 만기일을 넣으면 기한을 알려 줘요.` }]
      : []),
    ...(sellFirst
      ? [{ id: 'sellBalance', when: '새 집 잔금일까지', day: B, title: '기존 집 잔금 받고 대출 갚기', detail: '같은 날이면 기존 집 잔금을 오전에 받아 그 집 대출을 갚고, 남은 돈으로 새 집 잔금을 내요.' }]
      : []),
    { id: 'balance', when: '잔금일', day: B, title: '잔금, 대출 실행, 소유권 이전 등기', detail: '법무사가 등기와 취득세 납부를 같이 처리하는 경우가 많아요. 관리비·공과금을 정산해요.' + (lateForPermit ? ` 토지거래허가구역이면 이 날짜는 늦어요. 허가받고 ${DEAL_RULES.permit.closeWithinMonths}개월 안에 잔금과 등기를 마쳐야 해요.` : '') },
    ...after(B),
  ];
  const count = items.filter((i) => done[i.id]).length;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="grid content-start gap-3 lg:sticky lg:top-4 lg:self-start">
        <div>
          <label htmlFor="ck-contract" className="mb-1 flex items-center gap-1 text-sm text-mute">계약일 (예정)</label>
          <input
            id="ck-contract"
            type="date"
            value={input.presale ? psContract : contract}
            onChange={(e) => {
              (input.presale ? setPsContract : setContract)(e.target.value);
              (input.presale ? setOwnPs : setOwn)(true);
            }}
            className="min-h-11 w-full rounded-lg border border-line bg-stone px-3 text-[16px]"
          />
        </div>
        {input.presale ? (
          <div>
            <label htmlFor="ck-movein" className="mb-1 block text-sm text-mute">입주 예정일 (공고문의 입주 예정 달)</label>
            <input
              id="ck-movein"
              type="date"
              value={moveIn}
              onChange={(e) => setMoveIn(e.target.value)}
              className="min-h-11 w-full rounded-lg border border-line bg-stone px-3 text-[16px]"
            />
          </div>
        ) : (
        <NumberInput id="ck-days" label="잔금까지" unit="일" value={balanceDays} step={5} onChange={(v) => setBalanceDays(Math.max(30, Math.min(180, Math.round(v))))} />
        )}
        {/* 지우기는 체크한 게 있을 때만. 같은 줄에 둬서 나타나도 아래 목록이 밀리지 않는다 */}
        <div className="flex min-h-11 items-center justify-between gap-2">
          <p className="text-sm">
            <b className="num">{count}/{items.length}</b> <span className="text-mute">완료</span> <Help term="체크리스트">기한은 일반적인 기준이니 계약서·대출 약정서를 우선하세요.</Help>
          </p>
          {count > 0 && (
            <button type="button" onClick={() => setDone({})} className="min-h-11 px-1 text-sm text-mute underline underline-offset-2">
              체크 모두 지우기
            </button>
          )}
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-line" aria-hidden>
          <div className="h-full rounded-full bg-ok transition-[width]" style={{ width: `${(count / items.length) * 100}%` }} />
        </div>
      </div>
      <ol className="grid gap-0">
        {items.map((it) => {
          const base = it.from ? moveIn : input.presale ? psContract : contract;
          const date = base && it.day !== null ? addDays(base, it.day) : null;
          const overdue = date && !done[it.id] && date < today;
          return (
            <li key={it.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 border-b border-line py-3">
              <input
                id={`ck-${it.id}`}
                type="checkbox"
                className="mt-0.5 h-5 w-5 accent-ok"
                checked={!!done[it.id]}
                onChange={(e) => setDone((d) => ({ ...d, [it.id]: e.target.checked }))}
              />
              <label htmlFor={`ck-${it.id}`} className="cursor-pointer">
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <b className={done[it.id] ? 'text-mute line-through' : ''}>{it.title}</b>
                  <span className={`text-[13px] ${overdue ? 'font-bold text-brick' : 'text-mute'}`}>
                    {it.when}
                    {date && ` · ${it.from && date.getFullYear() !== today.getFullYear() ? `${date.getFullYear()}년 ` : ''}${fmt(date)}`}
                    {overdue && ' 지남'}
                  </span>
                  {date && BANK_DAY_ITEMS.has(it.id) && isWeekend(date) && (
                    <span className="text-[13px] font-bold text-brick">주말이에요. 은행 영업일로 잡으세요</span>
                  )}
                </span>
                <span className="mt-0.5 block text-sm text-mute">{it.detail}</span>
              </label>
            </li>
          );
        })}
      </ol>
      <details className="lg:col-start-2">
        <summary className="flex min-h-11 cursor-pointer items-center font-bold">서류 준비물</summary>
        <div className="grid gap-4 pb-2 sm:grid-cols-2">
          {DOCS.filter(([g]) => g !== '자금조달계획서 증빙' || input.region === 'regulated').map(([g, when, list]) => (
            <div key={g}>
              <p className="text-sm">
                <b>{g}</b> <span className="text-[13px] text-mute">{when}</span>
              </p>
              <ul className="mt-1 grid gap-0.5 text-sm text-mute">
                {list.map((d) => (
                  <li key={d} className="flex gap-1.5">
                    <span aria-hidden>·</span>
                    {d}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <p className="text-[13px] text-mute">은행·법무사마다 조금씩 달라요. 대부분 정부24·홈택스에서 뗄 수 있고, 발급일 1개월 이내 서류를 달라는 곳이 많아요.</p>
      </details>
    </div>
  );
}

/** [묶음, 언제, 서류] */
const DOCS: Array<[string, string, string[]]> = [
  ['대출 신청', '잔금 3~4주 전', ['신분증', '주민등록등본', '가족관계증명서 (신혼·생애최초·정책대출)', '재직증명서', '근로소득 원천징수영수증 또는 소득금액증명원', '건강보험 자격득실확인서', '매매계약서 사본과 계약금 영수증', '등기부등본']],
  ['자금조달계획서 증빙', `계약 후 ${DEAL_RULES.reportDays}일 안`, ['예금 잔액증명서', '증여·가족 차용이면 증여세 신고서·차용증과 이자 이체 내역', '기존 집 판 돈이면 매매계약서', '주식 등을 팔았다면 매도 확인서']],
  ['잔금·등기', '잔금일', ['신분증과 도장', '주민등록초본 (주소 변동 포함)', '매매계약서 원본', '부동산 거래신고필증', '토지거래계약허가증 (허가구역이면)', '취득세 영수증 (법무사가 대신 내는 경우가 많아요)']],
  ['전입·정리', '잔금 후', ['전입신고 (정부24)', '관리비·공과금 정산 영수증', '생애최초 감면이면 전입 기한 확인']],
];

/* ───────── 지역별로 얼마까지 ───────── */
const REGION_LABEL = { regulated: '규제지역', metro: '수도권 비규제', local: '지방' } as const;
const REGION_EG = { regulated: '서울, 과천·분당 등', metro: '인천, 그 외 경기', local: '비수도권' } as const;

export function RegionComparePanel({ input, rules }: { input: PurchaseInput; rules: RuleSet }) {
  const xs = useMemo(() => {
    const { price: _p, region: _r, ...rest } = input;
    const at = (villa: boolean) => affordableByRegion({ ...rest, villa, smallHome: villa && rest.smallHome, termYears: regionTerm(input, rules) }, rules);
    const other = at(!isVilla(input));
    return at(isVilla(input)).map((x, i) => ({ ...x, other: other[i]!.price }));
  }, [input, rules]);
  const max = Math.max(1, ...xs.map((x) => x.price));
  return (
    <div className="mb-6 border-b border-line pb-6">
      <h3 className="flex items-center gap-0.5 text-base font-bold">같은 조건이면 어디서 얼마까지<Help term="지역 비교">지금 현금·소득·대출 조건 그대로 지역 유형만 바꿨을 때 살 수 있는 최대 매매가예요.</Help></h3>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        {xs.map((x) => (
          <div key={x.region} className={`rounded-xl border p-3 ${x.region === input.region ? 'border-ink' : 'border-line'}`}>
            <p className="flex items-baseline justify-between gap-2 text-sm">
              <b>{REGION_LABEL[x.region]}</b>
              {x.region === input.region && <span className="text-[12px] text-brick">지금 선택</span>}
            </p>
            <p className="text-[12px] text-mute">{REGION_EG[x.region]}</p>
            <p className="num mt-2 text-2xl font-extrabold">{won(x.price)}</p>
            <div className="my-2 h-1.5 overflow-hidden rounded-full bg-line" aria-hidden>
              <div className="h-full rounded-full bg-brick" style={{ width: `${(x.price / max) * 100}%` }} />
            </div>
            <p className="text-[13px] text-mute">
              {input.noLoan ? '대출 없이' : <>대출 {won(x.loan)} · LTV {x.ltvPct}% · {limitName(x.binding, input.policyLoan)}{limitJosa(x.binding, input.policyLoan)} 결정 · 만기 {x.termYears}년</>}
            </p>
            {/* 정책대출은 빌라면 LTV와 방공제가 달라 최대 집값도 다르다 */}
            {Math.abs(x.other - x.price) >= 100 && <p className="text-[13px]">{isVilla(input) ? '아파트면' : '빌라·오피스텔이면'} <b className="num">{won(x.other)}</b></p>}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ───────── 매달 진행 기록 ───────── */
interface LogEntry {
  /** YYYY-MM */
  month: string;
  cash: number;
  needed: number;
  stage: ReadinessStage;
}
const LOG_KEY = 'homeready.progress.v1';

export function ProgressLog({ cash, needed, stage }: { cash: number; needed: number; stage: ReadinessStage }) {
  const [log, setLog] = useState<LogEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const read = () => {
    try {
      const raw = localStorage.getItem(LOG_KEY);
      const v: unknown = raw ? JSON.parse(raw) : null;
      // 깨진 기록 한 줄 때문에 화면이 멈추지 않게 읽을 수 있는 줄만
      if (Array.isArray(v)) setLog((v as Array<LogEntry | null>).filter((e): e is LogEntry => typeof e?.month === 'string' && Number.isFinite(e.cash) && Number.isFinite(e.needed)));
    } catch {
      /* 무시 */
    }
    setLoaded(true);
  };
  useEffect(read, []);
  useOtherTab(LOG_KEY, read);
  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(LOG_KEY, JSON.stringify(log));
    } catch {
      /* 무시 */
    }
  }, [log, loaded]);

  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const recordedThisMonth = log.some((e) => e.month === month);
  const record = () =>
    setLog((l) => [...l.filter((e) => e.month !== month), { month, cash, needed, stage }].sort((a, b) => a.month.localeCompare(b.month)).slice(-60));
  const first = log[0];
  const last = log.at(-1);
  const months = first && last ? Math.max(1, monthsBetween(first.month, last.month)) : 0;
  const perMonth = first && last && months > 0 ? (last.cash - first.cash) / months : 0;
  const gap = Math.max(0, needed - cash);
  const eta = perMonth > 0 && gap > 0 ? Math.ceil(gap / perMonth) : null;

  return (
    <div className="mt-8 border-t border-line pt-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-0.5 text-base font-bold">매달 진행 기록<Help term="진행 기록">한 달에 한 번 보유 현금을 기록하면 실제로 얼마나 모으고 있는지 보여 줘요.</Help></h3>
        </div>
        <button id="progress-add" type="button" onClick={record} className="min-h-11 rounded-lg border border-ink px-4 text-sm font-bold hover:bg-ink hover:text-stone">
          {recordedThisMonth ? `${month} 기록 고치기` : `${month} 기록하기`} ({won(cash)})
        </button>
      </div>
      {log.length >= 2 && (
        <div className="mt-4">
          <p className="mb-2 text-[15px]">
            {months}개월 동안 한 달 평균 <b className="num">{perMonth >= 0 ? '+' : '−'}{won(Math.abs(perMonth))}</b>
            {eta !== null ? (
              <>
                {' '}· 이 속도면 <b className="num text-brick">{span(eta)}</b> 뒤 필요 현금에 닿아요
                {/* 위 저축 로드맵은 넣은 월 저축과 집값·소득 상승을 따지므로 날짜가 다를 수 있다 */}
                <span className="block text-[13px] text-mute">기록한 실제 속도로, 지금 집값 기준이에요.</span>
              </>
            ) : gap <= 0 ? (
              ' · 필요 현금을 모았어요'
            ) : (
              ''
            )}
          </p>
          <LineChart
            xLabels={log.map((e) => e.month.slice(2).replace('-', '.'))}
            format={(v) => won(v)}
            height={200}
            series={[
              { label: '보유 현금', values: log.map((e) => e.cash), color: 'var(--color-brick)', area: true },
              { label: '필요 현금', values: log.map((e) => e.needed), color: 'var(--color-ink)', dashed: true },
            ]}
          />
        </div>
      )}
      {log.length > 0 && (
        <details className="mt-2 text-sm">
          <summary id="progress-log" className="flex min-h-11 cursor-pointer items-center font-bold">기록 {log.length}개</summary>
          <ul className="grid gap-1">
            {[...log].reverse().map((e) => (
              <li key={e.month} className="flex items-center justify-between gap-3 border-b border-line py-1.5">
                <span className="num">{e.month}</span>
                <span className="num">{won(e.cash)} / {won(e.needed)}</span>
                <span className="text-mute">{e.stage}단계</span>
                <button type="button" onClick={() => { if (!window.confirm(`${e.month} 기록을 지울까요?${e.month === month ? '' : ' 지난달 기록은 다시 넣을 수 없어요.'}`)) return; setLog((l) => l.filter((x) => x.month !== e.month)); focusNext(log.length > 1 ? '#progress-log' : '#progress-add'); }} className="min-h-11 px-2 text-mute underline" aria-label={`${e.month} 기록 지우기`}>
                  지우기
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function monthsBetween(a: string, b: string) {
  const [ay, am] = a.split('-').map(Number);
  const [by, bm] = b.split('-').map(Number);
  return (by! - ay!) * 12 + (bm! - am!);
}

/** 총액 한도 구간 끝에 걸렸을 때: 왜 더 비싼 집이 안 되는지 */
export const wallText = (w: PriceWall) =>
  w.kind === 'policy' ? `${won(w.price)}을 넘는 집은 이 정책대출을 받을 수 없어요. 현금이 남아도 ${won(w.price)}이 최대예요.` :
  `${won(w.price)}을 넘는 집은 ${w.kind === 'ltv' ? `서민·실수요자 우대가 빠져 LTV가 ${w.below}%에서 ${w.above}%로` : `대출 총액 한도가 ${won(w.below)}에서 ${won(w.above)}으로`} 줄어요. 현금이 ${won(Math.ceil(w.cashToPass / 100) * 100)}이 될 때까지는 ${won(w.price)}이 최대예요.`;

/* ───────── 보유 현금별 최대 매매가 ───────── */
export function CashLadder({ input, rules, extraNote }: { input: PurchaseInput; rules: RuleSet; /** 보유 현금에 더한 돈 설명 (보증금·집 판 돈) */ extraNote?: string }) {
  const rows = useMemo(() => {
    const { price: _p, ...rest } = input;
    return affordableByCash(rest, rules);
  }, [input, rules]);
  const topPrice = Math.max(0, ...rows.map((r) => r.price));
  // 현금을 더 모아도 집값이 그대로인 줄이 있으면 총액 한도 구간에 걸린 것
  const wall = useMemo(() => {
    const at = rows.find((r, i) => r.price > 0 && rows[i + 1]?.price === r.price)?.price;
    return at ? priceWall(input, at, rules) : null;
  }, [rows, input, rules]);
  return (
    <section aria-label="보유 현금별로 살 수 있는 집값" className="rounded-2xl border border-line bg-panel p-4 sm:p-5">
      <h2 className="flex items-center gap-0.5 text-base font-bold">
        보유 현금별로 살 수 있는 집값
        <Help term="보유 현금별 집값">보유 현금만 바꿨을 때 살 수 있는 최대 매매가예요. 나머지 조건은 그대로예요.</Help>
      </h2>
      {extraNote && <p className="mt-0.5 text-[13px] text-mute">{extraNote}</p>}
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">{extraNote ? '현금 합계' : '보유 현금'}별 최대 매매가, 대출, 월 상환과 대출 한도를 정한 규칙</caption>
          <thead>
            <tr className="border-b-2 border-ink text-left text-[13px] text-mute">
              <th scope="col" className="py-1 font-normal">{extraNote ? '현금 합계' : '보유 현금'}</th>
              <th scope="col" className="w-[45%] py-1 pl-3 text-right font-normal">최대 매매가</th>
              <th scope="col" className="hidden py-1 pl-3 text-right font-normal min-[420px]:table-cell">대출</th>
              <th scope="col" className="hidden py-1 pl-3 text-right font-normal sm:table-cell">월 상환</th>
              <th scope="col" className="py-1 pl-3 text-right font-normal">한도</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.cash} className={r.current ? 'bg-brick-soft font-bold' : ''} aria-current={r.current ? 'true' : undefined}>
                <th scope="row" className="num py-2 pl-1 text-left font-[inherit]">
                  {won(r.cash)}
                  {r.current && <span className="block text-[12px] text-brick sm:ml-1 sm:inline">지금</span>}
                </th>
                <td className="num py-2 pl-3 text-right">
                  {r.price > 0 ? won(r.price) : '—'}
                  {/* 집값을 막대로 (가장 비싼 줄이 100%) */}
                  <span aria-hidden className="mt-1 block h-1.5 overflow-hidden rounded-full bg-line">
                    <span className={`block h-full rounded-full ${r.current ? 'bg-brick' : 'bg-ink/60'}`} style={{ width: `${topPrice > 0 ? (r.price / topPrice) * 100 : 0}%` }} />
                  </span>
                </td>
                <td className="num hidden py-2 pl-3 text-right min-[420px]:table-cell">{r.loan > 0 ? won(r.loan) : '—'}</td>
                <td className="num hidden py-2 pl-3 text-right sm:table-cell">{r.monthlyPayment > 0 ? won(r.monthlyPayment) : '—'}</td>
                <td className="py-2 pl-3 pr-1 text-right text-[13px]">{r.loan > 0 ? limitName(r.binding, input.policyLoan) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {(() => {
        // 모든 단계에서 대출이 같으면 현금이 느는 만큼(세금 몫을 빼고)만 집값이 오른다
        if (wall) return <p className="mt-2 text-[13px] text-mute">{wallText(wall)}</p>;
        const lent = rows.filter((r) => r.loan > 0);
        if (lent.length < 2 || lent.some((r) => r.loan !== lent[0]!.loan)) return null;
        return (
          <p className="mt-2 text-[13px] text-mute">
            이 구간에서는 대출이 {won(lent[0]!.loan)}으로 같아요 ({limitName(lent[0]!.binding, input.policyLoan)} 한도). 현금을 더 모으면 세금·중개보수 몫을 빼고 그만큼만 집값이 올라요.
          </p>
        );
      })()}
    </section>
  );
}

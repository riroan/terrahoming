'use client';
import { isoDay, tempTwoHomes } from '@/lib/dealDates';
import { parentsTotal, type ParentsCash } from '@/lib/parentsCash';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { withPresaleTerms } from '@/lib/presaleTerms';
import { useKept } from '@/lib/kept';
import { SAVINGS_MODE_KEY } from '@/lib/monthlySaving';
import {
  DEAL_RULES,
  amortize,
  calcPurchase,
  maxTermOf,
  equityPath,
  findLevers,
  formatManwon as won,
  getRuleSet,
  rulesByMonth,
  rulesAtClosing,
  isVilla,
  type OldHome,
  leaseTiming,
  LEASE_RULES,
  LAWD_CODES,
  getRuleSetById,
  LOCAL_DEFERRAL_END_ID,
  maxAffordablePrice,
  purchaseSchedule,
  readiness,
  type ReadinessStage,
  savingsPlan, policySavings, requiredMonthlySaving, waitAndBuy, householdTakeHome, payrollRulesOn,
  type Province,
  type HouseholdInput,
  type PurchaseInput,
  type PurchaseResult,
  type RepaymentMethod,
  type RuleSet,
} from '@terrahoming/engine';
import { Help, LineChart, NumberInput, MoneyInput, Select, field, labelCls, YEARLY_MAX, span } from './ui';
import { downloadIcs, type DayEvent } from './ics';
import { RATE_TYPE_NAME, addDealDays, fmtDealDate, isWeekend, loadDealDates, needsPermit, saveDealDates, type CurrentHome } from './panels3';
import { PresaleSchedulePanel } from './presaleSchedulePanel';
import { eulReul, euroRo, type Household, type SaleState } from './panels2';
import { limitJosa, limitName, policyProduct } from '@/lib/policyLoan';
import { SaleTiming, type SaleTimingValue } from './SaleTiming';
import { useJson } from './marketData';

// 보유세는 6월 1일 소유자에게 매긴다: 5월 중순~6월 1일 잔금이면 알려 준다
// 몇 년 뒤 추정치는 100만 원 단위로
const r100 = (v: number) => Math.round(v / 100) * 100;
const nearJune1 = (d: Date) => (d.getMonth() === 4 && d.getDate() >= 15) || (d.getMonth() === 5 && d.getDate() === 1);


/* ───────── 한도 늘리는 방법 ───────── */
export function LeversPanel({ input, rules, result, onApply, ownCash = input.cash, reverse = false }: {
  /** '얼마짜리까지 되나': 방법마다 살 수 있는 가장 비싼 집의 대출을 견준다 */
  reverse?: boolean;
  input: PurchaseInput;
  /** 신용대출을 갚는 데 쓸 수 있는 현금 (기존 집 판 돈은 잔금 때 들어오므로 뺀다) */
  ownCash?: number;
  rules: RuleSet;
  result: PurchaseResult;
  onApply: (patch: Partial<PurchaseInput>) => void;
}) {
  const levers = useMemo(() => findLevers(input, rules, reverse), [input, rules, reverse]);
  const patchOf: Partial<Record<string, Partial<PurchaseInput>>> = {
    fixedRate: { rateType: 'fixed' },
    periodicRate: { rateType: 'periodic' },
    // 갚을 현금이 모자라면 적용 버튼을 두지 않는다
    ...(ownCash >= input.creditBalance ? { repayCredit: { creditBalance: 0, cash: input.cash - input.creditBalance } } : {}),
    ...(ownCash >= Math.round(input.creditBalance / 2)
      ? { halfCredit: { creditBalance: input.creditBalance - Math.round(input.creditBalance / 2), cash: input.cash - Math.round(input.creditBalance / 2) } }
      : {}),
    lowMid: { lowMid: true },
    longerTerm: { termYears: maxTermOf(input, rules) },
    nonBank: { lender: 'nonBank' },
    // 엔진과 똑같이 지난 소득도 같이 올린다 (올해 소득만 오르면 평균으로 심사해 한도가 되레 준다)
    incomeUp: {
      annualIncome: Math.round(input.annualIncome * 1.1),
      ...((input.incomeBefore ?? 0) > 0 ? { incomeBefore: Math.round(input.incomeBefore! * 1.1) } : {}),
      ...((input.incomeBefore2 ?? 0) > 0 ? { incomeBefore2: Math.round(input.incomeBefore2! * 1.1) } : {}),
    },
  };
  const maxGain = Math.max(1, ...levers.map((l) => l.gain));
  // 한도가 늘면 살 수 있는 최대 집값이 얼마나 오르는지 (현금이 드는 방법은 그만큼 빼고 계산)
  const priceGain = useMemo(() => {
    const { price: _p, ...rest } = input;
    const base = maxAffordablePrice(rest, rules).price;
    const out: Record<string, number> = {};
    for (const l of levers) {
      const patch = patchOf[l.id];
      if (patch) out[l.id] = maxAffordablePrice({ ...rest, ...patch }, rules).price - base;
    }
    return out;
  }, [input, rules, levers]); // patchOf는 input·rules로만 정해진다

  if (input.noLoan) return <p className="text-mute">대출 없이 사는 것으로 계산하고 있어요. 대출을 받으려면 '다른 대출·추가 조건'에서 '대출 없이 사기'를 끄세요.</p>;
  if (result.ltvPct === 0) {
    return <p className="text-mute">이 지역에서 지금 보유 상태로는 주택구입 목적 주담대가 나오지 않아 늘릴 방법이 없어요. 기존 주택을 처분하는 조건으로 바꾸거나 비규제 지역을 검토해 보세요.</p>;
  }
  if (result.policy && !result.policy.eligible) {
    return <p className="text-mute">지금 조건으로는 {result.policy.product.name}{eulReul(result.policy.product.name)} 받을 수 없어요. {result.policy.reasons.join('. ')}.</p>;
  }
  if (levers.length === 0) {
    return (
      <p className="text-mute">
        지금 한도는 <b className="text-ink">{limitName(result.binding, result.policy)}</b>{limitJosa(result.binding, result.policy)} 결정하고 있어서 금리 유형, 만기, 신용대출을 바꿔도 더 늘지 않아요.
        {result.binding === 'cap' && !result.policy && ' 시가 구간별 총액 한도는 소득과 상관없이 고정이에요.'}
        {result.binding === 'cap' && !result.policy && (() => {
          // 한 구간 아래 집값이면 총액 한도가 커진다 (예: 15억 이하 6억)
          const i = rules.capTiers.findIndex(([lim]) => lim === null || input.price <= lim);
          const lower = i > 0 ? rules.capTiers[i - 1] : undefined;
          return lower && lower[0] !== null ? ` 집값을 ${won(lower[0])} 이하로 낮추면 총액 한도가 ${won(lower[1])}으로 커져요.` : null;
        })()}
        {result.binding === 'ltv' && (reverse ? ' 현금을 더 모아야 더 비싼 집을 살 수 있어요.' : result.cashGap >= 0 ? ' 지금 현금으로 이 집을 살 수 있어 대출을 더 늘릴 필요는 없어요.' : ' LTV는 집값에 비례하므로 현금을 더 모으는 것이 유일한 방법이에요.')}
        {result.binding === 'budget' && ' 직접 정한 월 상환 상한을 높이거나 비워 두면 규제 한도까지 볼 수 있어요.'}
      </p>
    );
  }
  return (
    <div>
      <ul className="grid gap-3">
        {levers.map((l) => (
          <li key={l.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl border border-line p-3">
            <div>
              {/* 제목은 한 줄 따로, 늘어나는 한도는 그 아래 (제목 길이에 따라 옆에 붙었다 내려갔다 하지 않게) */}
              <div>
                {/* 제목이 줄바꿈돼도 ⓘ는 마지막 단어에 붙여 둔다 */}
                <span>
                  <b>{l.label.slice(0, l.label.lastIndexOf(' ') + 1)}</b>
                  <span className="whitespace-nowrap">
                    <b>{l.label.slice(l.label.lastIndexOf(' ') + 1)}</b>{' '}
                    <Help term={l.label}>
                      {l.caveat}
                      {l.cashCost > 0 && ` 현금 ${won(l.cashCost)}이 들어요.`} 바꾼 뒤에는 {limitName(l.binding, result.policy)}{limitJosa(l.binding, result.policy)} 한도를 결정해요.
                    </Help>
                  </span>
                </span>
              </div>
              <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2">
                <span className="num font-bold text-brick">+{won(l.gain)}</span>
                <span className="num text-sm text-mute">→ {won(l.loan)}</span>
              </p>
              {!patchOf[l.id] ? (
                <p className="mt-0.5 text-sm text-mute">지금 보유 현금으로는 {won(l.cashCost)}을 갚을 수 없어요.</p>
              ) : (Math.abs(priceGain[l.id] ?? 0) >= 1 || l.cashCost > 0) && (
                <p className="mt-0.5 text-sm tabular-nums">
                  {l.cashCost > 0 && <span className="text-mute">현금 −{won(l.cashCost)} · </span>}
                  {(priceGain[l.id] ?? 0) >= 1 ? (
                    <>살 수 있는 집 <b>+{won(priceGain[l.id]!)}</b></>
                  ) : (priceGain[l.id] ?? 0) <= -1 ? (
                    <>살 수 있는 집 <b>−{won(-priceGain[l.id]!)}</b> ({l.cashCost > 0 ? '현금이 줄어서' : result.policy ? '소득 기준을 넘어서' : `소득이 ${won(rules.lowMidLtv.maxIncome)}을 넘어 LTV 우대가 빠져서`})</>
                  ) : (
                    <>살 수 있는 집은 그대로</>
                  )}
                </p>
              )}
              <div className="mt-1.5 h-2 overflow-hidden rounded bg-line/60">
                <div className="h-full rounded bg-brick" style={{ width: `${(l.gain / maxGain) * 100}%` }} />
              </div>
            </div>
            {patchOf[l.id] && (
              <button type="button" onClick={() => onApply(patchOf[l.id]!)} className="min-h-11 rounded-lg border border-ink px-3 text-sm font-bold hover:bg-ink hover:text-stone sm:px-4 print:hidden">
                적용<span className="max-sm:sr-only">해 보기</span>
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ───────── 대금 일정 ───────── */
/** 이 단계에 낼 돈을 무엇으로 내나. 대출이 잔금보다 크면 남는 대출금이 나에게 온다 */
const paidWith = (st: { fromCash: number; fromLoan: number }) =>
  st.fromCash < -0.5 ? `대출 ${won(st.fromLoan)}으로 내고 ${won(-st.fromCash)} 남음` : `내 현금 ${won(st.fromCash)}${st.fromLoan > 0 ? ` + 대출 ${won(st.fromLoan)}` : ''}`;

/** 분양은 중도금·입주 일정이 따로 있어 다른 화면을 쓴다 */
export function SchedulePanel({ rules, takeHome, ...props }: Parameters<typeof DealSchedule>[0] & { rules: RuleSet; takeHome?: number }) {
  return props.input.presale ? <PresaleSchedulePanel {...props} rules={rules} takeHome={takeHome} /> : <DealSchedule {...props} />;
}

function DealSchedule({ order, input, result, lateCash = 0, saleCash = 0, oldLoan = 0, bornBy, rulesEnd, rulesLabel }: {
  /** 먼저 팔기와 먼저 사기 비교 (잔금 뒤에 돌려받는 보증금을 넣어 그린다) */
  order?: (lateLease: number) => React.ReactNode;
  /** 기존 집에 남은 대출 */
  oldLoan?: number;
  /** 신생아 특례로 계산 중이고 아직 태어나지 않았으면, 이날 뒤라야 대출이 나온다 (YYYY-MM-DD) */
  bornBy?: string;
  input: PurchaseInput;
  result: PurchaseResult;
  /** 잔금일에 돌려받는 전세 보증금 */
  lateCash?: number;
  /** 보유 현금에 더한 기존 집 판 돈 (먼저 사면 잔금에 못 쓴다) */
  saleCash?: number;
  /** 지금 계산에 쓴 규칙이 끝나는 날 (YYYY-MM-DD) */
  rulesEnd?: string;
  rulesLabel?: string;
}) {
  // 기존 집을 언제 파나: 먼저 팔기(판 돈은 그 집 잔금 때) / 이미 팔아 돈을 받음 / 먼저 사기
  const [saleTiming, setSaleTiming] = useKept<SaleTimingValue>('schedule.saleTiming', 'sellFirst', ['sellFirst', 'sold', 'buyFirst']);
  const buyFirst = saleTiming === 'buyFirst';
  const cash = input.cash - (buyFirst ? saleCash : 0);
  const [depositPct, setDeposit] = useKept('schedule.deposit', 10);
  const [middlePct, setMiddle] = useKept('schedule.middle', 0);
  const [balanceDays, setBalanceDaysRaw] = useState(60);
  const [contract, setContract] = useState<string | null>(null);
  // 지금 사는 집 전·월세 만기 (보증금을 잔금에 보탤 때만 묻는다)
  const [leaseEnd, setLeaseEndRaw] = useState('');
  /** 보증금 중 전세대출 (살까 말까의 '계속 살기'와 같은 값). 집주인이 돌려줄 돈은 이 몫까지다 */
  const [stayLoan, setStayLoan] = useKept('rent.stayLoan', -1);
  const [home, setHomeRaw] = useState<CurrentHome>({ district: '', areaM2: 84, name: '' });
  // 매수 절차 탭과 같은 계약일·잔금일을 쓴다
  useEffect(() => {
    const d = loadDealDates(input);
    setContract(d.contract);
    setBalanceDaysRaw(d.balanceDays);
    setLeaseEndRaw(d.leaseEnd);
    setHomeRaw(d.home);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsPermit(input)]);
  /** 날짜를 고치는 동안 잠깐 빈 값 (다 지우고 나가면 기본 날짜로 돌아간다) */
  const [contractText, setContractText] = useState<string | null>(null);
  const setContractDate = (v: string) => {
    saveDealDates({ contract: v });
    setContractText(null);
    setContract(loadDealDates(input).contract);
  };
  const setBalanceDays = (v: number) => {
    setBalanceDaysRaw(v);
    saveDealDates({ balanceDays: v });
  };
  const setHome = (patch: Partial<CurrentHome>) => {
    const next = { ...home, ...patch };
    setHomeRaw(next);
    saveDealDates({ home: next });
  };
  const setLeaseEnd = (v: string) => {
    setLeaseEndRaw(v);
    saveDealDates({ leaseEnd: v });
  };
  const balanceIso = contract ? isoDay(addDealDays(contract, balanceDays)) : undefined;
  // 결과가 쓰는 규칙(확정된 잔금 무렵 규칙이 더 불리하면 그 규칙)이 잔금 전에 끝나면, 다음 규칙으로 얼마나 달라지는지 알린다
  const laterRules = balanceIso && rulesEnd && balanceIso > rulesEnd ? getRuleSet(addDealDays(balanceIso, 0), true) : null;
  const later = useMemo(() => (laterRules && laterRules.label !== rulesLabel ? calcPurchase(input, laterRules) : null), [input, laterRules, rulesLabel]);
  const loanDiff = later ? later.loan - result.loan : 0;
  const lease = lateCash > 0 && leaseEnd && /^\d{4}-\d{2}-\d{2}$/.test(leaseEnd) ? leaseTiming(leaseEnd, balanceIso, isoDay(new Date())) : null;
  // 잔금일이 보증금 받는 날보다 빠르면 그날 보증금을 못 쓴다
  const leaseLate = lease?.balanceMinusRefund !== undefined && lease.balanceMinusRefund < 0;
  const usableLate = leaseLate ? 0 : lateCash;
  // 잔금일에 쓸 수 있는 현금 (보증금을 잔금 뒤에 받으면 뺀다), 계약금·중도금 때 쓸 수 있는 현금
  const cashAtBalance = cash - (leaseLate ? lateCash : 0);
  // 기존 집 판 돈도 그 집 잔금 때 들어오니 새 집 계약금·중도금에는 못 쓴다고 본다 (먼저 사면 이미 뺐다)
  const saleLate = saleTiming === 'sellFirst' ? saleCash : 0;
  const cashEarly = cash - lateCash - saleLate;
  const s = useMemo(
    () => purchaseSchedule(result, cashAtBalance, { depositPct, middlePct, middleDays: Math.round(balanceDays / 2), balanceDays }, usableLate),
    [result, cashAtBalance, depositPct, middlePct, balanceDays, usableLate],
  );
  /**
   * 잔금일을 보증금 받는 날에 맞춘 계약일과 잔금까지 일수. 잔금일이 주말이면 대출이 안 나오니 다음 평일로 미룬다.
   * 그 계약일이 집주인에게 알릴 기한을 넘으면, 살 집을 정하고 알릴 수 있게 기한 일주일 전에 계약하고 잔금까지 기간을 늘린다
   */
  const matched = (() => {
    if (!contract || !lease || !((lease.balanceMinusRefund ?? 0) < 0)) return null;
    let shift = -lease.balanceMinusRefund!;
    while (isWeekend(addDealDays(contract, shift + balanceDays))) shift++;
    const early = addDealDays(lease.noticeBy, -7);
    const later = Math.round((addDealDays(contract, shift).getTime() - early.getTime()) / 86_400_000);
    const pull = later > 7 && early >= addDealDays(contract, 0) && balanceDays + later <= 180 ? later : 0;
    // 계약일이 주말이면 앞 평일로 당기고, 잔금일은 그대로 두게 그만큼 늘린다
    let back = pull;
    while (isWeekend(addDealDays(contract, shift - back)) && shift - back > 0 && balanceDays + back < 180) back++;
    return { contract: isoDay(addDealDays(contract, shift - back)), days: balanceDays + back };
  })();
  const dateOf = (d: number) => (contract ? fmtDealDate(addDealDays(contract, d)) : '');
  // 단계마다 그때까지 쓴 현금이 그때 가진 현금을 넘는 만큼 (첫 단계만 보면 뒤의 큰 부족분을 놓친다)
  // 만원 단위로 반올림해 부동소수 찌꺼기를 '0만 모자라요'로 보이지 않게 한다
  const needAt = (st: (typeof s.steps)[number]) => Math.max(0, Math.round(st.cashUsedToDate - (st.id === 'deposit' || st.id === 'middle' ? cashEarly : cashAtBalance)));
  const maxNeed = Math.max(0, ...s.steps.map(needAt));
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="grid content-start gap-3">
        <NumberInput id="dep" label="계약금 비율" unit="%" value={depositPct} step={1} onChange={(v) => { const d = Math.min(100, v); setDeposit(d); if (middlePct > 100 - d) setMiddle(100 - d); }} />
        {saleCash > 0 && (
          <SaleTiming saleCash={saleCash} value={saleTiming} onChange={setSaleTiming} />
        )}
        <NumberInput id="mid" label="중도금 비율" unit="%" value={middlePct} step={5} onChange={(v) => setMiddle(Math.min(90, 100 - depositPct, v))} />
        <div>
          <label htmlFor="sch-contract" className="mb-1 flex items-center gap-0.5 text-sm text-mute">
            계약일 (예정)
            <Help term="계약일">넣지 않으면 2주 뒤, 허가를 받아야 하는 규제지역은 4주 뒤로 봐요. '매수 절차'와 같은 날짜를 써요.</Help>
          </label>
          <input id="sch-contract" type="date" value={contractText ?? contract ?? ''} onChange={(e) => (e.target.value ? setContractDate(e.target.value) : setContractText(''))} onBlur={() => contractText === '' && setContractDate('')} className={`${field} w-full`} />
        </div>
        <NumberInput
          id="bal"
          label="계약 후 잔금까지"
          unit="일"
          value={balanceDays}
          step={10}
          onChange={(v) => setBalanceDays(Math.max(30, Math.min(180, Math.round(v))))}
          help={<Help term="일정">대출은 잔금일에 나오므로 계약금과 중도금은 모두 내 현금이어야 해요.</Help>}
        />
        {balanceDays >= 180 && <p className="-mt-2 text-[13px] text-mute" role="status">180일까지만 넣을 수 있어요. 더 늦추려면 계약일을 미루세요.</p>}
        {lateCash > 0 && (
          <div>
            <label htmlFor="lease-end" className="mb-1 flex items-center gap-0.5 text-sm text-mute">
              지금 사는 집 계약 만기일
              <Help term="만기와 잔금일">보증금은 보통 만기일에 돌려받아요. 잔금일이 만기보다 빠르면 그날 보증금을 잔금에 쓸 수 없어요. 나간다는 통지는 만기 2개월 전까지 해야 하고, 늦으면 계약이 같은 조건으로 연장돼요(묵시적 갱신).</Help>
            </label>
            <input id="lease-end" type="date" value={leaseEnd} onChange={(e) => setLeaseEnd(e.target.value)} className={`${field} w-full`} />
          </div>
        )}
        {lateCash > 0 && (
          <fieldset className="grid gap-3">
            <legend className="mb-1 flex items-center gap-0.5 text-sm text-mute">
              지금 사는 집 (보증금 돌려받기 점검)
              <Help term="역전세 점검">{`주변 신규 전세(갱신·월세 제외)가 내 보증금의 ${LEASE_RULES.reverseJeonseFactorPct}%보다 낮으면, 집주인이 다음 세입자 보증금으로 내 보증금을 돌려주기 어려울 수 있어요(역전세). 단지 이름을 넣으면 그 단지부터 봐요.`}</Help>
            </legend>
            <Select id="home-district" label="지금 사는 구" value={home.district} options={HOME_DISTRICTS} onChange={(v) => setHome({ district: v })} />
            {home.district && <MoneyInput id="home-loan" label="지금 받은 전세대출 (있으면)" value={stayLoan < 0 ? null : stayLoan} onChange={(n) => setStayLoan(Math.max(0, n))} onClear={() => setStayLoan(-1)} placeholder="없으면 비워 두세요" />}
            {home.district && (
              <div className="grid grid-cols-2 gap-3">
                <NumberInput id="home-area" label="전용면적" unit="㎡" value={home.areaM2} step={1} onChange={(v) => setHome({ areaM2: v })} />
                <div>
                  <label htmlFor="home-name" className={labelCls}>단지 이름 (선택)</label>
                  <input id="home-name" value={home.name} onChange={(e) => setHome({ name: e.target.value })} placeholder="예: 래미안" className={`${field} w-full`} />
                </div>
              </div>
            )}
          </fieldset>
        )}
      </div>
      <div>
        {lateCash > 0 && home.district && <ReverseJeonse deposit={lateCash + Math.max(0, stayLoan)} home={home} />}
        {lease && (
          <div className={`mb-4 grid gap-1 border-l-[3px] px-3 py-2 text-sm ${leaseLate || lease.daysToNotice < 0 ? 'border-brick bg-brick-soft' : 'border-ok bg-ok/10'}`} role="note">
            {lease.implicitEnd ? (
              <p>
                {lease.expired ? (
                  <b>만기일이 이미 지났어요.</b>
                ) : (
                  <b>통지 기한({fmtDealDate(addDealDays(lease.noticeBy, 0))})이 지났어요.</b>
                )}{' '}
                {lease.expired ? '아직 살고 있다면 계약이 같은 조건으로 연장된 상태예요.' : '아직 알리지 않았다면 계약이 자동 연장됐을 수 있어요.'} 지금 알리면 {LEASE_RULES.implicitTerminationMonths}개월 뒤인{' '}
                <b>{fmtDealDate(addDealDays(lease.implicitEnd, 0))}</b>에 끝나고 그때 보증금을 받는다고 봤어요.
              </p>
            ) : (
              <p>
                만기 {LEASE_RULES.noticeByMonths}개월 전인 <b>{fmtDealDate(addDealDays(lease.noticeBy, 0))}</b>까지 집주인에게 나간다고 알리세요{lease.daysToNotice >= 0 ? ` (${lease.daysToNotice}일 남음)` : ''}.
                {' '}아직 살 준비가 안 됐다면 같은 기간({fmtDealDate(addDealDays(lease.renewalFrom, 0))}부터)에 계약갱신요구권을 써서 2년 더, 보증금 인상 {LEASE_RULES.renewalCapPct}% 안에서 살 수 있어요.
              </p>
            )}
            {lease.balanceMinusRefund !== undefined &&
              (leaseLate ? (
                <>
                  <p className="font-bold text-brick">
                    잔금일이 보증금 받는 날보다 {-lease.balanceMinusRefund}일 빨라요. 보증금 {won(lateCash)} 없이 잔금을 내야 해서 아래 일정은 보증금을 빼고 계산했어요. 잔금일을 늦추거나 집주인과 반환일을 맞추세요.
                  </p>
                  {matched && (
                    <button type="button" onClick={() => { if (matched.days !== balanceDays) setBalanceDays(matched.days); setContractDate(matched.contract); }} className="min-h-9 text-left font-bold underline underline-offset-4">
                      {matched.days === balanceDays ? `계약일을 ${fmtDealDate(addDealDays(matched.contract, 0))}로 미뤄 날짜 맞추기` : `계약일 ${fmtDealDate(addDealDays(matched.contract, 0))}, 잔금 ${matched.days}일 뒤로 날짜 맞추기`}
                    </button>
                  )}
                  {-lease.balanceMinusRefund >= 45 && result.monthlyPayment > 0 && (
                    <p>그사이 약 {Math.round(-lease.balanceMinusRefund / 30.4)}개월은 주담대(월 {won(result.monthlyPayment)})와 지금 집 월세·전세대출 이자를 같이 내요.</p>
                  )}
                  {needsPermit(input) && result.price > DEAL_RULES.jeonseLoanRecall.regulatedAptOver && (
                    <p>전세대출이 있다면 아파트를 등기하는 날 갚아야 해요. 보증금보다 먼저 나갈 돈이라 따로 마련해 두세요.</p>
                  )}
                </>
              ) : lease.balanceMinusRefund > 0 ? (
                <p>보증금을 받고 {lease.balanceMinusRefund}일 뒤가 잔금일이에요. 그사이 지낼 곳과 짐 보관을 챙기세요.</p>
              ) : (
                <p>잔금일과 보증금 받는 날이 같아요. 같은 날 이사하는 흐름이에요.</p>
              ))}
          </div>
        )}
        {needsPermit(input) && contract && (
          <p className="mb-4 border-l-[3px] border-line px-3 py-1.5 text-sm">
            허가구역 아파트면 계약 3주 전인 <b>{fmtDealDate(addDealDays(contract, -21))}</b>까지 구청에 허가를 신청하세요.
            {addDealDays(contract, -21) < new Date(new Date().toDateString()) && <b className="block text-brick">이미 지났어요. 허가가 나야 계약할 수 있으니 계약일을 늦추세요.</b>}
          </p>
        )}
        {saleCash > 0 && saleTiming !== 'sold' && order?.(leaseLate ? lateCash : 0)}
        {buyFirst && saleCash > 0 && (
          <p className="mb-4 border-l-[3px] border-brick bg-brick-soft px-3 py-1.5 text-sm" role="note">
            {oldLoan > 0 && `기존 집 대출 ${won(oldLoan)}이 남은 채로 사면 그 원리금만큼 새 대출이 줄어요. `}기존 집은 {tempTwoHomes(input)} 안에 팔아야 양도세 비과세를 받아요(일시적 2주택).
          </p>
        )}
        {bornBy && balanceIso && balanceIso < bornBy && (
          <p className="mb-4 border-l-[3px] border-brick bg-brick-soft px-3 py-1.5 text-sm" role="note">
            <b>신생아 특례는 아이가 태어난 뒤에 신청해요.</b> 심사에 한 달쯤 걸리니 잔금일을 {fmtDealDate(addDealDays(bornBy, 0))} 뒤로 잡으세요.
          </p>
        )}
        <ol className="relative grid gap-0 border-l-2 border-ink pl-5">
          {s.steps.map((st) => {
            const need = needAt(st);
            const short = need > 0 || s.firstShortfall === st.id;
            return (
              <li key={st.id} className="relative pb-5 last:pb-0">
                <span className={`absolute -left-[27px] top-1 h-3 w-3 rounded-full ${short ? 'bg-brick' : 'bg-ink'}`} />
                {/* 날짜는 한 줄 따로, 그 아래 항목(왼쪽)과 금액(오른쪽) — 긴 항목 이름에 금액이 밀려 내려가지 않게 */}
                <p className="text-sm text-mute tabular-nums">{[dateOf(st.day), st.day > 0 ? `D+${st.day}` : '계약일'].filter(Boolean).join(' · ')}</p>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="flex min-w-0 items-baseline gap-1">
                    <b className="text-lg">{st.label}</b>
                    {st.note && <Help term={st.label}>{st.note}</Help>}
                  </span>
                  <span className="num ml-auto text-lg font-bold">{won(st.amount)}</span>
                </div>
                {contract && st.id !== 'tax' && isWeekend(addDealDays(contract, st.day)) && <p className="text-[13px] font-bold text-brick">주말이에요. 앞뒤 평일로 옮기세요.</p>}
                {contract && st.id === 'balance' && nearJune1(addDealDays(contract, st.day)) && (
                  <p className="text-[13px] text-warn">6월 1일까지 잔금을 치르면 그해 재산세·종부세를 내가 내요. 6월 2일 이후로 잡으면 매도인 몫이에요.</p>
                )}
                <p className="mt-0.5 text-sm tabular-nums">
                  {paidWith(st)} · 누적 현금 {won(st.cashUsedToDate)}
                </p>
                {st.id === 'balance' && laterRules && !input.noLoan && (() => {
                  if (!later)
                    return <p className="text-[13px] text-warn">대출 심사는 잔금 무렵 규칙을 따라요. 지금 계산은 {rulesLabel} 기준이라 달라질 수 있어요.</p>;
                  // 한도가 그대로면 경고할 일이 아니다: 짧게 흐린 글로
                  return Math.abs(loanDiff) < 100 ? (
                    <p className="text-[13px] text-mute">잔금 무렵인 {laterRules.label} 기준으로 계산해도 대출 한도는 거의 같아요.</p>
                  ) : (
                    <p className="text-[13px] text-warn">
                      대출 심사는 잔금 무렵 규칙을 따라요. {laterRules.label} 기준이면 대출 한도가 {won(Math.abs(loanDiff))} {loanDiff > 0 ? '늘어요.' : '줄어요.'}
                    </p>
                  );
                })()}
                {st.id === 'balance' && usableLate > 0 && <p className="mt-0.5 text-sm text-ok">이날 돌려받는 보증금 {won(usableLate)}을 보태요.</p>}
                {short && (
                  <p className="mt-1 border-l-[3px] border-brick bg-brick-soft px-3 py-1 text-sm">
                    여기까지 현금이 {won(need)} 모자라요.
                    {usableLate > 0 && (st.id === 'deposit' || st.id === 'middle') && ' 보증금은 잔금일에야 돌려받으니 이 돈은 다른 현금으로 내야 해요.'}
                    {saleLate > 0 && (st.id === 'deposit' || st.id === 'middle') && ' 기존 집 판 돈은 그 집 잔금 때 들어와요. 기존 집 매수인에게 받는 계약금이나 다른 현금으로 내야 해요.'}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
        {maxNeed > 0 && (
          <p className="mt-4 border-l-[3px] border-brick bg-brick-soft px-3 py-1.5 text-sm" role="note">
            <b>이 일정대로면 현금이 최대 {won(maxNeed)} 모자라요.</b>{' '}
            {buyFirst ? '먼저 사면 판 돈이 아직 없어요. 기존 집을 새 집 잔금 전에 팔거나(잔금일 맞추기) 그만큼 브리지(일시) 대출을 따로 알아봐야 해요.' : '계약금 비율·잔금일을 바꾸거나 매매가를 낮춰 보세요.'}
          </p>
        )}
        {contract && (
          <button
            type="button"
            onClick={() => {
              const ev: DayEvent[] = s.steps.map((st) => ({
                date: isoDay(addDealDays(contract, st.day)),
                title: `${st.label} ${won(st.amount)}`,
                description: `${paidWith(st)}. ${st.note}`,
              }));
              // 거래 신고는 보통 중개사가 하지만, 자금조달계획서는 내가 써서 줘야 한다
              ev.push({ date: isoDay(addDealDays(contract, DEAL_RULES.reportDays)), title: '거래 신고·자금조달계획서 기한', description: `계약일부터 ${DEAL_RULES.reportDays}일 안에 신고해야 해요. 규제지역이거나 ${won(DEAL_RULES.fundingPlanMinPriceNonRegulated)} 이상이면 자금조달계획서도 내요.` });
              // 취득세는 보통 잔금일에 법무사가 내지만, 직접 낸다면 이날까지
              ev.push({ date: isoDay(addDealDays(contract, balanceDays + DEAL_RULES.acquisitionTaxDays)), title: '취득세 신고·납부 기한', description: `잔금일부터 ${DEAL_RULES.acquisitionTaxDays}일 안에 신고·납부해야 해요. 등기 때 이미 냈다면 끝이에요.` });
              if (needsPermit(input) && isoDay(addDealDays(contract, -21)) >= isoDay(new Date())) ev.push({ date: isoDay(addDealDays(contract, -21)), title: '토지거래허가 신청 기한', description: `허가구역 아파트면 계약 전에 구청 허가를 받아야 해요. 심사는 업무일 ${DEAL_RULES.permit.reviewBusinessDays}일까지 걸려요.` });
              if (lease && !lease.implicitEnd && lease.renewalFrom >= isoDay(new Date())) ev.push({ date: lease.renewalFrom, title: '계약갱신요구권 쓸 수 있는 기간 시작', description: `만기 ${LEASE_RULES.renewalFromMonths}개월 전부터 ${LEASE_RULES.noticeByMonths}개월 전까지 갱신을 요구할 수 있어요(1회, 2년, 보증금 인상 ${LEASE_RULES.renewalCapPct}% 이내). 아직 살 준비가 안 됐다면 이 기간에 정하세요.` });
              if (lease && !lease.implicitEnd && lease.daysToNotice >= 0) ev.push({ date: lease.noticeBy, title: '집주인에게 나간다고 알리기 (통지 기한)', description: `만기 ${LEASE_RULES.noticeByMonths}개월 전까지 알려야 묵시적 갱신을 막을 수 있어요.` });
              downloadIcs('terrahoming-schedule.ics', ev);
            }}
            className="mt-4 min-h-11 rounded-lg border border-line px-4 text-sm hover:border-ink print:hidden"
          >
            캘린더에 일정 넣기 (.ics)
          </button>
        )}
        {!s.firstShortfall && maxNeed === 0 && <p className="mt-4 border-l-[3px] border-ok bg-ok/10 px-3 py-1.5 text-sm">모든 단계를 지금 현금으로 낼 수 있어요. 잔금 후 {won(cashAtBalance - s.steps.at(-1)!.cashUsedToDate)}이 남아요.</p>}
      </div>
    </div>
  );
}

/* ───────── 상환 계획 ───────── */
export function RepaymentPanel({ input, result }: { input: PurchaseInput; result: PurchaseResult }) {
  const [method, setMethod] = useKept<RepaymentMethod>('repay.method', 'equalPayment', ['equalPayment', 'equalPrincipal']);
  const eq = useMemo(() => amortize(result.loan, input.ratePct, result.termYears, 'equalPayment'), [result.loan, input.ratePct, result.termYears]);
  const pr = useMemo(() => amortize(result.loan, input.ratePct, result.termYears, 'equalPrincipal'), [result.loan, input.ratePct, result.termYears]);
  const a = method === 'equalPayment' ? eq : pr;
  const [growth, setGrowth] = useKept('repay.growth', 2);
  const [view, setView] = useKept<'loan' | 'equity'>('repay.view', 'loan', ['loan', 'equity']);
  const eqPath = useMemo(() => equityPath(result.price, result.loan, a, growth), [result.price, result.loan, a, growth]);
  if (result.loan <= 0) return <p className="text-mute">대출이 없어 상환 계획이 없어요.</p>;
  const at10 = eqPath[Math.min(10, eqPath.length - 1)]!;
  const xs = ['0', ...a.years.map((y) => `${y.year}년`)];
  const monthlyIncome = input.annualIncome / 12;
  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-1.5">
        {(
          [
            ['equalPayment', '원리금균등'],
            ['equalPrincipal', '원금균등'],
          ] as const
        ).map(([m, t]) => (
          <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)} className={`min-h-11 rounded-lg border px-4 text-[15px] ${method === m ? 'border-ink bg-ink text-stone' : 'border-line bg-stone'}`}>
            {t}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fit,minmax(9em,1fr))] sm:gap-3">
        {[
          ['첫 달 상환액', won(a.firstMonthly)],
          ['마지막 달 상환액', won(a.lastMonthly)],
          ['총이자', won(a.totalInterest)],
          ['첫 달 ÷ 월소득', `${monthlyIncome > 0 ? ((a.firstMonthly / monthlyIncome) * 100).toFixed(0) : 0}%`],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl bg-stone/70 px-2.5 py-2.5 sm:px-3">
            <b className="num block whitespace-normal text-base leading-snug min-[360px]:text-lg sm:text-xl">{v}</b>
            <span className="text-[13px] text-mute">{k}</span>
          </div>
        ))}
      </div>
      {/* 이자가 없으면(금리 0%, 대출 0) 두 방식이 같아 견줄 게 없다 */}
      {eq.totalInterest - pr.totalInterest >= 1 && (
        <p className="mt-3 text-sm text-mute">
          원금균등: 총이자 −{won(eq.totalInterest - pr.totalInterest)}, 첫 달 +{won(pr.firstMonthly - eq.firstMonthly)}
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
        <div className="flex gap-1.5">
          {(
            [
              ['loan', '대출 잔액'],
              ['equity', '내 순자산'],
            ] as const
          ).map(([v, t]) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`min-h-11 rounded-full border px-4 text-sm ${view === v ? 'border-ink bg-ink text-stone' : 'border-line'}`}>
              {t}
            </button>
          ))}
        </div>
        {view === 'equity' && (
          <div className="w-40">
            <NumberInput id="eq-growth" max={YEARLY_MAX} label="집값 연 상승률" unit="%" value={growth} step={0.5} onChange={setGrowth} />
          </div>
        )}
      </div>
      <div className="mt-3 max-w-4xl">
        {view === 'loan' ? (
          <LineChart
            xLabels={xs}
            format={(v) => won(v)}
            series={[
              { label: '대출 잔액', values: [result.loan, ...a.years.map((y) => y.balance)], color: 'var(--color-brick)', area: true },
              { label: '낸 이자 누계', values: [0, ...a.years.map((_, i) => a.years.slice(0, i + 1).reduce((s, y) => s + y.interest, 0))], color: 'var(--color-ink)', dashed: true },
            ]}
          />
        ) : (
          <>
            <p className="mb-2 text-[15px]">
              {at10.year}년 뒤 집값 <b className="num">{won(at10.value)}</b>, 남은 대출 <b className="num">{won(at10.balance)}</b> → 내 몫 <b className="num text-brick">{won(at10.equity)}</b>
              <span className="text-mute"> (지금 {won(eqPath[0]!.equity)})</span>
            </p>
            <LineChart
              xLabels={xs}
              format={(v) => won(v)}
              series={[
                { label: '내 순자산 (집값 − 대출)', values: eqPath.map((p) => p.equity), color: 'var(--color-brick)', area: true },
                { label: '집값', values: eqPath.map((p) => p.value), color: 'var(--color-ink)' },
                { label: '대출 잔액', values: eqPath.map((p) => p.balance), color: 'var(--color-ink)', dashed: true },
              ]}
            />
          </>
        )}
      </div>
      <details className="mt-3 text-sm">
        <summary className="flex min-h-11 cursor-pointer items-center font-bold">연도별 표 보기</summary>
        <div className="max-h-80 overflow-auto" role="region" aria-label="연도별 상환 표" tabIndex={0}>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b-2 border-ink text-left text-[13px] text-mute">
                <th className="py-1.5">연차</th>
                <th className="py-1.5 text-right">원금</th>
                <th className="py-1.5 text-right">이자</th>
                <th className="py-1.5 text-right">연말 잔액</th>
              </tr>
            </thead>
            <tbody>
              {a.years.map((y) => (
                <tr key={y.year} className="border-b border-line">
                  <td className="py-1.5">{y.year}년</td>
                  <td className="num py-1.5 text-right">{won(y.principal)}</td>
                  <td className="num py-1.5 text-right">{won(y.interest)}</td>
                  <td className="num py-1.5 text-right">{won(y.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

/* ───────── 저축 로드맵 ───────── */
/** 조건 비교 표에 쓰는 짧은 이름 */
const OWNER_NAME: Record<PurchaseInput['owner'], string> = { firstTime: '생애최초', noHome: '무주택', oneHomeDispose: '갈아타기', oneHomeKeep: '1주택', multiHome: '다주택' };
const SAVINGS_TARGET_KEY = 'homeready.savingsTarget.v1';
/** 저축 로드맵 처음 가정 (연 %): 모은 돈 수익률, 집값 상승, 소득 증가. 결과 안내의 '5년 안에 월 얼마'도 같은 가정 */
/** 기다리면 얼마짜리까지: 몇 년 뒤를 볼지 */
const WAIT_YEARS = [0, 1, 2, 3, 5];
export const SAVINGS_ASSUME = { annualReturnPct: 3, priceGrowthPct: 2, incomeGrowthPct: 3 } as const;
/** 저축 비율별 달성 시점 표 */
const SAVINGS_PCTS = [20, 30, 40, 50];
/** 목표 시점(년)별로 매달 얼마가 필요한가 */
const SAVINGS_YEARS = [3, 5, 7, 10];
/** reverse: '얼마짜리까지 되나' 결과라 집값이 곧 지금 살 수 있는 값이다 → 목표 집값을 따로 받는다 */
export function SavingsPanel({ input: base, rules, household, oldHome, soldLater = 0, idleCash = 0, moveInMonths, onSchedule, dualIncome = false, lowerIncome, lateCash = 0, reverse = false, children }: { input: PurchaseInput; rules: RuleSet; /** 아직 안 판 기존 집 (집값을 따라 오른다) */ oldHome?: OldHome; /** 먼저 사고 나중에 팔면 잔금 때 없는 판 돈 */ soldLater?: number; /** 현금 중 사는 집 보증금 (모으는 동안 이자가 붙지 않는다) */ idleCash?: number; /** 분양: 입주까지 몇 달 */ moveInMonths?: number; onSchedule?: () => void; dualIncome?: boolean; lowerIncome?: number; /** 현금에 들어 있지만 잔금일 뒤에 들어오는 돈 */ lateCash?: number; /** 정책대출 자격 조건 (정책대출을 볼 수 없으면 비운다) */ household?: Omit<HouseholdInput, 'price' | 'householdIncome'>; reverse?: boolean; /** 목표 집값에 지금 필요한 현금을 받아 아래에 그릴 것 (진행 기록) */ children?: (cashNeeded: number, stage: ReadinessStage) => ReactNode }) {
  // 기본 목표: 지금 최대 매매가보다 30% 비싼 집 (1,000만 단위 올림)
  const defaultTarget = Math.max(1000, Math.ceil((base.price * 1.3) / 1000) * 1000);
  // 직접 바꾸기 전까지는 최대 매매가를 따라간다 (현금·소득을 바꿔도 목표가 뒤처지지 않게)
  // 직접 넣은 목표는 그때의 최대 매매가와 함께 저장한다: 같은 조건이면 탭을 옮기거나 새로고침해도 남고,
  // 현금·소득이 바뀌어 최대 매매가가 달라지면 다시 기본값(×1.3)을 따른다
  const [saved, setSaved] = useState<{ target: number; base: number } | null>(null);
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(SAVINGS_TARGET_KEY) ?? 'null') as { target?: unknown; base?: unknown } | null;
      if (v && typeof v.target === 'number' && v.target > 0 && typeof v.base === 'number') setSaved({ target: v.target, base: v.base });
    } catch {
      /* 무시 */
    }
  }, []);
  // 시세 지도의 관심 단지 (목표 집값으로 바로 고르기). 담을 때 본 최근 거래가
  const [watched, setWatched] = useState<Array<{ id: string; name: string; price: number; areaM2: number | null }>>([]);
  useEffect(() => {
    if (!reverse) return;
    try {
      const w = JSON.parse(localStorage.getItem('homeready.apt.watch.v1') ?? '[]') as unknown;
      if (Array.isArray(w))
        setWatched(
          w
            .filter((x): x is { id: string; name: string; lastPrice: number; lastArea?: number | null } => !!x && typeof x.name === 'string' && typeof x.lastPrice === 'number' && x.lastPrice > 0)
            .map((x) => ({ id: String(x.id), name: x.name, price: x.lastPrice, areaM2: x.lastArea ?? null })),
        );
    } catch {
      /* 무시 */
    }
  }, [reverse]);
  const baseKey = Math.round(base.price);
  const target = saved && saved.base === baseKey ? saved.target : defaultTarget;
  const setTarget = (v: number) => {
    const next = { target: v, base: baseKey };
    setSaved(next);
    try {
      localStorage.setItem(SAVINGS_TARGET_KEY, JSON.stringify(next));
    } catch {
      /* 무시 */
    }
  };
  // 매 렌더마다 새 객체면 아래 계산(로드맵·비율별·거꾸로)이 매번 다시 돈다
  const input = useMemo(() => (reverse ? { ...base, price: target } : base), [reverse, base, target]);
  // 기본값: 세전 월소득의 30% (10만 단위)
  const [amount, setAmount] = useKept('savings.monthly', Math.max(50, Math.round((input.annualIncome / 12) * 0.3 / 10) * 10));
  // 저축을 금액으로 넣을지, 월소득의 %로 넣을지, %는 세전과 실수령 중 무엇 기준인지 (기기에 기억)
  const [byPct, setByPct] = useState(false);
  const [pct, setPct] = useState(30);
  const [net, setNet] = useState(false);
  // 실수령액: '한 달 살림'에 직접 넣은 값이 있으면 그것, 없으면 연소득으로 어림
  const [savedTakeHome, setSavedTakeHome] = useState<number | null>(null);
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(SAVINGS_MODE_KEY) ?? 'null') as { byPct?: unknown; pct?: unknown; net?: unknown } | null;
      if (v && typeof v.byPct === 'boolean') setByPct(v.byPct);
      if (v && typeof v.pct === 'number' && v.pct >= 0 && v.pct <= 100) setPct(v.pct);
      if (v && typeof v.net === 'boolean') setNet(v.net);
      const b = JSON.parse(localStorage.getItem('homeready.budget.v1') ?? 'null') as { takeHome?: unknown } | null;
      if (b && typeof b.takeHome === 'number' && b.takeHome > 0) setSavedTakeHome(b.takeHome);
    } catch {
      /* 무시 */
    }
  }, []);
  const saveMode = (next: { byPct?: boolean; pct?: number; net?: boolean }) => {
    const v = { byPct: next.byPct ?? byPct, pct: next.pct ?? pct, net: next.net ?? net };
    setByPct(v.byPct);
    setPct(v.pct);
    setNet(v.net);
    try {
      localStorage.setItem(SAVINGS_MODE_KEY, JSON.stringify(v));
    } catch {
      /* 무시 */
    }
  };
  const takeHome = useMemo(() => savedTakeHome ?? householdTakeHome(input.annualIncome, { dualIncome, lowerIncome }, payrollRulesOn()).net, [savedTakeHome, input.annualIncome, dualIncome, lowerIncome]);
  const monthlyIncome = net ? (input.annualIncome > 0 ? takeHome : 0) : input.annualIncome / 12;
  const incomeName = net ? '실수령액' : '세전 월소득';
  /** 소득의 p%를 만원 단위로 */
  const ofIncome = (p: number) => Math.max(0, Math.round((monthlyIncome * p) / 100));
  const pctMode = byPct && monthlyIncome > 0;
  const monthly = pctMode ? ofIncome(pct) : amount;
  const setMonthly = setAmount;
  const [ret, setRet] = useKept<number>('savings.return', SAVINGS_ASSUME.annualReturnPct);
  const [growth, setGrowth] = useKept<number>('savings.growth', SAVINGS_ASSUME.priceGrowthPct);
  const [incomeGrowth, setIncomeGrowth] = useKept<number>('savings.incomeGrowth', SAVINGS_ASSUME.incomeGrowthPct);
  // 모으는 사이 바뀔 규칙(지방 스트레스 유예 종료 가정 등)은 그달 것으로 본다
  const rulesAt = useMemo(() => rulesByMonth(rules), [rules]);
  /** 지방 유예가 끝나는 것으로 보고 계산했는지 */
  const deferralEnds = input.region === 'local' && rules.id !== LOCAL_DEFERRAL_END_ID;
  const plan = useMemo(
    () => savingsPlan(input, { monthlySaving: monthly, annualReturnPct: ret, priceGrowthPct: growth, idleCash, oldHome, rulesAt, incomeGrowthPct: incomeGrowth, maxMonths: 360 }, rules),
    [input, monthly, ret, growth, idleCash, incomeGrowth, rules, oldHome, rulesAt],
  );
  // 정책대출이면 더 빠른지 (household는 렌더마다 새 객체라 내용으로 비교한다)
  const householdKey = household && JSON.stringify(household);
  const policy = useMemo(() => {
    if (!householdKey || plan.months === 0) return null;
    const maxMonths = (plan.months ?? 361) - 1;
    return policySavings(input, { monthlySaving: monthly, annualReturnPct: ret, priceGrowthPct: growth, idleCash, oldHome, rulesAt, incomeGrowthPct: incomeGrowth, maxMonths }, JSON.parse(householdKey) as NonNullable<typeof household>, rules);
  }, [householdKey, plan.months, input, monthly, ret, growth, idleCash, incomeGrowth, rules, oldHome, rulesAt]);
  // 저축 비율별로 언제 되나 (소득을 알 때만)
  const byRate = useMemo(
    () =>
      monthlyIncome > 0
        ? SAVINGS_PCTS.map((p) => ({
            p,
            monthly: ofIncome(p),
            months: savingsPlan(input, { monthlySaving: ofIncome(p), annualReturnPct: ret, priceGrowthPct: growth, idleCash, oldHome, rulesAt, incomeGrowthPct: incomeGrowth, maxMonths: 360 }, rules).months,
          }))
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [input, ret, growth, idleCash, incomeGrowth, rules, oldHome, rulesAt, monthlyIncome],
  );
  // 거꾸로: n년 안에 사려면 매달 얼마
  const byYears = useMemo(
    () =>
      SAVINGS_YEARS.map((y) => ({
        y,
        need: requiredMonthlySaving(input, { annualReturnPct: ret, priceGrowthPct: growth, idleCash, oldHome, rulesAt, incomeGrowthPct: incomeGrowth }, y * 12, rules),
      })),
    [input, ret, growth, idleCash, incomeGrowth, rules, oldHome, rulesAt],
  );
  // 지금 사지 않고 더 모으면 얼마짜리까지 (분양은 입주까지만 모으니 따로 본다)
  const waits = useMemo(() => {
    if (input.presale) return [];
    const { price: _p, ...rest } = input;
    return waitAndBuy(rest, { monthlySaving: monthly, annualReturnPct: ret, priceGrowthPct: growth, idleCash, oldHome, rulesAt, incomeGrowthPct: incomeGrowth }, WAIT_YEARS, rules);
  }, [input, monthly, ret, growth, idleCash, incomeGrowth, rules, oldHome, rulesAt]);
  const today = new Date();
  const when = (m: number) => {
    const d = new Date(today.getFullYear(), today.getMonth() + m, 1);
    return `${d.getFullYear()}년 ${d.getMonth() + 1}월`;
  };
  const pts = plan.points;
  return (
    <>
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="grid content-start gap-3">
        {reverse && (
          <MoneyInput
            id="target-price"
            label="목표 집값"
            value={target}
            onChange={setTarget}
            steps={[1000, 5000]}
            help={<Help term="목표 집값">지금 살 수 있는 최대 매매가는 {won(base.price)}이에요. 더 비싼 집을 사려면 언제까지 모아야 하는지 봐요.</Help>}
          />
        )}
        {reverse && watched.length > 0 && (
          <div>
            <p className="text-[13px] text-mute">관심 단지로 목표 정하기</p>
            <div className="mt-1 flex flex-wrap gap-1.5" role="group" aria-label="관심 단지로 목표 정하기">
              {watched.slice(0, 6).map((w) => (
                <button
                  key={w.id}
                  type="button"
                  aria-pressed={target === w.price}
                  onClick={() => setTarget(w.price)}
                  className={`min-h-9 max-w-full truncate rounded-full border px-3 text-[13px] ${target === w.price ? 'border-ink bg-ink text-stone' : 'border-line'}`}
                >
                  {w.name} <span className="num">{won(w.price)}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div>
          {monthlyIncome > 0 && (
            <div className="mb-1.5 flex flex-wrap gap-1" role="group" aria-label="저축 넣는 방식">
              {([[false, '금액으로'], [true, '소득의 %로']] as const).map(([v, label]) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={pctMode === v}
                  onClick={() => {
                    // 바꿀 때 지금 저축액을 그대로 이어받는다
                    if (v) saveMode({ byPct: true, pct: Math.min(100, Math.max(0, Math.round((amount / monthlyIncome) * 100))) });
                    else {
                      setAmount(monthly);
                      saveMode({ byPct: false, pct });
                    }
                  }}
                  className={`min-h-9 rounded-full border px-3 text-[13px] ${pctMode === v ? 'border-ink bg-ink text-stone' : 'border-line'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          {input.annualIncome > 0 && (
            <div className="mb-1.5 flex items-center gap-1 text-[13px]" role="group" aria-label="소득 기준">
              <span className="mr-1 text-mute">기준</span>
              {([[false, '세전'], [true, '실수령']] as const).map(([v, label]) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={net === v}
                  aria-label={`${label} 기준`}
                  onClick={() => saveMode({ net: v })}
                  className={`min-h-9 rounded-full border px-3 ${net === v ? 'border-ink bg-ink text-stone' : 'border-line'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          {pctMode ? (
            <>
              <NumberInput id="monthly-pct" label={`${incomeName} 중 저축`} unit="%" value={pct} step={5} onChange={(v) => saveMode({ byPct: true, pct: Math.min(100, Math.max(0, v)) })} />
              <p className="mt-1 text-[13px] text-mute">매달 <b className="num text-ink">{won(monthly)}</b>이에요.</p>
            </>
          ) : (
            <>
              <MoneyInput id="monthly" label="매달 모으는 돈" value={monthly} onChange={setMonthly} steps={[50, 100]} />
              {monthlyIncome > 0 && (
                <p className="mt-1 text-[13px] text-mute">{incomeName}의 {Math.round((monthly / monthlyIncome) * 100)}%예요.</p>
              )}
            </>
          )}
        </div>
        {/* 비율 세 칸은 한 줄에 (아주 좁은 화면은 두 줄) */}
        <div className="grid grid-cols-2 items-end gap-2 min-[360px]:grid-cols-3">
          <NumberInput id="ret" max={YEARLY_MAX} label="연 수익률" unit="%" value={ret} step={0.5} onChange={setRet} />
          {!input.presale && <NumberInput id="growth" max={YEARLY_MAX} label="집값 상승" unit="%" value={growth} step={0.5} onChange={setGrowth} />}
          <NumberInput
            id="incg" max={YEARLY_MAX}
            label="소득 증가"
            unit="%"
            value={incomeGrowth}
            step={0.5}
            onChange={setIncomeGrowth}
            help={<Help term="로드맵 계산">매달 집값과 소득을 올려 대출 한도와 필요 현금을 다시 계산해요. 바뀔 것으로 알려진 규제는 그때 기준으로 봐요. 아직 안 판 기존 집은 집값과 같이 오른다고 봐요.</Help>}
          />
        </div>
      </div>
      <div>
        {moveInMonths !== undefined && plan.months !== 0 && (plan.months === null || plan.months > moveInMonths) && (
          <p className="mb-3 border-l-[3px] border-brick bg-brick-soft px-3 py-1.5 text-sm" role="note">
            <b>이대로 모으면 입주({when(moveInMonths)} 무렵)에 못 맞춰요.</b>{' '}
            {onSchedule && <button type="button" onClick={onSchedule} className="-my-2 py-2 font-bold underline underline-offset-4">입주까지 매달 모을 돈 보기</button>}
          </p>
        )}
        {plan.months === 0 ? (
          <p className="text-2xl font-extrabold"><span className="num">{won(input.price)}</span> 집은 {lateCash > 0 && calcPurchase(input, rules).cashGap >= lateCash - soldLater && soldLater > 0 ? '먼저 팔면 지금 살 수 있어요.' : lateCash > 0 && calcPurchase(input, rules).cashGap < lateCash ? '돈은 되지만 날짜가 안 맞아요.' : '지금 바로 살 수 있어요.'}</p>
        ) : plan.months === null ? (
          <div>
            <p className="text-2xl font-extrabold">30년 안에는 어려워요.</p>
            <p className="mt-1 text-mute">집값 상승 속도가 저축 속도보다 빨라요. 월 저축을 늘리거나 목표 집값을 낮춰 보세요.</p>
          </div>
        ) : (
          <div>
            <p className="text-sm text-mute">목표 달성 시점</p>
            {/* 좁은 화면에서는 'n년 m개월 뒤'가 통째로 다음 줄로 (가운뎃점은 줄 앞에 남지 않게 색으로만 나눈다) */}
            <p className="flex flex-wrap gap-x-2 text-[clamp(28px,4vw,40px)] font-extrabold leading-tight">
              <span className="whitespace-nowrap">{when(plan.months)}</span>
              <span className="whitespace-nowrap text-mute">
                {plan.months === 0 ? '지금 바로' : `${span(plan.months)} 뒤`}
              </span>
            </p>
            {plan.atGoal && (
              <p className="mt-1 text-sm text-mute tabular-nums">
                그때 집값 {won(r100(plan.atGoal.price))}&nbsp;· 대출 {won(r100(plan.atGoal.loan))}&nbsp;· 필요 현금 {won(r100(plan.atGoal.cashNeeded))}
              </p>
            )}
          </div>
        )}
        {soldLater > 0 && (
          <p className="mt-2 border-l-[3px] border-brick bg-brick-soft px-3 py-1.5 text-sm" role="note">기존 집을 먼저 팔 때 기준이에요. 먼저 사고 나중에 팔면 잔금 때 판 돈 {won(soldLater)}이 없어 그만큼 더 필요해요.</p>
        )}
        {plan.lowMidEnds !== undefined && (
          <p className="mt-2 text-sm">{when(plan.lowMidEnds)}부터는 {input.price <= rules.lowMidLtv.maxPrice && input.annualIncome * (1 + incomeGrowth / 100) ** Math.floor(plan.lowMidEnds / 12) > rules.lowMidLtv.maxIncome ? `소득이 ${won(rules.lowMidLtv.maxIncome)}` : `집값이 ${won(rules.lowMidLtv.maxPrice)}`}을 넘어 LTV {rules.lowMidLtv.pct}% 우대가 빠진다고 봤어요.</p>
        )}
        {plan.policyEnds && input.policyLoan && (
          <p className="mt-2 text-sm">{plan.policyEnds.month === 0 ? '지금 조건으로는' : `${when(plan.policyEnds.month)}부터는`} {policyProduct(input.policyLoan.id)?.name}{eulReul(policyProduct(input.policyLoan.id)?.name ?? '')} 받을 수 없어 은행 주담대로 계산했어요 ({plan.policyEnds.reasons.map((t) => t.replace(/원을 [^ ].*? 넘어요/, '원을 넘어요')).join(', ')}).</p>
        )}
        {policy && (
          <p className="mt-3 rounded-lg bg-stone px-3 py-2 text-[15px]">
            <b>{policy.plan.check.product.name}</b>{euroRo(policy.plan.check.product.name)} 사면{' '}
            {policy.months === 0 ? <b>지금 바로</b> : <><b className="whitespace-nowrap">{when(policy.months)}</b>에</>} 살 수 있어요
            {plan.months !== null && policy.months > 0 && <> (<span className="whitespace-nowrap">{span(plan.months - policy.months)}</span> 빨라요)</>}.
            <span className="block text-[13px] text-mute tabular-nums">대출 {won(policy.plan.loan)}&nbsp;· 월 상환 {won(policy.plan.monthly)}</span>
          </p>
        )}
        {pts.length > 1 && (
          <div className="mt-4">
            <LineChart
              xLabels={pts.map((p) => (p.month === 0 ? '지금' : `${(p.month / 12).toFixed(p.month % 12 ? 1 : 0)}년`))}
              format={(v) => won(v)}
              marker={plan.months && plan.months > 0 ? { at: (pts.length - 1) * (plan.months / pts.at(-1)!.month), label: '목표 달성' } : undefined}
              series={[
                { label: '모은 현금', values: pts.map((p) => p.cash), color: 'var(--color-brick)', area: true },
                { label: '필요한 현금', values: pts.map((p) => p.cashNeeded), color: 'var(--color-ink)', dashed: true },
              ]}
            />
          </div>
        )}
        {byRate.length > 0 && plan.months !== 0 && (
          <div className="mt-4">
            <p className="text-sm font-bold">저축 비율별 달성 시점</p>
            <ul className="num mt-1 grid gap-0.5 text-sm" aria-label="저축 비율별 달성 시점">
              {byRate.map((r) => {
                const on = pctMode ? r.p === pct : Math.abs(r.monthly - monthly) < 1;
                return (
                  <li key={r.p}>
                    <button
                      type="button"
                      aria-pressed={on}
                      onClick={() => saveMode({ byPct: true, pct: r.p })}
                      className={`flex min-h-10 w-full flex-wrap items-center justify-between gap-x-3 rounded-md px-2 py-1 text-left ${on ? 'bg-stone font-bold' : 'hover:bg-stone'}`}
                    >
                      <span>소득의 {r.p}% <span className="font-normal text-mute">(월 {won(r.monthly)})</span></span>
                      <span>{r.months === null ? '30년 넘게' : r.months === 0 ? '지금 바로' : `${when(r.months)} · ${span(r.months)} 뒤`}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {plan.months !== 0 && (
          <div className="mt-4">
            <p className="text-sm font-bold">언제까지 사려면 매달 얼마</p>
            <ul className="num mt-1 grid gap-0.5 text-sm" aria-label="목표 시점별 필요한 월 저축">
              {/* 소득이 올라 더 모으지 않아도 되는 해가 여럿이면 가장 이른 해만 */}
              {byYears.filter((r, i) => Number.isFinite(r.need) && !(won(r.need) === '0만' && byYears.slice(0, i).some((q) => won(q.need) === '0만'))).map((r) => {
                const p = monthlyIncome > 0 ? Math.round((r.need / monthlyIncome) * 100) : null;
                return (
                  <li key={r.y}>
                    <button
                      type="button"
                      onClick={() => {
                        // 그 금액으로 맞춘다 (% 모드면 올림한 비율로, 소득보다 많아 비율로 못 넣으면 금액으로)
                        const share = monthlyIncome > 0 ? Math.max(0, Math.ceil((r.need / monthlyIncome) * 100)) : Infinity;
                        if (pctMode && share <= 100) return saveMode({ byPct: true, pct: share });
                        if (pctMode) saveMode({ byPct: false });
                        setAmount(r.need);
                      }}
                      className="flex min-h-10 w-full flex-wrap items-center justify-between gap-x-3 rounded-md px-2 py-1 text-left hover:bg-stone"
                    >
                      <span>{r.y}년 안에 <span className="text-mute">({when(r.y * 12)}까지)</span></span>
                      <span className="whitespace-normal">
                        {won(r.need) === '0만' ? '더 모으지 않아도 돼요' : <>월 <b>{won(r.need)}</b></>}
                        {won(r.need) !== '0만' && p !== null && <span className={p > 100 ? 'text-brick' : 'text-mute'}> · {incomeName}의 {p > 999 ? '10배 넘음' : `${p}%`}</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {waits.length > 0 && waits.at(-1)!.price > 0 && (
          <div className="mt-4">
            <p className="flex items-center gap-0.5 text-sm font-bold">기다리면 얼마짜리까지<Help term="지금 값으로">그때 살 수 있는 집이 지금은 얼마인지예요. 집값이 해마다 {growth}% 오른다고 보고 되돌렸어요. 이 값이 커지면 기다린 만큼 더 좋은 집을 살 수 있고, 줄면 집값이 저축보다 빠르거나 대출 한도에 걸린 거예요.</Help></p>
            <table className="num mt-1 w-full text-sm" aria-label="기다리면 살 수 있는 최대 매매가">
              <thead>
                <tr className="text-[13px] text-mute">
                  <th className="py-1 pr-1 text-left font-normal">언제</th>
                  <th className="py-1 pl-1 text-right font-normal">최대 매매가</th>
                  <th className="py-1 pl-1 text-right font-normal">지금 값으로</th>
                </tr>
              </thead>
              <tbody>
                {waits.map((w) => (
                  <tr key={w.year} className="border-t border-line">
                    <td className="py-1.5 pr-1">{w.year === 0 ? '지금' : `${w.year}년 뒤`}{w.byBank && ' *'}</td>
                    <td className="py-1.5 pl-1 text-right"><b>{won(r100(w.price))}</b></td>
                    <td className="py-1.5 pl-1 text-right text-mute">{won(r100(w.todayPrice))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {deferralEnds && <p className="mt-1 text-[13px] text-mute">지방 스트레스 금리 유예가 2027년 6월에 끝나 대출이 줄어드는 것까지 봤어요 (가정).</p>}
            {waits.some((w) => w.byBank) && <p className="mt-1 text-[13px] text-mute">* 고른 정책대출보다 은행 주담대로 더 비싼 집을 살 수 있어 은행으로 계산했어요.</p>}
          </div>
        )}
      </div>
    </div>
      {children?.(pts[0]?.cashNeeded ?? 0, readiness(input, calcPurchase(input, rules), { lateCash }).stage)}
    </>
  );
}

/* ───────── 시나리오 비교 ───────── */
export interface Scenario {
  id: string;
  name: string;
  input: PurchaseInput;
  scenario2027: boolean;
  place: string;
  province: Province;
  district: string;
  /** effectiveInput.cash에 들어 있는 돌려받을 보증금 */
  leaseDeposit?: number;
  /** 판 돈·보증금을 더하기 전의 보유 현금과 기존 집 (예전에 저장한 조건에는 없다) */
  own?: { cash: number; /** 먼저 살 때 더한 기존 집 대출을 뺀 '기타 대출 연 원리금' */ otherAnnualDebt?: number; saleTiming?: SaleTimingValue; /** 기존 집 대출: DSR에 넣었는지(1), 금리, 남은 기간 */ oldLoan?: { inDebt: number; ratePct: number; termYears: number }; sale?: SaleState; /** 정책대출로 저장했을 때 가구 조건과 직접 넣은 금리 (안 넣었으면 없음) */ household?: Household; policyRate?: number; /** 부모님 지원 */ parents?: ParentsCash };
}

export function ComparePanel({ scenarios, current, rules, closing = null, leaseLate, buyFirst, onSave, onLoad, onRemove }: {
  /** 지금 넣은 날짜로는 보증금이 잔금일 뒤에 들어온다 */
  leaseLate: boolean;
  /** 먼저 사고 나중에 판다 */
  buyFirst: boolean;
  scenarios: Scenario[];
  /** 오늘 규칙 (자정을 넘겨도 위 결과와 같은 규칙으로)과 잔금 무렵 규칙. 조건마다 더 불리한 쪽을 쓴다 */
  rules: RuleSet;
  closing?: RuleSet | null;
  current: { name: string };
  onSave: (name: string) => void;
  onLoad: (s: Scenario) => void;
  onRemove: (id: string) => void;
}) {
  const [name, setName] = useState('');
  const resultOf = (s: Scenario) => {
    const x = withPresaleTerms(s.input);
    const assumed = s.scenario2027 && x.region === 'local' && !rules.provisional ? getRuleSetById(LOCAL_DEFERRAL_END_ID) : null;
    return calcPurchase(x, assumed ?? rulesAtClosing(rules, closing, x).rules);
  };
  const rows = scenarios.map((s) => ({ s, r: resultOf(s) }));
  /** 현금 합계에 들어 있지만 잔금일에는 없는 돈 (위 결과와 같은 기준) */
  const lateOf = (s: Scenario) => {
    const lease = s.leaseDeposit ?? 0;
    const sold = s.own && s.input.owner === 'oneHomeDispose' ? Math.max(0, s.input.cash - s.own.cash - lease - parentsTotal(s.own.parents)) : 0;
    return (leaseLate && !s.input.presale ? lease : 0) + ((s.own?.saleTiming ? s.own.saleTiming === 'buyFirst' : buyFirst) ? sold : 0);
  };
  const bestLoan = Math.max(0, ...rows.map((x) => x.r.loan));
  const bestCash = Math.min(...rows.map((x) => x.r.cashNeeded));
  // 모두 같은 값이면 어느 것도 유리하지 않으니 표시하지 않는다
  const loanDiffers = rows.some((x) => x.r.loan !== bestLoan);
  const cashDiffers = rows.some((x) => x.r.cashNeeded !== bestCash);
  const metrics: Array<[string, (x: (typeof rows)[number]) => React.ReactNode]> = [
    ['위치', (x) => x.s.place],
    ['매매가', (x) => won(x.r.price)],
    ['최대 대출', (x) => <span className={x.r.loan === bestLoan && loanDiffers ? 'font-bold text-ok' : ''}>{won(x.r.loan)}</span>],
    ['결정 요인', (x) => (x.s.input.noLoan ? '대출 없이' : x.r.loan <= 0 ? '대출 불가' : limitName(x.r.binding, x.r.policy))],
    ['필요한 현금', (x) => <span className={x.r.cashNeeded === bestCash && cashDiffers ? 'font-bold text-ok' : ''}>{won(x.r.cashNeeded)}</span>],
    // 판 돈·돌려받을 보증금까지 더한 값이라 입력칸의 '보유 현금'과 다를 수 있다
    ['현금 합계', (x) => won(x.s.input.cash)],
    ['현금 여유·부족', (x) => (x.r.cashGap >= 0 ? `+${won(x.r.cashGap)}` : won(x.r.cashGap))],
    ...(rows.some((x) => lateOf(x.s) > 0) ? [['잔금일에는', (x) => { const g = x.r.cashGap - lateOf(x.s); return g >= 0 ? `+${won(g)}` : won(g); }] as (typeof metrics)[number]] : []),
    ['월 상환액', (x) => won(x.r.monthlyPayment)],
    ['준비 단계', (x) => { const rd = readiness(x.s.input, x.r, { lateCash: lateOf(x.s) }); return <span className="whitespace-normal">{rd.stage}/5 {rd.title}</span>; }],
    ['취득세 등 부대비용', (x) => won(x.r.costs.total)],
  ];
  // 조건끼리 다른 입력값은 줄로 보여 준다 (이름이 같아도 왜 결과가 다른지 보이게)
  const inputRows: Array<[string, (x: (typeof rows)[number]) => string]> = [
    ['대출', (x) => x.r.policy?.product.name ?? '은행 주담대'],
    ['보유 상태', (x) => OWNER_NAME[x.s.input.owner]],
    ['분양', (x) => (x.s.input.presale ? (x.r.middleInterest > 0 ? `예 (중도금 이자 ${won(x.r.middleInterest)})` : '예') : '아니요')],
    ['연소득', (x) => won(x.s.input.annualIncome)],
    ['1년 전 소득', (x) => ((x.s.input.incomeBefore ?? 0) > 0 ? won(x.s.input.incomeBefore!) : '안 넣음')],
    ['2년 전 소득', (x) => ((x.s.input.incomeBefore2 ?? 0) > 0 ? won(x.s.input.incomeBefore2!) : '안 넣음')],
    ['금리', (x) => `${x.s.input.ratePct}%`],
    ['만기', (x) => `${x.r.termYears}년`],
    ['기타 대출 연 원리금', (x) => (x.s.own?.otherAnnualDebt !== undefined ? `${won(x.s.input.otherAnnualDebt)} (기존 집 대출 포함)` : won(x.s.input.otherAnnualDebt))],
    ['금리 유형', (x) => RATE_TYPE_NAME[x.s.input.rateType]],
    ['대출 기관', (x) => (x.s.input.lender === 'bank' ? '은행' : '2금융권')],
    ['신용대출 잔액', (x) => won(x.s.input.creditBalance)],
    ['전용 85㎡ 초과', (x) => (x.s.input.over85 ? '예' : '아니요')],
    ['서민·실수요자 우대', (x) => (x.s.input.lowMid ? '예' : '아니요')],
    ['소형 빌라 감면', (x) => (x.s.input.smallHome ? '예' : '아니요')],
    ['출산 가구 감면', (x) => (x.s.input.birthRelief ? '예' : '아니요')],
    ['부모님 지원', (x) => won(parentsTotal(x.s.own?.parents))],
    ['집 종류', (x) => (isVilla(x.s.input) ? '빌라·오피스텔 등' : '아파트')],
    ['인구감소지역', (x) => (x.s.input.depopulated ? '예' : '아니요')],
    ['이사·수리비', (x) => won(x.s.input.movingCost ?? 0)],
    ['인테리어', (x) => (x.s.input.interior === 'full' ? '전체 수리' : x.s.input.interior === 'partial' ? '부분 수리' : '안 함')],
    ['월 상환 상한', (x) => (x.s.input.noLoan ? '대출 없이' : (x.s.input.maxMonthlyPayment ?? 0) > 0 ? won(x.s.input.maxMonthlyPayment!) : '없음')],
    ['지방 유예 종료 가정', (x) => (x.s.scenario2027 ? '예' : '아니요')],
  ];
  if (rows.length > 1) metrics.splice(2, 0, ...inputRows.filter(([, get]) => new Set(rows.map(get)).size > 1));
  return (
    <div>
      <form
        className="mb-4 flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(name.trim() || current.name);
          setName('');
        }}
      >
        <div className="min-w-[14em] flex-1">
          <label htmlFor="scName" className={labelCls}>지금 조건을 저장할 이름</label>
          <input id="scName" value={name} onChange={(e) => setName(e.target.value)} placeholder={current.name} className={field} maxLength={30} />
        </div>
        <button type="submit" disabled={scenarios.length >= 6} className="min-h-11 rounded-lg bg-ink px-4 font-bold text-stone disabled:opacity-40">
          비교에 추가
        </button>
      </form>
      {scenarios.length >= 6 && <p className="mb-3 text-sm text-mute">최대 6개까지 저장할 수 있어요. 하나를 지우면 다시 추가할 수 있어요.</p>}
      {rows.length === 0 ? (
        <p className="text-mute">조건을 바꿔 가며 저장하면 여기에 나란히 비교돼요.</p>
      ) : (
        <>
        {/* 표와 함께 옆으로 밀려 나가지 않게 스크롤 상자 밖에 둔다 */}
        {new Set(rows.filter((x) => x.r.loan > 0).map((x) => x.r.termYears)).size > 1 && <p className="mb-2 text-sm text-mute">대출 만기가 서로 달라요. 만기가 길면 월 상환은 적고 이자는 더 내니 같은 만기로 저장해 견주세요.</p>}
        {rows.length > 2 && <p className="mb-1 text-[13px] text-mute sm:hidden">옆으로 밀면 다른 조건도 보여요&nbsp;→</p>}
        <div className="overflow-x-auto">
          {/* 줄은 칸마다 긋는다: border-collapse에서는 왼쪽에 고정한 칸이 줄을 덮는다 */}
          <table className="w-full border-separate border-spacing-0 text-sm [&_td]:border-b [&_td]:border-line [&_th]:border-b-2 [&_th]:border-ink">
            <thead>
              <tr className="text-left">
                <th className="sticky left-0 w-[5em] min-w-[5em] bg-panel py-2 pr-1 text-[13px] font-bold text-mute sm:w-[9.5em]">항목</th>
                {rows.map(({ s }) => (
                  <th key={s.id} className="py-2 pr-2 align-bottom sm:pr-3">
                    <span className="block font-bold">{s.name}</span>
                    <span className="mt-1 flex gap-1.5 text-[13px] font-normal sm:gap-2">
                      <button type="button" onClick={() => onLoad(s)} className="min-h-8 underline">불러오기</button>
                      <button
                        type="button"
                        data-remove={s.id}
                        aria-label={`${s.name} 삭제`}
                        onClick={() => {
                          // 지운 뒤 포커스가 사라지지 않게 옆 조건의 삭제 버튼(없으면 이름 칸)으로 옮긴다
                          const i = scenarios.findIndex((x) => x.id === s.id);
                          const next = scenarios[i + 1] ?? scenarios[i - 1];
                          onRemove(s.id);
                          requestAnimationFrame(() => (document.querySelector<HTMLElement>(next ? `[data-remove="${next.id}"]` : '#scName'))?.focus());
                        }}
                        className="min-h-8 text-mute underline"
                      >
                        삭제
                      </button>
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {metrics.map(([label, get]) => (
                <tr key={label}>
                  <td className="sticky left-0 bg-panel py-2 pr-1.5 text-mute">{label}</td>
                  {rows.map((x) => (
                    <td key={x.s.id} className="num py-2 pr-2 sm:pr-3">{get(x)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {(loanDiffers || cashDiffers) && <p className="pt-2 text-[13px] text-mute">초록 굵은 글씨는 조건 중 가장 유리한 값이에요.</p>}
        </>
      )}
    </div>
  );
}

const HOME_DISTRICTS: ReadonlyArray<readonly [string, string]> = [['', '점검 안 함 (서울·경기 일부만)'], ...Object.keys(LAWD_CODES).map((d) => [d, d] as const)];
const SCOPE_NAME = { complex: '같은 단지·비슷한 면적', dong: '같은 동·같은 면적대', district: '구 전체 같은 면적대' } as const;

/** 역전세 점검: 주변 신규 전세 기준가 vs 내 보증금 × 계수 */
function ReverseJeonse({ deposit, home }: { deposit: number; home: CurrentHome }) {
  // 단지 이름과 면적은 다 쓰고 나서 찾는다
  const [{ name, areaM2 }, setTyped] = useState({ name: home.name, areaM2: home.areaM2 });
  useEffect(() => {
    const t = setTimeout(() => setTyped({ name: home.name, areaM2: home.areaM2 }), 400);
    return () => clearTimeout(t);
  }, [home.name, home.areaM2]);
  const lawd = LAWD_CODES[home.district];
  const load = useJson<{ bench: { median: number; samples: number; windowMonths: number; scope: keyof typeof SCOPE_NAME; ambiguous?: { count: number; names: string[] } } | null }>(
    lawd && areaM2 > 0 ? `/api/market/jeonse-check?lawd=${lawd}&area=${areaM2}${name.trim() ? `&name=${encodeURIComponent(name.trim())}` : ''}` : null,
  );
  if (!(home.areaM2 > 0)) return <p className="mb-4 text-sm text-mute">전용면적을 넣으면 주변 전세와 견줘요.</p>;
  if (!load || load.state === 'loading') return <p className="mb-4 text-sm text-mute">주변 전세 시세를 불러오는 중…</p>;
  if (load.state !== 'ok' || !load.data.bench) return <p className="mb-4 text-sm text-mute">주변 전세 자료가 없어 보증금 점검을 못 했어요.</p>;
  const b = load.data.bench;
  const line = Math.round((deposit * LEASE_RULES.reverseJeonseFactorPct) / 100);
  const risk = b.median < line;
  return (
    <div className={`mb-4 grid gap-1 border-l-[3px] px-3 py-2 text-sm ${risk ? 'border-brick bg-brick-soft' : 'border-ok bg-ok/10'}`} role="note">
      <p>
        <b>{risk ? '보증금을 제때 돌려받기 어려울 수 있어요 (역전세).' : '보증금 돌려받기는 무난해 보여요.'}</b>{' '}
        주변 신규 전세 <b className="num">{won(b.median)}</b>
이 내 보증금의 {LEASE_RULES.reverseJeonseFactorPct}%(<span className="num">{won(line)}</span>)보다 {risk ? '낮아요' : '높아요'}.
      </p>
      <p className="text-[13px] text-mute">
        {SCOPE_NAME[b.scope]} · 최근 {b.windowMonths}개월 {b.samples}건{b.samples < 5 ? ' (표본이 적어요)' : ''}
      </p>
      {b.ambiguous && (
        <p className="text-[13px] text-mute">
          이름이 맞는 단지가 {b.ambiguous.count}곳({b.ambiguous.names.join(', ')}{b.ambiguous.count > b.ambiguous.names.length ? ' 등' : ''})이라 한 단지로 좁히지 못했어요. 단지 이름을 끝까지 적어 보세요.
        </p>
      )}
      {risk && <p>잔금에 이 보증금을 쓰려면 집주인과 반환 날짜를 미리 맞추고, 전세보증보험 가입 여부와 등기부등본(근저당)을 확인하세요. 늦게 받을 경우를 대비해 다른 자금도 알아 두세요.</p>}
    </div>
  );
}

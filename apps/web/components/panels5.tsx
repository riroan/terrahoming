'use client';

import { parentsTotal, type ParentsCash } from '@/lib/parentsCash';
import { cliffText } from '@/lib/cliffText';
import { useOtherTab } from '@/lib/otherTab';
import { useEffect, useMemo, useState } from 'react';
import { useKept } from '@/lib/kept';
import type { SaleTimingValue } from './SaleTiming';
import {
  calcPurchase,
  withBankLoan,
  compareLoanOffers,
  COST_RULES,
  DEAL_RULES,
  getRuleSet,
  LEASE_RULES,
  TAX_2026,
  existingAnnualDebt,
  formatManwon as won,
  holdingTax,
  payrollRulesOn,
  holdingRulesOn,
  postPurchaseBudget,
  householdTakeHome,
  amortize,
  mortgageRefund,
  type PriceCliff,
  type PurchaseInput,
  type PurchaseResult,
  type RuleSet,
} from '@terrahoming/engine';
import { PREPAY_FEE_PCT } from './panels3';
import { HOLDING_KEY, savedHoldingAge, useAssessedRatio } from './panels2';
import { yearEndProfile } from '@/lib/yearEndProfile';
import { Help, MoneyInput, NumberInput, field, YEARLY_MAX, focusNext } from './ui';

/* ───────── 한 달 살림 (산 뒤 매달 남는 돈) ───────── */
const BUDGET_KEY = 'homeready.budget.v1';

interface BudgetSaved {
  /** 직접 넣은 월 실수령액 (없으면 연소득으로 어림) */
  takeHome?: number | null;
  /** 월 생활비 (비워 두면 생활비 빼기 전까지만 보여 준다) */
  living?: number | null;
}

export function BudgetPanel({ oldLoan = false, input, result, rules, dualIncome = false, lowerIncome }: { /** 먼저 사서 기존 집 대출도 같이 갚는다 */ oldLoan?: boolean; input: PurchaseInput; result: PurchaseResult; rules: RuleSet; dualIncome?: boolean; lowerIncome?: number }) {
  const [pay] = useState(() => payrollRulesOn());
  const est = useMemo(() => householdTakeHome(input.annualIncome, { dualIncome, lowerIncome }, pay), [input.annualIncome, dualIncome, lowerIncome, pay]);
  const [saved, setSaved] = useState<BudgetSaved>({});
  const [mgmt, setMgmtRaw] = useState(25);
  // 보유 비용 탭에 넣은 나이·보유 기간(종부세 공제)을 같이 쓴다
  const [ratio] = useAssessedRatio(result.price);
  const [resident] = useKept('holding.resident', true);
  const [holdOpts, setHoldOpts] = useState({ age: 0, holdYears: 0 });
  useEffect(() => {
    try {
      const b = JSON.parse(localStorage.getItem(BUDGET_KEY) ?? 'null') as BudgetSaved | null;
      if (b && typeof b === 'object') setSaved({ takeHome: typeof b.takeHome === 'number' && b.takeHome > 0 ? b.takeHome : null, living: typeof b.living === 'number' && b.living >= 0 ? b.living : null });
      const h = JSON.parse(localStorage.getItem(HOLDING_KEY) ?? 'null') as { mgmt?: number; hold?: number } | null;
      if (typeof h?.mgmt === 'number' && h.mgmt >= 0) setMgmtRaw(h.mgmt);
      setHoldOpts({ age: savedHoldingAge() ?? 0, holdYears: typeof h?.hold === 'number' ? h.hold : 0 });
    } catch {
      /* 무시 */
    }
  }, []);
  const save = (patch: BudgetSaved) => {
    const next = { ...saved, ...patch };
    setSaved(next);
    try {
      localStorage.setItem(BUDGET_KEY, JSON.stringify(next));
    } catch {
      /* 무시 */
    }
  };
  const setMgmt = (v: number) => {
    setMgmtRaw(v);
    try {
      const prev = JSON.parse(localStorage.getItem(HOLDING_KEY) ?? '{}') as object;
      localStorage.setItem(HOLDING_KEY, JSON.stringify({ ...prev, mgmt: v }));
    } catch {
      /* 무시 */
    }
  };
  const takeHome = saved.takeHome ?? Math.round(est.net);
  const living = saved.living ?? null;
  const taxYear = useMemo(() => holdingTax(result.price, ratio, holdingRulesOn(), { ...holdOpts, resident }).total, [result.price, ratio, resident, holdOpts]);
  // 첫해 주담대 이자로 연말정산에서 돌려받는 세금 (월 실수령액에는 안 들어 있어 따로 알린다)
  const refund = useMemo(
    () => mortgageRefund(yearEndProfile(input, result, ratio, { dualIncome, lowerIncome }), amortize(result.loan, input.ratePct, result.termYears, 'equalPayment').years[0]?.interest ?? 0),
    [input, result, ratio, dualIncome, lowerIncome],
  );
  // 실제로 매달 나가는 돈: 신용대출은 이자만 낸다고 보고(만기일시·마이너스통장), 그 밖의 대출은 넣은 연 원리금 그대로
  const otherDebt = (input.otherAnnualDebt + (input.creditBalance * input.creditRatePct) / 100) / 12;
  // DSR 심사는 신용대출 원금도 나눠 갚는다고 보니 더 크다 (안내에만 쓴다)
  const dsrOther = useMemo(() => existingAnnualDebt(input, rules).annual / 12, [input, rules]);
  const b = postPurchaseBudget({ takeHome, mortgage: result.monthlyPayment, otherDebt, holdingTaxYear: taxYear, maintenance: mgmt, living: living ?? 0 });
  const beforeLiving = b.left + (living ?? 0);
  const parts: Array<[string, number, string]> = [
    ['대출 원리금', result.monthlyPayment, 'bg-brick'],
    ['보유세', taxYear / 12, 'bg-ink'],
    ['관리비', mgmt, 'bg-ink/55'],
    [oldLoan ? '다른 대출 (기존 집 포함)' : '다른 대출', otherDebt, 'bg-ink/35'],
    ...(living !== null ? [['생활비', living, 'bg-ink/15'] as [string, number, string]] : []),
    ...(b.left > 0 && living !== null ? [['남는 돈', b.left, 'bg-ok'] as [string, number, string]] : []),
  ];
  const shown = parts.filter(([, v]) => v > 0.5);
  // 수입이 줄 때 남는 비율: 맞벌이면 많이 버는 쪽 실수령액의 몫, 아니면 70%
  const keep = useMemo(() => {
    if (!dualIncome || est.net <= 0) return 0.7;
    const higher = input.annualIncome - Math.min(lowerIncome ?? input.annualIncome / 2, input.annualIncome / 2);
    return Math.min(1, householdTakeHome(higher, { dualIncome: false }, pay).net / est.net);
  }, [dualIncome, lowerIncome, input.annualIncome, est.net, pay]);
  /** 매달 모자라는 돈을 집 사고 남은 현금으로 메울 수 있는 달 수 */
  const coverMonths = living !== null && b.left < 0 && result.cashGap > 0 ? Math.floor(result.cashGap / -b.left) : 0;
  // 위기 점검: 한 가지씩만 나빠질 때 매달 남는 돈 (생활비를 넣었을 때만 의미가 있다)
  const leftWith = (o: { mortgage?: number; takeHome?: number }) =>
    postPurchaseBudget({ takeHome: o.takeHome ?? takeHome, mortgage: o.mortgage ?? result.monthlyPayment, otherDebt, holdingTaxYear: taxYear, maintenance: mgmt, living: living ?? 0 }).left;
  const shocks: Array<[string, number, string]> = [
    ['금리가 2%p 오르면', leftWith({ mortgage: result.monthlyPaymentPlus2 }), input.rateType === 'fixed' ? '만기까지 고정금리라 월 상환은 그대로' : '변동·혼합형 금리가 다시 정해질 때'],
    [dualIncome ? '한 사람만 벌면' : '수입이 30% 줄면', leftWith({ takeHome: takeHome * keep }), dualIncome ? '적게 버는 쪽이 쉴 때, 육아휴직 급여는 빼고' : '이직·육아휴직'],
    ['둘 다 겹치면', leftWith({ mortgage: result.monthlyPaymentPlus2, takeHome: takeHome * keep }), ''],
  ];
  // 집값이 20% 내리면 내 몫(집값 − 대출)이 얼마나 줄어드나
  const equityNow = result.price - result.loan;
  const equityDrop = result.price * 0.8 - result.loan;
  const tight = b.housingSharePct >= 40;
  // 생활비를 넣기 전에도 막대가 실수령액 전체를 보여 주게 (넣은 뒤에는 parts에 '남는 돈'이 있다)
  const leftAmt = living === null ? Math.max(0, beforeLiving) : 0;
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="grid content-start gap-3">
        <div>
          <MoneyInput
            id="take-home"
            label="월 실수령액"
            value={takeHome}
            onChange={(v) => save({ takeHome: v > 0 ? v : null })}
            onClear={() => save({ takeHome: null })}
            steps={[10, 50]}
            help={
              <Help term="실수령액 어림">
                세전 연소득 {won(input.annualIncome)}을 12로 나눈 월급에서 국민연금 {pay.pensionPct}%, 건강보험 {pay.healthPct}%와 장기요양(건강보험료의 {pay.longTermCareOfHealthPct}%), 고용보험 {pay.employmentPct}%, 근로소득세·지방소득세를 뺀 대략값이에요. 식대 같은 비과세 수당과 부양가족 공제는 넣지 않아 실제 월급명세서보다 조금 적게 나올 수 있어요. 맞벌이면 두 사람 실수령액을 더해 넣으세요.
              </Help>
            }
          />
          <p className="mt-1 text-[13px] text-mute">
            {saved.takeHome ? (
              <>
                직접 넣은 값이에요.{' '}
                <button type="button" onClick={() => save({ takeHome: null })} className="underline">
                  연소득으로 어림한 {won(est.net)}으로 되돌리기
                </button>
              </>
            ) : (
              `세전 연소득 ${won(input.annualIncome)} 기준 어림이에요 (${pay.label}).`
            )}
          </p>
        </div>
        <MoneyInput id="budget-mgmt" label="월 관리비" value={mgmt} onChange={setMgmt} steps={[5, 10]} help={<Help term="관리비">아파트 관리비는 전용 84㎡ 기준 월 20~35만 원 안팎이 많아요. 보유 비용 탭과 같은 값을 써요.</Help>} />
        <MoneyInput
          id="living"
          label="월 생활비 (식비·교통·통신·보험 등)"
          value={living}
          onChange={(v) => save({ living: v })}
          onClear={() => save({ living: null })}
          steps={[10, 50]}
          placeholder="비우면 생활비 빼기 전"
        />
      </div>
      <div>
        <p className="flex items-center gap-0.5 text-sm text-mute">
          {living === null ? '집·대출에 쓰고 매달 남는 돈 (생활비 빼기 전)' : '생활비까지 쓰고 매달 남는 돈'}
          <Help term="한 달 살림 계산 기준">
            보유세는 1년치를 12로 나눴어요. 재산세는 7월·9월, 종부세는 12월에 한꺼번에 나가요.
            {input.creditBalance > 0 && ` 다른 대출은 신용대출 이자만 낸다고 봤어요. 대출 심사(DSR)에서는 원금도 나눠 갚는다고 보아 매달 ${won(dsrOther)}으로 계산해요.`}
          </Help>
        </p>
        <p className={`num text-[clamp(30px,4vw,44px)] font-extrabold leading-tight ${(living === null ? beforeLiving : b.left) < 0 ? 'text-brick' : ''}`}>
          {(living === null ? beforeLiving : b.left) < 0 ? '−' : ''}
          {won(Math.abs(living === null ? beforeLiving : b.left))}원
        </p>
        <p className={`mt-1 text-sm ${tight ? 'font-bold text-brick' : 'text-mute'}`}>
          {takeHome > 0
            ? `실수령액의 ${Math.round(b.housingSharePct)}%가 집(대출 원리금·보유세·관리비)에 나가요.`
            : `소득 없이 집(대출 원리금·보유세·관리비)에 매달 ${won(result.monthlyPayment + taxYear / 12 + mgmt)}이 나가요.`}
          {tight ? ' 40%를 넘으면 금리가 오르거나 수입이 줄 때 버티기 어려워요.' : ''}
        </p>
        {shown.length > 0 && (
          <>
            <div className="my-3 flex h-6 gap-0.5 overflow-hidden rounded-md" aria-hidden>
              {shown.map(([k, v, c]) => (
                <div key={k} className={c} style={{ flexGrow: v }} />
              ))}
              {/* 실수령액 전체를 한 줄로: 나머지는 남는 돈 */}
              {leftAmt > 0 && <div className="bg-ok/50" style={{ flexGrow: leftAmt }} />}
            </div>
            <ul className="grid gap-1 text-sm">
              {shown.map(([k, v, c]) => (
                <li key={k} className="flex items-center justify-between gap-3 border-b border-line py-1">
                  <span>
                    <i className={`mr-1.5 inline-block h-2.5 w-2.5 rounded-sm ${c}`} />
                    {k}
                  </span>
                  <span className="num">{won(v)}</span>
                </li>
              ))}
              {leftAmt > 0 && (
                <li className="flex items-center justify-between gap-3 border-b border-line py-1">
                  <span>
                    <i className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm bg-ok/50" />
                    생활비 빼기 전 남는 돈
                  </span>
                  <span className="num">{won(leftAmt)}</span>
                </li>
              )}
              <li className="flex items-center justify-between gap-3 py-1 font-bold">
                <span>월 실수령액</span>
                <span className="num">{won(takeHome)}</span>
              </li>
            </ul>
          </>
        )}
        {refund >= 1 && (
          <p className="mt-2 text-sm text-mute">
            근로소득자라면 연말정산 때 주담대 이자 공제로 첫해에 약 <b className="num text-ink">{won(refund)}</b>을 더 돌려받을 수 있어요{dualIncome ? (lowerIncome !== undefined ? ' (많이 버는 쪽이 공제받을 때)' : ' (맞벌이 소득을 반씩으로 보고 한 사람이 공제받을 때)') : ''}.
          </p>
        )}
        {living !== null && b.left < 0 && (
          <p className="mt-3 border-l-[3px] border-brick bg-brick-soft px-3 py-1.5 text-sm" role="note">
            매달 {won(-b.left)}이 모자라요.
            {coverMonths > 0 && ` 집을 사고 남는 현금 ${won(result.cashGap)}으로 ${coverMonths >= 12 ? `${Math.floor(coverMonths / 12)}년${coverMonths % 12 ? ` ${coverMonths % 12}개월` : ''}` : `${coverMonths}개월`} 메울 수 있어요.`}
            {coverMonths < 120 && (result.loan > 0 ? ' 매매가나 대출을 줄이거나, 만기를 늘려 월 상환을 낮춰 보세요.' : ' 생활비나 매매가를 줄여 보세요.')}
          </p>
        )}
        {living !== null && b.left >= 0 && takeHome > 0 && (
          <p className="mt-3 text-sm text-mute">
            남는 돈은 실수령액의 {Math.round((b.left / takeHome) * 100)}%예요. 갑자기 쓸 일을 대비해 매달 나가는 돈의 3~6개월치({won(b.spend * 3)}~{won(b.spend * 6)}, 대출 상환 포함) 비상금을 따로 두세요.
            {result.cashGap > 0 && b.spend > 0
              ? ` 집을 사고 남는 현금 ${won(result.cashGap)}은 ${Math.floor(result.cashGap / b.spend)}개월치예요${result.cashGap < b.spend * 3 ? '. 비상금으로는 모자라요.' : '.'}`
              : ''}
          </p>
        )}
        {living !== null && (
          <div className="mt-5">
            <h3 className="text-base font-bold">나빠지면 버틸 수 있나</h3>
            <ul className="mt-2 grid gap-1 text-sm">
              {shocks.filter((_, i) => i === 1 || result.loan > 0).map(([k, v, why]) => (
                <li key={k} className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-line py-1.5">
                  <span className="min-w-[10em] flex-1">
                    {k}
                    {why && <span className="block text-[13px] text-mute">{why}</span>}
                  </span>
                  <span className={`num ml-auto font-bold ${v < 0 ? 'text-brick' : ''}`}>{v < 0 ? `매달 ${won(-v)} 모자람` : `${won(v)} 남음`}</span>
                </li>
              ))}
              <li className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5">
                <span className="min-w-[10em] flex-1">
                  집값이 20% 내리면
                  <span className="block text-[13px] text-mute">팔지 않으면 손실이 아니지만, 갈아타거나 급히 팔 때 내 몫이 줄어요</span>
                </span>
                <span className={`num ml-auto font-bold ${equityDrop < 0 ? 'text-brick' : ''}`}>
                  내 몫 {won(equityNow)} → {won(equityDrop)}
                </span>
              </li>
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

/* ───────── 임장 노트 (집 보러 가서 적는 곳) ───────── */
const VISITS_KEY = 'homeready.visits.v1';
type Mark = 1 | 0 | -1;
/** 집 보러 가서 볼 것: [그룹, 항목들] */
export const VISIT_ITEMS: Array<[string, Array<[string, string]>]> = [
  ['집 안', [
    ['light', '채광·방향 (남향, 앞 동과 거리)'],
    ['leak', '누수·곰팡이 (천장, 베란다, 욕실 실리콘)'],
    ['water', '수압·온수 (싱크대, 샤워기 동시에 틀기)'],
    ['noise', '소음 (층간, 도로, 엘리베이터 옆)'],
    ['layout', '구조·수납 (방 크기, 확장 여부)'],
    ['repair', '수리할 곳 (샷시, 도배·장판, 주방)'],
  ]],
  ['단지·동네', [
    ['parking', '주차 (세대당 대수, 저녁 시간 빈자리)'],
    ['transit', '출퇴근 (역·버스까지 실제 걸어 보기)'],
    ['school', '학교·학원 (초등학교 길 건너는지)'],
    ['shop', '생활 편의 (마트, 병원, 공원)'],
    ['mgmt', '관리 상태 (관리비 명세, 장기수선충당금)'],
  ]],
  ['서류·거래', [
    ['registry', '등기부등본 (소유자, 근저당, 압류·가압류)'],
    ['building', '건축물대장 (위반건축물 여부)'],
    ['moveout', '세입자·이사 날짜 (잔금일 맞출 수 있는지)'],
  ]],
];

interface Visit {
  id: string;
  name: string;
  /** 매매가 (만원, 모르면 null) */
  price: number | null;
  memo: string;
  marks: Record<string, Mark>;
}

const cleanVisits = (raw: unknown): Visit[] =>
  Array.isArray(raw)
    ? raw
        .filter((v): v is Visit => typeof v === 'object' && v !== null && typeof (v as Visit).id === 'string')
        .slice(0, 10)
        .map((v) => ({
          id: v.id,
          name: String(v.name ?? '').slice(0, 40),
          price: typeof v.price === 'number' && v.price > 0 ? v.price : null,
          memo: String(v.memo ?? '').slice(0, 500),
          marks: Object.fromEntries(Object.entries(typeof v.marks === 'object' && v.marks ? v.marks : {}).filter(([, m]) => m === 1 || m === 0 || m === -1)) as Record<string, Mark>,
        }))
    : [];

export function VisitNotesPanel({ maxPrice, onUsePrice, cliffsFor }: { maxPrice?: number; onUsePrice: (price: number, name: string) => void; /** 부르는 값에서 조금 깎으면 계단식으로 달라지는 경계 */ cliffsFor?: (price: number) => PriceCliff[] }) {
  const [visits, setVisits] = useState<Visit[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [name, setName] = useState('');
  useEffect(() => {
    try {
      const list = cleanVisits(JSON.parse(localStorage.getItem(VISITS_KEY) ?? '[]'));
      setVisits(list);
      setOpen(list[0]?.id ?? null);
    } catch {
      /* 무시 */
    }
  }, []);
  useOtherTab(VISITS_KEY, () => {
    try {
      setVisits(cleanVisits(JSON.parse(localStorage.getItem(VISITS_KEY) ?? '[]')));
    } catch {
      /* 무시 */
    }
  });
  const save = (next: Visit[]) => {
    setVisits(next);
    try {
      localStorage.setItem(VISITS_KEY, JSON.stringify(next));
    } catch {
      /* 무시 */
    }
  };
  const update = (id: string, patch: Partial<Visit>) => save(visits.map((v) => (v.id === id ? { ...v, ...patch } : v)));
  const total = VISIT_ITEMS.reduce((n, [, items]) => n + items.length, 0);
  const score = (v: Visit) => {
    const ms = Object.values(v.marks);
    return { good: ms.filter((m) => m === 1).length, bad: ms.filter((m) => m === -1).length, done: ms.length };
  };
  return (
    <div>
      <form
        className="mb-4 flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (visits.length >= 10) return;
          let auto = visits.length + 1;
          while (visits.some((x) => x.name === `집 ${auto}`)) auto++;
          const v: Visit = { id: `${Date.now()}`, name: name.trim() || `집 ${auto}`, price: null, memo: '', marks: {} };
          save([...visits, v]);
          setOpen(v.id);
          setName('');
        }}
      >
        <div className="min-w-[14em] flex-1">
          <label htmlFor="visit-name" className="mb-1 block text-sm text-mute">본 집 이름 (단지·동·호)</label>
          <input id="visit-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 푸른마을 102동 15층" maxLength={40} className={`${field} w-full`} />
        </div>
        <button type="submit" disabled={visits.length >= 10} className="min-h-11 rounded-lg bg-ink px-4 font-bold text-stone disabled:opacity-40">
          노트 추가
        </button>
      </form>
      {visits.length === 0 ? (
        <p className="text-mute">본 집을 추가하면 여기에 쌓이고, 두 집 이상이면 나란히 비교해요.</p>
      ) : (
        <ul className="grid gap-3">
          {visits.map((v) => {
            const sc = score(v);
            const isOpen = open === v.id;
            return (
              <li key={v.id} className="rounded-xl border border-line">
                <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : v.id)} className="flex min-h-11 w-full flex-wrap items-baseline justify-between gap-x-3 px-3 py-2 text-left">
                  <b className="min-w-0 break-keep">{v.name}</b>
                  <span className="num text-sm text-mute">
                    {v.price ? `${won(v.price)} · ` : ''}좋음 {sc.good} · 아쉬움 {sc.bad} · {sc.done}/{total} 확인
                  </span>
                </button>
                {isOpen && (
                  <div className="grid gap-4 border-t border-line px-3 py-3">
                    <div className="flex flex-wrap items-end gap-2">
                      <div className="w-full max-w-[17rem]">
                        <MoneyInput id={`visit-price-${v.id}`} label="부르는 값" value={v.price} onChange={(p) => update(v.id, { price: p > 0 ? p : null })} onClear={() => update(v.id, { price: null })} steps={[1000, 5000]} />
                      </div>
                      {v.price ? (
                        <button type="button" onClick={() => onUsePrice(v.price!, v.name)} className="min-h-11 rounded-lg bg-ink px-4 text-sm font-bold text-stone">
                          이 값으로 살 수 있나 보기
                        </button>
                      ) : null}
                      {v.price !== null && maxPrice !== undefined && maxPrice > 0 && (
                        <span className={`text-sm ${v.price > maxPrice ? 'text-brick' : 'text-ok'}`}>{v.price > maxPrice ? `최대 매매가보다 ${won(v.price - maxPrice)} 비싸요` : '최대 매매가 안이에요'}</span>
                      )}
                    </div>
                    {v.price && cliffsFor
                      ? cliffsFor(v.price).slice(0, 1).map((c) => (
                          <p key={c.price} className="-mt-2 border-l-[3px] border-ok bg-ok/10 px-3 py-1.5 text-sm">
                            협상 포인트: {won(c.drop)} 깎아 {cliffText(c)}
                          </p>
                        ))
                      : null}
                    {VISIT_ITEMS.map(([group, items]) => (
                      <fieldset key={group}>
                        <legend className="mb-1 text-sm font-bold">{group}</legend>
                        <ul className="grid gap-1">
                          {items.map(([k, label]) => (
                            <li key={k} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line py-1">
                              <span className="min-w-[11em] flex-1 text-[15px]" id={`vi-${v.id}-${k}`}>
                                {/* 괄호 속 볼 점은 작게: 좁은 화면에서 이름이 한 글자씩 쪼개지지 않게 */}
                                {label.replace(/ \(.*\)$/, '')}
                                {label.includes(' (') && <span className="block text-[13px] text-mute">{label.slice(label.indexOf(' (') + 2, -1)}</span>}
                              </span>
                              <span className="grid w-full grid-cols-3 gap-1.5 sm:flex sm:w-auto sm:gap-1" role="group" aria-labelledby={`vi-${v.id}-${k}`}>
                                {(
                                  [
                                    [1, '좋음', 'bg-ok text-stone border-ok'],
                                    [0, '보통', 'bg-ink text-stone border-ink'],
                                    [-1, '아쉬움', 'bg-brick text-stone border-brick'],
                                  ] as const
                                ).map(([m, t, on]) => {
                                  const pressed = v.marks[k] === m;
                                  return (
                                    <button
                                      key={m}
                                      type="button"
                                      aria-pressed={pressed}
                                      onClick={() => {
                                        const marks = { ...v.marks };
                                        if (pressed) delete marks[k];
                                        else marks[k] = m;
                                        update(v.id, { marks });
                                      }}
                                      className={`min-h-11 rounded-md border px-2.5 text-[14px] sm:min-h-9 sm:text-[13px] ${pressed ? `font-bold ${on}` : 'border-line text-mute'}`}
                                    >
                                      {t}
                                    </button>
                                  );
                                })}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </fieldset>
                    ))}
                    <div>
                      <label htmlFor={`visit-memo-${v.id}`} className="mb-1 block text-sm text-mute">메모</label>
                      <textarea id={`visit-memo-${v.id}`} value={v.memo} maxLength={500} rows={3} onChange={(e) => update(v.id, { memo: e.target.value })} className={`${field} w-full py-2`} placeholder="중개사 이야기, 집주인 사정, 협상 여지 등" />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (!window.confirm(`'${v.name}' 노트를 지울까요?`)) return;
                        save(visits.filter((x) => x.id !== v.id));
                        setOpen(null);
                        // 지운 노트의 버튼이 사라지니 이름 칸으로 포커스를 옮긴다
                        requestAnimationFrame(() => document.getElementById('visit-name')?.focus());
                      }}
                      className="min-h-11 justify-self-start text-sm text-mute underline"
                    >
                      이 노트 지우기
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {visits.length >= 10 && <p className="mt-2 text-sm text-mute">노트는 10개까지 둘 수 있어요.</p>}
      {visits.length >= 2 && (
        <details className="mt-4">
          <summary className="flex min-h-11 cursor-pointer items-center font-bold">본 집 나란히 비교</summary>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] border-collapse text-sm">
              <thead>
                <tr className="border-b-2 border-ink text-left">
                  <th className="sticky left-0 bg-panel py-1.5 pr-3 text-[13px] font-bold text-mute">항목</th>
                  {visits.map((v) => (
                    <th key={v.id} className="py-1.5 pr-3 align-bottom font-bold">{v.name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-line">
                  <td className="sticky left-0 bg-panel py-1.5 pr-3 text-mute">부르는 값</td>
                  {visits.map((v) => (
                    <td key={v.id} className="num py-1.5 pr-3">{v.price ? won(v.price) : '—'}</td>
                  ))}
                </tr>
                <tr className="border-b border-line">
                  <td className="sticky left-0 bg-panel py-1.5 pr-3 text-mute">좋음 / 아쉬움</td>
                  {visits.map((v) => {
                    const sc = score(v);
                    return (
                      <td key={v.id} className="num py-1.5 pr-3 font-bold">
                        <span className="text-ok">{sc.good}</span> / <span className="text-brick">{sc.bad}</span>
                      </td>
                    );
                  })}
                </tr>
                {VISIT_ITEMS.flatMap(([, items]) => items).map(([k, label]) => (
                  <tr key={k} className="border-b border-line">
                    <td className="sticky left-0 bg-panel py-1.5 pr-3 text-mute">{label.replace(/ \(.*\)$/, '')}</td>
                    {visits.map((v) => {
                      const m = v.marks[k];
                      return (
                        <td key={v.id} className={`py-1.5 pr-3 ${m === 1 ? 'font-bold text-ok' : m === -1 ? 'font-bold text-brick' : m === 0 ? '' : 'text-mute'}`}>
                          {m === 1 ? '좋음' : m === -1 ? '아쉬움' : m === 0 ? '보통' : '—'}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}

/* ───────── 용어 사전 ───────── */
const cg = TAX_2026.capitalGains;
const dsr = getRuleSet(new Date()).dsrLimitPct;
/** [용어, 뜻, 찾을 때 쓰는 다른 말] */
export const GLOSSARY: Array<[string, string, string?]> = [
  ['LTV (주택담보인정비율)', '집값에서 대출이 차지할 수 있는 비율이에요. 규제지역인지, 생애최초인지에 따라 달라지고, 이 앱은 지역과 주택 수에 맞는 비율로 한도를 계산해요.', '담보 비율'],
  ['DSR (총부채원리금상환비율)', `1년 동안 갚는 모든 대출의 원금과 이자를 연소득으로 나눈 비율이에요. 은행은 ${dsr.bank}%, 2금융권은 ${dsr.nonBank}%를 넘을 수 없어요. 신용대출·자동차 할부도 함께 들어가요.`, '원리금 소득 비율'],
  ['스트레스 DSR', '앞으로 금리가 오를 수 있다고 보고, DSR을 계산할 때만 실제 금리에 가상의 금리를 더해 심사해요. 실제로 내는 이자는 그대로예요.', '가산 금리'],
  ['생애최초', '집을 가진 적이 없는 경우예요. 대출(LTV 우대)은 본인과 세대원 모두, 취득세 감면은 본인과 배우자가 집을 가진 적이 없어야 해요.', '첫 집'],
  ['처분조건부 1주택', '지금 집을 정해진 기한 안에 팔겠다고 약정하고 새 집 대출을 받는 경우예요. 기한을 넘기면 대출을 갚아야 할 수 있어요.', '갈아타기 일시적 2주택'],
  ['가계약금', '정식 계약서를 쓰기 전에 집을 잡아 두려고 보내는 돈이에요. 어떤 조건으로 보낸 건지 문자로 남겨 두지 않으면 돌려받기 어려울 수 있어요.'],
  ['계약금', '보통 매매가의 10%예요. 어느 한쪽이 중도금을 내는 등 계약 이행을 시작하기 전까지는 매수인은 계약금을 포기하고, 매도인은 두 배를 돌려주고 계약을 해제할 수 있어요.', '해약금'],
  ['중도금', `계약금과 잔금 사이에 내는 돈이에요. 중도금을 내면 어느 한쪽이 마음대로 계약을 해제하기 어려워져요. 분양은 보통 여러 번에 나눠 집단대출로 내는데, 규제지역은 대출이 분양가의 ${DEAL_RULES.presaleMiddleLoanPct.regulated}% 정도까지만 나와요. 이자후불제는 그 대출 이자를 입주 때 한꺼번에 내는 방식이에요.`],
  ['잔금', '남은 돈을 모두 내고 집 열쇠를 받는 날이에요. 이날 주담대가 나오고 소유권 이전 등기를 신청해요.'],
  ['소유권 이전 등기', '집 주인이 나로 바뀌었다고 등기부에 올리는 절차예요. 보통 잔금일에 법무사가 바로 신청해요.', '등기 이전'],
  ['취득세', `집을 사면 내는 세금이에요. 잔금일(취득일)부터 ${DEAL_RULES.acquisitionTaxDays}일 안에 신고·납부해야 하고, 집값 구간·면적·생애최초 여부에 따라 세율이 달라요.`],
  ['등기부등본 (등기사항전부증명서)', '집의 주인과 빚을 보여 주는 서류예요. 갑구에는 소유자와 압류·가압류, 을구에는 근저당 같은 빚이 적혀 있어요. 계약 직전과 잔금 직전에 다시 떼어 보세요.', '갑구 을구'],
  ['근저당', '집을 담보로 잡은 빚이에요. 매도인의 근저당은 잔금 때 갚고 말소한다는 특약을 계약서에 넣으세요.', '저당 담보'],
  ['건축물대장', '건물의 용도와 면적을 적은 서류예요. 위반건축물로 올라 있으면 대출이 안 나오거나 이행강제금을 낼 수 있어요.'],
  ['공시가격', '정부가 매년 정하는 집값이에요. 시세보다 낮고, 재산세·종부세를 매기는 기준이 돼요.', '공동주택가격'],
  ['재산세', '매년 6월 1일 집 주인에게 매기는 세금이에요. 7월과 9월에 나눠 내고, 1년치가 20만 원 이하면 7월에 한 번에 내요.'],
  ['종합부동산세', '공시가격이 기준을 넘는 집에 붙는 세금이에요. 1세대 1주택은 공제가 커서 대부분 내지 않고, 내면 12월에 내요.', '종부세'],
  ['1세대 1주택 비과세', `한 집만 가진 세대가 ${cg.minHoldYears}년 이상 보유한 뒤 팔면 양도세가 없어요(취득 당시 조정대상지역이면 ${cg.minResideYearsIfAdjusted}년 거주도 필요). 양도가액이 ${won(cg.exemptPriceLimit)}을 넘으면 넘는 부분에만 세금이 붙어요.`, '양도세'],
  ['장기보유특별공제', '오래 보유하고 거주한 집을 팔 때 양도차익에서 일정 비율을 빼 주는 제도예요. 1주택은 보유·거주 기간이 길수록 공제가 커져요. 2028년부터 거주 기간 중심으로 바뀌고, 2029년부터는 거주 1년에 8%씩만 빼 줘요.', '장특공'],
  ['조정대상지역·투기과열지구', '정부가 집값이 많이 오른 곳을 묶어 대출과 세금을 더 엄격하게 보는 지역이에요(규제지역).', '규제지역'],
  ['토지거래허가구역', '집을 사기 전에 구청 허가를 받아야 하는 지역이에요. 직접 들어가 살아야 해서 새로 전세를 끼고 살 수 없어요. 이미 세입자가 있는 집은 무주택자에게 입주를 미뤄 주기도 해요.', '토허제'],
  ['퇴거자금대출', `세입자에게 보증금을 돌려주려고 그 집을 담보로 받는 대출이에요. 수도권·규제지역은 집을 산 지 ${DEAL_RULES.tenantReturnLoan.purchaseWithinMonths}개월이 지나면 보통 ${won(DEAL_RULES.tenantReturnLoan.cap)}까지만 나와요.`, '보증금 반환 대출 세 낀 집'],
  ['전입신고·확정일자', '세입자가 보증금을 지키는 장치예요. 이사한 날 전입신고를 하고 계약서에 확정일자를 받으면 다음 날부터 대항력과 우선변제권이 생겨요.', '대항력'],
  ['묵시적 갱신', `만기 ${LEASE_RULES.noticeByMonths}개월 전까지 집주인이나 세입자 누구도 아무 말을 하지 않으면 같은 조건으로 2년 연장돼요. 세입자는 그 뒤 언제든 해지를 알릴 수 있고, ${LEASE_RULES.implicitTerminationMonths}개월 뒤 끝나요.`, '자동 연장'],
  ['원리금균등·원금균등', '원리금균등은 매달 같은 돈을 갚고, 원금균등은 원금을 똑같이 나눠 갚아 처음에 많고 점점 줄어요. 전체 이자는 원금균등이 적어요.', '상환 방식'],
  ['중도상환수수료', `대출을 받고 보통 ${DEAL_RULES.prepayFeeYears}년 안에 미리 갚으면 남은 기간에 비례해 내는 수수료예요. ${DEAL_RULES.prepayFeeYears}년이 지나면 대부분 없어요.`],
  ['자금조달계획서', `집값을 어디서 마련했는지(예금, 증여, 대출 등) 적어 거래 신고 때 내는 서류예요. 규제지역은 모든 주택, 그 밖의 지역은 ${won(DEAL_RULES.fundingPlanMinPriceNonRegulated)} 이상이면 내야 하고, 투기과열지구는 예금 잔액증명서 같은 증빙도 함께 내요.`, '자금 출처'],
  ['주담대 총액 한도', '수도권·규제지역에서 집값 구간마다 주택담보대출을 받을 수 있는 최대 금액이에요. LTV로 계산한 한도가 커도 이 금액을 넘을 수 없어요. 집값이 구간 경계 바로 위면 조금만 깎아도 한도가 크게 늘어요.', '시가별 한도'],
  ['인지세', `계약서에 붙이는 세금이에요. 매매가 ${won(COST_RULES.stampDuty[0][0]!)} 이하 주택은 없고, ${won(COST_RULES.stampDuty[1][0]!)} 이하 ${won(COST_RULES.stampDuty[1][1])}, 넘으면 ${won(COST_RULES.stampDuty[2][1])}이에요(매수인 몫).`],
  ['국민주택채권', '등기할 때 의무로 사야 하는 채권이에요. 대부분 바로 팔아(할인) 그 차액만 부담하고, 보통 법무사 비용과 함께 정산해요.', '채권 할인'],
  ['중개보수', '공인중개사에게 내는 수수료예요. 매매가 구간마다 상한 요율이 정해져 있고, 그 안에서 협의할 수 있어요.', '복비 수수료'],
];

export function GlossaryList() {
  const [q, setQ] = useState('');
  const norm = (s: string) => s.replace(/\s/g, '').toLowerCase();
  const list = q.trim() ? GLOSSARY.filter(([t, d, alt]) => norm(`${t}${alt ?? ''}${d}`).includes(norm(q))) : GLOSSARY;
  return (
    <div>
      <label htmlFor="glossary-q" className="mb-1 block text-sm text-mute">용어 찾기</label>
      <input id="glossary-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="예: DSR, 근저당, 확정일자" className={`${field} w-full sm:max-w-sm`} />
      {list.length === 0 ? (
        <p className="mt-3 text-mute">찾는 용어가 없어요.</p>
      ) : (
        <dl className="mt-3 grid gap-x-8 lg:grid-cols-2">
          {list.map(([t, d]) => (
            <div key={t} className="border-b border-line py-2.5">
              <dt className="text-[15px] font-bold">{t}</dt>
              <dd className="mt-0.5 text-[15px] leading-relaxed text-mute">{d}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

/* ───────── 은행 견적 비교 ───────── */
const OFFERS_KEY = 'homeready.offers.v1';
interface OfferDraft {
  id: string;
  name: string;
  amount: number | null;
  ratePct: number | null;
  prepayFeePct: number;
  upfront: number;
}

export function OffersPanel({ input, result, rules }: { input: PurchaseInput; result: PurchaseResult; rules: RuleSet }) {
  const blank = (i: number, taken: OfferDraft[] = []): OfferDraft => {
    let n = i;
    while (taken.some((o) => o.name === `은행 ${String.fromCharCode(65 + n)}`)) n++;
    return { id: `${Date.now()}-${i}`, name: `은행 ${String.fromCharCode(65 + n)}`, amount: null, ratePct: null, prepayFeePct: PREPAY_FEE_PCT, upfront: 15 };
  };
  const [offers, setOffers] = useState<OfferDraft[]>([]);
  const [years, setYears] = useState(5);
  const read = () => {
    let list: OfferDraft[] = [];
    try {
      const raw = JSON.parse(localStorage.getItem(OFFERS_KEY) ?? 'null') as { offers?: unknown; years?: unknown } | null;
      if (raw && Array.isArray(raw.offers))
        list = raw.offers
          .filter((o): o is OfferDraft => typeof o === 'object' && o !== null)
          .slice(0, 3)
          .map((o, i) => ({
            id: String(o.id ?? i),
            name: String(o.name ?? `은행 ${i + 1}`).slice(0, 20),
            amount: typeof o.amount === 'number' && o.amount > 0 ? o.amount : null,
            ratePct: typeof o.ratePct === 'number' && o.ratePct > 0 && o.ratePct <= YEARLY_MAX ? o.ratePct : null,
            prepayFeePct: typeof o.prepayFeePct === 'number' && o.prepayFeePct >= 0 ? o.prepayFeePct : PREPAY_FEE_PCT,
            upfront: typeof o.upfront === 'number' && o.upfront >= 0 ? o.upfront : 0,
          }));
      if (raw && typeof raw.years === 'number' && raw.years >= 1 && raw.years <= 30) setYears(raw.years);
    } catch {
      /* 무시 */
    }
    setOffers(list.length ? list : [blank(0), blank(1)]);
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(read, []);
  useOtherTab(OFFERS_KEY, read);
  const persist = (next: OfferDraft[], y = years) => {
    setOffers(next);
    try {
      localStorage.setItem(OFFERS_KEY, JSON.stringify({ offers: next, years: y }));
    } catch {
      /* 무시 */
    }
  };
  const patch = (id: string, p: Partial<OfferDraft>) => persist(offers.map((o) => (o.id === id ? { ...o, ...p } : o)));
  // 정책대출을 골랐으면 그 대출을 맨 위에 두고 견준다
  const picked: OfferDraft[] = result.policy && result.loan > 0 ? [{ ...blank(0), id: 'policy', name: result.policy.product.name, amount: null, ratePct: input.ratePct, prepayFeePct: 0, upfront: 0 }] : [];
  /** 정책대출만큼 은행에서도 빌릴 수 있는지 */
  const bankLimit = result.policy ? calcPurchase({ ...withBankLoan(input), price: result.price }, rules).loan : Infinity;
  const typed = offers.filter((o) => o.ratePct !== null);
  const ready = typed.length ? [...picked, ...typed] : [];
  const rows = compareLoanOffers(
    // 한도가 넉넉해도 빌리는 돈은 지금 대출만큼이다 (한도를 다 빌린다고 보면 한도 큰 은행이 비싸 보인다)
    ready.map((o) => ({ name: o.name, amount: Math.min(o.amount ?? result.loan, result.loan), ratePct: o.ratePct!, termYears: result.termYears, prepayFeePct: o.prepayFeePct, upfront: o.upfront })),
    years,
  );
  // 한도가 모자라는 견적은 빌리는 돈이 적어 이자가 적게 보이니 '가장 적어요'에서 뺀다
  const full = rows.filter((r) => r.offer.amount >= result.loan);
  const best = rows.length > 1 && full.length > 0 ? Math.min(...full.map((r) => r.cost)) : null;
  return (
    <div>
      {result.policy && <p className="mb-3 rounded-lg bg-stone px-3 py-2 text-sm" role="note">지금 고른 {result.policy.product.name}과 같은 금액({won(result.loan)})을 은행에서 빌린다고 보고 견줘요.{bankLimit < result.loan && <b className="text-brick"> 은행 주담대 한도는 {won(bankLimit)}이라 다 빌리기 어려워요.</b>}</p>}
      <div className="mb-4 w-[14em]">
        <NumberInput id="offer-years" label="몇 년 뒤 팔거나 갚을 계획" unit="년" value={years} step={1} onChange={(v) => { const y = Math.max(1, Math.min(30, Math.round(v))); setYears(y); persist(offers, y); }} />
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {offers.map((o, i) => (
          <fieldset key={o.id} className="grid grid-cols-2 content-start items-end gap-2 rounded-xl border border-line p-3 [&>*]:col-span-2 [&>*:nth-child(2)]:col-span-1 [&>*:nth-child(3)]:col-span-1">
            <legend className="sr-only">{o.name} 견적</legend>
            <div>
              <label htmlFor={`offer-name-${i}`} className="mb-1 block text-sm text-mute">은행 이름</label>
              <input id={`offer-name-${i}`} value={o.name} maxLength={20} onChange={(e) => patch(o.id, { name: e.target.value })} className={field} />
            </div>
            <NumberInput id={`offer-rate-${i}`} max={YEARLY_MAX} label="금리" unit="%" value={o.ratePct} step={0.05} required onChange={(v) => patch(o.id, { ratePct: v })} onClear={() => patch(o.id, { ratePct: null })} />
            <MoneyInput id={`offer-amount-${i}`} label="한도 (비우면 지금 대출)" placeholder={result.loan.toLocaleString('ko-KR')} value={o.amount} onChange={(v) => patch(o.id, { amount: v > 0 ? v : null })} onClear={() => patch(o.id, { amount: null })} steps={[1000, 5000]} />
            <NumberInput id={`offer-fee-${i}`} label="중도상환수수료" unit="%" value={o.prepayFeePct} step={0.1} onChange={(v) => patch(o.id, { prepayFeePct: v })} />
            <MoneyInput id={`offer-up-${i}`} label="처음 비용 (인지세·보증료 등)" value={o.upfront} onChange={(v) => patch(o.id, { upfront: v })} steps={[5, 10]} />
            {offers.length > 1 && (
              <button type="button" onClick={() => { if ((o.ratePct !== null || o.amount !== null) && !window.confirm(`'${o.name}' 견적을 뺄까요? 적은 값은 되돌릴 수 없어요.`)) return; persist(offers.filter((x) => x.id !== o.id)); focusNext('#offer-add'); }} className="min-h-11 justify-self-start text-sm text-mute underline">
                이 견적 빼기
              </button>
            )}
          </fieldset>
        ))}
        {offers.length < 3 && (
          <button id="offer-add" type="button" onClick={() => persist([...offers, blank(offers.length, offers)])} className="flex min-h-11 items-center justify-center gap-1.5 self-start rounded-xl border border-dashed border-line px-4 text-sm text-mute hover:border-ink hover:text-ink sm:self-stretch">
            {/* 넓은 화면에서는 옆 견적 카드 높이만큼 늘려 빈자리 카드처럼 */}
            <span aria-hidden className="text-lg leading-none">+</span>
            견적 하나 더
          </button>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="mt-4 text-mute">금리를 넣으면 비교해요.</p>
      ) : (
        <div className="mt-5 overflow-x-auto">
          <table className="w-full border-collapse text-sm sm:min-w-[460px]">
            <caption className="caption-bottom pt-2 text-left text-[13px] text-mute">
              중도상환수수료는 대출 후 {DEAL_RULES.prepayFeeYears}년 안에 갚을 때만, 남은 기간에 비례해 붙는다고 봤어요. 금리가 바뀌는 상품은 지금 금리가 유지된다고 가정했어요.
            </caption>
            <thead>
              <tr className="border-b-2 border-ink text-left">
                <th className="py-1.5 pr-3 text-[13px] text-mute">은행</th>
                <th className="py-1.5 pr-3 text-right text-[13px] text-mute">월 상환</th>
                {/* 휴대폰에서는 합계가 화면 밖으로 밀리지 않게 이자와 비용을 합계 아래에 적는다 */}
                <th className="hidden py-1.5 pr-3 text-right text-[13px] text-mute sm:table-cell">{years}년 이자</th>
                <th className="hidden py-1.5 pr-3 text-right text-[13px] text-mute sm:table-cell">수수료·비용</th>
                <th className="py-1.5 text-right text-[13px] text-mute"><span className="sm:hidden">{years}년 </span>합계</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const win = best !== null && r.offer.amount >= result.loan && Math.round(r.cost) === Math.round(best);
                return (
                  <tr key={ready[i]!.id} className="border-b border-line">
                    <td className="py-1.5 pr-3">
                      <b>{r.offer.name}</b> <span className="text-mute">{r.offer.ratePct}%{ready[i]!.id === 'policy' && ' · 수수료 뺀 값'}</span>
                      {r.offer.amount < result.loan && <span className="block text-[13px] text-brick">한도가 {won(result.loan - r.offer.amount)} 적어요</span>}
                    </td>
                    <td className="num py-1.5 pr-3 text-right">{won(r.firstMonthly)}</td>
                    <td className="num hidden py-1.5 pr-3 text-right sm:table-cell">{won(r.interest)}</td>
                    <td className="num hidden py-1.5 pr-3 text-right sm:table-cell">{won(r.offer.upfront + r.prepayFee)}</td>
                    <td className={`num py-1.5 text-right font-bold ${win ? 'text-ok' : ''}`}>
                      {won(r.cost)}
                      <span className="block text-[12px] font-normal text-mute sm:hidden">이자 {won(r.interest)}</span>
                      <span className="block text-[12px] font-normal text-mute sm:hidden">비용 {won(r.offer.upfront + r.prepayFee)}</span>
                      {win && <span className="block text-[12px]">가장 적어요</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rows.length > 1 && best !== null && (
            <p className="mt-2 text-sm">
              {full.length > 1 ? (
                <>
                  가장 비싼 견적과 차이는 {years}년 동안 <b className="num">{won(Math.max(...full.map((r) => r.cost)) - best)}</b>이에요.
                </>
              ) : null}
              {full.length < rows.length && ` 한도가 지금 대출보다 적은 견적은 빌리는 돈이 적어 비용이 적게 보이니 비교에서 뺐어요.`}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/* ───────── 자금조달계획서 미리 채우기 ───────── */
const FUNDPLAN_KEY = 'homeready.fundingPlan.v1';
/** 내가 직접 넣는 칸 (예금·주담대·처분대금은 지금 조건으로 채운다) */
const PLAN_FIELDS = [
  ['stock', '자기자금', '주식·채권·코인 매각대금', '매도 확인서, 거래 내역'],
  ['gift', '자기자금', '증여·상속', '증여세 신고서 (부모님 지원 탭에서 세금을 미리 볼 수 있어요)'],
  ['otherCash', '자기자금', '현금 등 그 밖의 자금', '집에 둔 현금 등. 많으면 출처를 물어볼 수 있어요'],
  ['credit', '차입금', '신용대출 (집값에 쓸 것)', '대출 약정서'],
  ['otherLoan', '차입금', '그 밖의 금융기관 대출', '대출 약정서'],
  ['family', '차입금', '가족·지인에게 빌린 돈', '차용증, 이자 이체 내역'],
] as const;
type PlanKey = (typeof PLAN_FIELDS)[number][0];

export function FundingPlanPanel({ input, result, saleCash, leaseDeposit, leaseLate = false, parents }: { /** 보증금을 잔금일 뒤에 돌려받는다 */ leaseLate?: boolean; input: PurchaseInput; result: PurchaseResult; saleCash: number; leaseDeposit: number; /** 계산에 더한 부모님 지원 */ parents?: ParentsCash }) {
  const [vals, setVals] = useState<Partial<Record<PlanKey, number>>>({});
  const [saleTiming] = useKept<SaleTimingValue>('schedule.saleTiming', 'sellFirst', ['sellFirst', 'sold', 'buyFirst']);
  const [depositPct] = useKept('schedule.deposit', 10);
  const [middlePct] = useKept('schedule.middle', 0);
  const read = () => {
    try {
      const raw = JSON.parse(localStorage.getItem(FUNDPLAN_KEY) ?? 'null') as Record<string, unknown> | null;
      if (raw && typeof raw === 'object')
        setVals(Object.fromEntries(PLAN_FIELDS.map(([k]) => [k, raw[k]]).filter(([, v]) => typeof v === 'number' && (v as number) >= 0)) as Partial<Record<PlanKey, number>>);
    } catch {
      /* 무시 */
    }
  };
  useEffect(read, []);
  useOtherTab(FUNDPLAN_KEY, read);
  const set = (k: PlanKey, v: number) => {
    const next = { ...vals, [k]: Math.max(0, v) };
    setVals(next);
    try {
      localStorage.setItem(FUNDPLAN_KEY, JSON.stringify(next));
    } catch {
      /* 무시 */
    }
  };
  // 계산에 더한 부모님 지원은 내 예금이 아니라 증여·빌린 돈 칸에 (직접 넣은 값이 있으면 그 값)
  const price = result.price;
  // 매매가 중 대출이 아닌 부분을 내 돈으로 채운다
  const need = Math.max(0, price - result.loan);
  const typedSum = PLAN_FIELDS.reduce((n, [k]) => n + (vals[k] ?? 0), 0);
  // 매매가를 넘는 몫은 부대비용에 쓴다
  const autoGift = vals.gift === undefined ? Math.min(parents?.gift ?? 0, Math.max(0, need - typedSum)) : 0;
  const autoLoan = vals.family === undefined ? Math.min(parents?.loan ?? 0, Math.max(0, need - typedSum - autoGift)) : 0;
  const v = (k: PlanKey) => vals[k] ?? (k === 'gift' ? autoGift : k === 'family' ? autoLoan : 0);
  const entered = PLAN_FIELDS.reduce((n, [k]) => n + v(k), 0);
  // 먼저 사고 나중에 팔면 판 돈은 이 집 잔금에 쓰지 못한다. 직접 넣은 돈이 있으면 처분대금은 남은 만큼만
  const saleOut = saleTiming === 'buyFirst' && saleCash > 0;
  const myDeposit = Math.max(0, input.cash - saleCash - leaseDeposit - parentsTotal(parents));
  // 판 돈·보증금은 잔금 때 들어오니 계약금·중도금은 내 예금으로 낸다 (이미 받았으면 가리지 않는다)
  const early = input.presale || saleTiming === 'sold' || (saleCash <= 0 && leaseDeposit <= 0) ? 0 : Math.min(myDeposit, Math.max(0, (price * (depositPct + middlePct)) / 100 - entered));
  const disposal = Math.min((saleOut ? 0 : saleCash) + (leaseLate ? 0 : leaseDeposit), Math.max(0, need - entered - early));
  // 예금은 남은 부분을 채운다고 보고, 내가 가진 예금(보유 현금에서 판 돈·보증금을 뺀 것)과 비교한다
  const deposit = Math.max(0, need - disposal - entered);
  const total = result.loan + disposal + deposit + entered;
  const over = total - price;
  const required = input.region === 'regulated' || price >= DEAL_RULES.fundingPlanMinPriceNonRegulated;
  const own = disposal + deposit + v('stock') + v('gift') + v('otherCash');
  const borrowed = result.loan + v('credit') + v('otherLoan') + v('family');
  const row = (label: string, amount: number, note?: string, strong = false) => (
    <tr className={`border-b border-line ${strong ? 'font-bold' : ''}`}>
      <td className="py-1.5 pr-3">
        {label}
        {note && <span className="block text-[13px] font-normal text-mute">{note}</span>}
      </td>
      <td className="num py-1.5 text-right">{won(amount)}</td>
    </tr>
  );
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
      <div className="grid min-w-0 grid-cols-1 content-start gap-3">
        <p className={`break-keep border-l-[3px] px-3 py-1.5 text-sm ${required ? 'border-brick bg-brick-soft' : 'border-ok bg-ok/10'}`}>
          {required
            ? `${input.region === 'regulated' ? '규제지역 주택이라' : `${won(DEAL_RULES.fundingPlanMinPriceNonRegulated)} 이상 주택이라`} 거래 신고 때(계약 후 ${DEAL_RULES.reportDays}일 안) 자금조달계획서를 내야 해요.`
            : `비규제지역 ${won(DEAL_RULES.fundingPlanMinPriceNonRegulated)} 미만 주택은 자금조달계획서를 내지 않아도 돼요. 그래도 돈의 출처를 정리해 두면 대출 상담 때 편해요.`}
        </p>
        {PLAN_FIELDS.map(([k, , label]) => (
          <MoneyInput key={k} id={`plan-${k}`} label={label} value={v(k)} onChange={(x) => set(k, x)} steps={[500, 1000]} noSteps />
        ))}
      </div>
      <div>
        <table className="w-full border-collapse text-sm">
          <caption className="mb-2 text-left font-bold">{won(price)}짜리 집 자금조달계획서 (미리 보기)</caption>
          <tbody>
            <tr className="border-b-2 border-ink">
              <th colSpan={2} className="py-1.5 text-left text-[13px] text-mute">자기자금 {won(own)}</th>
            </tr>
            {row('금융기관 예금액', deposit, deposit > myDeposit ? `내 예금(${won(myDeposit)})보다 ${won(deposit - myDeposit)} 많아요. 다른 칸을 채우거나 대출을 늘려야 해요.` : '예금 잔액증명서')}
            {v('stock') > 0 && row('주식·채권 매각대금', v('stock'), PLAN_FIELDS.find(([x]) => x === 'stock')![3])}
            {v('gift') > 0 && row('증여·상속', v('gift'), PLAN_FIELDS.find(([x]) => x === 'gift')![3])}
            {v('otherCash') > 0 && row('현금 등 그 밖의 자금', v('otherCash'), PLAN_FIELDS.find(([x]) => x === 'otherCash')![3])}
            {disposal > 0 && row('부동산 처분대금 등', disposal, '기존 집 판 돈·돌려받을 보증금. 매매계약서·임대차계약서')}
            <tr className="border-b-2 border-ink">
              <th colSpan={2} className="pt-3 pb-1.5 text-left text-[13px] text-mute">차입금 등 {won(borrowed)}</th>
            </tr>
            {row('주택담보대출', result.loan, '지금 계산한 대출')}
            {v('credit') > 0 && row('신용대출', v('credit'), PLAN_FIELDS.find(([x]) => x === 'credit')![3])}
            {v('otherLoan') > 0 && row('그 밖의 대출', v('otherLoan'), PLAN_FIELDS.find(([x]) => x === 'otherLoan')![3])}
            {v('family') > 0 && row('그 밖의 차입금', v('family'), '가족 간 차용은 차용증과 이자 지급 기록이 없으면 증여로 볼 수 있어요')}
            {row('합계', total, undefined, true)}
          </tbody>
        </table>
        {over > 0.5 ? (
          <p className="mt-2 border-l-[3px] border-brick bg-brick-soft px-3 py-1.5 text-sm" role="note">
            합계가 매매가보다 {won(over)} 많아요. 계획서 합계는 매매가와 같아야 하니 넣은 금액을 줄이세요.
          </p>
        ) : (
          <p className="mt-2 text-sm text-ok">합계가 매매가와 같아요.</p>
        )}
        {saleOut && <p className="mt-2 text-[13px] text-mute">기존 집 판 돈 {won(saleCash)}은 뺐어요 (돈 내는 일정에서 &lsquo;먼저 사고 나중에 팔기&rsquo;를 골랐어요).</p>}
        <p className="mt-3 text-[13px] text-mute">
          계획서에는 매매가만 적어요. 부대비용 {won(result.costs.total)}은 따로 현금이 있어야 해요.
        </p>
      </div>
    </div>
  );
}

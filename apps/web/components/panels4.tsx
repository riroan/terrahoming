'use client';

import { useEffect, useMemo, useState } from 'react';
import { typeLabel } from './presaleStage';
import {
  SUBSCRIPTION_SCORE,
  amortize,
  familyLoan,
  formatManwon as won,
  giftTax,
  GIFT_2026,
  refinance,
  subscriptionScore,
  subscriptionScoreIn,
  type PurchaseInput,
  type PurchaseResult,
  TAX_2026,
} from '@terrahoming/engine';
import { Help, MoneyInput, NumberInput } from './ui';

const Check = ({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void }) => (
  <label htmlFor={id} className="flex min-h-11 items-center gap-2 text-[15px]">
    <input id={id} type="checkbox" className="h-5 w-5 shrink-0 accent-brick" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    {label}
  </label>
);

const Stat = ({ k, v, tone }: { k: string; v: string; tone?: 'ok' | 'bad' }) => (
  <div className="rounded-xl bg-stone/70 px-2.5 py-2.5 sm:px-3">
    <b className={`num block text-lg sm:text-xl ${tone === 'ok' ? 'text-ok' : tone === 'bad' ? 'text-brick' : ''}`}>{v}</b>
    <span className="text-[13px] text-mute">{k}</span>
  </div>
);

/* ───────── 자금 마련: 부모님 지원 ───────── */
type Mode = 'gift' | 'loan' | 'mix';

export function FundingPanel({ input, result, onApply }: { input: PurchaseInput; result: PurchaseResult; onApply: (addCash: number) => void }) {
  const [amount, setAmount] = useState(10_000);
  const [mode, setMode] = useState<Mode>('mix');
  const [marriage, setMarriage] = useState(false);
  const [prior, setPrior] = useState(0);
  const [loanRate, setLoanRate] = useState(0);

  const deduction = GIFT_2026.deduction.adultChild + (marriage ? GIFT_2026.deduction.marriageBirth : 0);
  const loanInfo0 = familyLoan(1, loanRate);
  // 섞기: 비과세 한도만큼 증여, 나머지는 빌리기
  const giftPart = mode === 'gift' ? amount : mode === 'loan' ? 0 : Math.min(amount, Math.max(0, deduction - prior));
  const loanPart = amount - giftPart;
  const g = useMemo(() => giftTax({ amount: giftPart, marriageBirth: marriage, prior10y: prior }), [giftPart, marriage, prior]);
  const l = useMemo(() => familyLoan(loanPart, loanRate), [loanPart, loanRate]);
  const net = amount - g.total;
  const gapAfter = result.cashGap + net;
  const monthlyInterest = l.actualInterest / 12;
  const over = loanPart > 0 && l.deemedGiftPerYear > 0;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="grid content-start gap-3">
        <MoneyInput id="f-amount" label="부모님께 받을 돈" value={amount} onChange={setAmount} steps={[1_000, 5_000]} />
        <div>
          <span className="mb-1 block text-sm text-mute">받는 방식</span>
          <div className="flex gap-1.5">
            {(
              [
                ['gift', '모두 증여'],
                ['mix', '증여 + 빌리기'],
                ['loan', '모두 빌리기'],
              ] as const
            ).map(([m, t]) => (
              <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} className={`min-h-11 flex-1 rounded-lg border px-2 text-[14px] leading-tight ${mode === m ? 'border-ink bg-ink text-stone' : 'border-line bg-stone'}`}>
                {t}
              </button>
            ))}
          </div>
        </div>
        <Check id="f-marriage" label="혼인신고 전후 2년 또는 출산 2년 안" checked={marriage} onChange={setMarriage} />
        <MoneyInput
          id="f-prior"
          label="최근 10년 안에 부모님께 받은 돈"
          value={prior}
          onChange={setPrior}
          steps={[1_000, 5_000]}
          help={<Help term="10년 합산">증여재산공제(성인 자녀 5천만)는 10년 동안 부모님 두 분이 준 돈을 합쳐서 한 번만 적용돼요. 부부는 각자 자기 부모님에게 따로 5천만씩 공제받을 수 있어요.</Help>}
        />
        {loanPart > 0 && (
          <NumberInput
            id="f-rate"
            label="부모님께 드릴 이자율"
            unit="%"
            value={loanRate}
            step={0.5}
            onChange={(v) => setLoanRate(Math.max(0, v))}
            help={<Help term="가족 간 차용">세법상 적정이자율 {GIFT_2026.loan.appropriateRatePct}%와 실제 이자의 차이가 1년에 1,000만 원 미만이면 증여로 보지 않아요. 차용증을 쓰고 이자를 실제로 계좌이체해야 인정받기 쉬워요.</Help>}
          />
        )}
      </div>
      <div>
        <p className="flex items-center gap-0.5 text-sm text-mute">세금 내고 손에 쥐는 돈<Help term="증여·차용 기준">가족에게 빌린 돈은 은행 DSR에 들어가지 않지만, 규제지역이나 6억 이상 주택은 자금조달계획서에 적고 증빙을 내야 해요. 2026년 세법 기준 추정이에요. 증여 직후 주택을 사면 세무서가 자금 출처를 확인할 수 있으니 큰 금액이면 세무사와 상담하세요.</Help></p>
        <p className="flex flex-wrap items-baseline gap-x-2 text-[clamp(30px,4vw,44px)] font-extrabold leading-tight">
          <span className="num">{won(net)}원</span>
          <span className={`num text-[0.45em] font-bold ${gapAfter >= 0 ? 'text-ok' : 'text-brick'}`}>
            반영하면 현금 {gapAfter >= 0 ? `여유 ${won(gapAfter)}` : `부족 ${won(-gapAfter)}`}
          </span>
        </p>
        <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(8.5em,1fr))] gap-3">
          <Stat k="증여로 받는 돈" v={won(giftPart)} />
          <Stat k="증여세 (신고공제 후)" v={won(g.total)} tone={g.total > 0 ? 'bad' : 'ok'} />
          <Stat k="빌리는 돈" v={won(loanPart)} />
          <Stat k="부모님께 매달 이자" v={won(monthlyInterest)} />
        </div>
        <div className="mt-4 grid gap-2 text-sm">
          {giftPart > 0 && (
            <p className={`border-l-[3px] px-3 py-1.5 ${g.total > 0 ? 'border-brick bg-brick-soft' : 'border-ok bg-ok/10'}`}>
              {g.total > 0
                ? `증여 ${won(giftPart)} 중 공제 후 ${won(g.base)}에 세금이 붙어요. 증여일이 속한 달 말일부터 3개월 안에 신고하면 3% 깎아 줘요.`
                : `공제 ${won(deduction)} 안이라 증여세가 없어요. 그래도 신고해 두면 나중에 자금 출처를 설명하기 쉬워요.`}
            </p>
          )}
          {loanPart > 0 && (
            <p className={`border-l-[3px] px-3 py-1.5 ${over ? 'border-brick bg-brick-soft' : 'border-ok bg-ok/10'}`}>
              {over
                ? `이자율 ${loanRate}%로 ${won(loanPart)}을 빌리면 1년 이자 차이가 ${won(l.gap)}이라 그만큼 매년 증여로 봐요. 이 이자율이면 ${won(loanInfo0.safeMax === Infinity ? loanPart : loanInfo0.safeMax)}까지가 안전해요.`
                : `1년 이자 차이 ${won(l.gap)}이 1,000만 원 미만이라 증여로 보지 않아요.${loanInfo0.safeMax !== Infinity ? ` 이 이자율이면 ${won(loanInfo0.safeMax)}까지 빌릴 수 있어요.` : ''} 차용증, 이자 이체 기록, 원금 상환 계획을 남겨 두세요.`}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => onApply(net)}
          disabled={net <= 0}
          className="mt-4 min-h-11 rounded-lg border border-ink px-4 text-sm font-bold hover:bg-ink hover:text-stone disabled:opacity-40"
        >
          보유 현금에 {won(net)} 더하기
        </button>
      </div>
    </div>
  );
}

/* ───────── 최근 당첨 가점과 내 점수 ───────── */
interface CutoffRow { name: string; region: string; type: string; minScore: number; winnerDate: string }
/** 분양 지도 자료(발표 뒤 받은 당첨 가점)에서 주택형별 최저 당첨 가점. 자료가 없으면 아무것도 안 그린다 */
function RecentCutoffs({ score, later }: { score: number; /** 5년 뒤 점수 (집을 사지 않으면) */ later?: number }) {
  const [rows, setRows] = useState<CutoffRow[] | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    fetch('/api/market/presales', { signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(
        (d: { items?: Array<{ name: string; region: string; kind: string; winnerDate: string | null; results?: Array<{ type: string; minScore: number | null }> }> }) =>
          setRows(
            (d.items ?? [])
              .flatMap((p) => (p.kind === 'apt' && p.winnerDate ? (p.results ?? []).filter((x) => x.minScore != null).map((x) => ({ name: p.name, region: p.region, type: x.type, minScore: x.minScore!, winnerDate: p.winnerDate! })) : []))
              .sort((a, b) => b.winnerDate.localeCompare(a.winnerDate)),
          ),
        () => setRows([]),
      );
    return () => ctl.abort();
  }, []);
  if (!rows || rows.length === 0) return null;
  const ok = rows.filter((r) => r.minScore <= score).length;
  const shown = rows.slice(0, 6);
  return (
    <section className="mt-5" aria-label="최근 당첨 가점과 비교">
      <p className="text-sm font-bold">최근 당첨 가점과 비교</p>
      <p className="mt-1 text-sm">
        최근 발표된 주택형 <b className="num">{rows.length}</b>개 중 <b className="num text-ok">{ok}</b>개는 내 점수({score}점)로 당첨권이었어요.
        {later !== undefined && later > score && (
          <span className="block text-mute">
            5년 뒤({later}점)라면 <b className="num text-ink">{rows.filter((r) => r.minScore <= later).length}</b>개예요.
          </span>
        )}
      </p>
      <ul className="num mt-1.5 grid divide-y divide-line text-sm">
        {shown.map((r) => (
          <li key={`${r.name}|${r.type}`} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1">
            <span className="min-w-0">
              {r.name} <span className="text-mute">{r.region} · {typeLabel(r.type)}</span>
            </span>
            <span>
              최저 <b>{r.minScore}</b>점 {r.minScore <= score ? <b className="text-ok">당첨권</b> : <span className="text-brick">{Math.ceil(r.minScore - score)}점 부족</span>}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-[12px] text-mute">1순위 해당지역 당첨자 중 가장 낮은 가점이에요. 지역 거주 요건과 추첨 물량은 따로 확인하세요.</p>
    </section>
  );
}

/* ───────── 청약 가점 ───────── */
const SUB_KEY = 'homeready.subscription.v1';
type SubState = {
  age: number | null;
  married: boolean;
  marriedYears: number | null;
  dependents: number | null;
  account: number | null;
  spouseAccount: number | null;
  soldBefore: boolean;
  homelessYears: number | null;
};
// 예시 값으로 채우지 않는다: 비워 두고 꼭 넣게 한다 (배우자 통장만 선택)
const SUB_EMPTY: SubState = { age: null, married: false, marriedYears: null, dependents: null, account: null, spouseAccount: null, soldBefore: false, homelessYears: null };

/** knownAge: 정책대출 탭에서 이미 넣은 만 나이 (청약 나이가 비어 있으면 채워 둔다) */
export function SubscriptionPanel({ knownAge }: { knownAge?: number | null } = {}) {
  const [v, setV] = useState<SubState>(SUB_EMPTY);
  useEffect(() => {
    let next = SUB_EMPTY;
    try {
      const raw = localStorage.getItem(SUB_KEY);
      if (raw) next = { ...SUB_EMPTY, ...(JSON.parse(raw) as Partial<SubState>) };
    } catch {
      /* 무시 */
    }
    if (next.age === null && knownAge) next = { ...next, age: knownAge };
    setV(next);
    // 처음 열 때 한 번만 채운다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const set = <K extends keyof SubState>(k: K, x: SubState[K]) => {
    const next = { ...v, [k]: x };
    setV(next);
    try {
      localStorage.setItem(SUB_KEY, JSON.stringify(next));
    } catch {
      /* 무시 */
    }
  };
  const { age, married, marriedYears, dependents, account, spouseAccount, soldBefore, homelessYears } = v;
  // 비어 있는 필수 칸 (이름)
  const missing = [
    // 청약은 만 19세부터라 그보다 어리면 계산하지 않고 채울 칸으로 본다
    (age === null || age < SUBSCRIPTION_SCORE.minAge) && `만 나이(${SUBSCRIPTION_SCORE.minAge}세 이상)`,
    married && marriedYears === null && '혼인 기간',
    soldBefore && homelessYears === null && '판 뒤 무주택 기간',
    dependents === null && '부양가족 수',
    account === null && '청약통장 가입 기간',
  ].filter((x): x is string => Boolean(x));
  const subInput = useMemo(
    () =>
      missing.length
        ? null
        : {
            age: age ?? SUBSCRIPTION_SCORE.minAge,
            married,
            marriedYears: marriedYears ?? 0,
            dependents: dependents ?? 0,
            accountYears: account ?? 0,
            spouseAccountYears: spouseAccount ?? 0,
            homelessYears: soldBefore ? (homelessYears ?? 0) : undefined,
          },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [missing.length, age, married, marriedYears, dependents, account, spouseAccount, soldBefore, homelessYears],
  );
  const s = useMemo(
    () =>
      missing.length
        ? null
        : subscriptionScore({
            age: age ?? SUBSCRIPTION_SCORE.minAge,
            married,
            marriedYears: marriedYears ?? 0,
            dependents: dependents ?? 0,
            accountYears: account ?? 0,
            spouseAccountYears: spouseAccount ?? 0,
            homelessYears: soldBefore ? (homelessYears ?? 0) : undefined,
          }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [missing.length, age, married, marriedYears, dependents, account, spouseAccount, soldBefore, homelessYears],
  );
  const parts: Array<[string, number, number, string]> = s
    ? [
        ['무주택 기간', s.homeless, 32, 'bg-brick'],
        ['부양가족', s.dependents, 35, 'bg-ink'],
        ['청약통장', s.account + s.spouseBonus, 17, 'bg-ink/45'],
      ]
    : [];
  const tips: string[] = [];
  if (s) {
    if (s.homeless < 32) tips.push(`무주택 기간 점수는 1년마다 2점씩 올라요 (지금 ${s.homelessYearsCounted.toFixed(0)}년 인정, ${soldBefore ? '집을 판 날부터' : '미혼이면 만 30세부터'} 세어요).`);
    if (s.account + s.spouseBonus < 17) tips.push('청약통장은 해지하지 말고 유지하세요. 1년마다 1점씩 올라요.');
    if (s.total < 40) tips.push('지금 점수로는 가점제 당첨이 어려워요. 추첨제 물량이나 생애최초·신혼부부 특별공급(소득·자산 기준과 추첨)을 함께 노려 보세요.');
    if (married && !spouseAccount) tips.push('배우자 청약통장 기간도 절반(최대 3점)까지 더해져요.');
  }
  const num = (k: 'age' | 'marriedYears' | 'dependents' | 'account' | 'spouseAccount' | 'homelessYears', round: boolean) => ({
    value: v[k],
    onChange: (x: number) => set(k, round ? Math.round(x) : x),
    onClear: () => set(k, null),
  });
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="grid content-start gap-3">
        <NumberInput id="sub-age" label="만 나이" unit="세" step={1} required {...num('age', true)} />
        {age !== null && age < SUBSCRIPTION_SCORE.minAge && (
          <p className="-mt-2 text-[13px] font-bold text-brick">청약통장으로 청약하려면 만 {SUBSCRIPTION_SCORE.minAge}세 이상이어야 해요.</p>
        )}
        <Check id="sub-married" label="기혼" checked={married} onChange={(x) => set('married', x)} />
        {married && <NumberInput id="sub-my" label="혼인 기간" unit="년" step={1} required {...num('marriedYears', true)} />}
        <Check id="sub-sold" label="예전에 집을 가졌다가 판 적이 있어요" checked={soldBefore} onChange={(x) => set('soldBefore', x)} />
        {soldBefore && (
          <NumberInput
            id="sub-hy"
            label="판 뒤 무주택으로 지낸 기간"
            unit="년"
            step={1}
            required
            {...num('homelessYears', false)}
            help={<Help term="판 뒤 무주택 기간">무주택 기간은 마지막 집을 판 날부터 다시 세요. 만 30세(또는 혼인) 전부터 센 기간은 인정되지 않아요.</Help>}
          />
        )}
        <NumberInput
          id="sub-dep"
          label="부양가족 수 (본인 제외)"
          unit="명"
          step={1}
          required
          placeholder="없으면 0"
          {...num('dependents', true)}
          help={<Help term="부양가족">배우자, 자녀, 3년 이상 같은 주민등록에 올라 있는 부모님 등이 해당해요.</Help>}
        />
        <NumberInput id="sub-acc" label="청약통장 가입 기간" unit="년" step={1} required placeholder="없으면 0" {...num('account', false)} />
        {married && <NumberInput id="sub-sacc" label="배우자 청약통장 기간 (선택)" unit="년" step={1} placeholder="없으면 비워 두세요" {...num('spouseAccount', false)} />}
      </div>
      <div>
        <p className="flex items-center gap-0.5 text-sm text-mute">민영주택 청약 가점<Help term="청약 가점 기준">무주택 기간은 만 30세(그 전에 혼인했으면 혼인신고일)부터 세며, 집을 판 적이 있으면 판 날부터 다시 세어요. 신혼부부·생애최초·신생아 특별공급은 가점이 아니라 소득·자산 기준과 추첨으로 뽑아요. 실제 점수는 청약홈에서 확인하세요.</Help></p>
        {!s ? (
          <p className="mt-2 rounded-lg bg-stone px-3 py-3 text-[15px]" role="status">
            * 표시한 칸을 채우면 가점을 계산해요. 남은 칸: <b>{missing.join(', ')}</b>
          </p>
        ) : (
          <>
            <p className="text-[clamp(36px,5vw,56px)] font-extrabold leading-none">
              <span className="num">{s.total}</span>
              <span className="ml-1 text-[0.4em] font-bold text-mute">/ 84점</span>
            </p>
            <div className="mt-4 grid gap-2.5">
              {parts.map(([k, x, max, c]) => (
                <div key={k} className="grid grid-cols-[6em_minmax(0,1fr)_4.5em] items-center gap-3 text-sm">
                  <span>{k}</span>
                  <div className="h-5 overflow-hidden rounded bg-line/60">
                    <div className={`h-full rounded ${c}`} style={{ width: `${(x / max) * 100}%` }} />
                  </div>
                  <span className="num text-right">
                    {x}/{max}
                  </span>
                </div>
              ))}
            </div>
            {subInput && s.total < 84 && (
              <p className="num mt-3 text-sm" aria-label="앞으로의 가점">
                <span className="text-mute">집을 사지 않고 지금 그대로면 </span>
                {[1, 3, 5].map((y, i) => (
                  <span key={y}>
                    {i > 0 && <span className="text-mute"> · </span>}
                    {y}년 뒤 <b>{subscriptionScoreIn(subInput, y).total}</b>점
                  </span>
                ))}
              </p>
            )}
            {tips.length > 0 && (
              <ul className="mt-4 grid gap-1.5 text-sm">
                {tips.map((t) => (
                  <li key={t} className="border-l-[3px] border-line px-3 py-1">
                    {t}
                  </li>
                ))}
              </ul>
            )}
            <RecentCutoffs score={s.total} later={subInput ? subscriptionScoreIn(subInput, 5).total : undefined} />
          </>
        )}
        {/* 지도는 마지막에 본 종류(homeready.map.type.v1)로 열리므로 분양으로 맞춰 둔다 */}
        <a
          href="/map"
          className="mt-4 inline-flex min-h-11 items-center text-sm font-bold underline underline-offset-4"
          onClick={() => {
            try {
              localStorage.setItem('homeready.map.type.v1', JSON.stringify('presale'));
            } catch {
              /* 저장이 안 되면 지도 기본(아파트)으로 */
            }
          }}
        >
          지금 접수 중인 분양 공고 지도에서 보기 →
        </a>
      </div>
    </div>
  );
}

/* ───────── 대출 갈아타기 ───────── */
export function RefinancePanel({ input, result }: { input: PurchaseInput; result: PurchaseResult }) {
  // 기본값: 3년 동안 갚은 뒤 (중도상환수수료가 없어지는 시점)
  const [balance, setBalance] = useState(() => Math.round(amortize(result.loan, input.ratePct, result.termYears, 'equalPayment').years[2]?.balance ?? 0));
  const [remaining, setRemaining] = useState(Math.max(1, result.termYears - 3));
  const [oldRate, setOldRate] = useState(input.ratePct);
  const [newRate, setNewRate] = useState(Math.max(0, Math.round((input.ratePct - 0.7) * 100) / 100));
  const [fee, setFee] = useState(0);
  const [costs, setCosts] = useState(30);
  const x = useMemo(
    () => refinance({ balance, remainingYears: remaining, oldRatePct: oldRate, newRatePct: newRate, prepayFeePct: fee, newCosts: costs }),
    [balance, remaining, oldRate, newRate, fee, costs],
  );
  const good = x.netSaving > 0;
  return (
    <div>
      <h3 className="flex items-center gap-0.5 text-base font-bold">갈아타면<Help term="대환대출">지금 대출을 남은 기간 그대로 더 낮은 금리 대출로 바꿀 때예요. 은행 앱의 대환대출 서비스로 비교할 수 있어요.</Help></h3>
      <p className="mt-1 text-[13px] text-mute">처음 값은 위에서 계산한 대출을 3년 갚은 뒤 금리가 0.7%p 내렸다고 본 예시예요. 실제 대출이 있으면 잔액과 금리를 바꿔 넣으세요.</p>
      <div className="mt-3 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div className="grid content-start gap-3">
          <MoneyInput id="rf-bal" label="남은 대출" value={balance} onChange={setBalance} steps={[1_000, 5_000]} help={<Help term="남은 대출">처음엔 지금 계산한 대출을 3년 갚았을 때 남는 돈으로 채워 두었어요. 이미 대출이 있으면 실제 잔액으로 바꾸세요.</Help>} />
          <NumberInput id="rf-rem" label="남은 기간" unit="년" value={remaining} step={1} onChange={(v) => setRemaining(Math.max(1, Math.round(v)))} />
          <div className="grid grid-cols-2 gap-3">
            <NumberInput id="rf-old" label="지금 금리" unit="%" value={oldRate} step={0.05} onChange={setOldRate} />
            <NumberInput id="rf-new" label="새 금리" unit="%" value={newRate} step={0.05} onChange={setNewRate} />
          </div>
          <NumberInput
            id="rf-fee"
            label="지금 대출 중도상환수수료"
            unit="%"
            value={fee}
            step={0.1}
            onChange={(v) => setFee(Math.max(0, v))}
            help={<Help term="수수료">대출 후 3년이 지났으면 보통 0이에요. 3년 안이면 약정 수수료율 × 남은 기간 비율을 넣으세요.</Help>}
          />
          <MoneyInput id="rf-cost" label="새 대출 부대비용" value={costs} onChange={setCosts} steps={[10, 50]} help={<Help term="부대비용">인지세(5천만 초과 시 절반 부담), 감정료, 설정 비용 등. 은행이 대신 내 주는 경우도 많아요.</Help>} />
        </div>
        <div>
          <p className="flex items-center gap-0.5 text-sm text-mute">남은 기간 동안<Help term="갈아타기 주의">갈아탈 때는 그 시점 규제로 DSR을 다시 심사해요. 소득이 줄었거나 규제가 강해졌으면 같은 금액이 안 나올 수 있어요.</Help></p>
          <p className="text-[clamp(26px,3.6vw,40px)] font-extrabold leading-tight">
            {good ? (
              <>
                <span className="num text-brick">{won(x.netSaving)}원</span> 아껴요
              </>
            ) : (
              <>갈아타도 이득이 없어요</>
            )}
          </p>
          <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(8.5em,1fr))] gap-3">
            <Stat k="월 상환액" v={`${won(x.oldMonthly)} → ${won(x.newMonthly)}`} />
            <Stat k="매달 줄어드는 돈" v={won(Math.max(0, x.monthlySaving))} tone={x.monthlySaving > 0 ? 'ok' : undefined} />
            <Stat k="드는 돈 (수수료+비용)" v={won(x.upfront)} />
            <Stat k="본전 찾는 시점" v={x.breakEvenMonths === null ? '없음' : `${x.breakEvenMonths}개월`} />
          </div>
        </div>
      </div>
    </div>
  );
}

/* ───────── 알아 두면 좋은 것 ───────── */
const GUIDE: Array<[string, string]> = [
  ['대출 한도는 셋 중 가장 낮은 값', 'LTV(집값 대비), 총액 한도(수도권·규제지역 시가 구간별), DSR(소득 대비 원리금) 세 가지를 각각 계산해 가장 낮은 금액이 한도예요. 무엇이 막는지에 따라 한도를 늘리는 방법이 달라요. LTV가 막으면 현금이, DSR이 막으면 소득이나 기존 대출 정리가 답이에요.'],
  ['스트레스 DSR은 한도 계산에만 쓰는 가상의 금리', '앞으로 금리가 오를 수 있다고 보고 심사할 때만 금리를 더해 계산해요. 실제로 내는 이자는 그대로예요. 고정금리 기간이 긴 상품(주기형·고정형)일수록 덜 더해서 한도가 커져요.'],
  ['취득세는 집값 구간마다 달라요', '1주택이 되는 경우 6억 이하 1%, 6억~9억은 1%에서 3%까지 금액에 비례해 오르고, 9억 초과는 3%예요. 여기에 지방교육세가 붙고, 전용 85㎡를 넘으면 농어촌특별세도 붙어요. 생애최초는 12억 이하에서 최대 200만 원(비규제 인구감소지역은 300만 원) 감면돼요.'],
  ['잔금일은 6월 1일 뒤로 잡기', '재산세·종부세는 6월 1일에 집을 가진 사람이 그해 몫을 다 내요. 사는 쪽이라면 잔금을 6월 2일 이후로 잡으면 그해 보유세를 매도인이 내요.'],
  ['계약서 특약에 "대출이 안 나오면 해제"', '계약 후 대출이 생각보다 적게 나오면 계약금을 잃을 수 있어요. 은행 사전 상담을 먼저 하고, 특약에 대출 불가 시 계약을 해제하고 계약금을 돌려받는다는 조항을 넣으세요.'],
  ['토지거래허가구역은 전세 끼고 못 사요', '허가구역 아파트는 계약 전에 구청 허가를 받아야 하고, 산 사람이 2년 동안 직접 살아야 해요. 세입자가 있는 집은 허가가 어려워요. 관심 지역이 해당되는지 먼저 확인하세요.'],
  ['1주택 양도세 비과세 요건', `${TAX_2026.capitalGains.minHoldYears}년 이상 보유하면 팔 때 ${won(TAX_2026.capitalGains.exemptPriceLimit)}까지 양도세가 없어요. 살 때 조정대상지역이었다면 ${TAX_2026.capitalGains.minResideYearsIfAdjusted}년 이상 거주도 해야 해요. ${won(TAX_2026.capitalGains.exemptPriceLimit)}을 넘는 부분만 비율대로 세금을 매기고, 오래 보유·거주할수록 장기보유특별공제로 최대 80%까지 줄어들어요.`],
  ['갈아타기는 기한이 생명', '기존 집을 팔기로 하고 대출을 받았다면 약정한 기한(보통 6개월) 안에 팔아야 하고, 규제지역이면 새 집에 6개월 안에 전입해야 해요. 시장이 얼어붙으면 급하게 싸게 팔아야 할 수 있으니, 기존 집을 먼저 내놓고 새 집을 보는 순서가 안전해요.'],
];

export function GuideSection() {
  return (
    <section aria-labelledby="guide-h" className="rounded-2xl border border-line bg-panel p-5 print:hidden">
      {/* 용어 사전처럼 접어 둔다 (도구 아래가 길어지지 않게) */}
      <details>
      <summary id="guide-h" className="flex min-h-11 cursor-pointer items-center text-lg font-bold">알아 두면 좋은 것 ({GUIDE.length}개)</summary>
      <div className="mt-2 grid gap-x-8 lg:grid-cols-2">
        {GUIDE.map(([q, a]) => (
          <details key={q} className="group border-b border-line">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-2 text-[15px] font-bold [&::-webkit-details-marker]:hidden">
              {q}
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden className="shrink-0 text-mute transition-transform group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3.5 6l4.5 4.5L12.5 6" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </summary>
            <p className="pb-3 text-[15px] leading-relaxed text-mute">{a}</p>
          </details>
        ))}
      </div>
      </details>
    </section>
  );
}

'use client';

import { isoDay } from '@/lib/dealDates';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useKept } from '@/lib/kept';
import {
  LEASE_RULES,
  DEAL_RULES,
  isVilla,
  checkPolicyLoans,
  POLICY_PRODUCTS,
  type TaxRules,
  POLICY_DTI_PCT,
  formatManwon as won,
  holdingTax,
  rentVsBuy,
  rentFromConversion,
  TAX_2026,
  TAX_2027_PROVISIONAL,
  TAX_2028_PROVISIONAL,
  TAX_2029_PROVISIONAL,
  assessedRatioOf,
  maxPolicyPrices,
  policyPlan,
  capitalGainsOnSale,
  holdingRulesOn,
  YEAR_END_RULES,
  type PolicyCheck,
  type PurchaseInput,
  type PurchaseResult,
  type RuleSet,
  type SaleInput,
  type SaleResult,
  saleGain,
} from '@terrahoming/engine';
import { Help, MoneyInput, NumberInput, Select, YEARLY_MAX } from './ui';
import { useDistrictMarket } from './marketData';
import { setDecideShared, useDecideShared } from '@/lib/decideShared';
import { yearEndProfile } from '@/lib/yearEndProfile';

/** 전세보증보험 기본 보증료율 (연 %, 보증금 기준) */
const DEPOSIT_INSURANCE_PCT = 0.12;

export const Check = ({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void }) => (
  <label htmlFor={id} className="flex min-h-11 min-w-0 items-center gap-2 text-[15px]">
    <input id={id} type="checkbox" className="h-5 w-5 shrink-0 accent-brick" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    <span className="min-w-0">{label}</span>
  </label>
);

const Stat = ({ k, v, strong }: { k: string; v: string; strong?: boolean }) => (
  <div className="rounded-xl bg-stone/70 px-2.5 py-2.5 sm:px-3">
    <b className={`num block whitespace-normal text-base leading-snug min-[360px]:text-lg sm:text-xl ${strong ? 'text-brick' : ''}`}>{v}</b>
    <span className="text-[13px] text-mute">{k}</span>
  </div>
);

/* ───────── 정책대출 ───────── */
/** 정책대출 가구 조건 (계산기 상태에 저장, 시세 지도 구 시세에서도 쓴다). netAssets가 null이면 보유 현금으로 본다 */
export interface Household {
  newlywed: boolean;
  newborn: boolean;
  /** 아직 태어나지 않았으면 출산 예정일 (YYYY-MM-DD) */
  dueDate?: string;
  dualIncome: boolean;
  netAssets: number | null;
  /** 미혼 단독세대주 */
  single?: boolean;
  /** 단독세대주일 때 만 나이 */
  age?: number;
  /** 맞벌이 둘 중 적은 쪽 연소득 */
  lowerIncome?: number;
  /** 미성년 자녀 수 (3은 셋 이상) */
  children?: number;
}
/** 신혼 합산 소득 상한: 이보다 많으면 한 사람 소득을 물어본다 */
const NEWLYWED_INCOME = Math.min(...POLICY_PRODUCTS.flatMap((p) => (p.income.oneSpouse && p.income.newlywed ? [p.income.newlywed] : [])));
/** 신생아 특례의 한 사람 소득 상한: 합산이 이보다 많으면 한 사람 소득을 물어본다 */
const EACH_SPOUSE = Math.min(...POLICY_PRODUCTS.flatMap((p) => p.income.eachSpouse ?? []));
/** 출산 예정일이 아직 오지 않았다 */
export const unborn = (h: Household) => h.newborn && h.dueDate !== undefined && h.dueDate > isoDay(new Date());

export const DEFAULT_HOUSEHOLD: Household = { newlywed: false, newborn: false, dualIncome: false, netAssets: null };
/** 정책대출 심사에 넘길 단독세대주 나이 (신혼이면 해당 없음) */
/** 나이를 아직 안 넣었으면 0으로 본다 (만 30세 조건에 걸려 '해당 안 됨'으로 나온다) */
export const singleAgeOf = (h: Household) => (h.single && !h.newlywed ? (h.age ?? 0) : undefined);

export function PolicyPanel({ input, rules, seoul, result, household, chosen, chosenRate, onChoose, onDrop, onHousehold }: {
  input: PurchaseInput;
  rules: RuleSet;
  /** 서울 집인지 (최우선변제금이 다르다) */
  seoul: boolean;
  result: PurchaseResult;
  household: Household;
  onHousehold: (h: Household) => void;
  /** 지금 계산에 쓰는 정책대출 */
  chosen?: string;
  /** 고른 대출에 직접 넣은 금리 */
  chosenRate?: number;
  /** 이 대출로 계산하기. price를 주면 그 집값으로 */
  onChoose: (c: PolicyCheck, price?: number) => void;
  onDrop: () => void;
}) {
  const { newlywed, newborn, dualIncome, lowerIncome, children } = household;
  const netAssets = household.netAssets ?? Math.max(0, input.cash);
  const set = (p: Partial<Household>) => onHousehold({ ...household, ...p });
  const singleAge = singleAgeOf(household);
  const { checks, priceOf } = useMemo(() => {
    const h = {
      owner: input.owner,
      region: input.region,
      householdIncome: input.annualIncome,
      newlywed,
      newborn,
      dualIncome,
      lowerIncome,
      children,
      seoul,
      presale: input.presale,
      apartment: !isVilla(input),
      netAssets,
      // '전용 85㎡ 초과'를 켰으면 85㎡ 넘는 집으로 본다
      areaM2: input.over85 ? 85.01 : undefined,
      singleAge,
    };
    const rates = chosen ? { [chosen]: chosenRate } : {};
    return { checks: checkPolicyLoans({ ...h, price: input.price }).map((c) => ({ ...c, ratePct: rates[c.product.id] ?? c.ratePct })), priceOf: new Map(maxPolicyPrices(input, h, rules, undefined, rates).map((p) => [p.check.product.id, p])) };
  }, [input, rules, newlywed, newborn, dualIncome, lowerIncome, children, seoul, netAssets, singleAge, chosen, chosenRate]);
  // 상품 한도는 되지만 소득으로 보면(DTI) 그만큼 안 나올 수 있다
  const planOf = (c: (typeof checks)[number]) => policyPlan(c, input, rules);
  const loanOf = (c: (typeof checks)[number]) => planOf(c).loan;
  const best = checks.filter((c) => c.eligible).sort((a, b) => loanOf(b) - loanOf(a) || b.amount - a.amount)[0];
  /** 월 상환 상한이 아니라 소득으로 본 금액 */
  /** 합산 소득이 상한을 넘어 한 사람 소득으로 따져야 한다 */
  const needLower = (newlywed && input.annualIncome > NEWLYWED_INCOME) || (newborn && input.annualIncome > EACH_SPOUSE);
  /** 집값을 낮추면 되는 상품이 있으면 가장 비싼 집까지 되는 것 */
  const topPrice = [...priceOf.values()].sort((a, b) => b.price - a.price).map((p) => ({ name: p.check.product.name, price: p.price }))[0];
  const incomeLoanOf = (c: (typeof checks)[number]) => planOf(c).loanWithoutBudget ?? loanOf(c);
  const byIncome = best ? incomeLoanOf(best) : 0;
  // 미혼 1인 가구인데 나이가 비어 있으면 나이 조건으로 '해당 안 됨'을 띄우지 않고 먼저 채우게 한다
  const ageMissing = !newlywed && Boolean(household.single) && household.age === undefined;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="grid content-start gap-1">
        <p className="flex items-center gap-0.5 mb-2 text-sm text-mute">가구 조건<Help term="정책대출 기준">정책대출은 DSR 대신 DTI({POLICY_DTI_PCT}%, 규제지역 보금자리론은 조건에 따라 50%)와 상품별 세부 요건(전용면적, 순자산, 대출 시점)을 봐요. 기준은 2025년 6·27 대책 이후 수치이며 공식 원문 대조 전이라 신청 전에 꼭 확인하세요.</Help></p>
        <Check id="nw" label="혼인 7년 이내 신혼부부" checked={newlywed} onChange={(v) => set({ newlywed: v })} />
        <Check id="nb" label="2년 안에 출산(입양)" checked={newborn} onChange={(v) => set({ newborn: v })} />
        {newborn && (
          <div className="mb-2 pl-8">
            <label htmlFor="due-date" className="mb-1 block text-sm text-mute">출산 예정일 (태어났으면 비워 두세요)</label>
            <input id="due-date" type="date" value={household.dueDate ?? ''} onChange={(e) => set({ dueDate: e.target.value || undefined })} className="min-h-11 w-full rounded-lg border border-line bg-stone px-3 text-[16px]" />
            {unborn(household) && <p className="mt-1 text-[13px] text-mute">아이가 태어난 뒤에 신청할 수 있어요. 잔금일을 출산 한 달쯤 뒤로 잡으세요.</p>}
          </div>
        )}
        <Check id="di" label="맞벌이" checked={dualIncome} onChange={(v) => set({ dualIncome: v })} />
        {dualIncome && (
          <div className="mb-1 pl-8">
            <MoneyInput id="lower-income" label="둘 중 적은 쪽 연소득" value={lowerIncome ?? null} onChange={(v) => set({ lowerIncome: v })} onClear={() => set({ lowerIncome: undefined })} required={needLower} showMissing={needLower} placeholder={needLower ? undefined : '비우면 반씩 번다고 봐요'} steps={[100, 1_000]} />
          </div>
        )}
        {!newlywed && <Check id="single" label="미혼 1인 가구 (단독세대주)" checked={Boolean(household.single)} onChange={(v) => set({ single: v })} />}
        {!newlywed && household.single && (
          <div className="mb-1 pl-8">
            <NumberInput id="single-age" label="만 나이" unit="세" value={household.age ?? null} step={1} required showMissing onChange={(v) => set({ age: Math.round(v) })} onClear={() => set({ age: undefined })} />
          </div>
        )}
        <div className="mt-2 grid gap-3">
          <Select id="children" label="미성년 자녀" value={String(children ?? 0) as '0' | '1' | '2' | '3'} options={[['0', '없음'], ['1', '1명'], ['2', '2명'], ['3', '3명 이상']] as const} onChange={(v) => set({ children: Number(v) || undefined })} />
          <MoneyInput
            id="netAssets"
            label="가구 순자산"
            value={netAssets}
            onChange={(v) => set({ netAssets: Math.max(0, v) })}
            help={<Help term="순자산">부부의 부동산·예금·전세 보증금·주식·자동차 등 자산에서 부채를 뺀 금액이에요. 디딤돌은 상한이 있어요.</Help>}
          />
        </div>
      </div>
      {ageMissing ? (
        <p className="self-start rounded-lg bg-stone px-4 py-6 text-[15px]" role="note">
          미혼 1인 가구는 나이에 따라 자격과 한도가 달라요. <b>만 나이</b>를 넣으면 정책대출 자격을 판단해요.
        </p>
      ) : (
      <div>
        <p className="mb-3 text-[15px]">
          {best ? (
            <>
              <b>{best.product.name}</b>{euroRo(best.product.name)} 최대 <b className="num text-brick">{won(best.amount)}</b>까지 빌릴 수 있어요.
              {best.amount > result.loan ? ` 일반 주담대 한도(${won(result.loan)})보다 ${won(best.amount - result.loan)} 많아요.` : ` 일반 주담대 한도는 ${won(result.loan)}이에요.`}
              {byIncome < best.amount && (
                <span className="mt-1 block font-bold text-brick">
                  {byIncome > 0 ? `다만 소득으로 보면(DTI ${best.dtiPct}%) 약 ${won(byIncome)}까지로 줄어들 수 있어요.` : `다만 갚을 소득이 있어야 해서(DTI ${best.dtiPct}%) 지금 소득으로는 받기 어려워요.`}
                </span>
              )}
            </>
          ) : (
            <>
              {topPrice ? `${won(input.price)} 집으로는 받을 수 있는 정책대출이 없어요. ${input.presale ? `${topPrice.name}은 ${won(topPrice.price)} 이하 분양이면 받을 수 있어요.` : `집값을 낮추면 ${topPrice.name}${euroRo(topPrice.name)} 최대 ${won(topPrice.price)} 집까지 살 수 있어요.`}` : '지금 조건으로는 받을 수 있는 정책대출이 없어요.'}
              {topPrice ? '' : household.single && !newlywed ? ' 아래에서 미혼 단독세대주 기준(나이·집값·면적)을 확인해 보세요.' : input.price > Math.max(...checks.map((c) => c.priceLimit)) ? ` 집값이 ${won(Math.max(...checks.map((c) => c.priceLimit)))}을 넘으면 나오는 상품이 없어요.` : !newlywed && !newborn && !dualIncome ? ' 신혼부부·출산·맞벌이 가구이거나 미성년 자녀가 있으면 가구 조건을 넣어 보세요. 기준이 넓어져요.' : ' 아래에서 이유를 확인해 보세요. 정책대출 대신 위 일반 주담대 결과를 기준으로 보세요.'}
            </>
          )}
        </p>
        <ul className="grid gap-3">
          {checks.map((c) => (
            <li key={c.product.id} className={`rounded-xl border p-3 ${c.eligible ? 'border-ok' : 'border-line'}`}>
              {/* 상품 이름이 길어도 배지는 늘 오른쪽 위에 둔다 */}
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                <div>
                  <b>{c.product.name}</b>{' '}
                  {/* ⓘ가 기관 이름에서 떨어져 혼자 줄바꿈되지 않게 */}
                  <span className="whitespace-nowrap">
                    <span className="text-sm text-mute">{c.product.provider}</span>
                    <Help term={c.product.name}>{c.product.notes.join(' · ')} · 신청: {c.product.officialSite}</Help>
                  </span>
                </div>
                <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-sm font-bold ${c.eligible ? 'bg-ok/15 text-ok' : 'bg-line/60 text-mute'}`}>
                  {c.eligible ? `최대 ${won(c.amount)}` : '해당 안 됨'}
                </span>
              </div>
              <p className="mt-1 text-[13px] text-mute">
                소득 {won(c.incomeLimit)} 이하 · 집값 {won(c.priceLimit)} 이하{c.maxAreaM2 !== undefined && ` · 전용 ${c.maxAreaM2}㎡ 이하`} · LTV {c.ltvPct}% · {c.product.rateNote}
              </p>
              {c.reasons.length > 0 && (
                <ul className="mt-1.5 list-disc pl-5 text-sm">
                  {c.reasons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              )}
              {c.applicantIncome !== undefined && (
                <p className="mt-1.5 text-sm">
                  합산 소득은 넘지만 연소득 <b className="num">{won(c.applicantIncome)}</b>인 사람이 혼자 빌리면 돼요. 한도도 그 소득으로만 봐요.{c.ratePct > c.product.typicalRatePct && ` 금리는 연 ${c.ratePct}%쯤으로 높아져요.`}
                </p>
              )}
              {c.roomDeduction !== undefined && <p className="mt-1.5 text-sm">수도권 아파트는 최우선변제금 {won(c.roomDeduction)}을 빼요. 빌라·단독이면 최대 {won(c.amountNotApartment ?? c.amount)}이에요.</p>}
              {c.eligible && c.amount > 0 && incomeLoanOf(c) <= 0 && c !== best && <p className="mt-1.5 text-sm font-bold text-brick">지금 소득으로는(DTI {c.dtiPct}%) 받기 어려워요.</p>}
              {c.eligible && loanOf(c) > 0 && (() => {
                const { loan, monthly, years, loanWithoutBudget, cashNeeded: cash } = planOf(c);
                // 화면에 보이는 반올림 값끼리 뺀다 (53만 → 48만이 −4만으로 보이지 않게)
                const dCash = Math.round(cash) - Math.round(result.cashNeeded);
                const dMonthly = Math.round(monthly) - Math.round(result.monthlyPayment);
                return (
                  <p className="mt-2 rounded-lg bg-stone px-3 py-2 text-sm tabular-nums">
                    {loanWithoutBudget !== undefined ? <b className="block text-brick">직접 정한 월 상환 상한이면 약 {won(loan)}까지라 그만큼 빌린다고 봤어요.</b> : loan < c.amount && <b className="block text-brick">소득으로 보면(DTI {c.dtiPct}%) 약 {won(loan)}까지라 그만큼 빌린다고 봤어요.</b>}
                    이 대출로 사면 필요한 현금 <b>{won(cash)}</b>
                    {Math.abs(dCash) >= 1 && <span className={dCash > 0 ? 'text-brick' : 'text-ok'}> ({dCash > 0 ? '+' : '−'}{won(Math.abs(dCash))})</span>}
                    , 월 상환 <b>{won(monthly)}</b>
                    {Math.abs(dMonthly) >= 1 && <span className={dMonthly > 0 ? 'text-brick' : 'text-ok'}> ({dMonthly > 0 ? '+' : '−'}{won(Math.abs(dMonthly))})</span>}
                    {input.annualIncome > 0 && (() => {
                      const share = Math.round((monthly / (input.annualIncome / 12)) * 100);
                      return (
                        <span className={`block ${share >= 40 ? 'font-bold text-brick' : ''}`}>
                          월 상환이 세전 월소득의 {share}%{share >= 40 ? '예요. 한도는 늘어도 매달 갚기 빠듯할 수 있어요.' : '예요.'}
                        </span>
                      );
                    })()}
                    <span className="block text-[13px] text-mute">괄호는 지금 계산(일반 주담대)과의 차이 · 연 {c.ratePct}% {years}년 원리금균등 가정</span>
                  </p>
                );
              })()}
              {(c.eligible || priceOf.has(c.product.id)) && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {chosen === c.product.id ? (
                    <>
                      <b className="text-sm text-ok">이 대출로 계산 중</b>
                      <button type="button" onClick={onDrop} className="min-h-11 px-1 text-sm font-bold underline underline-offset-4">은행 주담대로</button>
                    </>
                  ) : loanOf(c) > 0 && (
                    <button type="button" onClick={() => onChoose(c)} className="min-h-11 rounded-lg bg-ink px-3 text-sm font-bold text-stone">이 대출로 계산</button>
                  )}
                  {priceOf.has(c.product.id) && priceOf.get(c.product.id)!.price !== input.price && (
                    <button type="button" onClick={() => onChoose(priceOf.get(c.product.id)!.check, priceOf.get(c.product.id)!.price)} className="min-h-11 rounded-lg border border-ink px-3 text-sm font-bold hover:bg-ink hover:text-stone">
                      최대 {won(priceOf.get(c.product.id)!.price)} 집까지 · 이 값으로 계산
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
      )}
    </div>
  );
}

/** 받침이 없거나 ㄹ이면 '로', 아니면 '으로' */
export const euroRo = (w: string) => {
  const c = w.charCodeAt(w.length - 1) - 0xac00;
  const jong = c >= 0 && c < 11172 ? c % 28 : 0;
  return jong === 0 || jong === 8 ? '로' : '으로';
};

/** 받침이 없으면 '를', 있으면 '을' */
export const eulReul = (w: string) => {
  // 끝의 괄호·공백은 빼고 본다. 숫자는 읽는 소리로 (2 → 이 → 를)
  const t = w.replace(/[)\s]+$/, '');
  const last = t.at(-1) ?? '';
  if (/\d/.test(last)) return '2459'.includes(last) ? '를' : '을';
  // 한글이 아니면(%, ㎡, 영문) 읽는 소리를 알 수 없어 둘 다 적는다
  if (!/[가-힣]/.test(last)) return '을(를)';
  return (last.charCodeAt(0) - 0xac00) % 28 === 0 ? '를' : '을';
};

/* ───────── 갈아타기 (기존 집 매도) ───────── */
export type SaleField = 'acquisitionCost' | 'holdYears' | 'resideYears';
export interface SaleState extends SaleInput {
  /** 매도 순자금을 보유 현금에 더할지 */
  include: boolean;
  /** 아직 넣지 않은 칸 (빠른 시작에서 묻지 않은 값). 넣기 전에는 양도세가 없다고 가정해 계산한다 */
  missing?: SaleField[];
}
const SALE_FIELD_NAME: Record<SaleField, string> = { acquisitionCost: '취득가', holdYears: '보유 기간', resideYears: '거주 기간' };
/** 넣지 않은 매도 칸 이름 (없으면 빈 배열) */
export const saleMissingNames = (s: SaleState) => (s.missing ?? []).map((k) => SALE_FIELD_NAME[k]);

/** 갈아타기를 처음 고르면 아무 값도 넣지 않은 상태 (넣지 않은 기본값이 결과를 바꾸지 않게) */
export const DEFAULT_SALE: SaleState = {
  salePrice: 0,
  acquisitionCost: 0,
  holdYears: 0,
  resideYears: 0,
  adjustedAtPurchase: false,
  loanBalance: 0,
  include: true,
  missing: ['acquisitionCost', 'holdYears', 'resideYears'],
};

export function SalePanel({ sale, result, rules: now, onChange }: { sale: SaleState; result: SaleResult; /** 파는 날의 세금 규칙 */ rules: TaxRules; onChange: (s: SaleState) => void }) {
  // 값을 넣으면 그 칸은 '넣지 않음'에서 뺀다
  const set = <K extends keyof SaleState>(k: K, v: SaleState[K]) => onChange({ ...sale, [k]: v, missing: sale.missing?.filter((m) => m !== k) });
  const missing = sale.missing ?? [];
  const isMissing = (k: SaleField) => missing.includes(k);
  const clear = (k: SaleField) => () => onChange({ ...sale, missing: [...missing.filter((m) => m !== k), k] });
  const cg = now.capitalGains;
  // 장기보유특별공제가 2028·2029년에 거주 중심으로 바뀐다: 그때 팔면 달라지는 세금 (보유·거주 기간과 값은 그대로 두고 비교)
  const later = missing.length > 0 || result.totalTax === 0 ? [] : ([['2028년에', TAX_2028_PROVISIONAL], ['2029년부터', TAX_2029_PROVISIONAL]] as const)
    .filter(([, r]) => r !== now && now !== TAX_2029_PROVISIONAL)
    .map(([when, r]) => [when, capitalGainsOnSale(sale, r)] as const);
  const laterMatters = later.some(([, r]) => r.totalTax - result.totalTax >= 1);
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="grid content-start gap-3">
        <MoneyInput id="salePrice" label="기존 집 예상 매도가" value={sale.salePrice} onChange={(v) => set('salePrice', v)} />
        <MoneyInput
          id="acq"
          label="취득가 + 필요경비"
          value={isMissing('acquisitionCost') ? null : sale.acquisitionCost}
          onChange={(v) => set('acquisitionCost', v)}
          onClear={clear('acquisitionCost')}
          required
          showMissing={missing.length > 0}
          help={<Help term="필요경비">살 때 낸 취득세, 중개보수, 법무비와 새시·확장 같은 공사비예요. 도배·장판 같은 수리비는 빠져요.</Help>}
        />
        <MoneyInput id="loanBal" label="기존 집 대출 잔액" value={sale.loanBalance} onChange={(v) => set('loanBalance', v)} />
        {/* 거주 기간은 보유 기간을 넘을 수 없다. 치는 중간 값('12'의 '1')에 맞춰 줄이면 되돌아오지 않으므로 칸을 나갈 때 맞춘다 (계산은 엔진이 늘 맞춰 한다) */}
        <div className="grid grid-cols-2 gap-3" onBlur={() => !isMissing('holdYears') && !isMissing('resideYears') && sale.resideYears > sale.holdYears && set('resideYears', sale.holdYears)}>
          <NumberInput id="hold" label="보유 기간" unit="년" value={isMissing('holdYears') ? null : sale.holdYears} step={0.5} onChange={(v) => set('holdYears', v)} onClear={clear('holdYears')} required showMissing={missing.length > 0} />
          <NumberInput id="reside" label="거주 기간" unit="년" value={isMissing('resideYears') ? null : sale.resideYears} step={0.5} onChange={(v) => set('resideYears', v)} onClear={clear('resideYears')} required showMissing={missing.length > 0} />
        </div>
        <Check id="adj" label="살 때 조정대상지역이었음" checked={sale.adjustedAtPurchase} onChange={(v) => set('adjustedAtPurchase', v)} />
      </div>
      <div>
        <p className="flex items-center gap-0.5 text-sm text-mute">팔고 손에 쥐는 돈<Help term="매도 계산 기준">처분조건부 대출은 새 집 잔금 후 정해진 기한(보통 6개월) 안에 기존 집을 팔아야 해요. 기존 집 잔금이 새 집 잔금보다 늦으면 그 사이 돈이 비니 일정을 맞추세요.
          세금은 {now.label.slice(0, 5)} 파는 기준 추정이에요. 장기보유특별공제는 2028년부터 거주 기간 중심으로 바뀌어요(2026년 12월 국회 통과).</Help></p>
        <p className="num text-[clamp(30px,4vw,44px)] font-extrabold leading-tight">{won(result.netProceeds)}원</p>
        {missing.length > 0 ? (
        <p className="mt-2 border-l-[3px] border-brick bg-brick-soft px-3 py-1.5 text-sm" role="note">
          <b>{saleMissingNames(sale).join(', ')}</b>{eulReul(SALE_FIELD_NAME[missing.at(-1)!])} 넣으면 양도세를 계산해요. 지금은 양도세가 없다고 보고 계산한 금액이에요.
        </p>
        ) : (
        <p className={`mt-2 border-l-[3px] px-3 py-1.5 text-sm ${result.totalTax === 0 ? 'border-ok bg-ok/10' : 'border-brick bg-brick-soft'}`}>
          {result.gain <= 0
            ? '양도차익이 없어 양도세가 없어요.'
            : result.exempt
            ? `1세대 1주택 비과세예요. 양도가액 ${won(cg.exemptPriceLimit)} 이하라 양도세가 없어요. 새 집을 먼저 사면 일시적 2주택 기한(두 집 모두 규제지역이면 ${DEAL_RULES.tempTwoHomes.bothAdjustedYears}년, 아니면 ${DEAL_RULES.tempTwoHomes.years}년) 안에 팔아야 해요.`
            : result.exemptFailReason
              ? `${result.exemptFailReason}. 양도세 ${won(result.totalTax)}을 내요.`
              : result.totalTax > 0
                ? `${won(cg.exemptPriceLimit)}을 넘는 부분만 과세돼요. 장기보유특별공제 ${result.ltdPct}%를 반영해 양도세 ${won(result.totalTax)}이에요.`
                : result.taxableGain > 0
                  ? '장기보유특별공제와 기본공제를 빼면 남는 차익이 없어 양도세가 없어요.'
                  : '양도차익이 없어 양도세가 없어요.'}
        </p>
        )}
        {sale.salePrice > 0 && result.netProceeds <= -1 && (
          <p className="mt-2 border-l-[3px] border-brick bg-brick-soft px-3 py-1.5 text-sm" role="note">
            팔아도 대출과 비용을 다 갚으려면 {won(-result.netProceeds)}이 더 필요해요.{sale.include && ' 그만큼 보유 현금에서 빼고 계산해요.'}
          </p>
        )}
        {laterMatters && (
          <p className="mt-2 border-l-[3px] border-warn bg-warn/10 px-3 py-1.5 text-sm" role="note">
            늦게 팔면 양도세가 늘어요. 보유·거주 기간이 같다고 보면 {later.map(([when, r]) => `${when} 팔면 ${won(r.totalTax)}(공제 ${r.ltdPct}%)`).join(', ')}이에요.
          </p>
        )}
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fit,minmax(8.5em,1fr))] sm:gap-3">
          {/* 취득가가 없으면 차익을, 하나라도 비었으면 세금을 모른다: 0만 대신 '계산 전' */}
          <Stat k="양도차익" v={isMissing('acquisitionCost') ? '계산 전' : won(saleGain(sale))} />
          <Stat k="양도세 (지방세 포함)" v={missing.length > 0 ? '계산 전' : won(result.totalTax)} strong={missing.length === 0 && result.totalTax > 0} />
          <Stat k="매도 중개보수" v={won(result.sellBrokerage)} />
          <Stat k="대출 상환" v={won(sale.loanBalance)} />
        </div>
        <label className="mt-4 flex min-h-11 items-center gap-2 rounded-lg border border-line px-3 text-[15px]">
          <input type="checkbox" className="h-5 w-5 shrink-0 accent-brick" checked={sale.include} onChange={(e) => set('include', e.target.checked)} />
          팔고 남는 돈을 보유 현금에 더해서 계산하기
        </label>
      </div>
    </div>
  );
}

/* ───────── 보유 비용 ───────── */
export const HOLDING_KEY = 'homeready.holding.v1';
/**
 * 공시가격 ÷ 시세 (%): 보유 비용·한 달 살림·살까 말까가 같은 값을 쓴다. 직접 넣지 않았으면 시세 구간별 평균.
 * 셋째 값은 직접 넣은 비율(없으면 undefined): 여러 해를 볼 때는 이걸 넘겨 집값이 올라 구간이 바뀌는 것도 따라가게 한다
 */
export function useAssessedRatio(price: number): [number, (v: number) => void, number | undefined] {
  const [kept, set] = useKept<number>('holding.ratio', -1);
  const own = kept >= 0 ? kept : undefined;
  return [own ?? assessedRatioOf(price), set, own];
}
/** 저장해 둔 나이. 넣은 적이 없으면 청약 가점에 넣은 나이, 일부러 비웠으면 null (보유 비용·한 달 살림이 같이 쓴다) */
export function savedHoldingAge(): number | null {
  try {
    const saved = JSON.parse(localStorage.getItem(HOLDING_KEY) ?? 'null') as { age?: unknown } | null;
    const sub = JSON.parse(localStorage.getItem('homeready.subscription.v1') ?? 'null') as { age?: unknown } | null;
    const a = saved && 'age' in saved ? saved.age : sub?.age;
    return typeof a === 'number' ? a : null;
  } catch {
    return null;
  }
}
export function HoldingPanel({ input, result }: { input: PurchaseInput; result: PurchaseResult }) {
  const [ratio, setRatio] = useAssessedRatio(result.price);
  const [mgmt, setMgmtRaw] = useState(25);
  // 나이는 예시로 채우지 않는다 (만 60세 이상 고령자 공제에만 쓰여, 비어 있으면 공제 없이 계산한다)
  const [age, setAgeRaw] = useState<number | null>(null);
  const [hold, setHoldRaw] = useState(0);
  // 나이·보유 기간은 기기에 저장하고, 없으면 청약 가점에 넣은 나이를 쓴다
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(HOLDING_KEY) ?? 'null') as { age?: number; hold?: number; mgmt?: number } | null;
      setAgeRaw(savedHoldingAge());
      if (typeof saved?.hold === 'number') setHoldRaw(saved.hold);
      // 관리비는 '한 달 살림'과 같이 쓴다
      if (typeof saved?.mgmt === 'number' && saved.mgmt >= 0) setMgmtRaw(saved.mgmt);
    } catch {
      /* 무시 */
    }
  }, []);
  const save = (patch: { age?: number | null; hold?: number; mgmt?: number }) => {
    try {
      const prev = JSON.parse(localStorage.getItem(HOLDING_KEY) ?? '{}') as object;
      localStorage.setItem(HOLDING_KEY, JSON.stringify({ ...prev, ...patch }));
    } catch {
      /* 무시 */
    }
  };
  const setAge = (v: number | null) => { setAgeRaw(v); save({ age: v }); };
  const setHold = (v: number) => { setHoldRaw(v); save({ hold: v }); };
  const setMgmt = (v: number) => { setMgmtRaw(v); save({ mgmt: v }); };
  // 2027년이 되면 2027년 기준을 기본으로 (보유세는 6월 1일 소유자에게 매기므로 지금 사면 첫 보유세는 2027년분)
  // 고른 것은 그해에만 기억한다: 2026년에 끈 체크가 2027년까지 남으면 지난 기준으로 보이게 된다
  const [y2027, setY2027] = useKept(`holding.tax2027.${new Date().getFullYear()}`, holdingRulesOn() !== TAX_2026);
  const [resident, setResident] = useKept('holding.resident', true);
  // 2028년이 되면 '바뀌는 종부세'도 그해 기준으로
  const newRules = holdingRulesOn() === TAX_2026 ? TAX_2027_PROVISIONAL : holdingRulesOn();
  const newYear = newRules.label.slice(0, 5);
  // 견줄 기준은 바뀌기 바로 전 해 (2027년 7월부터는 2026년이 아니라 2027년)
  const oldRules = newRules === TAX_2027_PROVISIONAL ? TAX_2026 : holdingRulesOn(new Date(), -1);
  const oldYear = oldRules.label.slice(0, 5);
  const taxRules = y2027 ? newRules : oldRules;
  const t = useMemo(() => holdingTax(result.price, ratio, taxRules, { age: age ?? 0, holdYears: hold, resident }), [result.price, ratio, taxRules, age, hold, resident]);
  const other = useMemo(() => holdingTax(result.price, ratio, y2027 ? oldRules : newRules, { age: age ?? 0, holdYears: hold, resident: true }), [result.price, ratio, y2027, oldRules, newRules, age, hold]);
  const monthlyTax = t.total / 12;
  const monthlyTotal = result.monthlyPayment + monthlyTax + mgmt;
  const monthlyIncome = input.annualIncome / 12;
  const rows: Array<[string, number]> = [
    ['재산세', t.property.tax],
    ['재산세 도시지역분', t.property.city],
    ['지방교육세', t.property.edu],
    ['종합부동산세', t.comprehensive.tax],
    ['농어촌특별세', t.comprehensive.rural],
  ];
  const parts: Array<[string, number, string]> = [
    ['대출 원리금', result.monthlyPayment, 'bg-brick'],
    ['보유세', monthlyTax, 'bg-ink'],
    ['관리비', mgmt, 'bg-ink/35'],
  ];
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="grid content-start gap-3">
        <NumberInput
          id="ratio"
          label="공시가격 ÷ 시세"
          unit="%"
          value={ratio}
          step={1}
          onChange={(v) => setRatio(Math.min(100, v))}
          help={<Help term="공시가격">보유세는 시세가 아니라 정부가 정한 공시가격으로 매겨요. {`아파트는 ${TAX_2026.assessedRatio.map(([lim, pct], i, a) => `${lim === null ? `${won(a[i - 1]![0]!)} 이상` : `${won(lim)} 미만`} ${pct}%`).join(', ')}쯤이에요.`} 실제 공시가격을 알면 비율을 맞춰 주세요.</Help>}
        />
        <MoneyInput id="mgmt" label="월 관리비" value={mgmt} onChange={setMgmt} steps={[5, 10]} />
        {t.comprehensive.gross > 0 && (
          <div className="grid grid-cols-2 gap-3">
            <NumberInput id="h-age" label="만 나이 (선택)" unit="세" value={age} step={1} placeholder="60세 이상이면 넣기" onChange={(v) => setAge(Math.round(v))} onClear={() => setAge(null)} />
            <NumberInput
              id="h-hold"
              label="이 집 보유 기간 (산 뒤)"
              unit="년"
              value={hold}
              step={1}
              onChange={(v) => setHold(Math.max(0, Math.round(v)))}
              help={<Help term="종부세 세액공제">1세대 1주택자는 만 60세 이상이면 20~40%, 5년 이상 보유하면 20~50%를 종부세에서 빼 줘요. 둘을 합쳐 최대 80%예요. 2027년부터는 보유 기간 대신 거주 기간으로 보고(2027년만 보유 공제 절반과 비교해 큰 쪽), 1년에 800만 원(2028년부터 600만 원)까지만 빼 줘요.</Help>}
            />
          </div>
        )}
        <Check id="h-2027" label={`${newYear} 바뀌는 종부세로 보기 (세부 기준 확정 전 추정)`} checked={y2027} onChange={setY2027} />
        {taxRules !== TAX_2026 && <Check id="h-res" label="실거주 (종부세 공제 14억)" checked={resident} onChange={setResident} />}
        {taxRules !== TAX_2026 && t.comprehensive.base === 0 && t.assessed > (taxRules.comprehensive.deduction) && (
          // 비거주도 공시 14억 이하는 비과세라, 공제(12억)를 넘어도 종부세가 0인 이유를 알린다
          <p className="text-[13px] text-ok">공시가격 {won(taxRules.comprehensive.taxThreshold ?? 0)} 이하 1주택이라 거주 여부와 관계없이 종부세가 없어요.</p>
        )}
        {Math.abs(Math.round(other.total) - Math.round(t.total)) >= 1 && (
          // 화면에 보이는 반올림 값끼리 뺀다 (441만 − 455만이 −15만으로 보이지 않게)
          <p className="text-[13px] text-mute">
            {y2027 ? `${oldYear} 기준${oldRules === TAX_2026 ? '' : '(실거주)'}` : `${newYear} 기준(실거주)`}이면 1년 {won(other.total)} ({other.total > t.total ? '+' : '−'}
            {won(Math.abs(Math.round(other.total) - Math.round(t.total)))}){!y2027 && oldRules === TAX_2026 && ' · 2027년부터 실거주 공제 14억, 과표 6억 초과 세율 인상'}
          </p>
        )}
        {y2027 && Math.abs(Math.round(other.total) - Math.round(t.total)) < 1 && (
          // 켜도 숫자가 그대로면 눌린 게 맞는지 헷갈리니 같다고 알린다
          <p className="text-[13px] text-mute">{newYear} 기준으로 봐도 1년 보유세가 {oldYear}과 같아요{t.comprehensive.tax === 0 ? ' (종부세 없음)' : ''}.</p>
        )}
        {t.comprehensive.creditPct > 0 && <p className="text-[13px] text-ok">종부세 세액공제 {t.comprehensive.creditPct}% 적용 (−{won(t.comprehensive.gross - t.comprehensive.tax)}{t.comprehensive.creditCapped && ', 1년 한도'})</p>}
        {t.comprehensive.propertyCredit > 0 && <p className="text-[13px] text-mute">종부세에서 재산세 겹치는 몫 −{won(t.comprehensive.propertyCredit)}</p>}
        <p className="text-[13px] text-mute">추정 공시가격 {won(t.assessed)}</p>
      </div>
      <div>
        <p className="flex items-center gap-0.5 text-sm text-mute">집을 갖고 사는 데 매달 드는 돈<Help term="보유세 계산 기준">1세대 1주택 기준({t.property.special ? '재산세 특례세율 적용' : '공시가격 9억 초과라 특례세율 없음'}, 종부세 공제 {won(t.comprehensive.deduction)}, {taxRules.label}). 종부세에서 재산세와 겹치는 몫은 빼고 계산했어요. 세부담 상한은 반영하지 않아 공시가격이 크게 오른 해에는 실제보다 높게 나올 수 있어요.
          2027년부터 1주택은 공시가격 14억 이하면 거주 여부와 관계없이 종부세가 없고, 넘으면 실거주 14억·비거주 12억을 빼고 매겨요. 공정시장가액비율 하한이 70%로, 과표 6억 초과 구간 세율도 올라요(2026년 12월 국회 통과).</Help></p>
        <p className="flex flex-wrap items-baseline gap-x-2 text-[clamp(30px,4vw,44px)] font-extrabold leading-tight">
          <span className="num">{won(monthlyTotal)}원</span> {monthlyIncome > 0 && <span className="num text-[0.5em] font-bold text-mute">월소득의 {((monthlyTotal / monthlyIncome) * 100).toFixed(0)}%</span>}
        </p>
        <div className="my-3 flex h-6 overflow-hidden rounded-md" aria-hidden>
          {parts.map(([k, v, c]) => (
            <div key={k} className={c} style={{ flexGrow: v }} />
          ))}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-mute">
          {parts.map(([k, v, c]) => (
            <span key={k}>
              <i className={`mr-1.5 inline-block h-2.5 w-2.5 rounded-sm ${c}`} />
              {k} {won(v)}
            </span>
          ))}
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b-2 border-ink text-left text-[13px] text-mute">
                <th className="py-1.5">보유세 (1년)</th>
                <th className="py-1.5 text-right">금액</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([k, v]) => (
                <tr key={k} className="border-b border-line">
                  <td className="py-1.5">{k}</td>
                  <td className="num py-1.5 text-right">{won(v)}</td>
                </tr>
              ))}
              <tr className="font-bold">
                <td className="py-1.5">합계</td>
                <td className="num py-1.5 text-right">{won(t.total)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function RentVsBuyPanel({ input, result, district, prefill, dualIncome = false, lowerIncome, leaseDeposit = 0 }: {
  /** 지금 사는 집에서 돌려받을 보증금 (전세대출을 갚고 남는 내 몫) */
  leaseDeposit?: number;
  input: PurchaseInput;
  result: PurchaseResult;
  /** 맞벌이 (연말정산은 적은 쪽 소득을 모르면 반씩 번다고 본다) */
  dualIncome?: boolean;
  lowerIncome?: number;
  district?: string;
  /** 시세 지도 구 시세에서 고른 전월세 거래 (바뀌면 key로 다시 그린다) */
  prefill?: { deposit: number; monthlyRent: number; label: string; type?: 'apt' | 'villa' };
}) {
  // 빌라 전월세에서 왔으면 빌라 전세가율·전환율로 채운다
  const market = useDistrictMarket(district ?? '', prefill?.type);
  const where = `${district ?? ''}${prefill?.type === 'villa' ? ' 빌라' : ''}`;
  const jeonseRatio = market?.jeonse && market.jeonse.pairs >= 5 ? market.jeonse.ratio : 0;
  const conversionPct = market?.jeonse && (market.jeonse.conversionPairs ?? 0) >= 5 ? (market.jeonse.conversionPct ?? 0) : 0;
  // 보증금·월세·전세대출 금리·집값 상승률은 아래 '매수 vs 주식'과 같이 쓴다 (기기에 기억)
  const shared = useDecideShared();
  // 지도에서 고른 전월세는 받을 때 한 번만 넣는다 (여기서 넣으면 다시 그릴 때마다 고친 값을 덮는다)
  const [stayOn, setStay] = useKept('rent.stay', false);
  /** 같은 집 전세가 아니라 지금 사는 집에 계속 사는 것과 비교한다 */
  const stay = stayOn && leaseDeposit > 0;
  /** 지금 집 보증금 중 전세대출 (아직 안 넣었으면 -1) */
  const [stayLoan, setStayLoan] = useKept('rent.stayLoan', -1);
  const [stayRent, setStayRent] = useKept('rent.stayRent', -1);
  const monthlyRent = stay ? Math.max(0, stayRent) : shared.monthlyRent;
  const setMonthlyRent = (n: number) => (stay ? setStayRent(Math.max(0, n)) : setDecideShared({ monthlyRent: Math.max(0, n) }));
  const wolse = monthlyRent > 0;
  const [years, setYears] = useKept('rent.years', 5);
  const growth = shared.growth;
  const setGrowth = (n: number) => setDecideShared({ growth: n });
  const [opp, setOpp] = useKept('rent.opportunity', 3);
  const autoDeposit = Math.round((result.price * 0.55) / 1000) * 1000;
  const deposit = stay ? leaseDeposit + Math.max(0, stayLoan) : (shared.deposit ?? autoDeposit);
  const setDeposit = (n: number) => setDecideShared({ deposit: n });
  const jeonseRate = shared.jeonseRate;
  const setJeonseRate = (n: number) => setDecideShared({ jeonseRate: n });
  const [ratio, , ownRatio] = useAssessedRatio(result.price);
  // 전세보증보험 (HUG 연 0.097~0.211%, 2025.3.31부터. 기본으로 가입한다고 본다)
  const [insured, setInsured] = useKept('rent.insured', true);
  // 해마다 그해 규칙과 집값으로, 오래 살수록 커지는 공제까지 ('매수 vs 주식'과 같게)
  const tax = useCallback((k: number, price: number) => holdingTax(price, ownRatio, holdingRulesOn(undefined, k), { resident: true, holdYears: k }).total, [ownRatio]);
  const x = useMemo(
    () =>
      rentVsBuy(result, {
        years, priceGrowthPct: growth, opportunityPct: opp, deposit, jeonseLoanRatePct: jeonseRate,
        cash: input.cash, stayingWith: stay ? leaseDeposit : undefined, annualHoldingTax: tax, extraMonthlyCost: 0, ratePct: input.ratePct, monthlyRent,
        depositInsurancePct: insured ? DEPOSIT_INSURANCE_PCT : 0,
        yearEnd: shared.yearEnd ? yearEndProfile(input, result, ratio, { dualIncome, lowerIncome }) : undefined,
      }),
    [result, years, growth, opp, deposit, jeonseRate, input, ratio, dualIncome, lowerIncome, shared.yearEnd, tax, monthlyRent, insured, stay, leaseDeposit],
  );
  const buyWins = x.buyAdvantage >= 0;
  const buyRows: Array<[string, number]> = [
    ['대출 이자', x.buy.interest],
    ['보유세', x.buy.holdingTax],
    [result.middleInterest > 0 ? '취득세·중도금 이자 등' : '취득세·중개보수 등', x.buy.oneTime],
    ['내 돈 기회비용', x.buy.opportunity],
    ...(x.buy.refund > 0 ? [['연말정산 환급 (−)', -x.buy.refund] as [string, number]] : []),
    // 집값이 내리면 손실이라 '하락분'으로 더한다
    x.buy.appreciation >= 0 ? ['집값 상승분 (−)', -x.buy.appreciation] : ['집값 하락분 (+)', -x.buy.appreciation],
  ];
  const rentRows: Array<[string, number]> = [
    ...(wolse ? [['월세', x.rent.rentPaid] as [string, number]] : []),
    [wolse ? '보증금 대출 이자' : '전세대출 이자', x.rent.loanInterest],
    ['보증금 기회비용', x.rent.opportunity],
    ...(insured ? [[wolse ? '보증금 반환보증' : '전세보증보험', x.rent.insurance] as [string, number]] : []),
    ['중개보수', x.rent.brokerage],
    ...(x.rent.refund > 0 ? [['연말정산 환급 (−)', -x.rent.refund] as [string, number]] : []),
  ];
  const jeonseEstimate = jeonseRatio > 0 ? Math.round((result.price * jeonseRatio) / 1000) * 1000 : 0;
  const suggestedRent = conversionPct > 0 && jeonseEstimate > deposit ? Math.round(rentFromConversion(jeonseEstimate, deposit, conversionPct)) : 0;
  const Table = ({ title, rows, total }: { title: string; rows: Array<[string, number]>; total: number }) => (
    <table className="w-full border-collapse text-sm">
      <thead>
        <tr className="border-b-2 border-ink text-left text-[13px] text-mute">
          <th className="py-1.5">{title}</th>
          <th className="py-1.5 text-right">{years}년 합계</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([k, v]) => (
          <tr key={k} className="border-b border-line">
            <td className="py-1.5">{k}</td>
            <td className="num py-1.5 text-right">{won(v)}</td>
          </tr>
        ))}
        <tr className="font-bold">
          <td className="py-1.5">순비용</td>
          <td className="num py-1.5 text-right">{won(total)}</td>
        </tr>
      </tbody>
    </table>
  );
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="grid content-start gap-3">
        {prefill && !stay && <p className="text-sm text-mute">실거래로 채웠어요: {prefill.label}</p>}
        <div>
          {leaseDeposit > 0 && <Check id="rvb-stay" label="지금 사는 집에 계속 살기와 비교" checked={stayOn} onChange={setStay} />}
          {stay ? <MoneyInput id="rvb-stay-loan" label="지금 받은 전세대출" value={stayLoan < 0 ? null : stayLoan} onChange={(n) => setStayLoan(Math.max(0, n))} onClear={() => setStayLoan(-1)} required showMissing placeholder="없으면 0" steps={[1000, 5000]} />
          : <MoneyInput id="rvb-deposit" label={wolse ? '같은 집 월세 보증금' : '같은 집 전세 보증금'} value={deposit} placeholder={`비우면 집값의 55%, ${autoDeposit.toLocaleString('ko-KR')}`} onChange={setDeposit} onClear={() => setDecideShared({ deposit: null })} steps={[1000, 5000]} />}
          {stay && <p className="mt-1 text-[13px] text-mute">보증금 {won(deposit)} (내 돈 {won(leaseDeposit)})</p>}
          {!stay && result.price > 0 && deposit / result.price >= 0.8 && (
            <p className="mt-1 rounded-md bg-brick-soft px-2.5 py-1.5 text-[13px] text-brick" role="note">
              보증금이 집값의 {Math.round((deposit / result.price) * 100)}%예요. 집값이 조금만 내려도 돌려받기 어려울 수 있어요. 선순위 대출(등기부)과 전세보증보험 가입 가능 여부를 먼저 확인하세요.
            </p>
          )}
          {jeonseRatio > 0 && !wolse && !stay && (
            <button
              type="button"
              onClick={() => setDeposit(Math.round((result.price * jeonseRatio) / 1000) * 1000)}
              className="mt-1 min-h-9 text-left text-sm text-brick underline underline-offset-4"
            >
              {where} 전세가율 {Math.round(jeonseRatio * 100)}%로 채우기
            </button>
          )}
        </div>
        <div>
          <MoneyInput id="rvb-rent" label={stay ? '지금 내는 월세 (전세면 0)' : '월세 (0이면 전세)'} value={stay && stayRent < 0 ? null : monthlyRent} {...(stay ? { required: true, showMissing: true, onClear: () => setStayRent(-1) } : {})} onChange={(v) => setMonthlyRent(Math.max(0, v))} steps={[10, 50]} />
          {suggestedRent > 0 && !stay && (
            <button
              type="button"
              onClick={() => setMonthlyRent(suggestedRent)}
              className="mt-1 min-h-9 text-left text-sm text-brick underline underline-offset-4"
            >
              {where} 전환율 연 {conversionPct}%로 월세 채우기 ({won(suggestedRent)})
            </button>
          )}
        </div>
        {/* 기간·비율 칸은 두 칸씩 */}
        <div className="grid grid-cols-2 items-end gap-x-2 gap-y-3 sm:col-span-2">
          <NumberInput id="rvb-years" label="살 기간" unit="년" value={years} step={1} onChange={(v) => setYears(Math.max(1, Math.min(30, Math.round(v))))} />
          <NumberInput
            id="rvb-growth" max={YEARLY_MAX}
            label="집값 연 상승률"
            unit="%"
            value={growth}
            step={0.5}
            // 집값이 내릴 수도 있다 (연 −10%까지)
            min={-10}
            onChange={setGrowth}
            help={<Help term="집값 상승률">아무도 모르는 값이에요. 아래 손익분기 상승률과 비교해 &lsquo;이 정도는 오를까&rsquo;로 판단해 보세요.</Help>}
          />
          <NumberInput
            id="rvb-opp" max={YEARLY_MAX}
            label="내 돈 수익률"
            unit="%"
            value={opp}
            step={0.5}
            onChange={setOpp}
            help={<Help term="기회비용">집이나 보증금에 묶인 내 돈(매달 갚은 대출 원금 포함)을 예금·채권에 넣었다면 벌었을 돈이에요. 예금 금리 정도로 두면 보수적이에요.</Help>}
          />
          <NumberInput id="rvb-jrate" max={YEARLY_MAX} label={wolse ? '보증금 대출 금리' : '전세대출 금리'} unit="%" value={jeonseRate} step={0.1} onChange={setJeonseRate} />
        </div>
        <div className="flex items-center gap-0.5 sm:col-span-2">
          <Check id="rvb-ins" label={`${wolse ? '보증금 반환보증' : '전세보증보험'} 가입 (보증금의 연 ${DEPOSIT_INSURANCE_PCT}%)`} checked={insured} onChange={setInsured} />
          <Help term="전세보증보험">보증금을 돌려받지 못할 때 보증기관(HUG·HF·SGI)이 대신 돌려주는 보험이에요. HUG는 보증금의 연 0.1~0.21% 정도로, 보증금이 집값에 가까울수록 비싸요. 보증금이 집값의 90%(공시가격 기준 126%)를 넘으면 가입이 안 될 수 있어요.</Help>
        </div>
        <div className="flex items-center gap-0.5 sm:col-span-2">
          <Check id="rvb-yearend" label="연말정산 공제 반영 (근로소득자)" checked={shared.yearEnd} onChange={(b) => setDecideShared({ yearEnd: b })} />
          <Help term="집 관련 연말정산">
            {`사면 공시가격 ${won(YEAR_END_RULES.mortgage.maxAssessed)} 이하 집의 주담대 이자를 1년에 최대 ${won(YEAR_END_RULES.mortgage.long.fixedCap)}까지 소득에서 빼 줘요(만기 ${YEAR_END_RULES.mortgage.long.minYears}년 이상). 전월세는 전세대출 이자의 ${YEAR_END_RULES.jeonseLoan.pct}%(최대 ${won(YEAR_END_RULES.jeonseLoan.cap)})를 소득에서, 총급여 ${won(YEAR_END_RULES.rent.tiers[1]!.maxIncome)} 이하면 월세(연 ${won(YEAR_END_RULES.rent.cap)}까지)의 ${YEAR_END_RULES.rent.tiers[1]!.pct}~${YEAR_END_RULES.rent.tiers[0]!.pct}%를 세금에서 빼 줘요. 세대주이고 본인 명의일 때 기준이며, 다른 공제는 빼고 어림했어요${dualIncome ? '. 맞벌이라 소득을 반씩 번다고 봤어요' : ''}.`}
          </Help>
        </div>
      </div>
      {stay && (stayLoan < 0 || stayRent < 0) ? (
        <p className="rounded-lg border border-line px-3 py-2.5 text-[15px]" role="status">{[stayLoan < 0 && '지금 받은 전세대출', stayRent < 0 && '지금 내는 월세'].filter(Boolean).join('과 ')}{stayRent < 0 ? '를' : '을'} 넣으면 비교해 드려요. 없으면 0을 넣어 주세요.</p>
      ) : (
      <div>
        <p className="flex items-center gap-0.5 text-sm text-mute">{years}년 살면<Help term="비교 기준">관리비와 이사 비용은 양쪽이 같다고 보고 뺐어요. 전월세 중개보수는 4년(2년 + 계약갱신 2년)마다 새로 낸다고 봤어요. 팔 때 드는 중개보수·양도세, 보증금 떼일 위험은 넣지 않은 간이 비교예요.</Help></p>
        <p className="text-[clamp(26px,3.6vw,40px)] font-extrabold leading-tight">
          {buyWins ? '사는 쪽이' : wolse ? '월세가' : '전세가'} <span className="num text-brick">{won(Math.abs(x.buyAdvantage))}원</span> 덜 들어요
        </p>
        <p className="mt-2 text-[15px]">
          {/* 넣은 상승률과 반올림 값이 같으면 자릿수를 늘려 '2.0% 넘게'인데 2%에서 지는 것처럼 보이지 않게 한다 */}
          집값이 매년{' '}
          <b className="num">{Math.abs(x.breakEvenGrowthPct).toFixed(Math.abs(x.breakEvenGrowthPct - growth) < 0.05 ? 2 : 1)}%</b>{' '}
          {x.breakEvenGrowthPct < 0 ? '넘게 내리지만 않으면' : '넘게 오르면'} 사는 쪽이 유리해요.
        </p>
        {/* 양쪽 모두 실제로 할 수 있는 선택인지 알린다 (이 비교는 둘 다 된다고 가정한다) */}
        {result.cashGap < 0 && (
          <p className="mt-2 border-l-[3px] border-brick bg-brick-soft px-3 py-1.5 text-sm">
            지금 현금으로는 이 집({won(result.price)})을 사기에 {won(-result.cashGap)} 모자라요. 사는 쪽은 살 수 있다고 가정한 비교예요.
          </p>
        )}
        {!wolse && x.rent.jeonseLoan > (deposit * LEASE_RULES.jeonseLoanMaxRatioPct) / 100 && (
          <p className="mt-2 border-l-[3px] border-brick bg-brick-soft px-3 py-1.5 text-sm">
            전세대출은 보통 보증금의 {LEASE_RULES.jeonseLoanMaxRatioPct}%까지라, 내 돈 {won(x.rent.ownDeposit)}으로는 전세대출 {won(x.rent.jeonseLoan)}을 받기 어려울 수 있어요. 상품별 금액 상한도 있어요.
          </p>
        )}
        {/* 순비용을 막대로 나란히 (긴 쪽이 더 드는 쪽). 두 줄이 한 격자를 나눠 써야 숫자 길이가 달라도 막대 자리 폭이 같다 */}
        <div data-cost-bars className="mt-4 grid grid-cols-[6.5em_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 text-sm" aria-hidden>
          {([['사서 살 때', x.buy.net], [wolse ? '월세로 살 때' : '전세로 살 때', x.rent.net]] as const).map(([k, v]) => {
            const top = Math.max(x.buy.net, x.rent.net, 1);
            return (
              <div key={k} className="contents">
                <span className="text-mute">{k}</span>
                <span className="h-3 overflow-hidden rounded-full bg-line/60">
                  <span className={`block h-full rounded-full ${v === top ? 'bg-brick' : 'bg-ink/60'}`} style={{ width: `${Math.max(0, (v / top) * 100)}%` }} />
                </span>
                <b className="num text-right">{won(v)}</b>
              </div>
            );
          })}
        </div>
        <div className="mt-4 grid items-start gap-5 sm:grid-cols-2">
          <Table title="사서 살 때" rows={buyRows} total={x.buy.net} />
          <Table title={wolse ? '월세로 살 때' : '전세로 살 때'} rows={rentRows} total={x.rent.net} />
        </div>
      </div>
      )}
    </div>
  );
}

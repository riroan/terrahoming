'use client';

import { withSeoul } from '@/lib/policyLoan';
import { fetchJson } from '@/lib/fetchJson';
import { Retry } from './Retry';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { calcPurchase, checkPolicyLoans, getRuleSet, maxAffordablePrice, type PurchaseInput, type Region, regionTerm, DEAL_RULES, type PresaleTerms } from '@terrahoming/engine';
import { useStored } from './KakaoMarketMap';
import { KakaoPresaleMap } from './KakaoPresaleMap';
import { DEFAULT_PRESALE_TERMS } from '@/lib/presaleTerms';
import { MarketPanel, type Evaluate } from './MarketPanel';
import { Skeleton, focusNext } from './ui';
import { DECIDE_HANDOFF_KEY, type DecideHandoff } from '@/lib/handoff';
import { track } from './Usage';
import { completeInput, readMapBasis } from '@/lib/mapBasis';

/** 계산기에 저장된 조건이 있으면 그 조건으로 살 수 있는 최대 매매가 (없으면 0: 색칠 안 함). 분양은 중개보수가 없어 따로 */
/** 계산기에 저장된 보유 현금 (없으면 0) */
function savedCash(): number {
  try {
    const cash = (JSON.parse(localStorage.getItem('homeready.calculator.v2') ?? 'null') as { input?: PurchaseInput } | null)?.input?.cash;
    // 빈칸(예시값)이면 내 돈이 아니다
    const blank = JSON.parse(localStorage.getItem('homeready.blank.v1') ?? '[]') as unknown;
    if (Array.isArray(blank) && blank.includes('cash')) return 0;
    return typeof cash === 'number' && cash > 0 ? cash : 0;
  } catch {
    return 0;
  }
}
/** 실거래 지도에 나오는 서울·경기 구는 모두 규제지역이다 (market.test.ts가 지킨다). 계산기에서 고른 지역과 상관없이 그 집의 규제로 본다 */
const MARKET_REGION: Region = 'regulated';
function savedMaxPrice(presale: boolean, region: Region, villa = false): number {
  // 빌라는 대부분 전용 60㎡ 이하라 소형 빌라로 본다 (취득세 감면·디딤돌 방공제가 아파트와 다르다)
  const smallHome = villa || undefined;
  /** 중도금 대출 한도를 손대지 않았으면 공고가 있는 곳의 흔한 한도로 */
  const termsIn = (i: Pick<PurchaseInput, 'region' | 'presaleTerms'>): PresaleTerms => {
    const t = i.presaleTerms ?? DEFAULT_PRESALE_TERMS;
    const usual = DEAL_RULES.presaleMiddleLoanPct;
    return { ...t, loanPct: t.loanPct === undefined || t.loanPct === usual[i.region] ? usual[region] : t.loanPct };
  };
  // 계산기가 저장한 조건 (보증금·판 돈을 더한 현금과 고른 규칙). 없으면 예전처럼 저장된 입력으로
  const b = readMapBasis();
  if (b) return Math.max(0, maxAffordablePrice({ ...withSeoul(b.basis.input, undefined), termYears: regionTerm(b.basis.input, b.rules), region, smallHome, villa: smallHome, presale: presale || undefined, presaleTerms: termsIn(b.basis.input) }, b.rules).price);
  try {
    const s = JSON.parse(localStorage.getItem('homeready.calculator.v2') ?? 'null') as { input?: PurchaseInput } | null;
    const blank = JSON.parse(localStorage.getItem('homeready.blank.v1') ?? '[]') as unknown;
    const inp = s?.input;
    if (!inp || !(inp.cash > 0) || !(inp.annualIncome > 0)) return 0;
    if (Array.isArray(blank) && (blank.includes('cash') || blank.includes('annualIncome'))) return 0;
    const { price: _p, ...rest } = completeInput(inp);
    return Math.max(0, maxAffordablePrice({ ...rest, region, smallHome, villa: smallHome, presale: presale || undefined, presaleTerms: termsIn(rest) }, getRuleSet(new Date())).price);
  } catch {
    return 0;
  }
}

type SavedHousehold = { lowerIncome?: number; children?: number; newlywed?: boolean; newborn?: boolean; dualIncome?: boolean; netAssets?: number | null; single?: boolean; age?: number };
/** 구 시세 '예산 안의 단지'의 필요 현금·월 상환·정책대출 (계산기에 저장된 조건으로) */
function savedEvaluate(villa: boolean): { evaluate: Evaluate; annualIncome: number | null } {
  const none: Evaluate = () => ({ cashGap: 0, monthly: 0, policy: [] });
  try {
    const b = readMapBasis();
    const s = b ? null : (JSON.parse(localStorage.getItem('homeready.calculator.v2') ?? 'null') as { input?: PurchaseInput; household?: SavedHousehold } | null);
    const raw = b ? { ...b.basis.input, price: 0 } : s?.input;
    if (!raw || !(raw.cash > 0) || !(b || raw.annualIncome > 0)) return { evaluate: none, annualIncome: null };
    const input = completeInput(raw);
    const h: SavedHousehold = (b ? b.basis.household : s?.household) ?? {};
    const rules = b ? b.rules : getRuleSet(new Date());
    return {
      annualIncome: input.annualIncome,
      evaluate: (price, areaM2, seoul) => {
        // 실거래(되파는 집)라 중개보수가 있다
        const r = calcPurchase({ ...withSeoul(input, seoul), region: MARKET_REGION, price, over85: areaM2 > 85, villa: villa || undefined, smallHome: (villa && areaM2 <= 60) || undefined, presale: undefined }, rules);
        const policy = checkPolicyLoans({
          owner: input.owner, region: MARKET_REGION, price, householdIncome: input.annualIncome,
          newlywed: Boolean(h.newlywed), newborn: Boolean(h.newborn), dualIncome: Boolean(h.dualIncome), lowerIncome: h.lowerIncome, children: h.children, seoul,
          netAssets: h.netAssets ?? Math.max(0, input.cash), areaM2, apartment: !villa, singleAge: h.single && !h.newlywed ? (h.age ?? 0) : undefined,
        }).filter((p) => p.eligible).map((p) => p.product.name);
        return { cashGap: r.cashGap, monthly: r.monthlyPayment, policy };
      },
    };
  } catch {
    return { evaluate: none, annualIncome: null };
  }
}

const NO_PRICE: Record<Region, number> = { regulated: 0, metro: 0, local: 0 };

export function MapView() {
  const router = useRouter();
  const [status, setStatus] = useState<{ available?: boolean; kakaoJsKey?: string | null } | 'loading' | 'error'>('loading');
  // 마지막에 본 종류로 다시 연다
  const [stored, setType] = useStored<string>('homeready.map.type.v1', 'apt');
  const type = stored === 'villa' || stored === 'presale' ? stored : 'apt';
  const [maxPrice, setMaxPrice] = useState({ resale: 0, presale: NO_PRICE, cash: 0 });
  const [saved, setSaved] = useState<{ evaluate: Evaluate; annualIncome: number | null }>({ evaluate: () => ({ cashGap: 0, monthly: 0, policy: [] }), annualIncome: null });
  useEffect(() => {
    setMaxPrice({
      resale: savedMaxPrice(false, MARKET_REGION, type === 'villa'),
      // 분양 공고는 전국이라 공고가 있는 곳의 규제마다 따로
      presale: { regulated: savedMaxPrice(true, 'regulated'), metro: savedMaxPrice(true, 'metro'), local: savedMaxPrice(true, 'local') },
      cash: savedCash(),
    });
    setSaved(savedEvaluate(type === 'villa'));
  }, [type]);
  const loadStatus = () => {
    setStatus('loading');
    fetchJson<{ available?: boolean; kakaoJsKey?: string | null }>('/api/market/status').then(setStatus, () => setStatus('error'));
  };
  useEffect(loadStatus, []);
  // 계산기로 넘어가 그 값으로 살 수 있는지 본다
  const usePrice = (t: { price: number; areaM2: number; aptName: string }, place: string | undefined, presale = false, jeonse?: number) => {
    router.push(`/#price=${Math.round(t.price)}&area=${t.areaM2}&name=${encodeURIComponent(t.aptName)}${presale ? '&presale=1' : ''}${place ? `&place=${encodeURIComponent(place)}` : ''}${jeonse ? `&jeonse=${Math.round(jeonse)}` : ''}${type === 'villa' ? '&type=villa' : ''}`);
  };
  const jsKey = typeof status === 'object' ? status.kakaoJsKey : null;
  const toggle = (
        <div className="mb-2 flex flex-none gap-1 rounded-lg bg-stone p-1" role="group" aria-label="주택 종류">
          {([['apt', '아파트'], ['villa', '빌라'], ['presale', '분양']] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={type === k}
              onClick={() => { if (k !== type) track('view', `map:${k}`); setType(k); focusNext('[aria-label="주택 종류"] [aria-pressed="true"]'); }}
              className={`min-h-10 rounded-md px-2 text-sm min-[360px]:px-3 ${type === k ? 'bg-panel font-bold shadow-sm' : 'text-mute hover:text-ink'}`}
            >
              {label}
            </button>
          ))}
        </div>
  );
  return (
    <section aria-label="시세 지도">
      {status === 'loading' && (
        <Skeleton label="불러오는 중…">
          <div className="flex gap-2">
            <div className="h-11 w-44 rounded-lg bg-panel" />
            <div className="h-11 w-36 rounded-lg bg-panel" />
          </div>
          <div className="mt-4 h-[min(60vh,480px)] rounded-2xl bg-panel" />
        </Skeleton>
      )}
      {status === 'error' && <Retry onRetry={loadStatus} className="flex-col py-20 text-center text-mute">시세 지도를 불러오지 못했어요.</Retry>}
      {typeof status === 'object' && type === 'presale' && !jsKey && (
        <>
          <div className="flex">{toggle}</div>
          <div className="mt-4 rounded-2xl border border-line bg-panel px-5 py-10 text-center">
            <p className="font-bold">분양 지도는 아직 준비 중이에요.</p>
            <p className="mt-1 text-sm text-mute">지금 접수 중인 공고는 청약홈에서 볼 수 있어요.</p>
            <a href="https://www.applyhome.co.kr" target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex min-h-11 items-center rounded-lg border border-ink px-4 text-sm font-bold">
              청약홈 열기 ↗
            </a>
          </div>
        </>
      )}
      {jsKey && type === 'presale' && <KakaoPresaleMap jsKey={jsKey} maxPrice={maxPrice.presale} cash={maxPrice.cash} leading={toggle} onUsePrice={(t, place) => usePrice(t, place, true)} onNearby={() => setType('apt')} />}
      {typeof status === 'object' && type !== 'presale' && (
        <MarketPanel
          type={type}
          onType={setType}
          leading={toggle}
          available={Boolean(status.available)}
          kakaoJsKey={jsKey ?? null}
          maxPrice={maxPrice.resale}
          annualIncome={saved.annualIncome}
          evaluate={saved.evaluate}
          onUsePrice={(t, place, jeonse) => usePrice(t, place, false, jeonse)}
          onUseRent={(r, salePrice, houseType, est, place) => {
            const handoff: DecideHandoff = {
              rent: { aptName: r.aptName, deposit: r.deposit, monthlyRent: r.monthlyRent, areaM2: r.areaM2, type: houseType, salePrice, estimatedFromRatio: est, place },
              back: 'map',
            };
            try {
              sessionStorage.setItem(DECIDE_HANDOFF_KEY, JSON.stringify(handoff));
            } catch {
              /* 무시 */
            }
            router.push('/decide');
          }}
        />
      )}
    </section>
  );
}

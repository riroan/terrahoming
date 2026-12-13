'use client';

import { useEffect, useState } from 'react';
import { getRuleSet, maxAffordablePrice, type PurchaseInput } from '@terrahoming/engine';
import { KakaoMarketMap, useStored } from './KakaoMarketMap';
import { KakaoPresaleMap } from './KakaoPresaleMap';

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
function savedMaxPrice(presale: boolean): number {
  try {
    const s = JSON.parse(localStorage.getItem('homeready.calculator.v2') ?? 'null') as { input?: PurchaseInput } | null;
    const blank = JSON.parse(localStorage.getItem('homeready.blank.v1') ?? '[]') as unknown;
    const inp = s?.input;
    if (!inp || !(inp.cash > 0) || !(inp.annualIncome > 0)) return 0;
    if (Array.isArray(blank) && (blank.includes('cash') || blank.includes('annualIncome'))) return 0;
    const { price: _p, ...rest } = inp;
    return Math.max(0, maxAffordablePrice({ ...rest, presale: presale || undefined }, getRuleSet(new Date())).price);
  } catch {
    return 0;
  }
}

export function MapView() {
  const [status, setStatus] = useState<{ kakaoJsKey?: string | null } | 'loading' | 'error'>('loading');
  // 마지막에 본 종류로 다시 연다
  const [stored, setType] = useStored<string>('homeready.map.type.v1', 'apt');
  const type = stored === 'villa' || stored === 'presale' ? stored : 'apt';
  const [maxPrice, setMaxPrice] = useState({ resale: 0, presale: 0, cash: 0 });
  useEffect(() => {
    setMaxPrice({ resale: savedMaxPrice(false), presale: savedMaxPrice(true), cash: savedCash() });
    fetch('/api/market/status')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { kakaoJsKey?: string | null }) => setStatus(d), () => setStatus('error'));
  }, []);
  // 계산기로 넘어가 그 값으로 살 수 있는지 본다
  const usePrice = (t: { price: number; areaM2: number; aptName: string }, place: string | undefined, presale = false, jeonse?: number) => {
    window.location.href = `/#price=${Math.round(t.price)}&area=${t.areaM2}&name=${encodeURIComponent(t.aptName)}${presale ? '&presale=1' : ''}${place ? `&place=${encodeURIComponent(place)}` : ''}${jeonse ? `&jeonse=${Math.round(jeonse)}` : ''}`;
  };
  const jsKey = typeof status === 'object' ? status.kakaoJsKey : null;
  const toggle = (
        <div className="mb-2 flex flex-none gap-1 rounded-lg bg-stone p-1" role="group" aria-label="주택 종류">
          {([['apt', '아파트'], ['villa', '빌라'], ['presale', '분양']] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={type === k}
              onClick={() => setType(k)}
              className={`min-h-10 rounded-md px-3 text-sm ${type === k ? 'bg-panel font-bold shadow-sm' : 'text-mute hover:text-ink'}`}
            >
              {label}
            </button>
          ))}
        </div>
  );
  return (
    <section aria-label="시세 지도">
      {!jsKey && <div className="flex">{toggle}</div>}
      {status === 'loading' && <p className="py-20 text-center text-sm text-mute">불러오는 중…</p>}
      {status === 'error' && <p className="py-20 text-center text-sm text-mute">시세 지도를 불러오지 못했어요. 잠시 뒤 다시 열어 보세요.</p>}
      {typeof status === 'object' && !jsKey && (
        <p className="py-20 text-center text-sm text-mute">시세 지도는 아직 준비 중이에요. 구별 시세는 계산기 &rarr; &lsquo;따져 보기&rsquo; &rarr; &lsquo;실거래가&rsquo;에서 볼 수 있어요.</p>
      )}
      {jsKey && type === 'presale' && <KakaoPresaleMap jsKey={jsKey} maxPrice={maxPrice.presale} cash={maxPrice.cash} leading={toggle} onUsePrice={(t, place) => usePrice(t, place, true)} onNearby={() => setType('apt')} />}
      {jsKey && type !== 'presale' && (
        <KakaoMarketMap
          jsKey={jsKey}
          type={type}
          maxPrice={maxPrice.resale}
          tall
          search
          leading={toggle}
          onUsePrice={(t, place, jeonse) => usePrice(t, place, false, jeonse)}
        />
      )}
    </section>
  );
}

'use client';

import { FETCH_TIMEOUT_MS } from '@/lib/fetchJson';
import { useEffect, useState } from 'react';
import { AREA_BANDS, LAWD_CODES, formatManwon as won, type AreaBand, type Complex, type JeonseSummary, type MarketSignals, type MarketSummary } from '@terrahoming/engine';

/**
 * 시세 자료 받기와 계산기에서도 쓰는 작은 조각 (시세 지도 화면 코드 MarketPanel을 계산기가 함께 받지 않게 따로 둔다)
 */
export type HouseType = 'apt' | 'villa';
export const typeQ = (t: HouseType | undefined) => (t === 'villa' ? '&type=villa' : '');
export type DetailData = { months: number; asOf?: string | null; summary: MarketSummary; complexes?: Complex[]; jeonse?: JeonseSummary | null; signals?: MarketSignals; /** 최근 3개월 같은 단지·면적 가격 변화 */ change?: { pct: number; pairs: number } | null };

/** 시세 지도에서 다른 화면에 다녀와도 남는 것: 마지막으로 연 단지, 돌아왔을 때 그 카드로 내려갈지 */
export const returnState: { lastFocus: { district: string; key: string } | null; pendingScroll: boolean } = { lastFocus: null, pendingScroll: false };
/** 다른 화면에서 시세 지도로 돌아올 때 열어 둔 단지 카드로 내려가게 한다 */
export function scrollToOpenComplexOnReturn() {
  returnState.pendingScroll = true;
}

export type Load<T> = { state: 'loading' } | { state: 'ok'; data: T } | { state: 'no_key' } | { state: 'error'; /** 다시 받기 */ retry?: () => void };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
/** 서버가 (예전 버전이거나 고장으로) 다른 모양을 주면 화면이 깨지지 않게 오류로 본다 */
export function looksValid(url: string, d: unknown): boolean {
  if (!isObj(d)) return false;
  const path = new URL(url, 'http://x').pathname;
  if (path.endsWith('/status')) return typeof d.available === 'boolean';
  if (path.endsWith('/overview')) return Array.isArray(d.districts) && d.districts.every((x) => isObj(x) && typeof x.code === 'string');
  if (path.endsWith('/jeonse-check')) return d.bench === null || (isObj(d.bench) && typeof d.bench.median === 'number' && typeof d.bench.samples === 'number');
  if (path.endsWith('/search')) return Array.isArray(d.hits) && d.hits.every((x) => isObj(x) && typeof x.code === 'string' && typeof x.aptName === 'string');
  const s = d.summary;
  return (
    isObj(s) && typeof s.count === 'number' && isObj(s.bands) && Array.isArray(s.monthly) && Array.isArray(s.recent) &&
    (d.complexes === undefined || Array.isArray(d.complexes)) &&
    (d.jeonse === undefined || d.jeonse === null || (isObj(d.jeonse) && isObj(d.jeonse.bands)))
  );
}

/** 같은 주소는 한 번만 받는다 (탭을 오가도 다시 부르지 않게) */
const memo = new Map<string, Promise<Load<unknown>>>();
function getJson<T>(url: string): Promise<Load<T>> {
  let p = memo.get(url);
  if (!p) {
    // 응답이 끝내 안 오면 '불러오는 중'에 머물지 않고 실패로 본다
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), FETCH_TIMEOUT_MS);
    p = fetch(url, { signal: ctl.signal })
      .then(async (r): Promise<Load<unknown>> => {
        if (r.ok) {
          const data: unknown = await r.json();
          return looksValid(url, data) ? { state: 'ok', data } : { state: 'error' };
        }
        const body = (await r.json().catch(() => ({}))) as { error?: string };
        return body.error === 'no_key' ? { state: 'no_key' } : { state: 'error' };
      })
      .catch((): Load<unknown> => ({ state: 'error' }))
      .finally(() => clearTimeout(timer));
    memo.set(url, p);
    // 실패는 다음에 다시 시도할 수 있게 지운다
    // 일부만 받은 개요(partial)도 다음에 다시 받는다
    p.then((r) => (r.state === 'error' || (r.state === 'ok' && isObj(r.data) && (r.data.partial === true || r.data.rentPartial === true))) && memo.delete(url));
  }
  return p as Promise<Load<T>>;
}

export function useJson<T>(url: string | null): Load<T> | null {
  const [v, setV] = useState<{ url: string; load: Load<T> } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!url) return;
    let live = true;
    const retry = () => {
      setV(null);
      setAttempt((x) => x + 1);
    };
    getJson<T>(url).then((load) => live && setV({ url, load: load.state === 'error' ? { ...load, retry } : load }));
    return () => {
      live = false;
    };
  }, [url, attempt]);
  if (!url) return null;
  return v && v.url === url ? v.load : { state: 'loading' };
}

/** 다른 탭에서 쓰는 지역 시세 (같은 주소라 지도 탭과 한 번만 받는다) */
export function useMarketAvailable(): boolean {
  const s = useJson<{ available: boolean }>('/api/market/status');
  return s?.state === 'ok' && s.data.available;
}

export function useDistrictMarket(district: string, type: HouseType = 'apt'): DetailData | null {
  const lawd = LAWD_CODES[district];
  const available = useMarketAvailable();
  const load = useJson<DetailData>(lawd && available ? `/api/market/${lawd}?months=6${typeQ(type)}` : null);
  return load?.state === 'ok' ? load.data : null;
}


export function PriceHint({ district, onPick }: { district: string; onPick: (price: number, over85: boolean) => void }) {
  const m = useDistrictMarket(district);
  if (!m || m.summary.count === 0) return null;
  const bands = (Object.keys(AREA_BANDS) as AreaBand[]).filter((b) => m.summary.bands[b].count >= 3);
  if (bands.length === 0) return null;
  return (
    <div className="@container mt-1.5 print:hidden" role="group" aria-label={`매매가를 ${district} 시세 중앙값으로`}>
      <p aria-hidden className="text-[13px] text-mute">{district} 중앙값으로 채우기</p>
      {/* 면적 위·가격 아래 두 줄 버튼. 좁은 칸(넓은 화면의 반쪽)에서는 두 개씩, 남는 셋째는 한 줄을 다 쓴다 */}
      <div className="mt-1 grid grid-cols-[repeat(auto-fit,minmax(6.5rem,1fr))] gap-1.5">
        {bands.map((b) => (
          <button
            key={b}
            type="button"
            onClick={() => onPick(Math.round(m.summary.bands[b].median), b === 'large')}
            className="flex min-h-11 flex-col items-start justify-center rounded-lg border border-line px-2.5 py-1 text-left hover:border-ink @max-[324px]:last:odd:col-span-full"
          >
            <span className="text-[12px] text-mute">{AREA_BANDS[b].short}</span>
            <b className="num text-[13px]">{won(m.summary.bands[b].median)}</b>
          </button>
        ))}
      </div>
    </div>
  );
}

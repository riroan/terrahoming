'use client';

import { todayKst } from '@/lib/today';
import { useOtherTab } from '@/lib/otherTab';
import { Retry } from './Retry';
import Link from 'next/link';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  AREA_BANDS,
  comma,
  LAWD_CODES,
  affordableUnits,
  BASE_PRICE_WINDOW,
  complexAreas,
  matchComplex,
  vsComplexMedian,
  isPeriodHigh,
  isPeriodLow,
  SIGNAL_RULES,
  holdingVsDeposit,
  DEPOSIT_BENCHMARK_PCT,
  highJeonseUnits,
  type PriceHistogram,
  type Complex,
  type ComplexHit,
  type JeonseSummary,
  jeonseKey,
  formatManwon as won,
  shareAtOrBelow,
  quantiles,
  recentDealMonths,
  type AreaBand,
  type DistrictOverview,
  type MarketSummary,
  type Province,
  type Rent,
  type Trade,
} from '@terrahoming/engine';
import { SEOUL_DISTRICTS, SEOUL_MAP } from '@/lib/seoulMap';
import { FOCUS_KEY, KakaoMarketMap, MapWatchRow, WATCH_MAX, shortName, useStored, isWatched, type Item, type Watched } from './KakaoMarketMap';
import { CAPITAL_CONTEXT, CAPITAL_MAP, CAPITAL_SEOUL, GYEONGGI_DISTRICTS } from '@/lib/capitalMap';
import { Help, LineChart, Select, field, labelCls, useWidth, focusNext } from './ui';
import { track } from './Usage';
import { returnState, typeQ, useJson, type DetailData, type HouseType, type Load } from './marketData';
export type { HouseType } from './marketData';

const complexId = (c: { dong: string; aptName: string; buildYear: number }) => `${c.dong}|${c.aptName}|${c.buildYear}`;
/** 예전에 저장한 관심 단지 키(동|단지명)도 맞춰 본다 */
const sameComplex = (key: string, c: Complex) => key === complexId(c) || key === `${c.dong}|${c.aptName}`;

const watchType = (w: Watch): HouseType => w.type ?? 'apt';

interface Watch {
  key: string;
  lawd: string;
  province: 'seoul' | 'gyeonggi';
  district: string;
  aptName: string;
  dong: string;
  /** 빌라(연립다세대)면 'villa'. 예전에 저장한 건 없음 = 아파트 */
  type?: HouseType;
  /** 담을 때 거래가 가장 많던 면적의 중앙값 (이후 변화 비교용) */
  base?: { areaM2: number; median: number; at: string };
}
/** 거래가 가장 많은 면적 (같으면 작은 면적) */
const topArea = (c: Complex) => [...complexAreas(c)].sort((a, b) => b.count - a.count)[0];
const WATCH_KEY = 'homeready.watch.v1';
/** 관심 단지 목록은 최근 6개월 자료로 보므로, 기준도 6개월 거래로 잡는다 (상세를 1년으로 보고 있어도) */
const baseOf = (c: Complex): Watch['base'] => {
  const from = recentDealMonths(6)[0]!;
  const t = topArea({ ...c, trades: c.trades.filter((x) => x[0].slice(0, 7).replace('-', '') >= from) });
  return t ? { areaM2: t.areaM2, median: t.median, at: todayKst() } : undefined;
};
function useWatchlist(): [Watch[], (w: Watch[]) => void] {
  const [list, setList] = useState<Watch[]>([]);
  const read = () => {
    try {
      const v = JSON.parse(localStorage.getItem(WATCH_KEY) ?? '[]');
      if (Array.isArray(v)) setList(v.filter((x) => x && [x.key, x.lawd, x.province, x.district, x.aptName, x.dong].every((t) => typeof t === 'string')));
    } catch {
      /* 깨진 값은 무시 */
    }
  };
  useEffect(read, []);
  useOtherTab(WATCH_KEY, read);
  const save = (w: Watch[]) => {
    setList(w);
    try {
      localStorage.setItem(WATCH_KEY, JSON.stringify(w));
    } catch {
      /* 저장 공간이 없으면 이번 화면에서만 */
    }
  };
  return [list, save];
}

/** 담은 때의 값은 다시 담아도 돌아오지 않으니, 그 값이 있으면 빼기 전에 묻는다 */
const okToUnwatch = (w: Watch | undefined) =>
  !w?.base || window.confirm(`'${w.aptName}', 관심 단지에서 뺄까요? 담은 날(${w.base.at})과 견준 값도 사라져요.`);

function WatchRow({ w, maxPrice, onOpen, onRemove }: { w: Watch; maxPrice: number; onOpen: (w: Watch) => void; onRemove: (w: Watch) => void }) {
  const load = useJson<DetailData>(`/api/market/${w.lawd}?months=6${typeQ(w.type)}`);
  const c = load?.state === 'ok' ? load.data.complexes?.find((x) => sameComplex(w.key, x)) : undefined;
  const top = c ? topArea(c) : undefined;
  const jeonseMed = top && c && load?.state === 'ok' ? load.data.jeonse?.byComplexArea[jeonseKey({ dong: c.dong, aptName: c.aptName, areaM2: top.areaM2 })] : undefined;
  // 가장 최근 거래가 그 면적 중앙값보다 8% 넘게 낮으면 (거래 3건 이상)
  const dip = top && top.count >= 3 && top.median > 0 && top.last[3] / top.median - 1 <= -0.08 ? top.last[3] / top.median - 1 : null;
  const since = top && w.base && w.base.areaM2 === top.areaM2 && w.base.median > 0 ? top.median / w.base.median - 1 : null;
  // 그때 샀다면: 담은 지 한 달이 넘었으면 같은 기간 예금과 견준다
  const hold = since !== null && w.base ? holdingVsDeposit(w.base.median, top!.median, w.base.at, todayKst(), DEPOSIT_BENCHMARK_PCT) : null;
  const held = hold && hold.days >= 30 ? hold : null;
  // 최근 거래가 이 자료 기간(6개월) 안 최고가·최저가인지
  const lastTrade = top && c ? { aptName: c.aptName, dong: c.dong, jibun: '', buildYear: c.buildYear, areaM2: top.last[1], floor: top.last[2], price: top.last[3], date: top.last[0] } : null;
  const record = lastTrade && c ? (isPeriodHigh(lastTrade, [c]) ? '6개월 최고가' : isPeriodLow(lastTrade, [c]) ? '6개월 최저가' : null) : null;
  return (
    <li className="flex items-center gap-3 py-2.5">
      <button type="button" onClick={() => onOpen(w)} className="min-h-11 min-w-0 flex-1 text-left">
        <span className="block truncate text-[15px] font-bold">
          {w.type === 'villa' && <span className="mr-1 rounded bg-stone px-1 py-0.5 align-middle text-xs font-bold text-mute">빌라</span>}{w.type === 'villa' && ' '}
          {w.aptName}
        </span>
        <span className="num block truncate text-[13px] text-mute">
          {w.district} {w.dong}
          {load?.state === 'loading' && ' · 불러오는 중…'}
          {load?.state === 'error' && ' · 시세를 못 불러왔어요'}
          {load?.state === 'ok' && !c && ' · 최근 6개월 거래 없음'}
          {top && ` · 전용 ${top.areaM2}㎡ ${top.count}건`}
        </span>
        {record && dip === null && (
          <span className={`num block text-[12px] font-bold ${record.endsWith('최고가') ? 'text-brick' : 'text-ok'}`}>
            {`${top!.last[0].slice(5).replace('-', '.')} 거래가 ${record}`}
          </span>
        )}
        {dip !== null && (
          <span className="num block text-[12px] font-bold text-ok">
            {`${top!.last[0].slice(5).replace('-', '.')} 거래가 중앙값보다 ${Math.round(-dip * 100)}% 낮아요`}
          </span>
        )}
      </button>
      {top && (
        <span className="flex-none text-right">
          <span className={`num block text-[15px] font-bold ${top.median > maxPrice ? 'text-mute' : ''}`}>{won(top.median)}</span>
          {jeonseMed !== undefined && <span className="num block text-[12px] text-mute">전세 {won(jeonseMed)}</span>}
          {since !== null && (Math.abs(since) >= 0.005 || held) && (
            <span className={`num block text-[12px] font-bold ${since > 0 ? 'text-brick' : 'text-ok'}`}>
              담은 뒤 {since >= 0 ? '+' : '−'}{(Math.abs(since) * 100).toFixed(1)}%
            </span>
          )}
          {held && (
            <span className="num block text-[12px] text-mute">
              예금이면 +{held.depositPct.toFixed(1)}%
            </span>
          )}
        </span>
      )}
      <button type="button" onClick={() => onRemove(w)} aria-label={`관심 단지에서 빼기: ${w.aptName}`} className="min-h-11 min-w-11 flex-none text-mute hover:text-ink">
        ✕
      </button>
    </li>
  );
}

type ColorBy = 'share' | 'perPyeong' | 'jeonse' | 'jeonseRatio' | 'change';
const RANK_TITLE: Record<ColorBy, string> = { share: '살 수 있는 비율이 높은 ', perPyeong: '평당 가격이 높은 ', jeonse: '전세가 높은 ', jeonseRatio: '전세가율이 높은 ', change: '최근 많이 오른 ' };
/** 가격 변화 색칠: 같은 단지·면적 짝이 이만큼은 있어야 보여 준다 */
const CHANGE_MIN_PAIRS = 5;
/** 가격 변화 구간: 3% 넘게 내림 / 1~3% 내림 / ±1% / 1~3% 오름 / 3% 넘게 오름 */
const CHANGE_CUTS = [-0.03, -0.01, 0.01, 0.03];
const CHANGE_LEGEND = ['3% 넘게 내림', '1~3% 내림', '±1% 안', '1~3% 오름', '3% 넘게 오름'];
const CHANGE_PAINT: Array<[string, number]> = [
  ['var(--color-down)', 0.85],
  ['var(--color-down)', 0.4],
  ['var(--color-line)', 0.7],
  ['var(--color-brick)', 0.4],
  ['var(--color-brick)', 0.85],
];
const signedPct = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x * 100).toFixed(1)}%`;
const BINS = 5;
const CAPITAL_SEOUL_LABEL = { x: 404, y: 300 };
/** 최근 3개월 평균 ÷ 그 앞 3개월 평균 − 1 (월별 거래가 6달 이상일 때) */
type RentKind = 'all' | 'jeonse' | 'wolse';
/** 같은 단지·같은 면적(소수점 버림)의 매매 중앙값 (없으면 null) */
function saleMedianFor(r: Rent, complexes: Complex[] | undefined): number | null {
  const c = complexes?.find((x) => x.dong === r.dong && x.aptName === r.aptName && x.buildYear === r.buildYear);
  const a = c ? complexAreas(c).find((x) => x.areaM2 === Math.floor(r.areaM2)) : undefined;
  return a ? a.median : null;
}
/** 최근 전월세 거래 (전세·월세 골라 보기) */
function RecentRents({ rents, onUse }: { rents: Rent[]; onUse?: (r: Rent) => void }) {
  const [kind, setKind] = useState<RentKind>('all');
  const [more, setMore] = useState(false);
  // 서버는 종류마다 최근 30건씩 준다. 섞어 볼 때는 앞의 30건만 순서가 맞다
  const list = (kind === 'all' ? rents : rents.filter((r) => (kind === 'wolse') === r.monthlyRent > 0)).slice(0, 30);
  const shown = more ? list : list.slice(0, 5);
  return (
    <div className="mt-5 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-0.5 text-sm font-bold">
          최근 전월세 거래
          <Help term="전월세 거래">국토교통부 전월세 신고 자료예요. &apos;갱신&apos; 표시는 5% 상한이 걸린 갱신 계약이라 시세보다 낮을 수 있어요. 전세 중앙값·전세가율·전환율은 신규 계약만으로 계산해요.</Help>
        </p>
        <div className="flex gap-1 rounded-lg bg-stone p-1" role="group" aria-label="전월세 종류">
          {([['all', '전체'], ['jeonse', '전세'], ['wolse', '월세']] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => { setKind(k); setMore(false); }}
              className={`min-h-10 rounded-md px-3 text-sm ${kind === k ? 'bg-panel font-bold shadow-sm' : 'text-mute'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="mt-2 text-sm text-mute">이 종류의 최근 거래가 없어요.</p>
      ) : (
        <ul className="mt-2 divide-y divide-line" aria-label="최근 전월세 거래 목록">
          {shown.map((r, i) => (
            <li key={`${r.date}-${r.aptName}-${r.floor}-${i}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-2.5 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
              <p className="line-clamp-2 text-[15px] font-bold sm:col-start-1 sm:row-start-1">{r.aptName}</p>
              <p className="num text-right sm:col-start-2 sm:row-span-2 sm:row-start-1 text-[15px] font-bold">
                {r.monthlyRent > 0 ? (
                  <>
                    <span className="mr-1 text-[12px] font-normal text-mute">월세</span>
                    {won(r.deposit)}/{won(r.monthlyRent)}
                  </>
                ) : (
                  <>
                    <span className="mr-1 text-[12px] font-normal text-mute">전세</span>
                    {won(r.deposit)}
                  </>
                )}
              </p>
              <p className="text-[13px] text-mute [font-variant-numeric:tabular-nums] sm:col-start-1 sm:row-start-2">
                <Dots items={[r.date.slice(2).replace(/-/g, '.'), m2(r.areaM2), `${r.floor}층`, r.dong]} />
                {r.renewal && <span className="ml-1.5 rounded bg-line/60 px-1.5 py-0.5 text-[12px] font-bold text-ink">갱신</span>}
              </p>
              {onUse && (
                <button
                  type="button"
                  onClick={() => onUse(r)}
                  aria-label={`매수와 비교: ${r.aptName} ${r.monthlyRent > 0 ? `월세 ${won(r.deposit)}/${won(r.monthlyRent)}` : `전세 ${won(r.deposit)}`}`}
                  className="min-h-11 justify-self-end whitespace-nowrap rounded-lg border border-line px-3 text-sm hover:border-ink sm:col-start-3 sm:row-span-2 sm:row-start-1"
                >
                  매수와 비교
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!more && list.length > shown.length && (
        <button type="button" onClick={() => { setMore(true); focusNext('[aria-label="최근 전월세 거래 목록"] li:nth-child(6) button'); }} className="mt-2 min-h-11 text-sm text-mute underline underline-offset-4 print:hidden">
          {list.length - shown.length}건 더 보기
        </button>
      )}
    </div>
  );
}

/** 월별 거래량 막대. 이번 달은 신고 기한(30일)이 안 지나 흐리게 */
function VolumeBars({ monthly: given, months }: { monthly: MarketSummary['monthly']; months: number }) {
  // 거래가 없던 달도 0으로 채워 빈칸이 보이게
  const byMonth = new Map(given.map((m) => [m.month, m]));
  const monthly = recentDealMonths(months).map((ym) => {
    const month = `${ym.slice(0, 4)}-${ym.slice(4)}`;
    return byMonth.get(month) ?? { month, count: 0, medianPerPyeong: 0 };
  });
  const max = Math.max(1, ...monthly.map((m) => m.count));
  const thisMonth = recentDealMonths(1)[0];
  return (
    <div className="mt-3">
      <p className="flex items-center gap-0.5 text-sm font-bold">
        월별 거래량
        <Help term="거래량">거래 신고 기한이 계약 후 30일이라 이번 달(연한 막대)은 아직 덜 잡혀 있어요.</Help>
      </p>
      <ol className="mt-1 flex h-16 items-end gap-1" aria-label="월별 거래량">
        {monthly.map((m) => {
          const partial = m.month.replace('-', '') === thisMonth;
          return (
            <li key={m.month} className="flex h-full flex-1 flex-col items-center justify-end">
              <span aria-hidden className="num text-xs text-mute">{comma(m.count)}</span>
              <span
                aria-hidden
                className={`w-full max-w-8 rounded-t ${partial ? 'bg-line' : 'bg-mute/60'}`}
                style={{ height: `${Math.max(2, (m.count / max) * 40)}px` }}
              />
              <span className="sr-only">{`${Number(m.month.slice(5))}월 ${m.count}건${partial ? ' (신고 중)' : ''}`}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** 서울·경기 규제지역 전체에서 이름으로 단지 찾기 */
function SearchAll({ houseType, maxPrice, onOpen }: { houseType: HouseType; maxPrice: number; onOpen: (h: ComplexHit) => void }) {
  const unit = houseType === 'villa' ? '건물' : '단지';
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const ready = debounced.replace(/\s+/g, '').length >= 2;
  const load = useJson<{ hits: ComplexHit[]; partial?: boolean }>(ready ? `/api/market/search?q=${encodeURIComponent(debounced)}${typeQ(houseType)}` : null);
  const nameOf = (code: string) => [...SEOUL_DISTRICTS, ...GYEONGGI_DISTRICTS].find((d) => d.code === code)?.name ?? '';
  return (
    <section className="border-t border-line pt-5" aria-labelledby="search-all-h">
      <label id="search-all-h" htmlFor="search-all" className="flex items-center gap-0.5 text-base font-bold">
        서울·경기 전체에서 {unit} 찾기
        <Help term={`전체에서 ${unit} 찾기`}>{`서울 25개 구와 경기 규제지역에서 최근 3개월에 거래된 ${unit}${unit === '건물' ? '을' : '를'} 이름이나 동 이름으로 찾아요. 누르면 그 지역으로 옮겨 ${unit} 시세를 열어요.`}</Help>
      </label>
      <input
        id="search-all"
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={houseType === 'villa' ? '예: 현대빌라, 상계동' : '예: 래미안, 상계동'}
        className={`${field} mt-2`}
        autoComplete="off"
      />
      {ready && load?.state === 'loading' && <p className="mt-2 text-sm text-mute" role="status">찾는 중…</p>}
      {ready && load?.state === 'error' && <Retry className="mt-2 text-warn" onRetry={() => load.retry?.()}>찾지 못했어요.</Retry>}
      {ready && load?.state === 'ok' && (
        load.data.hits.length === 0 ? (
          <p className="mt-2 text-sm text-mute" role="status">최근 3개월에 거래된 &lsquo;{debounced}&rsquo; {unit}{unit === '건물' ? '이' : '가'} 없어요.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line" aria-label={`전체에서 찾은 ${unit}`}>
            {load.data.hits.map((h) => (
              <li key={`${h.code}|${complexId(h)}`}>
                <button
                  type="button"
                  onClick={() => onOpen(h)}
                  className="grid min-h-11 w-full grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-0.5 py-2 text-left hover:bg-stone"
                >
                  <span className="line-clamp-2 text-[15px] font-bold">{h.aptName}</span>
                  <span className={`num text-right text-[15px] font-bold ${h.median > maxPrice ? 'text-mute' : ''}`}>{won(h.median)}</span>
                  <span className="text-[13px] text-mute">{nameOf(h.code)} {h.dong}</span>
                  <span className="num text-right text-[12px] text-mute">전용 {h.areaM2}{'\u2060'}㎡ · {h.count}건</span>
                </button>
              </li>
            ))}
            {load.data.hits.length >= 20 && <li className="py-2 text-[13px] text-mute">더 있을 수 있어요. 동 이름을 붙여 좁혀 보세요.</li>}
          </ul>
        )
      )}
      {ready && load?.state === 'ok' && load.data.partial && <p className="mt-1 text-[13px] text-warn">일부 지역 자료를 받지 못해 빠졌을 수 있어요.</p>}
    </section>
  );
}

/** 전세 중앙값이 매매 중앙값의 80% 이상인 단지·면적 (전세로 들어갈 때 조심할 곳) */
function JeonseRisk({ complexes, byComplexArea, unit, onOpen }: {
  complexes: Complex[];
  byComplexArea: Record<string, number>;
  unit: string;
  onOpen: (key: string) => void;
}) {
  const units = useMemo(() => highJeonseUnits(complexes, byComplexArea), [complexes, byComplexArea]);
  const [more, setMore] = useState(false);
  if (units.length === 0) return null;
  const shown = more ? units : units.slice(0, 5);
  return (
    <div className="mt-6">
      <p className="flex items-center gap-0.5 text-sm font-bold">
        전세가율 80% 넘는 {unit} {units.length}곳
        <Help term="전세가율 높은 곳">
          {`같은 ${unit}·같은 면적의 전세 중앙값이 매매 중앙값의 80% 이상인 곳이에요. 집값이 조금만 내려도 집을 팔아 보증금을 돌려주기 어려워질 수 있어요(깡통전세). 이런 곳에 전세로 들어간다면 등기부의 선순위 채권, 전세보증보험 가입 가능 여부를 꼭 확인하세요.`}
        </Help>
      </p>
      <ul className="mt-1 divide-y divide-line" aria-label={`전세가율 높은 ${unit}`}>
        {shown.map((u) => (
          <li key={`${complexId(u.complex)}|${u.areaM2}`}>
            <button
              type="button"
              onClick={() => onOpen(complexId(u.complex))}
              className="grid min-h-11 w-full grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-0.5 py-2 text-left hover:bg-stone"
            >
              <span className="line-clamp-2 text-[15px] font-bold">{u.complex.aptName}</span>
              <span className={`num text-right text-[15px] font-bold ${u.ratio >= 0.9 ? 'text-brick' : 'text-warn'}`}>{pct(u.ratio)}</span>
              <span className="text-[13px] text-mute [font-variant-numeric:tabular-nums]">{u.complex.dong} · 전용 {u.areaM2}{'\u2060'}㎡</span>
              {/* 좁은 화면에서는 가격 줄을 아래로 내려 단지 이름 자리를 남긴다 */}
              <span className="num text-right text-[12px] text-mute max-[399px]:col-span-2 max-[399px]:text-left">전세 {won(u.jeonse)} / 매매 {won(u.sale)}</span>
            </button>
          </li>
        ))}
      </ul>
      {!more && units.length > shown.length && (
        <button type="button" onClick={() => { setMore(true); focusNext('[aria-label^="전세가율 높은"] li:nth-child(6) button'); }} className="mt-2 min-h-11 text-sm text-mute underline underline-offset-4 print:hidden">
          {units.length - shown.length}곳 더 보기
        </button>
      )}
    </div>
  );
}

/** 억 단위 짧은 표기: 65000 → '6.5억', 120000 → '12억' */
const eok = (v: number) => `${Number((v / 10_000).toFixed(v % 10_000 === 0 ? 0 : 1))}억`;

/** 매매가 분포. 최대 매매가 이하 칸은 초록, 최대 매매가 자리에 세로선 */
/** noBasis: 계산기 조건이 없다 (있는데 최대 매매가가 0인 것과 구분한다) */
function PriceHist({ hist, share, maxPrice, noBasis }: { hist: PriceHistogram; /** 최대 매매가 이하 거래의 비율. 모르면 칸으로 어림한다 */ share?: number; maxPrice: number; noBasis: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  const { start, step, counts } = hist;
  // 예전 응답(max 없음)이면 마지막 칸 끝을 모르는 것으로 본다
  const top = hist.max ?? Infinity;
  const n = counts.length;
  const total = counts.reduce((a, b) => a + b, 0);
  const max = Math.max(1, ...counts);
  const label = (i: number) =>
    i === 0 && n > 1 ? `${eok(start + step)} 미만` : i === n - 1 && n > 1 ? `${eok(start + step * i)} 이상` : `${eok(start + step * i)}~${eok(start + step * (i + 1))}`;
  // 최대 매매가가 몇 번째 칸의 어디쯤인지 (0~n)
  const markAt = Math.min(n, Math.max(0, (maxPrice - start) / step));
  // 칸 전체가 최대 매매가 안이면 초록 (맨 뒤 칸의 끝은 가장 비싼 거래)
  const inBudget = (i: number) => (i === n - 1 ? top : start + step * (i + 1)) <= maxPrice;
  const below = counts.reduce((a, c, i) => a + (inBudget(i) ? c : 0), 0);
  const every = n > 6 ? 2 : 1;
  const shown = hover ?? null;
  return (
    <div className="mt-4">
      <p className="flex items-center gap-0.5 text-sm font-bold">
        매매가 분포
        <Help term="매매가 분포">
          {!noBasis
            ? `초록 칸이 지금 최대 매매가(${won(maxPrice)}) 안의 가격대예요. 맨 앞·맨 뒤 칸은 그보다 싸거나 비싼 거래까지 세요.`
            : '가격대별 매매 건수예요. 계산기에 조건을 넣으면 최대 매매가 안의 가격대를 초록으로 칠해요. 맨 앞·맨 뒤 칸은 그보다 싸거나 비싼 거래까지 세요.'}
        </Help>
      </p>
      <p className="mt-0.5 min-h-5 text-[13px] text-mute tabular-nums" aria-live="polite">
        {shown !== null
          ? `${label(shown)} · ${counts[shown]}건 (${pct(counts[shown]! / total)})`
          : !noBasis
            ? `최대 매매가 ${won(maxPrice)} 이하 ${pct(share ?? below / total)}`
            : '계산기에 조건을 넣으면 살 수 있는 가격대를 초록으로 보여 줘요'}
      </p>
      <div className="relative mt-1">
        <ol
          className="flex h-20 items-end gap-0.5"
          aria-label="가격대별 매매 건수"
          // 터치는 손을 떼면 바로 leave가 와서 읽은 값이 사라지므로 마우스일 때만 지운다
          onPointerLeave={(e) => { if (e.pointerType === 'mouse') setHover(null); }}
        >
          {counts.map((c, i) => {
            const ok = inBudget(i);
            return (
              <li
                key={i}
                className="flex h-full flex-1 items-end"
                onPointerEnter={() => setHover(i)}
                onPointerDown={() => setHover(i)}
              >
                <span
                  aria-hidden
                  className={`w-full rounded-t ${ok ? 'bg-ok/70' : 'bg-mute/40'} ${hover === i ? 'outline outline-2 outline-ink' : ''}`}
                  style={{ height: `${Math.max(c ? 3 : 1, (c / max) * 72)}px` }}
                />
                <span className="sr-only">{`${label(i)} ${c}건`}</span>
              </li>
            );
          })}
        </ol>
        {maxPrice > start && markAt < n && (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 w-0.5 bg-ink"
            style={{ left: `calc(${(markAt / n) * 100}% - 1px)` }}
            title={`최대 매매가 ${won(maxPrice)}`}
          />
        )}
      </div>
      {/* 칸 경계 아래 가운데에 가격 */}
      <div aria-hidden className="num relative mt-1 h-4 text-xs text-mute">
        {counts.map((_, i) =>
          i > 0 && i % every === 0 ? (
            <span key={i} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${(i / n) * 100}%` }}>
              {eok(start + step * i)}
            </span>
          ) : null,
        )}
      </div>
    </div>
  );
}

/** 받침이 있으면 '은', 없으면 '는' */
const eunNeun = (w: string) => {
  const c = w.charCodeAt(w.length - 1) - 0xac00;
  return c >= 0 && c < 11172 && c % 28 !== 0 ? '은' : '는';
};
/** '12월 9일 13:05' (한국 시간) */
const asOfLabel = (iso: string) =>
  new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
const pct = (x: number) => `${Math.round(x * 100)}%`;
// 숫자와 ㎡ 사이에서 줄이 바뀌지 않게 낱말 이음(U+2060)을 넣는다
/** '26.12.27 · 59.9㎡ · 12층 · 도곡동'. 좁으면 항목 사이에서만 줄이 바뀌고, 가운뎃점이 줄 맨 앞에 오지 않는다 */
const Dots = ({ items }: { items: string[] }) =>
  items.map((x, i) => (
    <Fragment key={i}>
      <span className="whitespace-nowrap">{x}{i < items.length - 1 ? ' ·' : ''}</span>{' '}
    </Fragment>
  ));
const m2 = (a: number) => `${a.toFixed(a < 100 ? 1 : 0)}\u2060㎡`;

/** 이 가격·면적으로 사면: 남거나 모자라는 현금(+면 남음), 월 상환액, 기본 조건으로 되는 정책대출 이름 */
export type Evaluate = (price: number, areaM2: number, seoul: boolean) => { cashGap: number; monthly: number; policy: string[] };


type Place = { province: 'seoul' | 'gyeonggi'; district: string };
const GU_OPTIONS: Array<[string, string]> = [
  ...SEOUL_DISTRICTS.map((d) => [`seoul|${d.name}`, `서울 ${d.name}`] as [string, string]),
  ...GYEONGGI_DISTRICTS.map((d) => [`gyeonggi|${d.name}`, `경기 ${d.name}`] as [string, string]),
];
/** 구 코드로 지도에 있는 구 찾기 */
const placeOfCode = (code: string): Place | null => {
  const s = SEOUL_DISTRICTS.find((d) => d.code === code);
  if (s) return { province: 'seoul', district: s.name };
  const g = GYEONGGI_DISTRICTS.find((d) => d.code === code);
  return g ? { province: 'gyeonggi', district: g.name } : null;
};
/** 처음 볼 구: 계산기에 넣어 둔 지역 (서울·경기 지도에 있는 곳이면), 없으면 강남구 */
function calcPlace(): Place {
  try {
    const s = JSON.parse(localStorage.getItem('homeready.calculator.v2') ?? 'null') as { province?: string; district?: string } | null;
    const p = s?.province === 'seoul' || s?.province === 'gyeonggi' ? s.province : null;
    const list = p === 'seoul' ? SEOUL_DISTRICTS : GYEONGGI_DISTRICTS;
    if (p && s?.district && list.some((d) => d.name === s.district)) return { province: p, district: s.district };
  } catch {
    /* 무시 */
  }
  return { province: 'seoul', district: '강남구' };
}
const PLACE_KEY = 'homeready.map.gu.v1';
/** 기억해 둔 구, 없으면 계산기 지역 */
function storedPlace(): Place {
  try {
    const s = JSON.parse(localStorage.getItem(PLACE_KEY) ?? 'null') as Partial<Place> | null;
    if (s && (s.province === 'seoul' || s.province === 'gyeonggi') && (s.province === 'seoul' ? SEOUL_DISTRICTS : GYEONGGI_DISTRICTS).some((d) => d.name === s.district))
      return { province: s.province, district: s.district! };
  } catch {
    /* 무시 */
  }
  return calcPlace();
}
/** 계산기 지역을 맞추는 시군구 전체 이름 */
const fullPlace = (p: Place) => `${p.province === 'seoul' ? '서울특별시' : '경기도'} ${p.district}`;

/** 시세 지도의 아파트·빌라: 카카오 지도(또는 구별 색칠 지도), 관심 단지, 전체 찾기, 구 시세 */
export function MarketPanel({ type: houseType, onType, leading, available, kakaoJsKey, maxPrice, annualIncome, evaluate, onUsePrice, onUseRent }: {
  type: HouseType;
  onType: (t: HouseType) => void;
  /** 집 종류 토글 (아파트·빌라·분양) */
  leading: React.ReactNode;
  /** 실거래가 자료(DB·API 키)가 있는지 */
  available: boolean;
  kakaoJsKey: string | null;
  /** 계산기 조건의 연소득 (조건이 없으면 null) */
  annualIncome: number | null;
  evaluate: Evaluate;
  /** 계산기에 저장된 조건으로 살 수 있는 최대 매매가 (없으면 0) */
  maxPrice: number;
  onUsePrice: (t: Trade, place?: string, jeonse?: number) => void;
  /** 전월세 거래로 전세(월세) vs 매수 비교. estimatedFromRatio: 같은 단지 매매가가 없어 구 전세가율로 매매가를 어림했으면 그 비율 */
  onUseRent: (r: Rent, salePrice: number | null, type: HouseType, estimatedFromRatio: number | undefined, place: string) => void;
}) {
  const [colorByPicked, setColorBy] = useState<ColorBy>('share');
  const [mapBand, setMapBand] = useState<AreaBand | 'all'>('all');
  const [months, setMonths] = useState<6 | 12>(6);
  // 볼 구: 기기에 기억하고, 처음이면 계산기 지역. 시세 지도는 상태를 받은 뒤 브라우저에서만 그려 처음부터 저장값을 읽는다
  // (처음 그릴 때 다른 구였다가 바뀌면 돌아왔을 때 다시 열 단지를 잃는다)
  const [sel, setSel] = useState<Place>(storedPlace);
  const { province, district } = sel;
  const setPlace = (p: Place) => {
    if (p.province === province && p.district === district) return;
    setSel(p);
    try {
      localStorage.setItem(PLACE_KEY, JSON.stringify(p));
    } catch {
      /* 저장 공간이 없으면 이번 화면에서만 */
    }
  };
  // 다른 화면에 갔다 와도 열어 둔 단지를 다시 연다 (같은 구일 때)
  const [focus, setFocusRaw] = useState<string | null>(() => (returnState.lastFocus?.district === district ? returnState.lastFocus.key : null));
  const setFocus = (key: string | null, inDistrict = district) => {
    returnState.lastFocus = key ? { district: inDistrict, key } : null;
    setFocusRaw(key);
  };
  // 목록·관심 단지·전체 찾기에서 연 경우: 같은 단지를 다시 눌러도 다시 열고 그 카드로 내려간다
  const [openSeq, setOpenSeq] = useState(0);
  const openComplex = (key: string, inDistrict = district) => {
    setFocus(key, inDistrict);
    returnState.pendingScroll = true;
    setOpenSeq((n) => n + 1);
  };
  // 구가 바뀌면 전에 연 단지는 닫는다
  useEffect(() => {
    if (returnState.lastFocus && returnState.lastFocus.district !== district) setFocus(null);
  }, [district]); // 구가 바뀔 때만
  const [watch, setWatch] = useWatchlist();
  // 지도 단지 카드에서 담은 관심 단지 (아파트)
  const [mapWatch, setMapWatch] = useStored<Watched[]>('homeready.apt.watch.v1', [], isWatched);
  const [mapFocus, setMapFocus] = useState<{ item: Item; seq: number } | null>(null);
  const [area, setArea] = useState<'seoul' | 'gyeonggi'>(province);
  useEffect(() => setArea(province), [province]);
  const houseLabel = houseType === 'villa' ? '빌라(연립·다세대)' : '아파트';
  const places = area === 'seoul' ? SEOUL_DISTRICTS : GYEONGGI_DISTRICTS;
  const mapSize = area === 'seoul' ? SEOUL_MAP : CAPITAL_MAP;
  const lawd = LAWD_CODES[district];
  // 카카오 키가 있으면 카카오 지도(구→동→단지)를 먼저 보여 주고, 구별 색칠 지도로 바꿀 수 있다
  const [viewPicked, setView] = useStored<'kakao' | 'svg'>('homeready.map.mode.v1', 'kakao');
  const [sdkFailed, setSdkFailed] = useState(false);
  const view = kakaoJsKey && !sdkFailed ? viewPicked : 'svg';
  const overview = useJson<{ months: number; districts: DistrictOverview[]; partial?: boolean }>(available ? `/api/market/overview?months=3&region=${area}${typeQ(houseType)}` : null);
  const detail = useJson<DetailData>(lawd && available ? `/api/market/${lawd}?months=${months}${typeQ(houseType)}` : null);
  const watchHere = watch.filter((w) => watchType(w) === houseType);
  /** 구별 자료를 기다리는 중: 고르기·범례·순위 자리를 미리 잡아 지도가 내려앉지 않게 한다 */
  const waiting = overview?.state === 'loading';
  const noKey = !available || overview?.state === 'no_key' || detail?.state === 'no_key';
  const byCode = useMemo(
    () => new Map(overview?.state === 'ok' ? overview.data.districts.map((d) => [d.code, d] as const) : []),
    [overview],
  );

  // 전월세 자료가 없는 지역으로 바꾸면 전세 색칠은 다른 값으로 돌린다. 계산기 조건이 없으면 '살 수 있는 비율'은 못 쓴다
  const hasShare = maxPrice > 0;
  const hasJeonse = [...byCode.values()].some((d) => d.jeonse && d.jeonse.count > 0);
  const hasRatio = [...byCode.values()].some((d) => d.jeonse && d.jeonse.pairs >= 3);
  const hasChange = [...byCode.values()].some((d) => d.change && d.change.pairs >= CHANGE_MIN_PAIRS);
  const colorBy: ColorBy =
    (colorByPicked === 'share' && !hasShare) || (colorByPicked === 'jeonse' && !hasJeonse) || (colorByPicked === 'jeonseRatio' && !hasRatio) || (colorByPicked === 'change' && !hasChange)
      ? hasShare ? 'share' : 'perPyeong'
      : colorByPicked;
  const values = useMemo(() => {
    const out = new Map<string, number>();
    for (const [code, d] of byCode) {
      if (colorBy === 'jeonse') {
        const j = mapBand === 'all' ? d.jeonse : d.jeonse?.bands[mapBand];
        if (j && j.count > 0) out.set(code, j.median);
        continue;
      }
      if (colorBy === 'change') {
        // 같은 단지·면적끼리 비교해 면적대와 상관없이 지역 전체 값
        if (d.change && d.change.pairs >= CHANGE_MIN_PAIRS) out.set(code, d.change.pct);
        continue;
      }
      if (colorBy === 'jeonseRatio') {
        // 전세가율은 같은 단지·면적 짝으로 구해 면적대와 상관없이 지역 전체 값
        if (d.jeonse && d.jeonse.pairs >= 3) out.set(code, d.jeonse.ratio);
        continue;
      }
      const x = mapBand === 'all' ? d : d.bands?.[mapBand];
      if (!x || x.count === 0) continue;
      out.set(code, colorBy === 'share' ? shareAtOrBelow(x.q, maxPrice) : x.medianPerPyeong);
    }
    return out;
  }, [byCode, colorBy, maxPrice, mapBand]);
  // 평당가는 구간을 데이터 분위로 나눈다, 비율은 0~100%를 고르게
  const cuts = useMemo(() => {
    if (colorBy === 'share') return Array.from({ length: BINS - 1 }, (_, i) => (i + 1) / BINS);
    if (colorBy === 'change') return CHANGE_CUTS;
    const q = quantiles([...values.values()], BINS);
    return q.slice(1, BINS);
  }, [colorBy, values]);
  const binOf = (v: number) => cuts.filter((c) => v >= c).length;
  const fillVar = colorBy === 'share' ? 'var(--color-ok)' : colorBy === 'perPyeong' ? 'var(--color-brick)' : 'var(--color-warn)';
  /** 칸 색과 진하기. 가격 변화는 내림(파랑)·보합(회색)·오름(빨강) */
  const paint = (bin: number): [string, number] => (colorBy === 'change' ? CHANGE_PAINT[bin]! : [fillVar, 0.24 + bin * 0.17]);
  const fmt = (v: number) => (colorBy === 'change' ? signedPct(v) : colorBy === 'share' || colorBy === 'jeonseRatio' ? pct(v) : won(v));
  const legend = cuts.length
    ? colorBy === 'change'
      ? CHANGE_LEGEND
      : colorBy === 'share'
      ? ['20% 미만', '20~40%', '40~60%', '60~80%', '80% 이상']
      : [`${fmt(cuts[0]!)} 미만`, ...cuts.slice(0, -1).map((c, i) => `${fmt(c)}~${fmt(cuts[i + 1]!)}`), `${fmt(cuts[cuts.length - 1]!)} 이상`]
    : [];

  const [allRanks, setAllRanks] = useState(false);
  const ranking = places.filter((d) => values.has(d.code))
    .map((d) => ({ d, v: values.get(d.code)! }))
    .sort((a, b) => b.v - a.v);
  // 비율은 100%를 꽉 찬 막대로 (28%가 꽉 차 보이지 않게), 나머지는 1위를 기준으로
  const rankMax = Math.max(colorBy === 'share' || colorBy === 'jeonseRatio' ? 1 : 1e-9, ...ranking.map((r) => Math.abs(r.v)));
  const selected = places.find((d) => d.name === district && province === area);
  const toDetail = () =>
    // 휴대폰처럼 구 시세가 화면 아래에 있으면 그쪽으로 내려 준다
    requestAnimationFrame(() => {
      const el = document.getElementById('market-detail-anchor');
      if (el && el.getBoundingClientRect().top > window.innerHeight * 0.8) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  const pick = (name: string) => {
    setPlace({ province: area, district: name });
    toDetail();
  };
  // 지도 핀(구·동)이나 단지를 고르면 아래 구 시세도 그 구로
  const onGu = (code: string) => {
    const p = placeOfCode(code);
    if (p) setPlace(p);
  };
  const place = fullPlace(sel);

  // 관심 단지: 지도 카드에서 담은 것(아파트)과 구 시세 단지 찾기에서 담은 것(빌라 포함)을 한 목록으로
  const onMap = (m: Watched, c: { dong: string; aptName: string }) => m.lawd === lawd && m.dong === c.dong && m.name === c.aptName;
  const sameAsMap = (w: Watch) => mapWatch.some((m) => m.lawd === w.lawd && m.dong === w.dong && m.name === w.aptName);
  const listWatch = watch.filter((w) => !sameAsMap(w));
  const watchCount = mapWatch.length + listWatch.length;
  const openMapWatch = (w: Watched) => {
    if (houseType !== 'apt') onType('apt');
    if (w.lawd) onGu(w.lawd);
    if (kakaoJsKey && !sdkFailed) {
      setView('kakao');
      setMapFocus({ item: w, seq: Date.now() });
    } else if (w.lawd) {
      // 카카오 지도가 없으면 구 시세의 단지 카드로
      const p = placeOfCode(w.lawd);
      if (p) openComplex(`${w.dong}|${w.name}`, p.district);
    }
  };

  // 단지 페이지의 '지도에서 보기'로 왔으면 그 단지 카드를 연다
  useEffect(() => {
    try {
      const it: unknown = JSON.parse(sessionStorage.getItem(FOCUS_KEY) ?? 'null');
      sessionStorage.removeItem(FOCUS_KEY);
      if (isWatched(it)) openMapWatch(it as Watched);
    } catch {
      /* 저장소를 못 쓰면 지도만 */
    }
    // 처음 열 때 한 번만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = (group: string, items: ReadonlyArray<readonly [string, string]>, value: string, onPick: (k: string) => void) => (
    <div className="mb-2 flex flex-none gap-1 rounded-lg bg-stone p-1" role="group" aria-label={group}>
      {items.map(([k, label]) => (
        <button
          key={k}
          type="button"
          aria-pressed={value === k}
          onClick={() => onPick(k)}
          className={`min-h-10 rounded-md px-2 text-sm min-[360px]:px-3 ${value === k ? 'bg-panel font-bold shadow-sm' : 'text-mute hover:text-ink'}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
  // 카카오 지도를 못 불러왔으면 구별 색칠로 보여 주고, '지도'를 누르면 다시 불러 본다
  const viewToggle = kakaoJsKey
    ? toggle('지도 종류', [['kakao', '지도'], ['svg', '구별 색칠']], view, (k) => {
        if (k === 'kakao') setSdkFailed(false);
        if (k !== view) track('view', `map:${k}`);
        setView(k as 'kakao' | 'svg');
      })
    : null;

  return (
    <div className="grid gap-6">
      <div>
        {view === 'kakao' && kakaoJsKey ? (
          // 카카오 지도를 못 불러오면 구별 색칠 지도로 바꾼다
          <KakaoMarketMap
            jsKey={kakaoJsKey}
            type={houseType}
            maxPrice={maxPrice}
            tall
            search
            leading={<>{leading}{viewToggle}</>}
            onUsePrice={onUsePrice}
            onSdkError={() => setSdkFailed(true)}
            watch={mapWatch}
            setWatch={setMapWatch}
            focus={mapFocus}
            onFocusDone={() => setMapFocus(null)}
            onGu={onGu}
            corner={
              <button
                type="button"
                onClick={() => document.getElementById('market-detail-anchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                className="min-h-10 rounded-lg border border-line bg-panel px-3 text-sm font-bold shadow-md"
              >
                {district} 시세 ↓
              </button>
            }
          />
        ) : (
        <>
        <div className="flex flex-wrap items-start gap-x-3">
          {leading}
          {viewToggle}
          {toggle('지역', [['seoul', '서울'], ['gyeonggi', '경기 규제지역']], area, (k) => { setArea(k as 'seoul' | 'gyeonggi'); setAllRanks(false); })}
        </div>
        {waiting && (
          <div className="mt-1 flex animate-pulse flex-wrap gap-3 motion-reduce:animate-none" aria-hidden>
            {['w-44', 'w-40'].map((w) => (
              <div key={w} className={`${w} pt-7`}>
                <div className="h-11 rounded-lg bg-panel" />
              </div>
            ))}
          </div>
        )}
        {overview?.state === 'ok' && (
          <div className="mt-1 flex flex-wrap gap-3">
            <div className="w-44">
              <Select
                id="market-color"
                label="색으로 보기"
                value={colorBy}
                options={[
                  ...(hasShare ? ([['share', '살 수 있는 비율']] as Array<[ColorBy, string]>) : []),
                  ['perPyeong', '평당 가격'],
                  ...(hasJeonse ? ([['jeonse', '전세 중앙값']] as Array<[ColorBy, string]>) : []),
                  ...(hasRatio ? ([['jeonseRatio', '전세가율']] as Array<[ColorBy, string]>) : []),
                  ...(hasChange ? ([['change', '최근 가격 변화']] as Array<[ColorBy, string]>) : []),
                ]}
                onChange={setColorBy}
              />
            </div>
            {colorBy !== 'jeonseRatio' && colorBy !== 'change' && (
            <div className="w-40">
              <Select
                id="market-map-band"
                label="면적"
                value={mapBand}
                options={[['all', '전체'], ['small', '60㎡ 이하'], ['mid', '60~85㎡'], ['large', '85㎡ 초과']]}
                onChange={setMapBand}
              />
            </div>
            )}
          </div>
        )}
        {overview?.state === 'ok' && colorBy === 'change' && (
          <p className="mt-1 flex items-center gap-0.5 text-sm text-mute">
            같은 단지·같은 면적의 첫 달과 그 뒤 거래를 비교한 변화
            <Help term="최근 가격 변화">
              {`같은 단지·같은 면적끼리 비교해서, 비싼 단지 거래가 한 달에 몰려도 덜 튀어요. 비교한 곳이 ${CHANGE_MIN_PAIRS}곳 미만인 지역은 비워 둬요.`}
            </Help>
          </p>
        )}
        {(waiting || overview?.state === 'ok') && colorBy === 'share' && (
          <p className="mt-1 text-sm text-mute">
            최근 3개월 {mapBand === 'all' ? '' : `${AREA_BANDS[mapBand].short} `}거래 중 내 최대 매매가(<b className="num text-ink">{won(maxPrice)}</b>) 이하인 비율
          </p>
        )}
        <div className="mt-3 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div>
        <svg
          viewBox={`0 0 ${mapSize.width} ${mapSize.height}`}
          className={`w-full ${area === 'seoul' ? 'max-w-[680px]' : 'max-w-[560px]'}`}
          role="group"
          aria-label={area === 'seoul' ? '서울 구 지도' : '경기 규제지역 지도'}
        >
          {area === 'gyeonggi' && (
            <g aria-hidden pointerEvents="none">
              <path d={CAPITAL_CONTEXT} fill="none" stroke="var(--color-line)" strokeWidth={1} strokeLinejoin="round" />
              <path d={CAPITAL_SEOUL} fill="var(--color-line)" fillOpacity={0.35} stroke="var(--color-line)" strokeWidth={1} strokeLinejoin="round" />
            </g>
          )}
          {places.map((d) => {
            const v = values.get(d.code);
            const o = byCode.get(d.code);
            const on = d === selected;
            const desc =
              v === undefined || !o
                ? d.name
                : colorBy === 'share'
                  ? `${d.name}, 살 수 있는 거래 ${pct(v)}, 거래 ${o.count}건`
                  : colorBy === 'perPyeong'
                    ? `${d.name}, 평당 ${won(v)}, 거래 ${o.count}건`
                    : colorBy === 'jeonse'
                      ? `${d.name}, 전세 중앙값 ${won(v)}, 전세 ${o.jeonse?.count ?? 0}건`
                      : colorBy === 'change'
                        ? `${d.name}, 같은 단지·면적 가격 변화 ${signedPct(v)} (${o.change?.pairs ?? 0}곳 비교)`
                        : `${d.name}, 전세가율 ${pct(v)}`;
            return (
              <g
                key={d.code}
                role="button"
                tabIndex={0}
                aria-label={desc}
                aria-pressed={on}
                onClick={() => pick(d.name)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    pick(d.name);
                  }
                }}
                className="group cursor-pointer outline-none [&:focus-visible>path]:stroke-ink [&:focus-visible>path]:[stroke-width:4]"
              >
                <title>{desc}</title>
                <path d={d.d} fill="var(--color-panel)" stroke="none" />
                <path
                  d={d.d}
                  fill={v === undefined ? 'transparent' : paint(binOf(v))[0]}
                  fillOpacity={v === undefined ? 0 : paint(binOf(v))[1]}
                  stroke={on ? 'var(--color-ink)' : 'var(--color-line)'}
                  strokeWidth={on ? 4 : 1.5}
                  strokeLinejoin="round"
                  className="transition-[stroke] group-hover:stroke-ink"
                />
              </g>
            );
          })}
          {/* 선택한 구 테두리가 이웃에 가리지 않게 맨 위에 다시 그린다 */}
          {selected && <path d={selected.d} fill="none" stroke="var(--color-ink)" strokeWidth={4} strokeLinejoin="round" pointerEvents="none" />}
          {area === 'gyeonggi' && (
            <text x={CAPITAL_SEOUL_LABEL.x} y={CAPITAL_SEOUL_LABEL.y} textAnchor="middle" aria-hidden pointerEvents="none" className="fill-mute text-[30px] font-bold">
              서울
            </text>
          )}
          {places.map((d) => (
            <text
              key={d.code}
              x={d.cx}
              y={d.cy}
              textAnchor="middle"
              dominantBaseline="central"
              pointerEvents="none"
              aria-hidden
              className="fill-ink text-[24px] font-bold max-sm:text-[30px]"
              style={{ paintOrder: 'stroke', stroke: 'var(--color-panel)', strokeWidth: 4, strokeOpacity: 0.85 }}
            >
              {shortName(d.name)}
            </text>
          ))}
        </svg>
        {waiting && (
          <p className="mt-3 min-h-7 text-sm text-mute" role="status">{area === 'seoul' ? '서울 25개 구' : '경기 규제지역'} 실거래가를 모으는 중…</p>
        )}
        {overview?.state === 'ok' && legend.length > 0 && (
          (colorBy === 'share' || colorBy === 'change' || colorBy === 'jeonseRatio') ? (
          // 말이 짧은 범례는 이어진 띠로 (다섯 번째만 다음 줄로 떨어지지 않게)
          <ul className="mt-3 grid max-w-lg grid-cols-5 gap-0.5 text-center text-[12px] leading-tight text-mute" aria-label="색 범례">
            {legend.map((l, i) => (
              <li key={l}>
                <span className="mb-1 block h-2 rounded-sm" style={{ background: paint(i)[0], opacity: paint(i)[1] }} aria-hidden />
                <span className="num whitespace-normal">{l}</span>
              </li>
            ))}
          </ul>
          ) : (
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-mute" aria-label="색 범례">
            {legend.map((l, i) => (
              <li key={l} className="flex items-center gap-1.5">
                <span className="inline-block size-3 rounded-sm" style={{ background: paint(i)[0], opacity: paint(i)[1] }} aria-hidden />
                <span className="num">{l}</span>
              </li>
            ))}
          </ul>
          )
        )}
        </div>
        {waiting && (
          <div className="animate-pulse motion-reduce:animate-none" aria-hidden>
            <div className="h-5 w-36 rounded bg-panel" />
            <div className="mt-1">
              {places.slice(0, area === 'seoul' ? 8 : undefined).map((d) => (
                <div key={d.code} className="flex h-11 items-center px-1.5">
                  <div className="h-3 w-full rounded bg-panel" />
                </div>
              ))}
            </div>
            {area === 'seoul' && <div className="mt-1 h-11" />}
          </div>
        )}
        {ranking.length > 0 && (
          <div>
            <p className="text-sm font-bold">{RANK_TITLE[colorBy]}{area === 'seoul' ? '구' : '곳'}</p>
            <ol id="gu-ranking" className="mt-1">
              {(allRanks || area === 'gyeonggi' ? ranking : ranking.slice(0, 8)).map(({ d, v }, i) => (
                <li key={d.code}>
                  <button
                    type="button"
                    onClick={() => pick(d.name)}
                    aria-current={d === selected ? 'true' : undefined}
                    className={`flex min-h-11 w-full items-center gap-2 rounded-md px-1.5 text-left text-sm hover:bg-stone ${d === selected ? 'font-bold' : ''}`}
                  >
                    <span className="num w-5 text-right text-[12px] text-mute">{i + 1}</span>
                    <span className={`flex-none ${area === 'seoul' ? 'w-16' : 'w-28'}`}>{d.name}</span>
                    <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-line" aria-hidden>
                      <span
                        className="block h-full rounded-full"
                        style={{ width: `${(Math.abs(v) / rankMax) * 100}%`, background: colorBy === 'change' ? (v < 0 ? 'var(--color-down)' : 'var(--color-brick)') : fillVar }}
                      />
                    </span>
                    <span className="num w-[72px] text-right text-[13px]">{fmt(v)}</span>
                  </button>
                </li>
              ))}
            </ol>
            {!allRanks && area === 'seoul' && (
              <button type="button" onClick={() => { setAllRanks(true); focusNext('#gu-ranking li:nth-child(9) button'); }} className="mt-1 min-h-11 px-1.5 text-sm text-mute underline underline-offset-4">
                25개 구 모두 보기
              </button>
            )}
          </div>
        )}
        </div>
        {noKey && (
          <p className="mt-2 text-sm text-mute" role="status">
            실거래가 데이터는 아직 준비 중이에요. 지도로 지역만 고를 수 있어요.
          </p>
        )}
        {overview?.state === 'ok' && overview.data.partial && (
          <p className="mt-2 text-sm text-warn" role="status">일부 지역 자료를 받지 못해 빈칸으로 보여요. 잠시 뒤 다시 열면 채워져요.</p>
        )}
        {overview?.state === 'error' && (
          <Retry className="mt-2 text-warn" onRetry={() => overview.retry?.()}>
            {houseType === 'villa' ? '빌라 실거래가를 불러오지 못했어요. 연립다세대 실거래가 API 활용 신청이 안 됐거나 잠시 막힌 것일 수 있어요.' : '실거래가를 불러오지 못했어요.'}
          </Retry>
        )}
        </>
        )}

      </div>


      {/* 지도 아래: 흰 패널 안에 (계산기에 있을 때처럼 글자 대비를 지키게). 첫 칸은 위 구분선 없이 */}
      <div className="grid gap-6 rounded-2xl border border-line bg-panel p-3 min-[360px]:p-4 sm:p-5 [&>*:first-child]:border-t-0 [&>*:first-child]:pt-0">
      {watchCount > 0 && (
        <section className="border-t border-line pt-5" aria-label={`관심 단지 ${watchCount}곳`}>
          <h2 className="flex items-center gap-0.5 text-base font-bold">
            관심 단지 <span className="ml-1 text-sm font-normal text-mute">{watchCount}곳</span>
            <Help term="관심 단지">지도의 단지 카드나 아래 구 시세의 단지 찾기에서 ☆를 누르면 여기 모여요.</Help>
          </h2>
          <ul className="mt-1 divide-y divide-line">
            {mapWatch.map((w) => (
              <MapWatchRow
                key={w.id}
                w={w}
                maxPrice={maxPrice}
                onOpen={() => openMapWatch(w)}
                onRemove={() => {
                  if (!okToUnwatch(watch.find((x) => x.lawd === w.lawd && x.dong === w.dong && x.aptName === w.name))) return;
                  focusNext('[aria-label^="관심 단지에서 빼기"]');
                  setMapWatch(mapWatch.filter((x) => x.id !== w.id));
                  if (watch.some((x) => x.lawd === w.lawd && x.dong === w.dong && x.aptName === w.name)) setWatch(watch.filter((x) => !(x.lawd === w.lawd && x.dong === w.dong && x.aptName === w.name)));
                }}
              />
            ))}
            {listWatch.map((w) => (
              <WatchRow
                key={`${watchType(w)}:${w.key}`}
                w={w}
                maxPrice={maxPrice}
                onOpen={(x) => {
                  onType(watchType(x));
                  setPlace({ province: x.province, district: x.district });
                  openComplex(x.key, x.district);
                }}
                onRemove={(x) => {
                  if (!okToUnwatch(x)) return;
                  setWatch(watch.filter((y) => y !== x));
                  focusNext('[aria-label^="관심 단지에서 빼기"]');
                }}
              />
            ))}
          </ul>
        </section>
      )}

      {/* 카카오 지도의 검색은 아파트 단지 이름·동만: 빌라와 구별 색칠 지도에서는 전체 찾기 */}
      {available && (houseType === 'villa' || view === 'svg') && (
        <SearchAll
          houseType={houseType}
          maxPrice={maxPrice}
          onOpen={(h) => {
            const p = placeOfCode(h.code);
            if (!p) return;
            setArea(p.province);
            setPlace(p);
            openComplex(complexId(h), p.district);
            // 자료가 이미 있으면 단지 카드가 스스로 내려가고, 아직 불러오는 중이면 구 시세로 간다
            requestAnimationFrame(() => {
              if (!document.getElementById('complex-card')) document.getElementById('market-detail-anchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
          }}
        />
      )}

      <section className="border-t border-line pt-5" aria-label="구 시세">
        <div id="market-detail-anchor" className="scroll-mt-4" />
        <div className="mb-3 w-full max-w-64">
          <Select id="market-gu" label="구 시세" value={`${province}|${district}`} options={GU_OPTIONS} onChange={(v) => { const [p, n] = v.split('|'); setArea(p as Place['province']); setPlace({ province: p as Place['province'], district: n! }); }} />
        </div>
        <DistrictDetail
          name={district}
          province={province}
          lawd={lawd}
          key={houseType}
          load={detail}
          change={(detail?.state === 'ok' ? detail.data.change : undefined) ?? (lawd ? byCode.get(lawd)?.change : undefined)}
          houseLabel={houseLabel}
          months={months}
          onMonths={setMonths}
          annualIncome={annualIncome}
          evaluate={evaluate}
          maxPrice={maxPrice}
          onUsePrice={(t) => onUsePrice(t, place)}
          onUseRent={(r, p, est) => onUseRent(r, p, houseType, est, place)}
          focus={focus}
          openSeq={openSeq}
          onFocus={(key) => openComplex(key)}
          onPick={(key) => setFocus(key)}
          watch={watchHere}
          mapWatched={(c) => houseType === 'apt' && mapWatch.some((m) => onMap(m, c))}
          watchFull={watch.length >= WATCH_MAX}
          onToggleWatch={(c) => {
            if (!lawd) return;
            const key = complexId(c);
            const same = (x: Watch) => watchType(x) === houseType && sameComplex(x.key, c);
            const mine = watch.find(same);
            // 지도 카드에서 담은 것은 그쪽 목록에서도 함께 뺀다
            const mapped = houseType === 'apt' && mapWatch.some((m) => onMap(m, c));
            if (mine || mapped ? !okToUnwatch(mine) : watch.length >= WATCH_MAX) return;
            if (mapped) setMapWatch(mapWatch.filter((m) => !onMap(m, c)));
            setWatch(
              mine || mapped
                ? watch.filter((x) => !same(x))
                : [...watch, { key, lawd, province, district, aptName: c.aptName, dong: c.dong, ...(houseType === 'villa' ? { type: houseType } : {}), base: baseOf(c) }],
            );
          }}
        />
      </section>
      </div>
    </div>
  );
}

function DistrictDetail({ name, province, lawd, load, change, houseLabel, months, onMonths, annualIncome, evaluate, maxPrice, onUsePrice, onUseRent, focus, openSeq, onFocus, onPick, watch, mapWatched, watchFull, onToggleWatch }: {
  name: string;
  province: Province;
  lawd: string | undefined;
  load: Load<DetailData> | null;
  /** 지도 '최근 가격 변화'와 같은 값 (같은 단지·면적끼리 비교, 최근 3개월) */
  change?: { pct: number; pairs: number };
  houseLabel: string;
  months: 6 | 12;
  onMonths: (m: 6 | 12) => void;
  /** 계산기 조건의 연소득 (조건이 없으면 null) */
  annualIncome: number | null;
  evaluate: Evaluate;
  maxPrice: number;
  onUsePrice: (t: Trade) => void;
  onUseRent?: (r: Rent, salePrice: number | null, estimatedFromRatio?: number) => void;
  focus: string | null;
  onFocus: (key: string) => void;
  openSeq: number;
  /** 단지 찾기 안에서 고르거나 닫은 것 (스크롤 없이 기억만) */
  onPick: (key: string | null) => void;
  watch: Watch[];
  /** 지도 카드에서 담은 단지인지 */
  mapWatched: (c: Complex) => boolean;
  /** 관심 단지가 꽉 차 더 담을 수 없는지 */
  watchFull: boolean;
  onToggleWatch: (c: Complex) => void;
}) {
  const [band, setBand] = useState<AreaBand | 'all'>('all');
  const [more, setMore] = useState(false);
  if (!lawd) {
    return (
      <p className="text-sm text-mute">
        {province !== 'seoul' && province !== 'gyeonggi'
          ? '실거래가는 서울과 경기 규제지역만 볼 수 있어요. 위에서 구를 골라 보세요.'
          : !name
          ? '위에서 구를 고르면 단지별 실거래가를 볼 수 있어요.'
          : `${name}${eunNeun(name)} 아직 실거래가를 지원하지 않아요. 서울 25개 구와 경기 규제지역을 볼 수 있어요.`}
      </p>
    );
  }
  if (!load || load.state === 'no_key') return null;
  if (load.state === 'loading')
    return (
      <div>
        <p className="text-sm text-mute">{name} 실거래가를 불러오는 중…</p>
        {/* 면적별 카드 세 장과 그래프 자리 */}
        <div aria-hidden className="mt-3 grid animate-pulse gap-2 motion-reduce:animate-none sm:grid-cols-3">
          {[0, 1, 2].map((i) => <div key={i} className="h-24 rounded-xl bg-stone" />)}
          <div className="h-40 rounded-xl bg-stone sm:col-span-3" />
        </div>
      </div>
    );
  if (load.state === 'error') return <Retry className="text-warn" onRetry={() => load.retry?.()}>{name} 실거래가를 불러오지 못했어요.</Retry>;

  const s = load.data.summary;
  const j = load.data.jeonse ?? null;
  const unit = houseLabel === '아파트' ? '단지' : '건물';
  const inBand = (m2: number) => band === 'all' || (m2 > AREA_BANDS[band].min && m2 <= AREA_BANDS[band].max);
  // 면적을 고르면 최근 30건 안에서 거르지 않고, 그 면적의 거래 전체에서 최근 30건을 본다
  const recent: Trade[] =
    band === 'all' || !load.data.complexes
      ? s.recent.filter((t) => inBand(t.areaM2))
      : load.data.complexes
          .flatMap((c) => c.trades.filter((t) => inBand(t[1])).map(([date, areaM2, floor, price]) => ({ aptName: c.aptName, dong: c.dong, buildYear: c.buildYear, jibun: '', date, areaM2, floor, price })))
          .sort((a, b) => b.date.localeCompare(a.date) || b.price - a.price)
          .slice(0, 30);
  const shown = more ? recent : recent.slice(0, 5);
  const deals = load.data.complexes?.flatMap((c) => c.trades) ?? [];
  const shareUnder = deals.length ? deals.filter((t) => t[3] <= maxPrice).length / deals.length : undefined;
  const affordable = s.recent.length ? s.recent.filter((t) => t.price <= maxPrice).length / s.recent.length : 0;

  return (
    <section aria-labelledby="market-detail">
      <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id="market-detail" className="flex items-center gap-0.5 text-base font-bold">
        {name} {houseLabel === '아파트' ? '' : '빌라 '}최근 {load.data.months === 12 ? '1년' : `${load.data.months}개월`}
        <Help term="시세 요약">
          가격은 거래 금액의 중앙값이에요. 전용 60㎡는 보통 24평형, 85㎡는 34평형 정도예요. 평당 가격은 전용면적 기준이라 분양 광고의 공급 평당가보다 높게 나와요.
        </Help>
      </h2>
      <div className="flex gap-1 rounded-lg bg-stone p-1" role="group" aria-label="기간">
        {([6, 12] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={months === m}
            onClick={() => onMonths(m)}
            className={`min-h-10 rounded-md px-3 text-sm print:hidden ${months === m ? 'bg-panel font-bold shadow-sm' : 'text-mute hover:text-ink'}`}
          >
            {m === 6 ? '6개월' : '1년'}
          </button>
        ))}
      </div>
      </div>
      {s.count === 0 ? (
        <p className="mt-2 text-sm text-mute">이 기간에 신고된 {houseLabel} 매매가 없어요.</p>
      ) : (
        <>
          {/* 휴대폰에서는 면적대마다 한 줄, 넓은 화면에서는 세 칸 */}
          <ul className="mt-3 grid gap-2 sm:grid-cols-3 sm:gap-3" aria-label="면적대별 시세">
            {(Object.keys(AREA_BANDS) as AreaBand[]).map((b) => (
              <li key={b} className="min-w-0 rounded-xl border border-line px-3 py-2.5 sm:p-3">
                <div className="flex items-baseline justify-between gap-2 sm:block">
                  <p className="text-[13px] text-mute">
                    {AREA_BANDS[b].short}
                    <span className="num sm:hidden"> · {comma(s.bands[b].count)}건</span>
                  </p>
                  <p className="num text-[17px] font-extrabold sm:mt-1 sm:text-lg">{s.bands[b].count ? won(s.bands[b].median) : '–'}</p>
                </div>
                <p className="num hidden text-[12px] text-mute sm:block">{comma(s.bands[b].count)}건</p>
                <p className="mt-0.5 flex flex-wrap gap-x-3 text-[12px] text-mute sm:mt-1 sm:block">
                  {j && j.bands[b].count > 0 && <span className="num sm:block">전세 {won(j.bands[b].median)}</span>}
                  {j?.wolse && j.wolse.bands[b].count > 0 && (
                    <span className="num sm:block sm:whitespace-normal">월세 {won(j.wolse.bands[b].deposit)}/{won(j.wolse.bands[b].monthly)}</span>
                  )}
                  {annualIncome !== null && annualIncome > 0 && s.bands[b].count > 0 && (
                    <span className="num sm:block">매매가 = 연소득 {(s.bands[b].median / annualIncome).toFixed(1)}년치</span>
                  )}
                </p>
              </li>
            ))}
          </ul>
          {load.data.asOf && (
            <p className="mt-1 text-xs text-mute">
              국토교통부 자료 <time dateTime={load.data.asOf}>{asOfLabel(load.data.asOf)}</time>에 받음
            </p>
          )}
          {/* 항목마다 줄바꿈되지 않게 묶어 도움말 아이콘이 값과 떨어지지 않게 */}
          <ul className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-sm text-mute">
            <li className="whitespace-nowrap">거래 <b className="num text-ink">{comma(s.count)}</b>건</li>
            <li className="whitespace-nowrap">평당 <b className="num text-ink">{won(s.medianPerPyeong)}</b></li>
            {change && change.pairs >= CHANGE_MIN_PAIRS && (
              <li>
                최근 3개월 가격 변화 <b className={`num whitespace-nowrap ${change.pct > 0 ? 'text-brick' : change.pct < 0 ? 'text-down' : 'text-ink'}`}>{signedPct(change.pct)}</b> <span className="whitespace-nowrap">(같은 단지·면적 {change.pairs}곳)</span>
              </li>
            )}
            {j && j.pairs > 0 && (
              <li className="inline-flex items-center whitespace-nowrap">
                전세가율&nbsp;<b className={`num ${j.ratio >= 0.8 ? 'text-brick' : 'text-ink'}`}>{pct(j.ratio)}</b>
                <Help term="전세가율">
                  {`같은 단지·같은 면적의 전세 중앙값을 매매 중앙값으로 나눈 값이에요 (${j.pairs}쌍). 높을수록 매매가와 전세가 차이가 작아요.${j.ratio >= 0.8 ? ' 80%를 넘으면 집값이 조금만 내려도 보증금을 돌려받기 어려운 집(깡통전세)이 많을 수 있어 전세로 들어갈 때 특히 조심하세요.' : ''}`}
                </Help>
              </li>
            )}
            {j && (j.conversionPairs ?? 0) > 0 && (j.conversionPct ?? 0) > 0 && (
              <li className="inline-flex items-center whitespace-nowrap">
                전월세 전환율&nbsp;<b className="num text-ink">연 {j.conversionPct}%</b>
                <Help term="전월세 전환율">
                  {`같은 단지·같은 면적의 월세 계약 ${j.conversionPairs}건에서 (월세×12) ÷ (전세 − 월세 보증금)의 중앙값이에요. 전세보다 보증금을 1억 줄이면 월세가 약 ${won(Math.round((10_000 * (j.conversionPct ?? 0)) / 100 / 12))} 늘어요.`}
                </Help>
              </li>
            )}
          </ul>

          {load.data.signals && (load.data.signals.jumps.length > 0 || load.data.signals.volume) && (
            <div className="mt-3 border-l-[3px] border-brick bg-brick-soft px-3 py-2 text-sm" role="note">
              <p className="flex items-center gap-0.5 font-bold">
                눈에 띄는 변화
                <Help term="눈에 띄는 변화">{`같은 단지·같은 면적끼리 이번 달 가격이 직전 ${SIGNAL_RULES.priorMonths}개월보다 ${SIGNAL_RULES.jumpPct}% 넘게 달라진 동(비교한 곳이 ${SIGNAL_RULES.minSamples}곳 이상), 지난달 거래량이 평소보다 크게 많을 때 보여 줘요.`}</Help>
              </p>
              <ul className="mt-1 grid gap-0.5">
                {load.data.signals.volume && (
                  <li>
                    {Number(load.data.signals.volume.month.slice(5))}월 거래 {comma(load.data.signals.volume.count)}건, 평소(월 {comma(load.data.signals.volume.mean)}건)보다 크게 많아요
                  </li>
                )}
                {load.data.signals.jumps.slice(0, 5).map((x) => (
                  <li key={x.dong}>
                    {x.dong} 이번 달 {x.pct > 0 ? '+' : '−'}{Math.abs(x.pct)}% <span className="text-mute">(같은 단지·면적 {x.pairs}곳)</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {s.monthly.length >= 2 && (
            <div className="mt-4 lg:grid lg:grid-cols-2 lg:gap-x-8">
              <div className="min-w-0">
              <p className="text-sm font-bold">월별 평당 가격</p>
              <LineChart
                height={160}
                fit
                dots
                hideLegend
                xLabels={s.monthly.map((m) => `${Number(m.month.slice(5))}월`)}
                format={won}
                series={[{ label: '평당 중앙값', values: s.monthly.map((m) => m.medianPerPyeong), color: 'var(--color-brick)', area: true }]}
              />
              </div>
              <div className="min-w-0 lg:-mt-3">
              <VolumeBars monthly={s.monthly} months={load.data.months} />
              {s.hist && <PriceHist hist={s.hist} share={shareUnder} maxPrice={maxPrice} noBasis={annualIncome === null} />}
              </div>
            </div>
          )}

          <div className="lg:grid lg:grid-cols-2 lg:gap-x-8">
          {load.data.complexes && load.data.complexes.length > 0 && (
            <AffordableList complexes={load.data.complexes} maxPrice={maxPrice} noBasis={annualIncome === null} evaluate={(p, a) => evaluate(p, a, province === 'seoul')} onOpen={onFocus} unit={unit} />
          )}

          {load.data.complexes && load.data.complexes.length > 0 && (
            <ComplexFinder
              unit={unit}
              key={`${name}|${openSeq}`}
              complexes={load.data.complexes}
              jeonse={j}
              maxPrice={maxPrice}
              onUsePrice={onUsePrice}
              initial={focus}
              onPick={onPick}
              watched={(c) => mapWatched(c) || watch.some((w) => sameComplex(w.key, c))}
              watchFull={watchFull}
              onToggleWatch={onToggleWatch}
            />
          )}
          </div>

          {/* 넓은 화면에서는 매매와 전월세를 나란히 */}
          <div className="lg:grid lg:grid-cols-2 lg:gap-x-8">
          <div className="mt-5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-0.5 text-sm font-bold">
              최근 거래
              <Help term="최근 거래">
                {`최근 ${s.recent.length}건 중 지금 최대 매매가(${won(maxPrice)}) 이하는 ${pct(affordable)}예요. "이 값으로 계산"을 누르면 그 거래 가격으로 위 계산을 다시 해요. 같은 단지·면적 중앙값보다 8% 넘게 싼 거래와, 이 기간 같은 단지·면적에서 가장 비싼 거래(앞선 거래 3건 이상)를 표시해요. 면적은 전용면적이에요.`}
              </Help>
            </p>
            <div className="w-36">
              <Select
                id="market-band"
                label="면적"
                hideLabel
                value={band}
                options={[['all', '모든 면적'], ['small', '60㎡ 이하'], ['mid', '60~85㎡'], ['large', '85㎡ 초과']]}
                onChange={(v) => { setBand(v); setMore(false); }}
              />
            </div>
          </div>
          {shown.length === 0 ? (
            <p className="mt-2 text-sm text-mute">이 면적의 최근 거래가 없어요.</p>
          ) : (
            <ul className="mt-2 divide-y divide-line" aria-label="최근 매매 거래 목록">
              {shown.map((t, i) => (
                <li key={`${t.date}-${t.aptName}-${t.floor}-${i}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-2.5 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
                  <p className="line-clamp-2 text-[15px] font-bold sm:col-start-1 sm:row-start-1">{t.aptName}</p>
                  <div className="text-right sm:col-start-2 sm:row-span-2 sm:row-start-1">
                    <p className={`num text-[15px] font-bold ${t.price > maxPrice ? 'text-mute' : ''}`}>{won(t.price)}</p>
                    {(() => {
                      const cs = load.data.complexes;
                      const d = cs ? vsComplexMedian(t, cs) : null;
                      if (d !== null && d <= -0.08) return <p className="num text-[12px] font-bold text-ok">{unit} 중앙값보다 {Math.round(-d * 100)}% 낮음</p>;
                      // 이 기간에 같은 단지·면적에서 가장 비싼 거래
                      return cs && isPeriodHigh(t, cs) ? (
                        <p className="text-[12px] font-bold text-brick">{load.data.months === 12 ? '1년' : `${load.data.months}개월`} 안 최고가</p>
                      ) : null;
                    })()}
                  </div>
                  <p className="text-[13px] text-mute [font-variant-numeric:tabular-nums] sm:col-start-1 sm:row-start-2">
                    <Dots items={[t.date.slice(2).replace(/-/g, '.'), m2(t.areaM2), `${t.floor}층`, t.dong]} />
                  </p>
                  <button
                    type="button"
                    onClick={() => onUsePrice(t)}
                    aria-label={`이 값으로 계산: ${t.aptName} ${won(t.price)}`}
                    className="min-h-11 justify-self-end whitespace-nowrap rounded-lg border border-line px-3 text-sm hover:border-ink sm:col-start-3 sm:row-span-2 sm:row-start-1"
                  >
                    이 값으로 계산
                  </button>
                </li>
              ))}
            </ul>
          )}
          {!more && recent.length > shown.length && (
            <button type="button" onClick={() => { setMore(true); focusNext('[aria-label="최근 매매 거래 목록"] li:nth-child(6) button'); }} className="mt-2 min-h-11 text-sm text-mute underline underline-offset-4 print:hidden">
              {comma(recent.length - shown.length)}건 더 보기
            </button>
          )}
          </div>
          {j?.recent && j.recent.length > 0 && (
            <RecentRents
              rents={j.recent}
              onUse={
                onUseRent &&
                ((r) => {
                  const same = saleMedianFor(r, load.data.complexes);
                  if (same !== null) return onUseRent(r, same);
                  // 같은 단지 매매가가 없는 전세는 구 전세가율로 매매가를 어림해 비슷한 집끼리 비교한다 (월세는 지금 매매가 그대로)
                  // 전세가율이 100% 이상(깡통전세 많은 곳)이면 어림이 보증금보다 낮아지니 쓰지 않는다
                  if (r.monthlyRent === 0 && j.pairs >= 5 && j.ratio > 0.3 && j.ratio < 1) return onUseRent(r, Math.round(r.deposit / j.ratio / 100) * 100, j.ratio);
                  onUseRent(r, null);
                })
              }
            />
          )}
          </div>
          {j && load.data.complexes && <JeonseRisk complexes={load.data.complexes} byComplexArea={j.byComplexArea} unit={unit} onOpen={onFocus} />}
        </>
      )}
    </section>
  );
}

function ComplexFinder({ unit = '단지', complexes, jeonse, maxPrice, onUsePrice, initial, onPick, watched, watchFull, onToggleWatch }: {
  /** 아파트는 '단지', 빌라는 '건물' */
  unit?: string;
  complexes: Complex[];
  jeonse: JeonseSummary | null;
  maxPrice: number;
  onUsePrice: (t: Trade) => void;
  initial: string | null;
  onPick: (key: string | null) => void;
  watched: (c: Complex) => boolean;
  watchFull: boolean;
  onToggleWatch: (c: Complex) => void;
}) {
  const [q, setQ] = useState('');
  const [picked, setPickedRaw] = useState<Complex | null>(() => (initial ? complexes.find((c) => sameComplex(initial, c)) : undefined) ?? null);
  const setPicked = (c: Complex | null) => {
    setPickedRaw(c);
    onPick(c ? complexId(c) : null);
  };
  const hits = complexes.filter((c) => matchComplex(c, q));
  const shown = hits.slice(0, 6);
  const cardRef = useRef<HTMLDivElement>(null);
  // 다른 곳(예산 안의 단지, 관심 단지, 전체 찾기)에서 열었으면 그 카드로 바로 내려간다
  useEffect(() => {
    if (!returnState.pendingScroll || !initial) return;
    returnState.pendingScroll = false;
    cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [initial]);
  return (
    <div className="mt-6 min-w-0">
      <div className={labelCls}>
        <label htmlFor="complex-q" className="font-bold text-ink">{unit} 찾기</label>
        <Help term={`${unit} 찾기`}>{`이 구에서 최근 거래가 있는 ${unit}만 나와요. ${unit === '건물' ? '건물 이름이나 지번' : '단지명'}, 동 이름 일부로 찾을 수 있어요.`}</Help>
      </div>
      <input
        id="complex-q"
        type="search"
        value={q}
        placeholder={`${complexes.length}개 ${unit} 중에서`}
        onChange={(e) => { setQ(e.target.value); setPicked(null); }}
        className={field}
        autoComplete="off"
      />
      {!picked && (
        <ul className="mt-2 grid gap-1 sm:grid-cols-2 lg:grid-cols-1" aria-label={`찾은 ${unit}`}>
          {shown.map((c) => (
            <li key={`${c.dong}|${c.aptName}|${c.buildYear}`}>
              <button
                type="button"
                onClick={() => { setPicked(c); focusNext('#complex-card'); }}
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-line px-3 text-left text-sm hover:border-ink"
              >
                <span className="min-w-0 truncate"><b>{c.aptName}</b> <span className="text-mute">{c.dong}</span></span>
                <span className="num flex-none text-[12px] text-mute">{c.count}건</span>
              </button>
            </li>
          ))}
          {hits.length === 0 && <li className="text-sm text-mute">맞는 {unit}{unit === '건물' ? '이' : '가'} 없어요.</li>}
          {hits.length > shown.length && <li className="self-center px-1 text-[13px] text-mute">외 {hits.length - shown.length}개, 더 입력해 좁혀 보세요</li>}
        </ul>
      )}
      {picked && (
        <div ref={cardRef} id="complex-card" tabIndex={-1} role="group" aria-label={picked.aptName} className="mt-3 scroll-mt-4 focus:outline-none rounded-xl border border-ink p-4">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
            <div className="min-w-0">
              <p className="font-bold">{picked.aptName}</p>
              <p className="text-[13px] text-mute">{picked.dong}{picked.buildYear ? ` · ${picked.buildYear}년 준공` : ''} · 거래 {picked.count}건</p>
            </div>
            <div className="flex flex-none items-center gap-1">
              <button
                type="button"
                aria-pressed={watched(picked)}
                onClick={() => onToggleWatch(picked)}
                disabled={watchFull && !watched(picked)}
                className={`min-h-11 rounded-lg px-2 text-sm disabled:opacity-60 ${watched(picked) ? 'font-bold text-brick' : 'text-mute hover:text-ink'}`}
              >
                {watched(picked) ? '★ 관심 단지' : watchFull ? `관심 단지가 꽉 찼어요 (${WATCH_MAX}곳)` : '☆ 관심 단지'}
              </button>
              <button type="button" onClick={() => { setPicked(null); focusNext(`[aria-label="찾은 ${unit}"] button`); }} className="min-h-11 px-2 text-sm text-mute underline underline-offset-4">
                다른 {unit}
              </button>
            </div>
          </div>
          <table className="mt-3 w-full text-sm">
            <thead>
              <tr className="text-left text-[12px] text-mute">
                <th className="py-1 font-normal">전용</th>
                <th className="py-1 text-right font-normal">
                  <span className="inline-flex items-center gap-0.5">매매가<Help term="매매가 (중앙값)">최근 3개월 거래의 중앙값이에요. 5건이 안 되면 5건이 될 때까지 한 달씩 넓혀 보고(최대 12개월), 그래도 모자라면 &apos;거래 적음&apos;으로 표시해요. 직거래와 해제된 거래는 빼요.</Help></span>
                </th>
                <th className="hidden py-1 text-right font-normal sm:table-cell">최근</th>
                <th className="py-1"><span className="sr-only">계산</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {complexAreas(picked).map((a) => {
                const [date, areaM2, floor, price] = a.last;
                return (
                  <tr key={a.areaM2}>
                    <td className="num py-2">
                      {a.areaM2}㎡ <span className="block text-[12px] text-mute sm:inline">{a.count}건</span>
                      {a.thin ? (
                        <span className="block whitespace-normal text-[12px] font-bold text-warn">거래 적음</span>
                      ) : (
                        a.windowMonths > BASE_PRICE_WINDOW.startMonths && <span className="block whitespace-normal text-[12px] text-mute">최근 {a.windowMonths}개월</span>
                      )}
                    </td>
                    <td className="num py-2 pl-2 text-right">
                      <b className={a.median > maxPrice ? 'text-mute' : ''}>{won(a.median)}</b>
                      {(() => {
                        const jm = jeonse?.byComplexArea[jeonseKey({ dong: picked.dong, aptName: picked.aptName, areaM2: a.areaM2 })];
                        if (jm === undefined) return null;
                        // 매매가 2건 이상일 때만 전세가율을 붙인다 (한 건이면 들쭉날쭉)
                        const ratio = a.count >= 2 && a.median > 0 ? jm / a.median : null;
                        return (
                          <>
                            <span className="block text-[12px] text-mute">전세 {won(jm)}</span>
                            {ratio !== null && <span className={`block text-[12px] ${ratio >= 0.8 ? 'font-bold text-brick' : 'text-mute'}`}>전세가율 {pct(ratio)}</span>}
                          </>
                        );
                      })()}
                      {(() => {
                        const w = jeonse?.wolse?.byComplexArea[jeonseKey({ dong: picked.dong, aptName: picked.aptName, areaM2: a.areaM2 })];
                        return w ? (
                          // 폭이 모자라면 보증금 뒤에서 줄을 바꾼다 (금액 가운데서 끊기지 않게)
                          <span className="block whitespace-normal text-[12px] text-mute"><span className="whitespace-nowrap">월세 {won(w.deposit)}/</span><wbr /><span className="whitespace-nowrap">{won(w.monthly)}</span></span>
                        ) : null;
                      })()}
                    </td>
                    <td className="num hidden py-2 pl-3 text-right text-[13px] text-mute sm:table-cell">{won(price)}<br />{date.slice(2).replace(/-/g, '.')} · {floor}층</td>
                    <td className="py-2 pl-2 text-right">
                      <button
                        type="button"
                        onClick={() => onUsePrice({ aptName: picked.aptName, dong: picked.dong, jibun: '', areaM2, floor, price: a.median, date, buildYear: picked.buildYear })}
                        aria-label={`이 값으로: ${picked.aptName} ${a.areaM2}㎡ 중앙값 ${won(a.median)}`}
                        className="min-h-11 whitespace-nowrap rounded-lg border border-line px-2.5 text-[13px] hover:border-ink sm:px-3 sm:text-sm"
                      >
                        이 값으로
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <ComplexDots key={complexId(picked)} complex={picked} maxPrice={maxPrice} />
        </div>
      )}
    </div>
  );
}

/** 예산 안의 단지 (중앙값 기준) */
function AffordableList({ unit = '단지', complexes, maxPrice, noBasis, evaluate, onOpen }: {
  unit?: string;
  complexes: Complex[];
  maxPrice: number;
  /** 계산기 조건이 없다 */
  noBasis: boolean;
  evaluate: (price: number, areaM2: number) => ReturnType<Evaluate>;
  onOpen: (key: string) => void;
}) {
  // 85㎡가 넘으면 취득세가 더 붙어, 최대 매매가 안이어도 현금이 모자랄 수 있다
  const units = affordableUnits(complexes, maxPrice, 6, 2, (price, areaM2) => evaluate(price, areaM2).cashGap >= 0);
  return (
    <div className="mt-6 min-w-0">
      <p className="flex items-center gap-0.5 text-sm font-bold">
        예산 안의 {unit}
        <Help term={`예산 안의 ${unit}`}>
          빨간 표시는 신혼·출산 우대 없이 지금 소득·현금으로 자격이 되는 정책대출이에요.
        </Help>
      </p>
      {noBasis ? (
        // 계산기 조건이 없으면 '없어요'가 아니라 조건을 넣으라고 안내한다
        <p className="mt-1 text-sm text-mute">
          계산기에 보유 현금과 소득을 넣으면 이 구에서 예산 안에 드는 {unit}{unit === '건물' ? '을' : '를'} 골라 줘요.{' '}
          <Link href="/" className="font-bold text-ink underline underline-offset-4">계산기로 가기</Link>
        </p>
      ) : units.length === 0 ? (
        <p className="mt-1 text-sm text-mute">이 구에는 예산 안에 드는 {unit}{unit === '건물' ? '이' : '가'} 없어요. 지도에서 살 수 있는 비율이 높은 구를 골라 보세요.</p>
      ) : (
        <ul className="mt-1 divide-y divide-line" aria-label={`예산 안의 ${unit}`}>
          {units.map((u) => (
            <li key={complexId(u.complex)}>
              {/* 이름 | 가격 / 설명 | 현금·월 상환액 — 좁은 화면에서도 가격이 이름 옆에 붙어 있게 */}
              <button type="button" onClick={() => onOpen(complexId(u.complex))} className="grid min-h-11 w-full grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-0.5 py-2 text-left hover:bg-stone">
                <span className="col-start-1 row-start-1 line-clamp-2 text-[15px] font-bold">{u.complex.aptName}</span>
                <CashBadge price={u.median} areaM2={u.areaM2} evaluate={evaluate} />
                <span className="col-span-2 col-start-1 row-start-2 text-[13px] text-mute [font-variant-numeric:tabular-nums] sm:col-span-1">
                  {u.complex.dong} · 전용 {u.areaM2}{'\u2060'}㎡ · {u.count}건{u.complex.buildYear ? ` · ${u.complex.buildYear}년` : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** 가격 + 그 값으로 샀을 때 현금 여유/부족과 월 상환액 (부모 격자의 오른쪽 칸 두 줄, 좁은 화면에선 현금 줄이 셋째 줄 전체) */
function CashBadge({ price, areaM2, evaluate }: { price: number; areaM2: number; evaluate: (price: number, areaM2: number) => ReturnType<Evaluate> }) {
  const e = evaluate(price, areaM2);
  return (
    <>
      <span className="num col-start-2 row-start-1 text-right text-[15px] font-bold">
        {e.policy.length > 0 && (
          <span className="mr-1.5 rounded-full bg-brick-soft px-2 py-0.5 align-middle text-xs font-bold text-brick" title={e.policy.join(', ')}>
            {e.policy[0]!.replace(/ 대출$/, '')}{e.policy.length > 1 ? ` 외 ${e.policy.length - 1}` : ''}
          </span>
        )}
        {won(price)}
      </span>
      <span className={`col-span-2 row-start-3 flex flex-wrap gap-x-1 text-[12px] sm:col-span-1 sm:col-start-2 sm:row-start-2 sm:justify-end sm:text-right [font-variant-numeric:tabular-nums] ${e.cashGap < 0 ? 'text-brick' : 'text-mute'}`}>
        <span className="whitespace-nowrap">{e.cashGap < 0 ? `현금 ${won(-e.cashGap)} 부족` : `현금 ${won(e.cashGap)} 남음`}</span>
        <span className="whitespace-nowrap">· 월 {won(e.monthly)}</span>
      </span>
    </>
  );
}

/** 단지 한 면적의 거래를 날짜·가격 점으로 */
function ComplexDots({ complex, maxPrice }: { complex: Complex; maxPrice: number }) {
  const areas = complexAreas(complex);
  const [sel, setSel] = useState(() => [...areas].sort((a, b) => b.count - a.count)[0]?.areaM2 ?? 0);
  const [hover, setHover] = useState<number | null>(null);
  const [ref, w] = useWidth();
  // 날짜 순으로 (자료 순서에 기대지 않는다)
  const pts = complex.trades.filter((t) => Math.floor(t[1]) === sel).slice().sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  if (pts.length < 2) return null;
  const day = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;
  const d0 = day(pts[0]![0]);
  const d1 = Math.max(d0 + 1, day(pts[pts.length - 1]![0]));
  const prices = pts.map((t) => t[3]);
  const lo = Math.min(...prices);
  const hi = Math.max(...prices);
  const span = Math.max(hi - lo, hi * 0.04);
  const min = lo - span * 0.2;
  const max = hi + span * 0.2;
  const H = 150;
  const pad = { l: 10, r: 10, t: 12, b: 22 };
  const x = (d: string) => pad.l + ((day(d) - d0) / (d1 - d0)) * (w - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - min) / (max - min)) * (H - pad.t - pad.b);
  const h = hover === null ? null : pts[hover]!;
  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-1.5">
        <p className="mr-1 text-sm font-bold">거래 흐름</p>
        {areas.length > 1 &&
          areas.map((a) => (
            <button
              key={a.areaM2}
              type="button"
              aria-pressed={sel === a.areaM2}
              onClick={() => { setSel(a.areaM2); setHover(null); }}
              className={`num min-h-10 rounded-full border px-3 text-[13px] ${sel === a.areaM2 ? 'border-ink bg-ink text-stone' : 'border-line text-mute hover:text-ink'}`}
            >
              {a.areaM2}㎡
            </button>
          ))}
      </div>
      <div ref={ref} className="relative mt-2">
        <svg width={w} height={H} role="img" aria-label={`전용 ${sel}㎡ 거래 ${pts.length}건, ${won(lo)}~${won(hi)}`} className="block">
          {[lo, hi].map((g) => (
            <g key={g}>
              <line x1={pad.l} x2={w - pad.r} y1={y(g)} y2={y(g)} stroke="var(--color-line)" strokeWidth={1} />
              {/* 최고가는 선 위, 최저가는 선 아래: 그 바깥에는 점이 없어 겹치지 않는다 */}
              <text x={w - pad.r} y={g === hi ? y(g) - 7 : y(g) + 16} textAnchor="end" fontSize={12} fill="var(--color-mute)" style={{ paintOrder: 'stroke', stroke: 'var(--color-panel)', strokeWidth: 4 }}>
                {won(g)}
              </text>
            </g>
          ))}
          {maxPrice > min && maxPrice < max && (
            <g>
              <line x1={pad.l} x2={w - pad.r} y1={y(maxPrice)} y2={y(maxPrice)} stroke="var(--color-ok)" strokeWidth={1.5} strokeDasharray="5 4" />
            </g>
          )}
          {pts.map((t, i) => (
            <circle
              key={i}
              cx={x(t[0])}
              cy={y(t[3])}
              r={hover === i ? 6 : 4.5}
              fill="var(--color-brick)"
              stroke="var(--color-panel)"
              strokeWidth={2}
            />
          ))}
          {/* '내 최대' 글자는 점 위에 그려 가려지지 않게 한다 */}
          {maxPrice > min && maxPrice < max && (
            <text x={pad.l} y={y(maxPrice) - 4} fontSize={12} fill="var(--color-ok)" pointerEvents="none" style={{ paintOrder: 'stroke', stroke: 'var(--color-panel)', strokeWidth: 4 }}>
              내 최대 {won(maxPrice)}
            </text>
          )}
          {/* 점보다 넓은 손가락 영역 */}
          {pts.map((t, i) => (
            <circle
              key={`hit-${i}`}
              cx={x(t[0])}
              cy={y(t[3])}
              r={14}
              fill="transparent"
              onPointerEnter={() => setHover(i)}
              onPointerDown={() => setHover(i)}
              onPointerLeave={() => setHover((v) => (v === i ? null : v))}
            />
          ))}
          <text x={pad.l} y={H - 5} fontSize={12} fill="var(--color-mute)">{pts[0]![0].slice(2).replace(/-/g, '.')}</text>
          <text x={w - pad.r} y={H - 5} fontSize={12} fill="var(--color-mute)" textAnchor="end">{pts[pts.length - 1]![0].slice(2).replace(/-/g, '.')}</text>
        </svg>
        {h && (
          <div
            className="pointer-events-none absolute z-10 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-[13px] shadow-md"
            style={{ left: Math.min(Math.max(x(h[0]) - 70, 0), w - 150), top: y(h[3]) >= 62 ? y(h[3]) - 58 : y(h[3]) + 10 }}
            aria-hidden
          >
            <p className="num font-bold">{won(h[3])}</p>
            <p className="num text-mute">{h[0].slice(2).replace(/-/g, '.')} · {h[2]}층</p>
          </div>
        )}
      </div>
    </div>
  );
}

/** 매매가 입력 아래: 이 구의 면적대별 중앙값으로 바로 채우기 */

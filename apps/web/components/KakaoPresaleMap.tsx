'use client';

import { useToday } from '@/lib/useToday';
import { fetchJson } from '@/lib/fetchJson';
import { Retry } from './Retry';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AREA_BANDS, bandOf, comma, DEAL_RULES, placeOf, regionOf, formatManwon as won, median, PYEONG_M2, SUBSCRIPTION_SCORE, subscriptionScore, type AreaBand, type Region, type Trade } from '@terrahoming/engine';
import { getItems, loadSdk, useCardFocus, markPin, savedView, short, usePickedPin, useStored, VIEW_KEY, type KMap, type KOverlay } from './KakaoMarketMap';
import { loadDealDates, saveDealDates } from '@/lib/dealDates';
import { downloadIcs, type DayEvent } from './ics';
import { presaleStage, typeLabel } from './presaleStage';
import { Select } from './ui';

/**
 * 카카오 지도 위 청약 분양 공고.
 * 공고는 우리 서버 DB(/api/market/presales)에서 한 번에 받는다 (전국 수백 건, 청약홈 API는 새벽 배치만 부른다).
 * 멀리서는 시·도별 공고 수, 가까이 가면 공고마다 최저 분양가와 일정.
 */

export interface PresaleModel { type: string; areaM2: number; units: number; price: number | null }
/** 당첨 결과 (발표 뒤): 1순위 해당지역 경쟁률과 당첨 가점 */
export interface PresaleResult { type: string; rate: string | null; applicants: number | null; minScore: number | null; maxScore: number | null; avgScore: number | null }

/** 계산기 '청약 가점' 탭에 넣어 둔 내 가점 (칸이 비어 있으면 null) */
export function savedSubscriptionScore(): number | null {
  try {
    const v = JSON.parse(localStorage.getItem('homeready.subscription.v1') ?? 'null') as {
      age?: number | null; married?: boolean; marriedYears?: number | null; dependents?: number | null; account?: number | null; spouseAccount?: number | null; soldBefore?: boolean; homelessYears?: number | null;
    } | null;
    if (!v || v.age == null || v.age < SUBSCRIPTION_SCORE.minAge || v.dependents == null || v.account == null) return null;
    if (v.married && v.marriedYears == null) return null;
    if (v.soldBefore && v.homelessYears == null) return null;
    return subscriptionScore({
      age: v.age,
      married: Boolean(v.married),
      marriedYears: v.marriedYears ?? 0,
      dependents: v.dependents,
      accountYears: v.account,
      spouseAccountYears: v.spouseAccount ?? 0,
      homelessYears: v.soldBefore ? (v.homelessYears ?? 0) : undefined,
    }).total;
  } catch {
    return null;
  }
}
export interface PresaleItem {
  id: string;
  kind: string;
  name: string;
  address: string;
  region: string;
  units: number;
  noticeDate: string | null;
  receiptBegin: string | null;
  receiptEnd: string | null;
  winnerDate: string | null;
  contractBegin: string | null;
  contractEnd: string | null;
  moveIn: string | null;
  url: string | null;
  /** 규제 ('상한제'·'투기과열'·'조정'). 예전 응답에는 없다 */
  rules?: string[];
  models: PresaleModel[];
  /** 당첨 결과. 발표 전이거나 예전 응답에는 없다 */
  results?: PresaleResult[];
  minPrice: number | null;
  maxPrice: number | null;
  lat: number;
  lng: number;
}

const md = (d: string | null) => (d ? `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}` : '');
const range = (a: string | null, b: string | null) => (a && b && a !== b ? `${md(a)}~${md(b)}` : md(a ?? b));
/** '서울특별시 …' → '서울' (시·도 묶음 핀) */
const sido = (p: PresaleItem) => p.region || p.address.split(' ')[0]!.replace(/(특별자치|특별|광역)?(시|도)$/, '').slice(0, 4);

/** 필터 (다음 접속에도 기억) */
/** 공고가 있는 곳의 규제 (강원·부산 공고는 지방 기준) */
const presaleRegion = (p: { address: string }): Region => {
  const { province, district } = placeOf(p.address);
  return regionOf(province, district);
};
export interface PresaleFilter { band: AreaBand | 'all'; price: string; units: string; moveIn: string }
const NO_FILTER: PresaleFilter = { band: 'all', price: 'all', units: '0', moveIn: 'all' };
const PRICES: Record<string, [number, number]> = { u3: [0, 30000], '3to6': [30000, 60000], '6to9': [60000, 90000], o9: [90000, Infinity] };
/** 평형·분양가 필터에 맞는 주택형인지 (둘 다 안 걸었으면 null) */
function modelFilter(f: PresaleFilter, maxPrice: number): ((m: PresaleModel) => boolean) | null {
  const range = f.price === 'fits' ? (maxPrice > 0 ? [0, maxPrice] : null) : (PRICES[f.price] ?? null);
  const band = f.band in AREA_BANDS ? f.band : null;
  if (!range && !band) return null;
  return (m) => (!band || bandOf(m.areaM2) === band) && (!range || (m.price != null && m.price > range[0] && m.price <= range[1]));
}
/**
 * 필터에 맞는지와 핀에 쓸 최저 분양가. 평형·가격대는 주택형 하나라도 둘 다 맞으면 통과하고, 최저가도 맞는 주택형 중에서.
 * 무순위·잔여세대는 남은 세대 수라 세대수 필터에 거의 걸린다.
 */
export function matchPresale(p: PresaleItem, f: PresaleFilter, today: string, maxPrice: number): { ok: boolean; minPrice: number | null } {
  const no = { ok: false, minPrice: null };
  if (p.units < (Number(f.units) || 0)) return no;
  if (f.moveIn !== 'all') {
    if (!p.moveIn) return no;
    const m = (Number(p.moveIn.slice(0, 4)) - Number(today.slice(0, 4))) * 12 + Number(p.moveIn.slice(4, 6)) - Number(today.slice(5, 7));
    if (f.moveIn === '2' ? m > 24 : f.moveIn === '4' ? m <= 24 || m > 48 : f.moveIn === 'later' ? m <= 48 : false) return no;
  }
  const fits = modelFilter(f, maxPrice);
  if (!fits) return { ok: true, minPrice: p.minPrice };
  const prices = p.models.filter(fits);
  if (prices.length === 0) return no;
  const known = prices.flatMap((m) => (m.price != null ? [m.price] : []));
  return { ok: true, minPrice: known.length ? Math.min(...known) : null };
}

const LIST_STEP = 20;
const RULE_NAME: Record<string, string> = { 상한제: '분양가상한제', 투기과열: '투기과열지구', 조정: '조정대상지역' };
/** 청약홈 주택형 '084.9800A' → '84A' (흔히 부르는 이름) */

/** 오늘 이후 청약 일정 (캘린더 파일용). 접수가 하루면 한 번만 */
export function presaleEvents(p: PresaleItem, today: string): DayEvent[] {
  const desc = [p.address, p.url ? `청약홈 공고: ${p.url}` : ''].filter(Boolean).join('\n');
  const one = p.receiptBegin && p.receiptBegin === p.receiptEnd;
  return ([
    [p.receiptBegin, one ? '청약 접수 (하루)' : '청약 접수 시작', 'rb'],
    [one ? null : p.receiptEnd, '청약 접수 마감', 're'],
    [p.winnerDate, '당첨 발표', 'w'],
    [p.contractBegin, '계약 시작', 'c'],
  ] as const).flatMap(([d, t, k]) => (d && d >= today ? [{ date: d, title: `[청약] ${p.name} ${t}`, description: desc, uid: `presale-${p.id}-${k}` }] : []));
}

let cache: Promise<{ items: PresaleItem[]; updatedAt?: string | null }> | null = null;
let cachedOn = '';
/** 공고는 새벽 배치가 하루 한 번 바꾸므로 날이 바뀌면 다시 받는다 */
function getPresales(today: string) {
  if (cachedOn !== today) cache = null;
  cachedOn = today;
  cache ??= fetchJson<{ items: PresaleItem[]; updatedAt?: string | null }>('/api/market/presales');
  cache.catch(() => (cache = null));
  return cache;
}

export function KakaoPresaleMap({ jsKey, maxPrice: maxBy, cash = 0, onUsePrice, onNearby, leading }: { jsKey: string; /** 규제지역·수도권·지방마다 내 조건의 최대 분양가 (조건이 없으면 0) */ maxPrice: Record<Region, number>; /** 계산기에 넣어 둔 보유 현금 (계약금을 낼 수 있나) */ cash?: number; onUsePrice: (t: Trade, place?: string) => void; /** 아파트 지도로 (보던 곳은 VIEW_KEY로 넘긴다) */ onNearby?: () => void; leading?: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<KMap | null>(null);
  const overlays = useRef<KOverlay[]>([]);
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [items, setItems] = useState<PresaleItem[]>([]);
  /** 배치가 공고를 마지막으로 받은 날 (한국 시간 M.D) */
  const [updated, setUpdated] = useState('');
  const [picked, setPicked] = useState<PresaleItem | null>(null);
  // 고른 공고 주변(약 1km) 아파트 평당가: 단지별 최근 12개월 중앙값의 중앙값 (실거래를 모으는 서울·경기만 있다)
  const [nearby, setNearby] = useState<{ perPyeong: number; n: number } | null>(null);
  useEffect(() => {
    setNearby(null);
    if (!picked) return;
    let alive = true;
    const d = 0.01;
    const bbox = [picked.lat - d, picked.lng - d, picked.lat + d, picked.lng + d].map((x) => x.toFixed(2)).join(',');
    getItems(`/api/market/map?level=complex&type=apt&bbox=${bbox}`).then((r) => {
      const xs = r.items.flatMap((it) => (it.perPyeong ? [it.perPyeong] : []));
      if (alive && xs.length >= 3) setNearby({ perPyeong: median(xs), n: xs.length });
    }, () => {});
    return () => {
      alive = false;
    };
  }, [picked]);
  /** 마감한 공고도 보기 */
  const [showDone, setShowDone] = useStored('homeready.presale.showDone.v1', false);
  const [filter, setFilter] = useStored('homeready.presale.filter.v1', NO_FILTER);
  /** 관심 공고 id (필터와 상관없이 목록 맨 위) */
  const [watch, setWatch] = useStored<string[]>('homeready.presale.watch.v1', [], (x) => typeof x === 'string');
  const draw = useRef<() => void>(() => {});
  const hasMax = Object.values(maxBy).some((v) => v > 0);
  const maxOf = (p: PresaleItem) => maxBy[presaleRegion(p)];
  const latest = useRef<{ items: PresaleItem[]; maxBy: Record<Region, number>; showDone: boolean; filter: PresaleFilter; pickedId?: string }>({ items, maxBy, showDone, filter });
  latest.current = { items, maxBy, showDone, filter, pickedId: picked?.id };
  const card = useRef<HTMLDivElement>(null);
  usePickedPin(mapRef, box, card, picked, nearby);
  const today = useToday();
  const closeCard = useCardFocus(box, card, picked, () => setPicked(null));
  const [myScore, setMyScore] = useState<number | null>(null);
  useEffect(() => setMyScore(savedSubscriptionScore()), []);

  useEffect(() => {
    let alive = true;
    Promise.all([loadSdk(jsKey), getPresales(today)]).then(
      ([k, d]) => {
        if (!alive || !box.current) return;
        const start = savedView();
        box.current.replaceChildren(); // 날이 바뀌어 다시 그릴 때 예전 지도가 밑에 남지 않게
        const map = new k.maps.Map(box.current, { center: new k.maps.LatLng(start.lat, start.lng), level: start.level });
        map.addControl(new k.maps.ZoomControl(), k.maps.ControlPosition.RIGHT);
        mapRef.current = map;
        latest.current.items = d.items;
        setItems(d.items);
        if (d.updatedAt) setUpdated(md(new Date(Date.parse(d.updatedAt) + 9 * 3600_000).toISOString().slice(0, 10)));
        /** 지금 그려 둔 핀의 조건 */
        let drawn = '';
        draw.current = () => {
          const zoom = map.getLevel();
          const c = map.getCenter();
          try {
            sessionStorage.setItem(VIEW_KEY, JSON.stringify({ lat: c.getLat(), lng: c.getLng(), level: zoom }));
          } catch {}
          const { items: all, maxBy: max, showDone: done, filter: f } = latest.current;
          // 핀은 화면 자리와 상관없이 전국을 그려 둔다: 묶음 단계나 조건이 그대로면 지도를 옮겨도 다시 만들지 않는다
          const now = JSON.stringify([zoom >= 10, all.length, max, done, f]);
          if (now === drawn) return;
          drawn = now;
          const shown = all.flatMap((p) => {
            const m = matchPresale(p, f, today, max[presaleRegion(p)]);
            return m.ok && (done || !presaleStage(p, today).done) ? [{ ...p, minPrice: m.minPrice }] : [];
          });
          for (const o of overlays.current) o.setMap(null);
          // 멀리서는 시·도별로 묶는다 (전국 공고가 한곳에 겹치지 않게)
          if (zoom >= 10) {
            const groups = new Map<string, PresaleItem[]>();
            for (const p of shown) groups.set(sido(p), [...(groups.get(sido(p)) ?? []), p]);
            overlays.current = [...groups].map(([name, ps]) => {
              const lat = ps.reduce((s, p) => s + p.lat, 0) / ps.length;
              const lng = ps.reduce((s, p) => s + p.lng, 0) / ps.length;
              const el = pin(name, `${ps.length}곳`, 'gu');
              el.setAttribute('aria-label', `${name} ${ps.length}곳, 분양 공고`);
              el.onclick = () => map.setLevel(8, { anchor: new k.maps.LatLng(lat, lng) });
              const o = new k.maps.CustomOverlay({ position: new k.maps.LatLng(lat, lng), content: el, yAnchor: 1, clickable: true });
              o.setMap(map);
              return o;
            });
            return;
          }
          overlays.current = shown.map((p) => {
            const st = presaleStage(p, today);
            const fits = p.minPrice != null && p.minPrice <= max[presaleRegion(p)];
            const price = p.minPrice != null ? `${short(p.minPrice)}~` : '분양가 —';
            const el = pin(p.name, price, `complex presale ${st.done ? 'over' : fits ? 'fits' : Object.values(max).some((v) => v > 0) ? 'over' : ''}`);
            const s = document.createElement('span');
            s.className = 's';
            s.textContent = st.label;
            el.append(' ', s);
            el.setAttribute('aria-label', `${p.name} ${price} ${st.label}, 분양 최저 분양가 ${p.minPrice != null ? won(p.minPrice) : '없음'}`);
            markPin(el, p.id, latest.current.pickedId);
            el.onclick = () => setPicked(p);
            // 마감한 공고는 진행 중인 공고 밑으로, 내 최대 매매가 안인 공고는 맨 위로
            const o = new k.maps.CustomOverlay({ position: new k.maps.LatLng(p.lat, p.lng), content: el, yAnchor: 1, clickable: true, zIndex: st.done ? 0 : fits ? 2 : 1 });
            o.setMap(map);
            return o;
          });
        };
        k.maps.event.addListener(map, 'idle', () => draw.current());
        draw.current();
        setState('ok');
      },
      () => alive && setState('error'),
    );
    return () => {
      alive = false;
      for (const o of overlays.current) o.setMap(null);
      overlays.current = [];
    };
  }, [jsKey, today, attempt]);
  useEffect(() => draw.current(), [maxBy, showDone, filter]);

  const open = items.filter((p) => showDone || !presaleStage(p, today).done);
  const visible = open.filter((p) => matchPresale(p, filter, today, maxOf(p)).ok).length;
  const set = (k: keyof PresaleFilter) => (v: string) => setFilter({ ...filter, [k]: v });
  const applied = (Object.keys(NO_FILTER) as Array<keyof PresaleFilter>).filter((k) => filter[k] !== NO_FILTER[k] && !(k === 'price' && filter.price === 'fits' && !hasMax)).length;
  const st = picked && presaleStage(picked, today);
  const pickedMax = picked ? maxOf(picked) : 0;
  const modelFits = modelFilter(filter, pickedMax);
  const ownPerPyeong = picked ? picked.models.flatMap((m) => (m.price != null && m.areaM2 > 0 ? [m.price / (m.areaM2 / PYEONG_M2)] : [])) : [];
  // 지도 아래 목록: 접수 중 → 접수 임박 → 발표 대기 → 계약(D-n·계약 중) → 마감, 같은 단계는 접수일 순
  const [more, setMore] = useState(LIST_STEP);
  const listed = useMemo(() => {
    const rank = (l: string) => {
      const i = ['접수 중', '접수 D', '발표 대기', '계약'].findIndex((k) => l.startsWith(k));
      return i < 0 ? 4 : i; // 마감은 맨 뒤
    };
    return items
      .flatMap((p) => {
        const m = matchPresale(p, filter, today, maxBy[presaleRegion(p)]);
        const s = presaleStage(p, today);
        return !watch.includes(p.id) && m.ok && (showDone || !s.done) ? [{ p: { ...p, minPrice: m.minPrice }, s }] : [];
      })
      .sort((a, b) => rank(a.s.label) - rank(b.s.label) || (a.p.receiptBegin ?? '').localeCompare(b.p.receiptBegin ?? ''));
  }, [items, filter, today, maxBy, showDone, watch]);
  const watched = items.filter((p) => watch.includes(p.id)).map((p) => ({ p, s: presaleStage(p, today) }));
  const show = (p: PresaleItem) => {
    const k = window.kakao;
    if (k && mapRef.current) {
      mapRef.current.setCenter(new k.maps.LatLng(p.lat, p.lng));
      mapRef.current.setLevel(6);
    }
    setPicked(p);
    box.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };
  const row = ({ p, s }: { p: PresaleItem; s: { label: string } }) => (
    <li key={p.id} className="lg:border-b lg:border-line">
      <button type="button" onClick={() => show(p)} className="flex min-h-14 w-full items-center justify-between gap-3 py-2 text-left hover:bg-stone/60">
        <span className="min-w-0">
          <b className="line-clamp-2 break-words">{p.name}</b>
          <span className="block text-[13px] text-mute">{p.region} {p.address.split(' ')[1] ?? ''} · {comma(p.units)}세대{p.kind === 'remndr' ? ' · 무순위' : ''}{p.rules?.length ? ` · ${p.rules.join('·')}` : ''}</span>
        </span>
        <span className="num flex-none text-right text-sm">
          <b className={`block ${p.minPrice != null ? (p.minPrice <= maxOf(p) ? 'text-ok' : '') : ''}`}>{p.minPrice != null ? `${short(p.minPrice)}~` : '—'}</b>
          <span className="text-[13px] text-mute">
            {s.label}
            {(() => {
              // 발표가 끝났으면 주택형 중 가장 낮은 당첨 가점 (내 점수가 있으면 견줘 색칠)
              const lows = (p.results ?? []).map((r) => r.minScore).filter((x): x is number => x != null);
              if (!lows.length) return null;
              const low = Math.min(...lows);
              return <><span className="max-sm:hidden"> · </span><span className={`max-sm:block ${myScore != null ? (myScore >= low ? 'text-ok' : 'text-brick') : ''}`}>가점 {low}점~</span></>;
            })()}
          </span>
        </span>
      </button>
    </li>
  );
  return (
    <div>
      <div className="flex flex-wrap items-start gap-x-3">{leading}</div>
      {state === 'ok' && (
        <details className="group mb-2 rounded-lg border border-line bg-panel px-3">
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-sm font-bold"><span>필터{applied > 0 ? ` · ${applied}개 적용` : ''}</span><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden className="flex-none text-mute transition-transform group-open:rotate-180"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg></summary>
          <div className="grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-4">
            <Select id="presale-band" label="평형" value={filter.band} onChange={set('band')} options={[['all', '전체'], ...(Object.entries(AREA_BANDS) as Array<[AreaBand, { short: string }]>).map(([k, b]) => [k, b.short] as const)]} />
            <Select id="presale-price" label="분양가" value={filter.price} onChange={set('price')} options={[['all', '전체'], ...(hasMax ? [['fits', '살 수 있는 값'] as const] : []), ['u3', '3억 이하'], ['3to6', '3~6억'], ['6to9', '6~9억'], ['o9', '9억 초과']]} />
            <Select id="presale-units" label="세대수" value={filter.units} onChange={set('units')} options={[['0', '전체'], ['100', '100세대 이상'], ['300', '300세대 이상'], ['1000', '1000세대 이상']]} />
            <Select id="presale-movein" label="입주 시기" value={filter.moveIn} onChange={set('moveIn')} options={[['all', '전체'], ['2', '2년 안'], ['4', '2~4년'], ['later', '4년 넘게']]} />
          </div>
          {applied > 0 && (
            <p className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 pb-2 text-[12px] text-mute">
              {filter.units !== '0' && <span>무순위·잔여세대는 남은 세대 수라 세대수 필터에 대부분 빠져요.</span>}
              <button type="button" onClick={() => setFilter(NO_FILTER)} className="min-h-9 text-sm text-ink underline">필터 지우기</button>
            </p>
          )}
        </details>
      )}
      <div className="relative -mx-4 sm:mx-0">
        <div ref={box} className="isolate h-[max(480px,calc(100dvh-180px))] w-full overflow-hidden border-y border-line sm:rounded-xl sm:border" aria-label="분양 공고 지도" role="region" />
        {state === 'loading' && <p className="absolute inset-0 grid place-items-center text-sm text-mute">지도를 불러오는 중…</p>}
        {state === 'error' && <Retry className="absolute inset-0 flex-col content-center justify-center px-6 text-center text-mute" onRetry={() => { setState('loading'); setAttempt((x) => x + 1); }}>분양 지도를 불러오지 못했어요.</Retry>}
        {state === 'ok' && (
          <label className="absolute left-2 top-2 z-10 flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-line bg-panel px-2.5 text-sm font-bold shadow-md">
            <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} className="h-5 w-5" />
            마감한 공고도
          </label>
        )}
        {state === 'ok' && visible === 0 && (
          <p className="pointer-events-none absolute inset-x-3 top-14 z-10 mx-auto w-fit rounded-lg bg-panel px-3 py-2 text-center text-[13px] shadow-md" role="status">
            {items.length === 0 ? '아직 모은 분양 공고가 없어요.' : open.length > 0 ? '필터에 맞는 분양 공고가 없어요.' : '진행 중인 분양 공고가 없어요.'}
          </p>
        )}
        {picked && st && (
          <div ref={card} tabIndex={-1} onKeyDown={(e) => e.key === 'Escape' && closeCard()} className="absolute inset-x-2 bottom-2 z-10 outline-none max-h-[70%] overflow-y-auto rounded-xl border border-line bg-panel p-3 shadow-lg sm:right-auto sm:w-96" role="dialog" aria-label={`${picked.name} 분양 공고`}>
            {/* 카드가 길어 안에서 내려 봐도 이름과 닫기는 남는다 */}
            <p className="sticky -top-3 z-10 -mx-3 -mt-3 flex items-baseline justify-between gap-3 bg-panel px-3 pb-1 pt-3">
              <b className="min-w-0 break-words">{picked.name}</b>
              <button type="button" onClick={closeCard} className="min-h-9 flex-none text-sm text-mute underline">닫기</button>
            </p>
            <p className="mt-0.5 text-[13px] text-mute">
              {picked.kind === 'remndr' ? '무순위·잔여세대 · ' : ''}
              {picked.address} · {comma(picked.units)}세대
            </p>
            <dl className="num mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
              <dt className="text-mute">단계</dt>
              <dd className="font-bold">{st.label}</dd>
              {(picked.receiptBegin || picked.receiptEnd) && (<><dt className="text-mute">청약 접수</dt><dd>{range(picked.receiptBegin, picked.receiptEnd)}</dd></>)}
              {picked.winnerDate && (<><dt className="text-mute">당첨 발표</dt><dd>{md(picked.winnerDate)}</dd></>)}
              {(picked.contractBegin || picked.contractEnd) && (<><dt className="text-mute">계약</dt><dd>{range(picked.contractBegin, picked.contractEnd)}</dd></>)}
              {picked.moveIn && (<><dt className="text-mute">입주 예정</dt><dd>{picked.moveIn.slice(0, 4)}년 {Number(picked.moveIn.slice(4, 6))}월</dd></>)}
            </dl>
            {picked.rules && picked.rules.length > 0 && (
              <p className="mt-2 text-sm">
                <b className="text-brick">{picked.rules.map((r) => RULE_NAME[r] ?? r).join(' · ')}</b>
                <span className="block text-[13px] text-mute">실거주 의무·전매 제한·재당첨 제한이 붙을 수 있어요. 기간은 공고문에서 확인하세요.</span>
              </p>
            )}
            {ownPerPyeong.length > 0 && nearby && (() => {
              const own = median(ownPerPyeong);
              const pct = Math.round((own / nearby.perPyeong - 1) * 100);
              return (
                <p className="mt-2 rounded-lg bg-stone/70 px-2.5 py-2 text-sm">
                  분양가 평당 <b className="num">{won(Math.round(own))}</b> · 주변 아파트 평당 <b className="num">{won(Math.round(nearby.perPyeong))}</b>
                  <b className="num"> ({pct > 0 ? `${pct}% 비쌈` : pct < 0 ? `${-pct}% 쌈` : '비슷'})</b>
                  <span className="block text-[12px] text-mute">반경 약 1km {nearby.n}개 단지의 최근 12개월 거래 중앙값(전용면적 기준). 새 아파트라 보통 더 비싸요.</span>
                </p>
              );
            })()}
            {picked.models.length > 0 && (
              <>
                <ul className="mt-2 grid gap-0.5 text-sm" aria-label="주택형별 분양가">
                  {picked.models.map((m) => (
                    <li key={m.type}>
                      <button
                        type="button"
                        disabled={m.price == null}
                        onClick={() => {
                          if (m.price == null) return;
                          // 공고의 계약일과 입주 예정 달을 '돈 내는 일정'·'매수 절차'에 넣어 둔다.
                          // 같은 공고의 다른 주택형을 고른 것이면 직접 고친 날짜를 지우지 않게 그대로 둔다
                          if (loadDealDates().presaleId !== picked.id)
                            saveDealDates({ presaleId: picked.id, presaleContract: picked.contractBegin ?? '', moveIn: picked.moveIn && /^\d{6}$/.test(picked.moveIn) ? `${picked.moveIn.slice(0, 4)}-${picked.moveIn.slice(4)}-01` : '' });
                          onUsePrice({ aptName: picked.name, dong: '', jibun: '', areaM2: m.areaM2, floor: 0, price: m.price, date: picked.noticeDate ?? '', buildYear: 0 }, picked.address);
                        }}
                        className="flex min-h-10 w-full items-center justify-between gap-3 rounded-md px-1.5 text-left hover:bg-stone disabled:hover:bg-transparent"
                      >
                        <span className="text-mute">{typeLabel(m.type)} · 전용 {m.areaM2}㎡ · {m.units}세대{modelFits && !modelFits(m) ? ' · 조건 밖' : ''}</span>
                        <b className={`num flex-none ${m.price != null ? (m.price <= pickedMax ? 'text-ok' : '') : ''}`}>{m.price != null ? <>{won(m.price)} <span aria-hidden>›</span><span className="sr-only">, 이 값으로 살 수 있나 보기</span></> : '—'}</b>
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-[12px] text-mute">주택형별 최고 분양가예요.</p>
                {picked.minPrice != null && (() => {
                  // 분양은 계약 때 계약금만 먼저 낸다 (중도금은 보통 집단대출)
                  const dep = Math.round((picked.minPrice * DEAL_RULES.presaleDepositPct) / 100);
                  const pl = placeOf(picked.address);
                  // 공고에 적힌 규제를 먼저 본다. 없으면 주소로 (경기에서 구를 못 읽었으면 모르니 말하지 않는다)
                  const regulated = picked.rules?.length
                    ? picked.rules.some((r) => /투기과열|조정/.test(r))
                    : (pl.province !== 'gyeonggi' || Boolean(pl.district)) && regionOf(pl.province, pl.district ?? '') === 'regulated';
                  const ownMiddle = regulated ? Math.round((picked.minPrice * (DEAL_RULES.presaleMiddlePct - DEAL_RULES.presaleMiddleLoanPct.regulated)) / 100) : 0;
                  return (
                    <p className="mt-1.5 text-sm">
                      계약금({DEAL_RULES.presaleDepositPct}% 기준) <b className="num">{won(dep)}</b>부터
                      {cash > 0 && (cash >= dep ? <span className="text-ok"> · 지금 현금으로 낼 수 있어요</span> : <b className="text-brick"> · 지금 현금보다 {won(dep - cash)} 많아요</b>)}
                      {ownMiddle > 0 && (
                        <span className="block text-mute">
                          규제지역이라 중도금 중 <b className="num">{won(ownMiddle)}</b>도 입주 전에 내 돈으로 내야 할 수 있어요 (대출은 보통 분양가의 {DEAL_RULES.presaleMiddleLoanPct.regulated}%까지)
                        </span>
                      )}
                    </p>
                  );
                })()}
              </>
            )}
            {picked.results && picked.results.some((r) => r.rate || r.minScore != null) && (
              <section className="mt-2 rounded-lg bg-stone/70 px-2.5 py-2 text-sm" aria-label="당첨 결과">
                <p className="font-bold">당첨 결과 <span className="text-[12px] font-normal text-mute">1순위 해당지역</span></p>
                <ul className="num mt-1 grid gap-0.5">
                  {picked.results.filter((r) => r.rate || r.minScore != null).map((r) => (
                    <li key={r.type} className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="text-mute">
                        {typeLabel(r.type)} · {r.rate === '미달' ? '미달' : r.rate ? `${r.rate} : 1` : '경쟁률 —'}
                      </span>
                      {r.minScore != null && (
                        <span>
                          가점 <b>{r.minScore}</b>{r.maxScore != null && r.maxScore !== r.minScore ? `~${r.maxScore}` : ''}점
                          {myScore != null && (myScore >= r.minScore ? <b className="text-ok"> · 내 점수면 당첨권</b> : <b className="text-brick"> · {Math.ceil(r.minScore - myScore)}점 부족</b>)}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-[12px] text-mute">
                  {myScore != null ? `내 청약 가점 ${myScore}점 (계산기 '청약 가점' 탭). ` : "계산기 '청약 가점' 탭을 채우면 내 점수와 견줘 봐요. "}
                  가점은 당첨자 중 최저~최고예요.
                </p>
              </section>
            )}
            <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              <button
                type="button"
                aria-pressed={watch.includes(picked.id)}
                onClick={() => setWatch(watch.includes(picked.id) ? watch.filter((x) => x !== picked.id) : [...watch, picked.id])}
                className="inline-flex min-h-11 items-center rounded-lg border border-ink px-3 text-sm font-bold"
              >
                {watch.includes(picked.id) ? '★ 관심 공고' : '☆ 관심 공고에 담기'}
              </button>
              {picked.url && /^https?:\/\//.test(picked.url) && (
                <a href={picked.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-lg bg-ink px-4 text-sm font-bold text-panel">청약홈 공고 보기 ↗</a>
              )}
              {presaleEvents(picked, today).length > 0 && (
                <button
                  type="button"
                  onClick={() => downloadIcs(`청약 일정 ${picked.name.replace(/[\\/:*?"<>|]/g, ' ')}.ics`, presaleEvents(picked, today))}
                  className="inline-flex min-h-11 items-center text-sm font-bold underline underline-offset-2"
                >
                  캘린더에 추가 (.ics)
                </button>
              )}
              {onNearby && (
                <button
                  type="button"
                  onClick={() => {
                    // 분양가와 견주게 단지 단계로 연다
                    sessionStorage.setItem(VIEW_KEY, JSON.stringify({ lat: picked.lat, lng: picked.lng, level: 4 }));
                    onNearby();
                  }}
                  className="inline-flex min-h-11 items-center text-sm font-bold underline underline-offset-2"
                >
                  주변 아파트 시세 보기
                </button>
              )}
              <a href={`https://map.kakao.com/link/map/${encodeURIComponent(picked.name)},${picked.lat},${picked.lng}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-sm text-mute underline underline-offset-2">
                카카오맵에서 주변 보기
              </a>
            </p>
          </div>
        )}
      </div>
      {state === 'ok' && watched.length > 0 && (
        <section className="mt-3" aria-label="관심 공고">
          <h2 className="text-base font-bold">관심 공고 <span className="text-sm font-normal text-mute">{watched.length}곳</span></h2>
          <ul className="mt-1 divide-y divide-line lg:grid lg:grid-cols-2 lg:gap-x-10 lg:divide-y-0">{watched.map(row)}</ul>
        </section>
      )}
      {state === 'ok' && listed.length > 0 && (
        <section className="mt-3" aria-labelledby="presale-list-h">
          <h2 id="presale-list-h" className="text-base font-bold">공고 목록 <span className="text-sm font-normal text-mute">{listed.length}곳{updated ? ` · 청약홈 ${updated} 기준` : ''}</span></h2>
          <ul className="mt-1 divide-y divide-line lg:grid lg:grid-cols-2 lg:gap-x-10 lg:divide-y-0">
            {listed.slice(0, more).map(row)}
          </ul>
          {listed.length > more && (
            <button type="button" onClick={() => setMore(more + LIST_STEP)} className="mt-1 min-h-11 text-sm font-bold underline underline-offset-2">
              {Math.min(LIST_STEP, listed.length - more)}곳 더 보기
            </button>
          )}
        </section>
      )}
    </div>
  );
}

function pin(name: string, price: string, cls: string) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = `hr-pin ${cls}`;
  const n = document.createElement('span');
  n.className = 'n';
  n.textContent = name;
  const p = document.createElement('span');
  p.className = 'p';
  p.textContent = price;
  el.append(n, ' ', p);
  return el;
}

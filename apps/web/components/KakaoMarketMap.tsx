'use client';

import { useOtherTab } from '@/lib/otherTab';
import { fetchJson } from '@/lib/fetchJson';
import { AreaTable, DealRow } from './AreaTable';
import { Retry } from './Retry';
import { kaptLine, type KaptSummary } from '@/lib/kaptLine';
import { useEffect, useRef, useState } from 'react';
import { AREA_BANDS, comma, formatManwon as won, type AreaBand, type ComplexAreaStat, type Trade } from '@terrahoming/engine';
import { Select } from './ui';

/**
 * 카카오 지도 위 실거래 가격.
 * 멀리서는 구, 조금 가까이는 동, 더 가까이는 단지별 최근 거래가를 띄운다.
 * 가격은 우리 서버 DB(/api/market/map)에서만 읽는다. 같은 화면 요청은 브라우저에 담아 두고,
 * 지도를 움직이는 동안에는 부르지 않고 멈춘 뒤(idle) 한 번만 부른다.
 */

/* 카카오 SDK 중 쓰는 부분만 */
interface KLatLng { getLat(): number; getLng(): number }
export interface KMap {
  getLevel(): number;
  getBounds(): { getSouthWest(): KLatLng; getNorthEast(): KLatLng };
  setLevel(l: number, o?: { anchor?: KLatLng }): void;
  setCenter(c: KLatLng): void;
  getCenter(): KLatLng;
  relayout(): void;
  addControl(c: object, pos: number): void;
  /** 지도를 픽셀만큼 부드럽게 민다 (중심이 dx, dy만큼 움직인다) */
  panBy?(dx: number, dy: number): void;
  getProjection?(): { containerPointFromCoords(c: KLatLng): { x: number; y: number } };
}
export interface KOverlay { setMap(m: KMap | null): void }
interface Kakao {
  maps: {
    load(cb: () => void): void;
    LatLng: new (lat: number, lng: number) => KLatLng;
    Map: new (el: HTMLElement, o: { center: KLatLng; level: number }) => KMap;
    CustomOverlay: new (o: { position: KLatLng; content: HTMLElement; yAnchor?: number; clickable?: boolean; zIndex?: number }) => KOverlay;
    event: { addListener(t: KMap, e: string, cb: () => void): void };
    ZoomControl: new () => object;
    ControlPosition: { RIGHT: number };
  };
}
declare global {
  interface Window { kakao?: Kakao }
}

let sdk: Promise<Kakao> | null = null;
export function loadSdk(key: string): Promise<Kakao> {
  sdk ??= new Promise<Kakao>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(key)}&autoload=false`;
    s.async = true;
    // 다시 부를 수 있게 실패는 기억하지 않는다
    const fail = () => {
      sdk = null;
      reject(new Error('kakao sdk'));
    };
    s.onload = () => (window.kakao ? window.kakao.maps.load(() => resolve(window.kakao!)) : fail());
    s.onerror = fail;
    document.head.appendChild(s);
  });
  return sdk;
}

type Level = 'gu' | 'dong' | 'complex';
export interface Item {
  id: string;
  name: string;
  lat: number;
  lng: number;
  deals: number;
  medianPrice?: number | null;
  perPyeong?: number | null;
  lastPrice?: number | null;
  lastArea?: number | null;
  lastDate?: string | null;
  dong?: string;
  lawd?: string;
  jibun?: string;
  /** 단지 검색 결과에만: 구 이름 */
  gu?: string;
  /** 시군구 전체 이름 ('경기도 성남시 분당구'), 계산기 지역용 */
  place?: string;
  buildYear?: number | null;
  /** 공동주택관리정보(K-apt)와 짝이 맞은 단지만 */
  kapt?: KaptSummary;
}
/** 카카오 지도 레벨(1 가까움 ~ 14 멂)에 따라 보여 줄 단위 */
export const levelFor = (zoom: number): Level => (zoom >= 8 ? 'gu' : zoom >= 6 ? 'dong' : 'complex');
/** 지도 라벨: '강남구' → '강남', '성남시 분당구' → '분당', '중구'는 그대로 */
export const shortName = (n: string) => {
  const last = n.split(' ').pop()!;
  return last.length > 2 ? last.replace(/[구시]$/, '') : n.includes(' ') || /시$/.test(last) ? last.replace(/[구시]$/, '') : last;
};
/** 처음 보여 주는 곳: 서울 전체 (구 단계) */
export const HOME = { lat: 37.54, lng: 127.0, level: 9 };
/** 계산기에 다녀와도 보던 곳으로 돌아오게 (탭을 닫으면 잊는다) */
export const VIEW_KEY = 'homeready.map.view';
/** 단지 페이지에서 '지도에서 보기'로 넘긴 단지: 지도가 열리면 카드까지 연다 (한 번 쓰고 지운다) */
export const FOCUS_KEY = 'homeready.map.focus';
export function savedView(): typeof HOME {
  try {
    const v = JSON.parse(sessionStorage.getItem(VIEW_KEY) ?? 'null') as typeof HOME | null;
    return v && [v.lat, v.lng, v.level].every(Number.isFinite) ? v : HOME;
  } catch {
    return HOME;
  }
}
/** 핀에 들어갈 짧은 금액: 9.5억, 12억, 2,700만 */
export const short = (v: number) => (v >= 10_000 ? `${+(v / 10_000).toFixed(1)}억` : `${comma(Math.round(v / 100) * 100)}만`);

/** 다음 접속에도 기억하는 값 (localStorage, JSON). 처음 그릴 때는 init (서버 렌더와 맞추려고) */
/** ok: 목록에서 화면이 쓸 수 있는 항목만 남긴다 (틀린 항목 하나로 화면 전체가 죽지 않게) */
export function useStored<T>(key: string, init: T, ok: (x: unknown) => boolean = (x) => x !== null): [T, (v: T) => void] {
  const [v, setV] = useState(init);
  const read = () => {
    try {
      const s: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
      if (Array.isArray(init)) {
        // 지워졌으면(모두 지우기·가져오기) 화면의 목록도 비운다. 남겨 두면 다음에 담을 때 지운 목록이 되살아난다
        setV((Array.isArray(s) ? s.filter(ok) : init) as T);
      } else if (s !== null && typeof s === typeof init) setV((typeof init === 'object' ? { ...init, ...(s as object) } : s) as T);
    } catch {}
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(read, [key]);
  // 쌓아 두는 목록만 맞춘다 (지도 필터 같은 보기 설정은 탭마다 다르게 둘 수 있다)
  useOtherTab(key, () => Array.isArray(init) && read());
  return [v, (n: T) => {
    setV(n);
    try {
      localStorage.setItem(key, JSON.stringify(n));
    } catch {}
  }];
}
const BUILT = [['all', '전체'], ['5', '5년 이내'], ['10', '10년 이내'], ['20', '20년 이내'], ['old', '20년 넘음']] as const;
type Built = (typeof BUILT)[number][0];
/**
 * 단지 단계 필터 (건축연도는 예전부터 따로 기억해 따로 둔다). k는 지도 API 파라미터 이름과 같다.
 * kapt: 공동주택관리정보(K-apt)에 있는 단지만 걸러진다. tag: 필터 요약에 붙이는 말
 */
const APT_FILTERS: ReadonlyArray<{ k: string; label: string; opts: ReadonlyArray<readonly [string, string]>; kapt?: boolean; tag?: string }> = [
  { k: 'band', label: '평형', opts: [['all', '전체'], ...(Object.entries(AREA_BANDS) as Array<[AreaBand, { short: string }]>).map(([k, b]) => [k, b.short] as const)] },
  { k: 'price', label: '최근 거래가', opts: [['all', '전체'], ['u3', '3억 이하'], ['3to6', '3~6억'], ['6to9', '6~9억'], ['o9', '9억 초과']] },
  { k: 'deals', label: '12개월 거래', opts: [['all', '전체'], ['5', '5건 이상'], ['10', '10건 이상'], ['30', '30건 이상']], tag: '거래 ' },
  { k: 'hh', label: '세대수', opts: [['all', '전체'], ['300', '300세대 이상'], ['500', '500세대 이상'], ['1000', '1000세대 이상']], kapt: true },
  { k: 'sub', label: '지하철역까지 걸어서', opts: [['all', '전체'], ['5', '5분 이내'], ['10', '10분 이내']], kapt: true, tag: '역 ' },
  { k: 'park', label: '세대당 주차', opts: [['all', '전체'], ['1', '1대 이상'], ['1.2', '1.2대 이상']], kapt: true, tag: '주차 ' },
  { k: 'hall', label: '복도', opts: [['all', '전체'], ['stair', '계단식']], kapt: true },
  { k: 'heat', label: '난방', opts: [['all', '전체'], ['district', '지역난방'], ['individual', '개별난방'], ['central', '중앙난방']], kapt: true },
];
type AptFilter = Record<string, string>;
const pick = (opts: ReadonlyArray<readonly [string, string]>, v: string | undefined) => (opts.some(([k]) => k === v) ? v! : opts[0]![0]);
/** K-apt 단지 정보 한 줄: '1,200세대 · 24개 동 · 2호선 사당역 걸어서 5분 이내 · 세대당 주차 1.3대 · 계단식 · 지역난방 · 시공 현대건설' */
const LIST_STEP = 20;
/** 관심 단지는 이만큼까지 (목록을 열 때 단지마다 거래를 한 번씩 받는다) */
export const WATCH_MAX = 20;
export type Watched = Item & { /** 마지막으로 본 거래 날짜 (이보다 새 거래가 있으면 '새 거래') */ seen?: string };
const optStr = (v: unknown) => v === undefined || v === null || typeof v === 'string';
export const isWatched = (x: unknown): boolean => {
  const w = x as Partial<Watched> | null;
  return !!w && typeof w.id === 'string' && typeof w.name === 'string' && Number.isFinite(w.lat) && Number.isFinite(w.lng) && [w.dong, w.lawd, w.jibun, w.gu, w.place, w.lastDate, w.seen].every(optStr);
};
type Latest = { date: string; price: number; areaM2: number };

const memo = new Map<string, { at: number; p: Promise<{ items: Item[]; truncated?: boolean; updatedAt?: string | null }> }>();
/** 자료는 새벽에 바뀐다. 밤새 켜 둔 앱도 새 자료를 받게 오래된 것은 버린다 */
const MEMO_MS = 3_600_000;
export function getItems(url: string) {
  const hit = memo.get(url);
  let p = hit && Date.now() - hit.at < MEMO_MS ? hit.p : undefined;
  if (!p) {
    p = fetchJson<{ items: Item[]; truncated?: boolean; updatedAt?: string | null }>(url);
    p.catch(() => memo.delete(url));
    memo.delete(url);
    memo.set(url, { at: Date.now(), p });
    if (memo.size > 200) memo.delete(memo.keys().next().value!);
  }
  return p;
}

/**
 * 고른 핀을 진하게 표시하고, 아래에 뜬 카드가 그 핀을 가리면 지도를 밀어 보이게 한다.
 * 핀은 자료를 받은 뒤 늦게 생기기도 해서, 만들 때도 pickedId로 표시한다 (markPin)
 */
export const markPin = (el: HTMLElement, id: string, pickedId: string | undefined) => {
  el.dataset.pin = id;
  el.classList.toggle('sel', id === pickedId);
};
const PAN_MS = 700;
export function usePickedPin(
  mapRef: React.RefObject<KMap | null>,
  box: React.RefObject<HTMLDivElement | null>,
  card: React.RefObject<HTMLDivElement | null>,
  picked: { id: string; lat: number; lng: number } | null,
  /** 카드 높이를 바꾸는 자료 (오면 한 번 더 본다) */
  grown: unknown,
) {
  useEffect(() => {
    for (const el of box.current?.querySelectorAll<HTMLElement>('[data-pin]') ?? []) el.classList.toggle('sel', el.dataset.pin === picked?.id);
  }, [box, picked]);
  /** 지도를 민 때. panBy는 부드럽게 움직이므로, 멎기 전에 다시 재면 이미 민 만큼을 또 민다 */
  const pannedAt = useRef(-Infinity);
  useEffect(() => {
    if (!picked) return;
    const t = setTimeout(() => {
      const map = mapRef.current;
      const k = window.kakao;
      const c = card.current;
      const b = box.current;
      if (!map?.panBy || !map.getProjection || !k || !c || !b) return;
      const at = map.getProjection().containerPointFromCoords(new k.maps.LatLng(picked.lat, picked.lng));
      const right = c.offsetLeft + c.offsetWidth;
      // 핀은 좌표 위쪽으로 그려진다: 좌표가 카드 위끝보다 위면 다 보인다
      if (at.y < c.offsetTop || at.x > right + 60) return;
      pannedAt.current = performance.now();
      if (b.clientWidth - right > 200) map.panBy(at.x - (right + b.clientWidth) / 2, 0); // 넓은 화면: 카드 오른쪽 빈 곳으로
      else map.panBy(0, at.y - Math.max(60, c.offsetTop - 12)); // 휴대폰: 카드 바로 위로
    }, Math.max(16, PAN_MS - (performance.now() - pannedAt.current)));
    return () => clearTimeout(t);
  }, [mapRef, box, card, picked, grown]);
}

/**
 * 카드를 열면 초점을 카드로, 닫으면 연 곳(핀·목록)으로 옮긴다.
 * 핀이 수백 개라 카드가 핀 뒤에 있으면 키보드·화면 읽기로는 닿기 어렵다. 닫는 함수를 돌려준다
 */
export function useCardFocus(box: React.RefObject<HTMLDivElement | null>, card: React.RefObject<HTMLDivElement | null>, picked: { id: string } | null, close: () => void) {
  const opener = useRef<HTMLElement | null>(null);
  const id = picked?.id;
  useEffect(() => {
    if (!id) return;
    const from = document.activeElement;
    if (!card.current?.contains(from)) opener.current = from instanceof HTMLElement && from !== document.body && !(from instanceof HTMLInputElement) ? from : null;
    card.current?.focus({ preventScroll: true });
  }, [card, id]);
  return () => {
    close();
    const to = opener.current?.isConnected ? opener.current : box.current;
    if (to === box.current && to) to.tabIndex = -1;
    to?.focus({ preventScroll: true });
  };
}

export function KakaoMarketMap({ jsKey, type, maxPrice, onUsePrice, tall = false, search = false, onSdkError, leading, watch, setWatch, focus, onFocusDone, onGu, corner }: {
  jsKey: string;
  type: 'apt' | 'villa';
  maxPrice: number;
  onUsePrice: (t: Trade, place?: string, /** 같은 면적 전세 중앙값 (계산기 전세 vs 매매에 넣는다) */ jeonse?: number) => void;
  /** 지도 탭: 화면 높이에 맞춘다 */
  tall?: boolean;
  /** 단지 이름·동 검색 칸 */
  search?: boolean;
  /** 카카오 SDK를 못 불러왔을 때 (도메인 미등록·차단 등) */
  onSdkError?: () => void;
  /** 검색 칸 앞에 놓을 것 (집 종류·지도 종류 토글) */
  leading?: React.ReactNode;
  /** 관심 단지 (목록은 지도 밖에서 그린다) */
  watch: Watched[];
  setWatch: (w: Watched[]) => void;
  /** 이 단지로 옮겨 카드를 연다 (seq가 바뀔 때마다) */
  focus?: { item: Item; seq: number } | null;
  /** focus로 옮겼다 (비워 두지 않으면 지도를 다시 열 때 또 그 단지로 간다) */
  onFocusDone?: () => void;
  /** 구를 누르거나 단지를 열면 그 구 코드 (지도 아래 구 시세가 따라간다) */
  onGu?: (lawd: string) => void;
  /** 지도 오른쪽 아래에 띄울 것 (지도 아래로 내려가는 버튼 등, 단지 카드가 열리면 숨긴다) */
  corner?: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<KMap | null>(null);
  /** 지도에 올린 핀 (모양·내용이 같으면 같은 열쇠) */
  const overlays = useRef(new Map<string, KOverlay>());
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [picked, setPicked] = useState<Item | null>(null);
  /** 관심 단지에서 연 카드: 담은 날의 값이라 받은 최근 거래로 바꿔 보여 준다 (핀·검색에서 연 것은 지금 자료다) */
  const [snapshot, setSnapshot] = useState<Item | null>(null);
  // 집 종류를 바꾸면 열어 둔 단지 카드는 닫는다 (아래의 '이 단지로 옮기기'보다 먼저 돌아야 한다)
  useEffect(() => setPicked(null), [type]);
  const [note, setNote] = useState('');
  /** 지도는 떠 있는데 옮긴 자리의 자료를 못 받았다 (그려 둔 핀은 그대로 둔다) */
  const [stale, setStale] = useState(false);
  /** 지도를 처음부터 다시 불러온 횟수 */
  const [attempt, setAttempt] = useState(0);
  // 자료를 모은 시각 (새벽 배치가 통계를 다시 만든 때). 하루 반 넘게 지나면 배치가 늦어진 것
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    getItems(`/api/market/map?level=gu&type=${type}`).then((d) => alive && setUpdatedAt(d.updatedAt ?? null), () => {});
    return () => {
      alive = false;
    };
  }, [type]);
  /** 단지 단계에서 화면 안 단지 (지도 아래 목록, 거래 많은 순) */
  const [list, setList] = useState<Item[]>([]);
  const [more, setMore] = useState(LIST_STEP);
  const listCond = useRef('');
  /** 살 수 있는 곳만 (계산기 조건이 있을 때) */
  const [onlyFits, setOnlyFits] = useStored('homeready.map.onlyFits.v1', false);
  /** 건축연도 (단지 단계에서만 거른다) */
  const [built, setBuilt] = useStored<Built>('homeready.map.built.v1', 'all');
  const [filter, setFilter] = useStored<AptFilter>('homeready.map.filter.v1', {});
  const f: AptFilter = Object.fromEntries(APT_FILTERS.map((x) => [x.k, pick(x.opts, filter[x.k])]));
  const on = APT_FILTERS.filter((x) => f[x.k] !== 'all');
  // 지도 API에 붙일 필터 (단지 단계에서만)
  const filterQuery = on.map((x) => `&${x.k}=${f[x.k]}`).join('');
  const latest = useRef<{ type: typeof type; maxPrice: number; onlyFits: boolean; built: string; filterQuery: string; pickedId?: string }>({ type, maxPrice, onlyFits, built, filterQuery });
  latest.current = { pickedId: picked?.id, type, maxPrice, onlyFits: onlyFits && maxPrice > 0, built: BUILT.some(([k]) => k === built) ? built : 'all', filterQuery };
  // 필터 요약 ('필터 · 60~85㎡ · 6~9억')
  const applied = [built !== 'all' && BUILT.find(([k]) => k === built)?.[1], ...on.map((x) => `${x.tag ?? ''}${x.opts.find(([k]) => k === f[x.k])?.[1]}`)].filter(Boolean);
  const refresh = useRef<() => void>(() => {});
  const onSdkErrorRef = useRef(onSdkError);
  onSdkErrorRef.current = onSdkError;
  const card = useRef<HTMLDivElement>(null);
  // 고른 단지의 최근 거래 (카드에 최근 순으로)
  const [deals, setDeals] = useState<Array<{ date: string; price: number; areaM2: number; floor: number }>>([]);
  const [areas, setAreas] = useState<ComplexAreaStat[]>([]);
  const [dealCount, setDealCount] = useState<number | null>(null);
  const [dealsFailed, setDealsFailed] = useState(false);
  const [dealsTry, setDealsTry] = useState(0);
  usePickedPin(mapRef, box, card, picked, deals);
  const closeCard = useCardFocus(box, card, picked, () => setPicked(null));
  const fresh = picked && picked === snapshot ? deals[0] : undefined;
  /** 카드에 보일 값 */
  const shownItem: Item | null = picked && fresh ? { ...picked, lastPrice: fresh.price, lastArea: fresh.areaM2, lastDate: fresh.date, deals: dealCount ?? picked.deals } : picked;
  const watching = picked ? watch.some((w) => w.id === picked.id) : false;
  const onGuRef = useRef(onGu);
  onGuRef.current = onGu;
  useEffect(() => {
    if (picked?.lawd) onGuRef.current?.(picked.lawd);
  }, [picked]);
  useEffect(() => {
    setDeals([]);
    setAreas([]);
    setDealCount(null);
    setDealsFailed(false);
    if (!picked?.lawd || !picked.jibun || !picked.dong) return;
    const ctl = new AbortController();
    fetchJson<{ trades: typeof deals; areas?: ComplexAreaStat[]; count?: number }>(`/api/market/complex-trades?${new URLSearchParams({ lawd: picked.lawd, dong: picked.dong, jibun: picked.jibun, name: picked.name })}`, ctl.signal)
      .then((d) => {
        setDeals(d.trades);
        setAreas(d.areas ?? []);
        setDealCount(d.count ?? null);
      }, () => !ctl.signal.aborted && setDealsFailed(true));
    return () => ctl.abort();
  }, [picked, dealsTry]);
  // 관심 단지 카드를 열어 최근 거래를 봤으면 '새 거래' 표시를 지운다
  useEffect(() => {
    const top = deals[0]?.date;
    if (!picked) return;
    if (!top) {
      // 담을 때 본 거래가 모두 해제됐으면(최근 거래가 하나도 없음) 그 값을 지운다. 열두 달이 지나 빠진 것은 둔다
      const gone = watch.find((x) => x.id === picked.id);
      const since = new Date(Date.now() - 330 * 86_400_000).toISOString().slice(0, 10);
      if (dealCount === 0 && gone?.lastPrice != null && (gone.lastDate ?? '') >= since) setWatch(watch.map((x) => (x.id === picked.id ? { ...x, lastPrice: null, lastArea: null, lastDate: null } : x)));
      return;
    }
    const w = watch.find((x) => x.id === picked.id);
    // 담은 값(저축 목표 고르기에도 쓴다)도 본 거래로 맞춘다
    const d = deals[0]!;
    // 마지막 거래가 해제되면 날짜가 앞으로 돌아가므로 다르기만 하면 바꾼다
    if (w && ((w.seen ?? '') < top || w.lastDate !== top || w.lastPrice !== d.price)) setWatch(watch.map((x) => (x.id === picked.id ? { ...x, seen: (x.seen ?? '') > top ? x.seen : top, lastPrice: d.price, lastArea: d.areaM2, lastDate: d.date } : x)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deals, dealCount]);
  // 단지 이름 검색 (아파트만: 빌라는 단지 좌표가 없다)
  const [q, setQ] = useState('');
  const [result, setFound] = useState<{ q: string; items: Item[] | 'error' } | null>(null);
  /** 지금 검색어의 결과 (새 결과가 오기 전에는 비운다. 앞 검색의 단지로 가지 않게) */
  const found = result && result.q === q.trim() ? result.items : null;
  // 결과가 오기 전에 Enter를 쳤으면 온 뒤에 첫 단지로 간다
  const enter = useRef('');
  const [findTry, setFindTry] = useState(0);
  useEffect(() => {
    const t = q.trim();
    if (t.length < 2) return setFound(null);
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      fetchJson<{ items: Item[] }>(`/api/market/complexes?q=${encodeURIComponent(t)}`, ctl.signal)
        .then((d) => {
          setFound({ q: t, items: d.items });
          if (enter.current === t && d.items[0]) goToRef.current(d.items[0]);
          enter.current = '';
        }, () => !ctl.signal.aborted && setFound({ q: t, items: 'error' }));
    }, 250);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [q, findTry]);
  const goTo = (it: Item) => {
    const k = window.kakao;
    if (!k || !mapRef.current) return;
    mapRef.current.setCenter(new k.maps.LatLng(it.lat, it.lng));
    mapRef.current.setLevel(4);
    setPicked(it);
    setQ('');
  };
  // 지도 밖(관심 단지 목록)에서 고른 단지로 옮긴다. 지도를 아직 불러오는 중이면 불러온 뒤에
  const pendingFocus = useRef<Item | null>(null);
  const goToRef = useRef(goTo);
  const onFocusDoneRef = useRef(onFocusDone);
  onFocusDoneRef.current = onFocusDone;
  goToRef.current = goTo;
  useEffect(() => {
    if (!focus) return;
    setSnapshot(focus.item);
    if (mapRef.current) {
      goTo(focus.item);
      onFocusDone?.();
    } else pendingFocus.current = focus.item;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.seq]);
  // 키가 작은 휴대폰에서는 지도 아래쪽이 화면 밖일 수 있어, 카드를 열면 화면 안으로 당긴다
  useEffect(() => {
    if (picked) card.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [picked]);

  useEffect(() => {
    let alive = true;
    loadSdk(jsKey).then(
      (k) => {
        if (!alive || !box.current) return;
        const start = savedView();
        const map = new k.maps.Map(box.current, { center: new k.maps.LatLng(start.lat, start.lng), level: start.level });
        // 휠·핀치 말고도 버튼으로 확대·축소할 수 있게
        map.addControl(new k.maps.ZoomControl(), k.maps.ControlPosition.RIGHT);
        mapRef.current = map;
        if (pendingFocus.current) {
          goToRef.current(pendingFocus.current);
          pendingFocus.current = null;
          onFocusDoneRef.current?.();
        }
        let seq = 0;
        refresh.current = () => {
          const zoom = map.getLevel();
          const c = map.getCenter();
          try {
            sessionStorage.setItem(VIEW_KEY, JSON.stringify({ lat: c.getLat(), lng: c.getLng(), level: zoom }));
          } catch {}
          const lv = levelFor(zoom);
          const b = map.getBounds();
          const sw = b.getSouthWest();
          const ne = b.getNorthEast();
          // 주소를 0.01도로 맞춰 캐시를 살리되 바깥쪽으로 넓힌다: 반올림하면 가까이 확대한 휴대폰 화면(폭 0.005도)이 폭 0이 된다
          const [s, w, n, e] = [sw.getLat(), sw.getLng(), ne.getLat(), ne.getLng()];
          const bbox = [Math.floor(s * 100), Math.floor(w * 100), Math.ceil(n * 100), Math.ceil(e * 100)].map((x) => (x / 100).toFixed(2)).join(',');
          // 받은 것 중 화면 안(가장자리에 걸친 핀까지 조금 넉넉히)만 쓴다
          const inView = (it: Item) => lv === 'gu' || (Math.abs(it.lat - (s + n) / 2) <= (n - s) * 0.55 && Math.abs(it.lng - (w + e) / 2) <= (e - w) * 0.55);
          const q = latest.current.type === 'apt' ? `${latest.current.built !== 'all' ? `&built=${latest.current.built}` : ''}${latest.current.filterQuery}` : '';
          const byYear = q !== '';
          const url = `/api/market/map?level=${lv}&type=${latest.current.type}${lv === 'gu' ? '' : `&bbox=${bbox}`}${lv === 'complex' ? q : ''}`;
          const my = ++seq;
          getItems(url).then(
            (res) => {
              if (my !== seq || !alive) return;
              setStale(false);
              const d = { ...res, items: res.items.filter(inView) };
              // 단지 단계를 벗어나면 열어 둔 단지 카드는 닫는다 (지도를 가리지 않게)
              if (lv !== 'complex') setPicked(null);
              setNote(d.truncated ? '단지가 많아 거래가 많은 곳부터 일부만 보여요. 더 확대해 보세요.' : byYear && lv !== 'complex' ? '필터는 단지가 보일 만큼 확대하면 적용돼요.' : '');
              if (d.items.length === 0) {
                // 구 단계는 화면과 상관없이 전체라, 그것도 비면 이 종류 자료가 아직 하나도 없다 (구 단계 응답은 캐시에서)
                const t = latest.current.type;
                const gu = lv === 'gu' ? Promise.resolve(res) : getItems(`/api/market/map?level=gu&type=${t}`);
                gu.then(
                  (g) =>
                    my === seq && alive && setNote(
                      g.items.length === 0 ? `아직 모은 ${t === 'villa' ? '빌라' : '아파트'} 실거래가 없어요.`
                      : t === 'villa' && lv === 'complex' ? '빌라는 단지별 위치가 없어 동까지만 보여요. 조금 축소해 보세요.'
                      : byYear ? '이 화면에는 고른 조건의 단지가 없어요.'
                      : '이 화면에는 아직 자료가 없어요.',
                    ),
                  () => {},
                );
              }
              const priceOf = (it: Item) => (lv === 'complex' ? it.lastPrice : it.medianPrice);
              const fitsMax = (it: Item) => latest.current.maxPrice > 0 && priceOf(it) != null && priceOf(it)! <= latest.current.maxPrice;
              const shown = latest.current.onlyFits ? d.items.filter(fitsMax) : d.items;
              setList(lv === 'complex' ? shown : []);
              // 지도를 옮겨도(카드에 가린 핀을 보이려고 앱이 밀 때도) 펼친 만큼은 둔다. 조건이 바뀔 때만 처음으로
              const cond = `${lv}|${latest.current.type}|${q}|${latest.current.onlyFits}`;
              if (cond !== listCond.current) setMore(LIST_STEP);
              listCond.current = cond;
              if (d.items.length > 0 && shown.length === 0)
                setNote(lv === 'complex' ? '이 화면에는 최대 매매가 안의 단지가 없어요. 지도를 옮기거나 축소해 보세요.' : '최대 매매가 안인 곳이 이 화면에 없어요.');
              // 지도를 조금 옮기면 핀은 대부분 그대로다: 같은 핀은 두고 바뀐 것만 빼고 넣는다
              const before = overlays.current;
              const after = new Map<string, KOverlay>();
              const entries = shown.map((it) => {
                const fits = fitsMax(it);
                const cls = `hr-pin ${lv} ${fits ? 'fits' : latest.current.maxPrice > 0 ? 'over' : ''}`;
                return { it, fits, cls, key: `${cls}|${JSON.stringify(it)}` };
              });
              const keep = new Set(entries.map((x) => x.key));
              for (const [key, o] of before) if (!keep.has(key)) o.setMap(null);
              for (const { it, fits, cls, key } of entries) {
                if (after.has(key)) continue;
                const old = before.get(key);
                if (old) {
                  after.set(key, old);
                  continue;
                }
                const el = document.createElement('button');
                el.type = 'button';
                const price = priceOf(it);
                el.className = cls;
                markPin(el, it.id, latest.current.pickedId);
                const nm = document.createElement('span');
                nm.className = 'n';
                // 구 단계는 핀이 몰려 있어 짧은 이름 ('강남구' → '강남'), 화면 읽기에는 전체 이름
                nm.textContent = lv === 'gu' ? shortName(it.name) : it.name;
                const pr = document.createElement('span');
                pr.className = 'p';
                pr.textContent = lv === 'complex' ? (price != null ? short(price) : '—') : it.perPyeong ? short(it.perPyeong) : '—'; // 구·동은 평당가 (지도 아래에 적어 두고 핀은 좁게)
                el.append(nm, ' ', pr);
                // 보이는 글자로 시작해야 음성 명령('강남 8,000만 누르기')으로도 찾는다 (WCAG 2.5.3)
                el.setAttribute('aria-label', `${nm.textContent} ${pr.textContent}, ${lv === 'complex' ? `최근 거래 ${price != null ? won(price) : '없음'}` : `${nm.textContent !== it.name ? `${it.name} ` : ''}중위 평당가`}`);
                el.onclick = () => {
                  if (lv === 'complex') setPicked(it);
                  else {
                    // 구 핀은 id가 구 코드, 동 핀은 '구코드-동'
                    onGuRef.current?.(it.id.split('-')[0]!);
                    map.setLevel(lv === 'gu' ? 7 : 5, { anchor: new k.maps.LatLng(it.lat, it.lng) });
                  }
                };
                const o = new k.maps.CustomOverlay({ position: new k.maps.LatLng(it.lat, it.lng), content: el, yAnchor: 1, clickable: true, zIndex: fits ? 2 : 1 }); // 살 수 있는 곳이 비싼 곳 밑에 깔리지 않게
                o.setMap(map);
                after.set(key, o);
              }
              overlays.current = after;
              setState('ok');
            },
            () => {
              if (my !== seq || !alive) return;
              setStale(true);
              setState((x) => (x === 'ok' ? x : 'error'));
            },
          );
        };
        // 움직이는 동안은 부르지 않고, 멈추면 한 번
        k.maps.event.addListener(map, 'idle', () => refresh.current());
        refresh.current();
      },
      () => {
        if (!alive) return;
        setState('error');
        onSdkErrorRef.current?.();
      },
    );
    return () => {
      alive = false;
      for (const o of overlays.current.values()) o.setMap(null);
      overlays.current.clear();
    };
  }, [jsKey, attempt]);

  // 집 종류·최대 매매가가 바뀌면 다시 그린다 (자료는 캐시에서)
  useEffect(() => {
    refresh.current();
  }, [type, maxPrice, onlyFits, built, filterQuery]);

  return (
    <div>
      <div className="flex flex-wrap items-start gap-x-3">
        {leading}
      {search && type === 'apt' && state === 'ok' && (
        <form role="search" className="mb-2 min-w-[13rem] flex-1" onSubmit={(e) => { e.preventDefault(); if (Array.isArray(found)) { if (found[0]) goTo(found[0]); } else enter.current = q.trim(); }}>
          <input
            type="search"
            aria-label="단지 이름으로 찾기"
            placeholder="단지 이름·동 검색"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="min-h-11 w-full rounded-lg border border-line bg-panel px-3 text-[15px]"
          />
          {q.trim().length >= 2 && found === 'error' && <Retry className="mt-1 text-warn" onRetry={() => setFindTry((x) => x + 1)}>단지를 찾지 못했어요.</Retry>}
          {q.trim().length >= 2 && Array.isArray(found) && (
            found.length > 0 ? (
              <ul className="mt-1 grid gap-0.5 rounded-lg border border-line bg-panel p-1" aria-label="찾은 단지">
                {found.map((it) => (
                  <li key={it.id}>
                    <button type="button" onClick={() => goTo(it)} className="flex min-h-11 w-full items-center justify-between gap-3 rounded-md px-2 text-left hover:bg-stone">
                      <span className="min-w-0 py-1">
                        <b className="break-words">{it.name}</b> <span className="block text-[13px] text-mute sm:inline">{it.gu} {it.dong}</span>
                      </span>
                      {it.lastPrice != null && <span className={`num flex-none text-sm font-bold ${maxPrice > 0 && it.lastPrice <= maxPrice ? 'text-ok' : ''}`}>{won(it.lastPrice)}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-[13px] text-mute">찾는 단지가 없어요.</p>
            )
          )}
        </form>
      )}
      </div>
      {type === 'apt' && state === 'ok' && (
        <details className="group mb-2 rounded-lg border border-line bg-panel px-3">
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-sm font-bold"><span>필터{applied.map((a) => ` · ${a}`).join('')}</span><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden className="flex-none text-mute transition-transform group-open:rotate-180"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg></summary>
          <div className="grid grid-cols-2 gap-x-3 gap-y-2 pb-3 sm:grid-cols-4">
            {APT_FILTERS.map((x) => (
              <Select key={x.k} id={`map-${x.k}`} label={x.label} value={f[x.k]!} options={x.opts} onChange={(v) => setFilter({ ...f, [x.k]: v })} />
            ))}
            <Select id="map-built" label="건축연도" value={built} options={BUILT} onChange={setBuilt} />
          </div>
          {on.some((x) => x.kapt) && <p className="pb-3 text-[13px] text-mute">세대수·역·주차·복도·난방은 공동주택관리정보(K-apt)에 등록된 단지(주로 150세대 이상)만 있어, 걸면 등록 안 된 작은 단지는 빠져요.</p>}
        </details>
      )}
      <div className={tall ? 'relative -mx-4 sm:mx-0' : 'relative'}>
        <div ref={box} className={`isolate w-full overflow-hidden border-line ${tall ? 'h-[max(480px,calc(100dvh-180px))] border-y sm:rounded-xl sm:border' : 'h-[460px] rounded-xl border sm:h-[560px]'}`} aria-label="실거래 가격 지도" role="region" />
        {state === 'loading' && <p className="absolute inset-0 grid place-items-center text-sm text-mute">지도를 불러오는 중…</p>}
        {state === 'error' && (
          <Retry
            className="absolute inset-0 flex-col content-center justify-center px-6 text-center text-mute"
            onRetry={() => {
              setState('loading');
              if (mapRef.current) refresh.current();
              else setAttempt((x) => x + 1);
            }}
          >
            지도를 불러오지 못했어요.
          </Retry>
        )}
        {maxPrice > 0 && state === 'ok' && (
          <label className="absolute left-2 top-2 z-10 flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-line bg-panel px-2.5 text-sm font-bold shadow-md" title={`${won(maxPrice)} 이하`}>
            <input type="checkbox" checked={onlyFits} onChange={(e) => setOnlyFits(e.target.checked)} className="h-5 w-5 accent-[var(--color-ok)]" />
            살 수 있는 곳만
          </label>
        )}
        {state === 'ok' && !picked && (
          <button
            type="button"
            onClick={() =>
              navigator.geolocation?.getCurrentPosition(
                (pos) => {
                  const k = window.kakao;
                  if (!k || !mapRef.current) return;
                  mapRef.current.setCenter(new k.maps.LatLng(pos.coords.latitude, pos.coords.longitude));
                  mapRef.current.setLevel(5);
                },
                () => setNote('위치를 가져오지 못했어요. 브라우저에서 위치 권한을 허용해 주세요.'),
                { timeout: 8000 },
              )
            }
            className="absolute bottom-2 left-2 z-10 min-h-10 rounded-lg border border-line bg-panel px-3 text-sm font-bold shadow-md"
          >
            내 위치
          </button>
        )}
        {state === 'ok' && !picked && corner && <div className="absolute bottom-2 right-14 z-10">{corner}</div>}
        {state === 'ok' && stale && (
          <Retry className={`absolute inset-x-3 ${maxPrice > 0 ? 'top-14' : 'top-3'} z-10 mx-auto w-fit justify-center rounded-lg bg-panel py-2 pl-3 pr-2 shadow-md`} onRetry={() => refresh.current()}>
            이 화면의 자료를 불러오지 못했어요.
          </Retry>
        )}
        {state === 'ok' && note && !stale && (
          <p className={`pointer-events-none absolute inset-x-3 ${maxPrice > 0 ? 'top-14' : 'top-3'} z-10 mx-auto w-fit rounded-lg bg-panel px-3 py-2 text-center text-[13px] shadow-md`} role="status">
            {note}
          </p>
        )}
        {picked && shownItem && (
          <div ref={card} tabIndex={-1} onKeyDown={(e) => e.key === 'Escape' && closeCard()} className="absolute inset-x-2 bottom-2 z-10 outline-none rounded-xl sm:right-auto sm:w-96 border border-line bg-panel p-3 shadow-lg" role="dialog" aria-label={`${picked.name} 최근 거래`}>
            <p className="flex items-baseline justify-between gap-3">
              <b className="min-w-0 break-words">{picked.name}</b>
              <span className="flex flex-none items-baseline gap-3">
                {picked.lawd && picked.jibun && (
                  <button
                    type="button"
                    aria-pressed={watching}
                    disabled={!watching && watch.length >= WATCH_MAX}
                    onClick={() => setWatch(watching ? watch.filter((w) => w.id !== picked.id) : [...watch, { ...picked, seen: deals[0]?.date ?? shownItem.lastDate ?? undefined }])}
                    className="min-h-9 text-sm font-bold disabled:opacity-40"
                  >
                    {watching ? '★ 관심 단지' : '☆ 관심 단지에 담기'}
                  </button>
                )}
                <button type="button" onClick={closeCard} className="min-h-9 text-sm text-mute underline">닫기</button>
              </span>
            </p>
            <p className="mt-1 text-sm text-mute">
              {picked.dong}{picked.buildYear ? ` · ${picked.buildYear}년 준공` : ''} · 최근 12개월 {shownItem.deals}건{picked.perPyeong ? ` · 평당 ${won(picked.perPyeong)}` : ''}
            </p>
            {picked.kapt && <p className="mt-0.5 break-words text-sm text-mute">{kaptLine(picked.kapt)}</p>}
            {shownItem.lastPrice != null && (
              <>
                <p className="num mt-2 whitespace-normal text-lg font-bold">
                  <span className="whitespace-nowrap">{won(shownItem.lastPrice)}</span> <span className="whitespace-nowrap text-sm font-normal text-mute">전용 {shownItem.lastArea}㎡{shownItem.lastDate ? ` · ${shownItem.lastDate.slice(2).replace(/-/g, '.')}` : ''}</span>
                </p>
                {maxPrice > 0 && (
                  <p className={`num whitespace-normal text-sm font-bold ${shownItem.lastPrice <= maxPrice ? 'text-ok' : 'text-brick'}`}>
                    {shownItem.lastPrice <= maxPrice ? `내 최대 매매가 안이에요 (${won(maxPrice - shownItem.lastPrice)} 여유)` : `내 최대 매매가보다 ${won(shownItem.lastPrice - maxPrice)} 비싸요`}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => onUsePrice({ aptName: picked.name, dong: picked.dong ?? '', jibun: '', areaM2: shownItem.lastArea ?? 0, floor: 0, price: shownItem.lastPrice!, date: shownItem.lastDate ?? '', buildYear: 0 }, picked.place, areas.find((a) => a.areaM2 === Math.floor(shownItem.lastArea ?? 0))?.jeonse ?? undefined)}
                  className="mt-2 min-h-11 rounded-lg bg-ink px-4 text-sm font-bold text-stone"
                >
                  이 값으로 살 수 있나 보기
                </button>
              </>
            )}
            {/* 링크 둘은 한 줄에 왼쪽부터 (버튼 옆에 이어 붙이면 줄이 바뀔 때 들여 쓴 채로 시작했다) */}
            <div className="flex flex-wrap items-center gap-x-4">
              {picked.lawd && picked.jibun && picked.dong && (
                <a
                  href={`/complex?${new URLSearchParams({ lawd: picked.lawd, dong: picked.dong, jibun: picked.jibun, name: picked.name })}`}
                  className="inline-flex min-h-11 items-center text-sm font-bold underline underline-offset-2"
                >
                  단지 페이지
                </a>
              )}
              <a
                href={`https://map.kakao.com/link/map/${encodeURIComponent(picked.name)},${picked.lat},${picked.lng}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center text-sm text-mute underline underline-offset-2"
              >
                카카오맵에서 주변 보기
              </a>
            </div>
            {areas.length > 0 && (
              <div className="mt-2 max-h-40 overflow-y-auto" role="region" aria-label="면적별 중앙값" tabIndex={0}>
                <AreaTable areas={areas} maxPrice={maxPrice} caption="면적별 최근 12개월 중앙값 (거래 수)" />
              </div>
            )}
            {dealsFailed && <Retry className="mt-2 text-warn" onRetry={() => setDealsTry((x) => x + 1)}>최근 거래를 불러오지 못했어요.</Retry>}
            {deals.length > 1 && (
              <details className="mt-1 text-sm">
                <summary className="flex min-h-9 cursor-pointer items-center text-mute">최근 거래 {deals.length}건</summary>
                <ul className="num max-h-36 overflow-y-auto" aria-label="최근 거래" tabIndex={0}>
                  {deals.map((d, i) => (
                    <DealRow key={i} d={d} ok={maxPrice > 0 && d.price <= maxPrice} className="py-0.5" />
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
      </div>
      {state === 'ok' && updatedAt && <DataAge at={updatedAt} />}
      {state === 'ok' && list.length > 0 && (
        <section className="mt-3" aria-label={`이 화면의 단지 ${list.length}곳`}>
          <h2 className="text-base font-bold">이 화면의 단지 <span className="text-sm font-normal text-mute">{list.length}곳 · 거래 많은 순</span></h2>
          {/* 넓은 화면에서는 두 칸으로 (한 줄이 너무 길면 이름과 값을 짝 맞추기 어렵다) */}
          <ul className="mt-1 divide-y divide-line lg:grid lg:grid-cols-2 lg:gap-x-10 lg:divide-y-0">
            {list.slice(0, more).map((it) => (
              <li key={it.id} className="lg:border-b lg:border-line">
                <button type="button" onClick={() => setPicked(it)} className="flex min-h-14 w-full items-center justify-between gap-3 py-2 text-left hover:bg-stone/60">
                  <span className="min-w-0">
                    <b className="line-clamp-2 break-words">{it.name}</b>
                    <span className="block truncate text-[13px] text-mute">{it.dong}{it.buildYear ? ` · ${it.buildYear}년` : ''} · 12개월 {it.deals}건</span>
                  </span>
                  {it.lastPrice != null && (
                    <span className="num flex-none text-right text-sm">
                      <b className={`block ${maxPrice > 0 ? (it.lastPrice <= maxPrice ? 'text-ok' : '') : ''}`}>{won(it.lastPrice)}</b>
                      <span className="text-[13px] text-mute">{it.lastArea != null && `${+it.lastArea.toFixed(1)}㎡`}</span>
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
          {list.length > more && (
            <button type="button" onClick={() => setMore(more + LIST_STEP)} className="mt-1 min-h-11 text-sm font-bold underline underline-offset-2">
              {Math.min(LIST_STEP, list.length - more)}곳 더 보기
            </button>
          )}
        </section>
      )}
    </div>
  );
}

/** 관심 단지 한 줄: 최근 12개월 마지막 거래, 본 뒤 새 거래 */
export function MapWatchRow({ w, maxPrice, onOpen, onRemove }: { w: Watched; maxPrice: number; onOpen: () => void; onRemove: () => void }) {
  const [l, setL] = useState<Latest | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!w.lawd || !w.dong || !w.jibun) return;
    const ctl = new AbortController();
    fetchJson<{ trades: Latest[] }>(`/api/market/complex-trades?${new URLSearchParams({ lawd: w.lawd, dong: w.dong, jibun: w.jibun, name: w.name, latest: '1' })}`, ctl.signal)
      .then((d) => { setFailed(false); setL(d.trades[0] ?? null); }, () => { if (!ctl.signal.aborted) setFailed(true); });
    return () => ctl.abort();
  }, [w.lawd, w.dong, w.jibun, w.name]);
  const fresh = l && w.seen && l.date > w.seen;
  return (
    <li className="flex items-center gap-3">
      <button type="button" onClick={onOpen} className="flex min-h-14 min-w-0 flex-1 items-center justify-between gap-3 py-2 text-left hover:bg-stone/60">
        <span className="min-w-0">
          <b className="line-clamp-2 break-words">{w.name}</b>
          <span className="block truncate text-[13px] text-mute">
            {w.dong}
            {l ? ` · ${l.date.slice(2).replace(/-/g, '.')}` : failed ? ' · 시세를 못 불러왔어요' : l === null ? ' · 최근 1년 거래 없음' : ''}
            {fresh && <b className="ml-1 text-brick">새 거래</b>}
          </span>
        </span>
        {l && (
          <span className="num flex-none text-right text-sm">
            <b className={`block ${maxPrice > 0 && l.price <= maxPrice ? 'text-ok' : ''}`}>{won(l.price)}</b>
            <span className="text-[13px] text-mute">{+l.areaM2.toFixed(1)}㎡</span>
          </span>
        )}
      </button>
      <button type="button" onClick={onRemove} aria-label={`관심 단지에서 빼기: ${w.name}`} className="min-h-11 min-w-11 flex-none text-mute hover:text-ink">
        ✕
      </button>
    </li>
  );
}

/** 이보다 오래되면 '자료가 늦어지고 있어요' (새벽 배치는 매일 04:10) */
export const STALE_HOURS = 36;
/** 지도 자료를 모은 때. 오래됐으면 알린다 */
export function DataAge({ at, now = Date.now() }: { at: string; now?: number }) {
  const t = Date.parse(at);
  if (!Number.isFinite(t)) return null;
  const k = new Date(t + 9 * 3_600_000);
  const when = `${k.getUTCMonth() + 1}월 ${k.getUTCDate()}일 ${String(k.getUTCHours()).padStart(2, '0')}:${String(k.getUTCMinutes()).padStart(2, '0')}`;
  const stale = now - t > STALE_HOURS * 3_600_000;
  return stale ? (
    <p className="mt-2 border-l-[3px] border-warn bg-panel px-3 py-2 text-[13px] font-bold" role="note">
      자료가 {when} 이후로 새로 들어오지 않았어요. 최근 거래가 빠졌을 수 있어요.
    </p>
  ) : (
    <p className="mt-2 text-[12px] text-mute">국토교통부 실거래 {when} 기준</p>
  );
}

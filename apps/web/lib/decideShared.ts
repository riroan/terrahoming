'use client';

import { useSyncExternalStore } from 'react';
import { MARKET_JEONSE_RATE } from '@terrahoming/engine';
import { sharedStore } from './sharedStore';

/**
 * '살까 말까' 화면의 두 비교(전월세 vs 매수, 매수 vs 주식)가 같이 쓰는 가정: 전세(월세) 보증금·월세·전세대출 금리·집값 상승률.
 * 위에서 바꾸면 아래도 그 값으로 계산한다. 기기에 기억한다.
 */
export interface DecideShared {
  /** 비우면(null) 집값의 55% */
  deposit: number | null;
  /** 보증금이 지도에서 고른 집의 값이고 아직 고치지 않았다. 다른 집을 고르면 비운다 */
  fromMap: boolean;
  monthlyRent: number;
  jeonseRate: number;
  growth: number;
  /** 연말정산 공제(주담대 이자·전세대출·월세)를 두 비교에 반영할지 */
  yearEnd: boolean;
}
const KEY = 'homeready.decide.shared.v1';
const DEFAULTS: DecideShared = { deposit: null, fromMap: false, monthlyRent: 0, jeonseRate: MARKET_JEONSE_RATE.pct, growth: 2, yearEnd: true };

let cur: DecideShared = DEFAULTS;
let loaded = false;
/** 저장이 막힌 브라우저: 기억해 둔 것이 유일한 값이라 버리면 안 된다 */
let blocked = false;
const { subscribe, notify } = sharedStore(KEY, () => {
  if (!blocked) loaded = false;
});

function load() {
  if (loaded || typeof window === 'undefined') return;
  loaded = true;
  let next = DEFAULTS;
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<DecideShared> | null;
    const num = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) ? x : d);
    if (s && typeof s === 'object')
      next = {
        deposit: typeof s.deposit === 'number' && s.deposit >= 0 ? s.deposit : null,
        fromMap: s.fromMap === true,
        monthlyRent: Math.max(0, num(s.monthlyRent, 0)),
        jeonseRate: num(s.jeonseRate, DEFAULTS.jeonseRate),
        growth: num(s.growth, DEFAULTS.growth),
        yearEnd: typeof s.yearEnd === 'boolean' ? s.yearEnd : DEFAULTS.yearEnd,
      };
  } catch {
    /* 무시 */
  }
  // 값이 같으면 그대로 둔다 (다시 읽을 때마다 새 객체면 화면을 끝없이 다시 그린다)
  if (JSON.stringify(next) !== JSON.stringify(cur)) cur = next;
}

export function setDecideShared(p: Partial<DecideShared>) {
  const patch = 'deposit' in p || 'monthlyRent' in p ? { fromMap: false, ...p } : p;
  if (!blocked) loaded = false; // 다른 창에서 바꾼 값을 덮어쓰지 않게 다시 읽어 합친다
  load();
  cur = { ...cur, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(cur));
    blocked = false;
  } catch {
    blocked = true; // 이 화면에서만 기억한다
  }
  notify();
}

/** 전월세 자료가 없는 다른 집을 골랐을 때: 앞 집에서 가져온 보증금·월세를 비운다 (직접 넣은 값은 둔다) */
export function dropMapRent() {
  if (!blocked) loaded = false;
  load();
  if (cur.fromMap) setDecideShared({ deposit: null, monthlyRent: 0 });
}

export function getDecideShared(): DecideShared {
  if (!blocked) loaded = false;
  load();
  return cur;
}

export function useDecideShared(): DecideShared {
  return useSyncExternalStore(
    subscribe,
    () => {
      load();
      return cur;
    },
    () => DEFAULTS,
  );
}

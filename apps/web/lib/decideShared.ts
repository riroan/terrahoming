'use client';

import { useSyncExternalStore } from 'react';

/**
 * '살까 말까' 화면의 두 비교(전월세 vs 매수, 매수 vs 주식)가 같이 쓰는 가정: 전세(월세) 보증금·월세·전세대출 금리·집값 상승률.
 * 위에서 바꾸면 아래도 그 값으로 계산한다. 기기에 기억한다.
 */
export interface DecideShared {
  /** 비우면(null) 집값의 55% */
  deposit: number | null;
  monthlyRent: number;
  jeonseRate: number;
  growth: number;
  /** 연말정산 공제(주담대 이자·전세대출·월세)를 두 비교에 반영할지 */
  yearEnd: boolean;
}
const KEY = 'homeready.decide.shared.v1';
const DEFAULTS: DecideShared = { deposit: null, monthlyRent: 0, jeonseRate: 4, growth: 2, yearEnd: true };

let cur: DecideShared = DEFAULTS;
let loaded = false;
const subs = new Set<() => void>();

function load() {
  if (loaded || typeof window === 'undefined') return;
  loaded = true;
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<DecideShared> | null;
    const num = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) ? x : d);
    if (s && typeof s === 'object')
      cur = {
        deposit: typeof s.deposit === 'number' && s.deposit >= 0 ? s.deposit : null,
        monthlyRent: Math.max(0, num(s.monthlyRent, 0)),
        jeonseRate: num(s.jeonseRate, DEFAULTS.jeonseRate),
        growth: num(s.growth, DEFAULTS.growth),
        yearEnd: typeof s.yearEnd === 'boolean' ? s.yearEnd : DEFAULTS.yearEnd,
      };
  } catch {
    /* 무시 */
  }
}

export function setDecideShared(patch: Partial<DecideShared>) {
  load();
  cur = { ...cur, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(cur));
  } catch {
    /* 무시 */
  }
  for (const f of subs) f();
}

export function useDecideShared(): DecideShared {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => {
      load();
      return cur;
    },
    () => DEFAULTS,
  );
}

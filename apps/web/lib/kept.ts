'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { sharedStore } from './sharedStore';

/**
 * 도구 탭에 넣은 값을 기억한다. 탭을 옮기면 그 도구가 화면에서 사라져 useState 값이 없어지므로, 여기에 두고 기기에도 저장한다.
 * 손대지 않은 칸은 저장하지 않는다: 기본값이 대출액·금리를 따라 계속 바뀐다.
 */
const KEY = 'homeready.tools.v1';
type Value = number | string | boolean;

let cur: Record<string, unknown> | null = null;
/** 저장이 막힌 브라우저: 기억해 둔 것이 유일한 값이라 버리면 안 된다 */
let blocked = false;

function read(): Record<string, unknown> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
const snapshot = () => (cur ??= read());
/** 다른 탭이 바꾸면 다시 읽는다. 값 하나하나를 꺼내 비교하므로 다시 읽어도 바뀐 칸만 다시 그린다 */
const { subscribe, notify } = sharedStore(KEY, () => {
  if (!blocked) cur = null;
});

function write(name: string, value: Value | undefined) {
  // 다른 창에서 바꾼 값을 덮어쓰지 않게 다시 읽어 합친다
  cur = { ...(blocked ? snapshot() : read()), [name]: value };
  try {
    localStorage.setItem(KEY, JSON.stringify(cur));
    blocked = false;
  } catch {
    blocked = true; // 이 화면에서만 기억한다
  }
  notify();
}

/** 화면 밖에서 읽고 쓰기 (공유 링크·저장한 조건을 열 때). 저장한 적 없으면 undefined, undefined를 넣으면 기본값으로 돌아간다 */
export const peekKept = (name: string): unknown => snapshot()[name];
export const putKept = (name: string, value: Value | undefined) => write(name, value);

type Widen<T> = T extends number ? number : T extends boolean ? boolean : T;

/** useState처럼 쓴다. 저장된 값의 종류가 다르거나 options에 없으면(깨진 값) 기본값 */
export function useKept<T extends Value>(name: string, initial: T, options?: readonly T[]): [Widen<T>, (v: Widen<T>) => void] {
  const raw = useSyncExternalStore(subscribe, () => snapshot()[name], () => undefined);
  const ok = typeof raw === typeof initial && (typeof raw !== 'number' || Number.isFinite(raw)) && (!options || options.includes(raw as T));
  const set = useCallback((v: Widen<T>) => write(name, v), [name]);
  return [(ok ? raw : initial) as Widen<T>, set];
}

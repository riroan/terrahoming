import { expect, test } from '@playwright/test';
import { readMapBasis } from '../lib/mapBasis';

/** 그 날짜에 저장된 조건을 읽었을 때 쓰는 규칙 */
function rulesOn(day: string, rulesId: string) {
  const RealDate = Date;
  const at = new RealDate(`${day}T12:00:00+09:00`).getTime();
  const saved = JSON.stringify({ input: { cash: 35000, annualIncome: 9000 }, rulesId });
  const g = globalThis as unknown as Record<string, unknown>;
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => saved } });
  g.Date = class extends RealDate { constructor(...a: [] | [number]) { super(a.length ? a[0]! : at); } };
  try {
    return readMapBasis()?.rules.id;
  } finally {
    g.Date = RealDate;
    if (before) Object.defineProperty(globalThis, 'localStorage', before);
    else delete g.localStorage;
  }
}

test('시세 지도는 저장한 뒤 기한이 지난 규칙이면 오늘 규칙으로 계산하고, 앞당겨 고른 규칙은 그대로 둔다', () => {
  expect(rulesOn('2026-12-25', '2026H2')).toBe('2026H2');
  expect(rulesOn('2027-01-02', '2026H2')).toBe('2027H1');
  expect(rulesOn('2027-08-01', '2027H1')).toBe('2027H2-provisional');
  expect(rulesOn('2026-12-25', '2027H2-provisional')).toBe('2027H2-provisional');
  expect(rulesOn('2026-12-25', '없는 규칙')).toBe('2026H2');
});

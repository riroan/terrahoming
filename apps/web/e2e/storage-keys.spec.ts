import { expect, test } from '@playwright/test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// 브라우저에 남기는 키(homeready.*)는 모두 내보내기·가져오기·모두 지우기(DataBackup STORAGE_KEYS)에 들어 있어야 한다.
// 탭을 닫으면 사라지는 sessionStorage 키만 뺀다
const SESSION_ONLY = ['homeready.map.view', 'homeready.map.focus', 'homeready.decide.handoff.v1', 'homeready.pendingHash', 'homeready.tab'];
const ROOT = join(__dirname, '..');
const walk = (d: string): string[] =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) ? [p] : [];
  });

test('저장 키는 모두 백업·모두 지우기에 들어 있다', ({}, info) => {
  test.skip(info.project.name !== 'desktop');
  const used = new Set<string>();
  for (const f of [...walk(join(ROOT, 'components')), ...walk(join(ROOT, 'lib'))])
    for (const m of readFileSync(f, 'utf8').matchAll(/'(homeready\.[A-Za-z0-9_.]+)'/g)) used.add(m[1]!);
  const src = readFileSync(join(ROOT, 'components/DataBackup.tsx'), 'utf8');
  const list = src.slice(src.indexOf('STORAGE_KEYS'), src.indexOf('] as const'));
  const backed = new Set([...list.matchAll(/'(homeready\.[A-Za-z0-9_.]+)'/g)].map((m) => m[1]!));
  const missing = [...used].filter((k) => !backed.has(k) && !SESSION_ONLY.includes(k));
  expect(missing).toEqual([]);
});

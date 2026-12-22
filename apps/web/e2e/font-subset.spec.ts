import { expect, test } from '@playwright/test';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { APP_FONT, REST_FONT_CSS } from '../lib/fontFiles';

const ROOT = join(__dirname, '..');
const walk = (d: string): string[] =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) ? [p] : [];
  });

test('화면 글의 한글은 대부분 앱 글꼴 한 파일에 들어 있다', ({}, info) => {
  test.skip(info.project.name !== 'desktop');
  for (const f of [APP_FONT, REST_FONT_CSS]) expect(existsSync(join(ROOT, 'public', f)), f).toBe(true);
  const css = readFileSync(join(ROOT, 'app/fonts.css'), 'utf8');
  expect(css).toContain(APP_FONT);
  const has = css.match(/unicode-range:([^}]+)/)![1]!.split(',').map((r) => r.slice(2).split('-').map((x) => parseInt(x, 16)));
  const text = [...walk(join(ROOT, 'components')), ...walk(join(ROOT, 'lib')), ...walk(join(ROOT, 'app')), ...walk(join(ROOT, '../../packages/engine/src'))]
    .map((f) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/[^\n]*/g, ''))
    .join('');
  const missing = [...new Set(text.match(/[가-힣]/g))].filter((c) => !has.some(([a, b]) => c.charCodeAt(0) >= a! && c.charCodeAt(0) <= (b ?? a!)));
  // 몇 글자 빠져도 예전 조각으로 받아 화면은 멀쩡하다. 많이 빠지면 scripts/fonts/make.py 를 다시 돌린다
  expect(missing.length, `앱 글꼴에 없는 글자: ${missing.join('')} → scripts/fonts/make.py 를 다시 돌려 주세요`).toBeLessThanOrEqual(20);
});

test('첫 화면은 글꼴을 한 파일만 받고, 드문 글자가 나오면 그 조각만 더 받는다', async ({ page }) => {
  const fonts: string[] = [];
  page.on('request', (r) => r.resourceType() === 'font' && fonts.push(new URL(r.url()).pathname));
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await expect(page.locator(`link[href="${REST_FONT_CSS}"]`)).toHaveCount(1);
  expect([...new Set(fonts)]).toEqual([APP_FONT]);
  await page.evaluate(() => { document.querySelector('h1')!.textContent = '뷁뷁마을'; });
  await expect.poll(() => new Set(fonts).size).toBe(2);
});

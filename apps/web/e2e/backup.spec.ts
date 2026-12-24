import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test('내 데이터: 내보낸 파일을 가져오면 조건이 돌아온다', async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('homeready.calculator.v2')) localStorage.setItem('homeready.calculator.v2', '{}');
    if (!localStorage.getItem('homeready.presale.watch.v1')) localStorage.setItem('homeready.presale.watch.v1', '["p1"]');
  });
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.locator('#cash').fill('41000');
  await page.locator('#cash').blur();
  // 저장이 끝난 뒤 내보낸다 (휴대폰 화면에서 가끔 저장보다 먼저 눌려 예전 값이 나갔다)
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('homeready.calculator.v2') ?? '{}').input?.cash))
    .toBe(41000);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '내보내기' }).click()]);
  const path = await download.path();
  const json = JSON.parse(readFileSync(path!, 'utf8'));
  expect(json.app).toBe('homeready');
  expect(json.data['homeready.calculator.v2'].input.cash).toBe(41000);
  // 분양 지도의 관심 공고도 같이 나간다
  expect(json.data['homeready.presale.watch.v1']).toEqual(['p1']);

  // 다른 값으로 바꾼 뒤 가져오기
  await page.locator('#cash').fill('1000');
  await page.locator('#cash').blur();
  // 백업에 없는 값(이 기기에서만 바꾼 저축액)은 남지 않는다: 남으면 두 기기 값이 섞여 결과가 달라진다
  await page.evaluate(() => localStorage.setItem('homeready.tools.v1', JSON.stringify({ 'savings.monthly': 50 })));
  page.on('dialog', (d) => d.accept());
  await page.locator('input[type=file]').setInputFiles(path!);
  await page.waitForLoadState('load');
  await expect(page.locator('#cash')).toHaveValue('41,000');
  expect(await page.evaluate(() => localStorage.getItem('homeready.tools.v1'))).toBeNull();
});

test('내 데이터: 다른 파일은 거절', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('homeready.calculator.v2', '{}'));
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.locator('input[type=file]').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') });
  await expect(page.getByText('테라호밍(홈레디)에서 내보낸 파일이 아니에요.')).toBeVisible();
});

test('내 데이터: 잘못된 값(음수 집값, 없는 구)은 기본값으로 고쳐 불러온다', async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('homeready.calculator.v2')) localStorage.setItem('homeready.calculator.v2', '{}');
  });
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  const bad = {
    app: 'homeready',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: { 'homeready.calculator.v2': { input: { price: -5, cash: 'abc', ratePct: 4 }, province: 'gyeonggi', district: '없는구' } },
  };
  page.on('dialog', (d) => d.accept());
  await page.locator('input[type=file]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(bad)) });
  await expect(page.locator('#price')).toHaveValue('90,000');
  await expect(page.locator('#cash')).toHaveValue('35,000');
  await expect(page.getByText('없는구')).toHaveCount(0);
  await expect(page.getByText(/없음원/)).toHaveCount(0);
});

test('내 데이터: 글자로 저장되는 설정(지도 종류·고른 구 등)도 백업에서 그대로 돌아온다', async ({ browser }) => {
  const a = await (await browser.newContext()).newPage();
  await a.goto('/healthz');
  await a.evaluate(() => {
    const put = (k: string, v: unknown) => localStorage.setItem(`homeready.${k}`, JSON.stringify(v));
    put('calculator.v2', {});
    put('map.type.v1', 'villa');
    put('map.mode.v1', 'svg');
    put('map.built.v1', '5');
    put('map.gu.v1', '11680');
  });
  await a.goto('/');
  await a.locator('[data-ready]').waitFor({ state: 'attached' });
  const before = await a.evaluate(() => ({ ...localStorage }) as Record<string, string>);
  const [file] = await Promise.all([a.waitForEvent('download'), a.getByRole('button', { name: '내보내기' }).click()]);
  const b = await (await browser.newContext()).newPage();
  b.on('dialog', (d) => void d.accept());
  await b.goto('/');
  await b.locator('[data-ready]').waitFor({ state: 'attached' });
  await b.locator('input[type=file]').setInputFiles((await file.path())!);
  for (const k of Object.keys(before)) await expect.poll(() => b.evaluate((x) => localStorage.getItem(x), k).catch(() => null), k).toBe(before[k]);
});

test('저장된 값이 깨져 있어도 화면은 열린다', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/healthz');
  for (const [key, value, url] of [['checklist.v1', 'null', '/'], ['checklist.v1', '{"contract":7,"balanceDays":"x"}', '/decide'], ['progress.v1', '{}', '/'], ['progress.v1', '[null]', '/'], ['apt.watch.v1', '[null]', '/map']] as const) {
    await page.evaluate(([k, v]) => { localStorage.clear(); localStorage.setItem('homeready.calculator.v2', '{}'); localStorage.setItem(`homeready.${k}`, v!); }, [key, value]);
    await page.goto(url);
    if (url !== '/map') await page.locator('[data-ready]').waitFor({ state: 'attached' });
    if (key === 'progress.v1') {
      await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
      await page.getByRole('tab', { name: '저축 로드맵' }).click();
      await expect(page.getByText('매달 진행 기록')).toBeVisible();
    }
    await expect(page.getByText(/문제가 생겼어요/), `${key}=${value}`).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test('내 데이터: 이 기기에서 비워 둔 칸이 있어도 가져온 조건의 값이 그대로 보인다', async ({ page }) => {
  // 새 기기: 빠른 시작에서 현금·소득을 비운 채 둔 상태
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('homeready.calculator.v2', JSON.stringify({ mode: 'forward', input: { price: 90000 } }));
    localStorage.setItem('homeready.blank.v1', JSON.stringify(['cash', 'annualIncome']));
  });
  page.on('dialog', (d) => void d.accept());
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  // 백업한 기기에는 비운 칸이 없어 그 표시(blank)도 없다
  const backup = { app: 'homeready', version: 1, exportedAt: '2026-12-01T00:00:00Z', data: { 'homeready.calculator.v2': { mode: 'forward', input: { price: 80000, cash: 41234, annualIncome: 7654 } } } };
  await Promise.all([page.waitForEvent('load'), page.getByLabel('백업 파일 고르기').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })]);
  await expect(page.locator('#cash')).toHaveValue('41,234');
  await expect(page.locator('#income')).toHaveValue('7,654');
});

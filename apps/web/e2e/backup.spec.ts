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
  page.on('dialog', (d) => d.accept());
  await page.locator('input[type=file]').setInputFiles(path!);
  await page.waitForLoadState('load');
  await expect(page.locator('#cash')).toHaveValue('41,000');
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

import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { mockMarket } from './fixtures/market';

test.describe.configure({ mode: 'parallel' });

// 모든 도구 탭을 돌며 접근성 위반(WCAG 2.1 AA)을 검사한다. 탭마다 1초 넘게 걸려 묶음별로 나눈다
const GROUPS = ['대출', '돈 마련', '따져 보기', '살 준비'];
for (const group of GROUPS)
  test(`접근성: 첫 화면과 모든 도구 탭 (${group})`, async ({ page }) => {
    await mockMarket(page);
    await page.addInitScript(() => localStorage.setItem('homeready.calculator.v2', '{}'));
    await page.goto('/');
    await page.locator('[data-ready]').waitFor({ state: 'attached' });
    const found: string[] = [];
    const scan = async (where: string) => {
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      for (const v of r.violations) found.push(`${where}: ${v.id} (${v.nodes.length}) ${v.nodes[0]?.target.join(' ')}`);
    };
    const groups = page.getByLabel('도구 묶음').getByRole('button');
    // 묶음이 늘거나 이름이 바뀌면 위 목록도 고친다 (검사에서 빠지지 않게)
    await expect(groups).toHaveText(GROUPS);
    if (group === GROUPS[0]) await scan('첫 화면');
    await groups.nth(GROUPS.indexOf(group)).click();
    const tabs = page.getByRole('tab');
    for (let i = 0; i < (await tabs.count()); i++) {
      await tabs.nth(i).click();
      await scan(await tabs.nth(i).innerText());
    }
    expect([...new Set(found)]).toEqual([]);
  });

test('접근성: 첫 방문 빠른 시작', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(r.violations.map((v) => `${v.id} ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
});

test('접근성: 다크 모드', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.addInitScript(() => localStorage.setItem('homeready.calculator.v2', '{}'));
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(r.violations.map((v) => `${v.id} ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
});

test('접근성: 다크 모드 빠른 시작, 빈 필수 칸, 현금 부족 상태', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  const scan = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations.map((v) => `${v.id} ${v.nodes[0]?.target.join(' ')}`);
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  // 첫 방문 빠른 시작 (빈 칸으로 제출해 필수 안내까지 띄운다)
  await page.getByRole('button', { name: '얼마까지 되는지 보기' }).click();
  expect(await scan()).toEqual([]);
  await page.evaluate(() => localStorage.setItem('homeready.calculator.v2', '{}'));
  await page.reload();
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  // 필수 칸을 비워 결과가 멈춘 상태
  await page.locator('#income').fill('');
  await page.locator('#rate').focus();
  expect(await scan()).toEqual([]);
  // 얼마짜리까지 모드에서 현금이 모자란 상태
  await page.locator('#income').fill('6000');
  await page.getByRole('button', { name: '얼마짜리까지 되나' }).click();
  await page.locator('#cash').fill('0');
  await page.locator('#rate').focus();
  await expect(page.getByText('현금 부족', { exact: true }).first()).toBeVisible();
  expect(await scan()).toEqual([]);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`접근성(${scheme}): 살까 말까, 시세 지도(구별 색칠·구 시세·단지 찾기)`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await mockMarket(page);
    await page.addInitScript(() => {
      if (!localStorage.getItem('homeready.calculator.v2'))
        localStorage.setItem('homeready.calculator.v2', JSON.stringify({ province: 'seoul', district: '노원구', input: { region: 'regulated', owner: 'firstTime', price: 50000, cash: 35000, annualIncome: 9000, ratePct: 4, termYears: 30, rateType: 'mixed', lender: 'bank', creditBalance: 0, creditRatePct: 5.5, otherAnnualDebt: 0, over85: false } }));
    });
    const scan = async (where: string) =>
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations.map((v) => `${where}: ${v.id} ${v.nodes[0]?.target.join(' ')}`);
    await page.goto('/decide');
    await page.locator('[data-ready]').waitFor({ state: 'attached' });
    await expect(page.getByText(/10년 뒤 순자산/)).toBeVisible();
    const found = await scan('살까 말까');
    await page.goto('/map');
    await page.getByRole('heading', { name: /노원구 최근 6개월/ }).waitFor();
    // 단지 하나를 열어 단지 카드·관심 단지까지
    await page.getByRole('list', { name: '찾은 단지' }).getByRole('button').first().click();
    await page.getByRole('button', { name: '☆ 관심 단지' }).click();
    found.push(...(await scan('시세 지도')));
    expect([...new Set(found)]).toEqual([]);
  });
}

test('접근성: 로그인 화면 (실패 알림 포함, 밝은·어두운 모드)', async ({ page }) => {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/login?error=1');
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(r.violations.map((v) => `${scheme}: ${v.id} ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
  }
});

test('접근성: 없는 페이지 (밝은·어두운 모드)', async ({ page }) => {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/no-such-page');
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(r.violations.map((v) => `${scheme}: ${v.id} ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
  }
});

test('누른 버튼이 사라져도 키보드 포커스가 맨 위로 튀지 않는다', async ({ page }) => {
  // 화면은 서버가 먼저 그린다: 자바스크립트가 붙은 뒤에 누른다
  const ready = () => page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.goto('/decide');
  await ready();
  await page.getByRole('button', { name: '살 수 있는 최대 매매가로 비교' }).press('Enter');
  await expect(page.locator('#decide-forward')).toBeFocused();
  await page.locator('#decide-forward').press('Enter');
  await expect(page.locator('#price')).toBeFocused();
  await page.goto('/');
  await ready();
  await page.getByRole('tab', { name: '은행 견적 비교' }).click();
  await page.getByRole('button', { name: '이 견적 빼기' }).first().press('Enter');
  await expect(page.getByRole('button', { name: '견적 하나 더' })).toBeFocused();
});

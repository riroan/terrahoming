import { expect, test, type Page } from '@playwright/test';

/** 2027-01-10에 '단독·공동명의' 도구를 연다 */
async function open(page: Page, input: object = {}, kept: object = {}, more: object = {}) {
  await page.clock.setFixedTime(new Date('2027-01-10T12:00:00+09:00'));
  const calc = { province: 'seoul', district: '노원구', mode: 'forward', ...more, input: { price: 90000, cash: 60000, annualIncome: 12000, region: 'regulated', owner: 'noHome', lender: 'bank', ratePct: 4.5, termYears: 30, rateType: 'mixed', ...input } };
  await page.addInitScript(
    ([c, k]) => {
      localStorage.setItem('homeready.calculator.v2', c!);
      localStorage.setItem('homeready.tools.v1', k!);
      sessionStorage.setItem('homeready.tab', 'names');
    },
    [JSON.stringify(calc), JSON.stringify(kept)] as const,
  );
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
}

test('단독·공동명의: 9억 집은 세금이 같고, 대신 낸 몫이 증여라고 알린다', async ({ page }) => {
  await open(page);
  const p = page.getByRole('tabpanel');
  await expect(p).toContainText('명의가 달라도 세금은 같아요');
  // 대출을 반씩 갚고 현금은 모두 내가 냈으면, 현금의 반만큼 배우자에게 준 셈
  await expect(p).toContainText(/공동명의면 내가 .+을 대신 내는 셈/);
  await expect(p).toContainText('10년에 6억까지 증여세가 없어요');
  // 내 이름으로만 사도 배우자가 반을 갚는 대출은 배우자가 준 셈이지만 6억 안이면 말하지 않는다
  await expect(p).not.toContainText('내 이름으로만 사면');
});

test('단독·공동명의: 비싼 집은 공동명의 세금이 적고, 지분만 넘기면 증여세가 더 크다', async ({ page }) => {
  await open(page, { price: 300000, cash: 320000 }, { 'names.years': 10 });
  const p = page.getByRole('tabpanel');
  const row = (name: string) => p.getByRole('row', { name: new RegExp(`^${name}`) });
  // 배우자가 한 푼도 내지 않으면 6억을 넘는 만큼 증여세가 붙는다
  await expect(p).toContainText('지분을 낸 돈에 맞추면 줄어요');
  await expect(row('배우자 증여세')).not.toContainText('0만0만');
  await page.locator('#nm-cash').fill('140000');
  await page.locator('#nm-cash').blur();
  await expect(p).toContainText(/공동명의가 .+ 적어요/);
  // 새로고침해도 넣은 값은 그대로
  await page.locator('#nm-share').fill('0');
  await page.locator('#nm-share').blur();
  await expect(row('보유세')).toHaveText(/^보유세(.+)\1$/);
  await expect(row('팔 때 양도세')).toHaveText(/^팔 때 양도세(.+)\1$/);
});

test('단독·공동명의: 미혼 1인 가구면 메뉴에 없다', async ({ page }) => {
  await open(page, {}, {}, { household: { single: true } });
  await expect(page.getByRole('tabpanel')).not.toContainText('명의가 달라도');
});

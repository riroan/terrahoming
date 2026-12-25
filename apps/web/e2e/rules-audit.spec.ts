import { expect, test, type Page } from '@playwright/test';

const input = { price: 80000, cash: 40000, annualIncome: 9000, region: 'regulated', owner: 'noHome', lender: 'bank', ratePct: 4, termYears: 30, rateType: 'fixed', creditBalance: 0 };
async function open(page: Page, more: object = {}, state: object = {}, tab?: string) {
  await page.clock.setFixedTime(new Date('2026-12-26T12:00:00+09:00'));
  await page.addInitScript(
    ([c, t]) => {
      if (localStorage.getItem('homeready.calculator.v2') === null) localStorage.setItem('homeready.calculator.v2', c!);
      if (t) sessionStorage.setItem('homeready.tab', t);
    },
    [JSON.stringify({ province: 'seoul', district: '노원구', mode: 'forward', ...state, input: { ...input, ...more } }), tab ?? null] as const,
  );
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
}

test('서민·실수요자: 규제지역 무주택이면 물어보고, 켜면 LTV 60%. 소득이나 집값이 넘으면 빠진다', async ({ page }) => {
  await open(page);
  const box = page.getByRole('checkbox', { name: /무주택 세대주, 부부합산 9,000만 이하/ });
  await box.check();
  await page.getByRole('button', { name: /반영한 조건/ }).click();
  await expect(page.getByText('서민·실수요자 우대 LTV 60%를 적용했어요.')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('#price').fill('82000');
  await page.getByRole('button', { name: /반영한 조건/ }).click();
  await expect(page.getByText('서민·실수요자 우대 LTV 60%를 적용했어요.')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByText(/협상 포인트: 2,000만 낮춰 8억 이하로 맞추면 대출 한도가/)).toBeVisible();
  await page.locator('#income').fill('9100');
  await expect(box).toHaveCount(0);
});

test('전용 60㎡ 이하 빌라: 생애최초이고 집값이 6억 이하일 때만 묻고, 85㎡ 초과를 켜면 사라진다', async ({ page }) => {
  await open(page, { owner: 'firstTime', price: 60000 });
  const box = page.getByRole('checkbox', { name: /전용 60㎡ 이하 빌라/ });
  await box.check();
  await page.getByRole('checkbox', { name: /전용 85㎡ 초과/ }).check();
  await expect(box).toHaveCount(0);
  await page.getByRole('checkbox', { name: /전용 85㎡ 초과/ }).uncheck();
  await expect(box).not.toBeChecked();
  await page.locator('#price').fill('60100');
  await expect(box).toHaveCount(0);
});

test('정책대출: 자녀 수를 고르면 기준이 넓어지고, 디딤돌은 최우선변제금을 뺀 한도라고 알린다', async ({ page }) => {
  await open(page, { price: 40000, annualIncome: 7000, owner: 'noHome' }, {}, 'policy');
  const didimdol = page.getByRole('tabpanel').locator('li').filter({ hasText: '디딤돌' }).filter({ hasText: '전용' }).last();
  await expect(didimdol).toContainText('해당 안 됨');
  await page.locator('#children').click();
  await page.getByRole('option', { name: '2명' }).click();
  await expect(didimdol).toContainText('수도권 아파트라 최우선변제금 5,500만을 뺀 한도예요.');
  await expect(didimdol).toContainText('최대 2억 2,500만');
});

test('신생아 특례: 맞벌이 합산이 1.3억을 넘으면 한 사람 소득을 묻는다', async ({ page }) => {
  await open(page, { annualIncome: 18000 }, { household: { newlywed: false, newborn: true, dualIncome: true, netAssets: 30000 } }, 'policy');
  await page.locator('#lower-income').fill('4000');
  await expect(page.getByText('부부 중 한 사람 소득이 1억 3,000만원을 넘어요')).toBeVisible();
  await page.locator('#lower-income').fill('6000');
  await expect(page.getByText('부부 중 한 사람 소득이 1억 3,000만원을 넘어요')).toHaveCount(0);
});

test('보유 비용: 공시가격 비율은 집값 구간을 따르고, 직접 넣으면 그 값을 쓴다', async ({ page }) => {
  await open(page, { price: 200000 }, {}, 'holding');
  await expect(page.locator('#ratio')).toHaveValue('75.3');
  await page.locator('#price').fill('80000');
  await expect(page.locator('#ratio')).toHaveValue('68.1');
  await page.locator('#ratio').fill('60');
  await page.locator('#price').fill('200000');
  await expect(page.locator('#ratio')).toHaveValue('60');
});

test('신용대출 1억 초과로 규제지역 집을 살 때 갚아야 할 수 있다고 알린다', async ({ page }) => {
  await open(page, { creditBalance: 12000 });
  await expect(page.getByText(/신용대출이 1억을 넘으면 받은 지 1년 안에는 규제지역 집을 살 수 없어요/)).toBeVisible();
});

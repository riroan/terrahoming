import { expect, test, type Page } from '@playwright/test';

const saved = (input: object = {}, more: object = {}) =>
  JSON.stringify({ province: 'seoul', district: '노원구', mode: 'forward', ...more, input: { price: 90000, cash: 60000, annualIncome: 12000, region: 'regulated', owner: 'noHome', lender: 'bank', ratePct: 4.5, termYears: 30, rateType: 'variable', ...input } });

/** 2027-01-10에 연다. 계약 1. 24. + 45일 = 잔금 3. 10. */
async function open(page: Page, calc: string, kept: object = {}) {
  await page.clock.setFixedTime(new Date('2027-01-10T12:00:00+09:00'));
  await page.addInitScript(
    ([c, k]) => {
      if (localStorage.getItem('homeready.calculator.v2') !== null) return;
      localStorage.setItem('homeready.calculator.v2', c!);
      localStorage.setItem('homeready.checklist.v1', JSON.stringify({ contract: '2027-01-24', balanceDays: 45 }));
      localStorage.setItem('homeready.tools.v1', k!);
      sessionStorage.setItem('homeready.tab', 'tenant');
    },
    [calc, JSON.stringify({ 'tenant.deposit': 50000, 'savings.monthly': 300, ...kept })] as const,
  );
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
}

test('세 낀 집: 잔금 때와 세입자가 나갈 때 드는 내 돈, 등기 3개월 뒤면 대출은 1억까지', async ({ page }) => {
  await open(page, saved());
  const p = page.getByRole('tabpanel');
  await expect(page.locator('#tn-expiry')).toHaveValue('2028-03-10');
  // 9억 − 5억 + 취득세·중개보수 등 3,695만
  await expect(p.getByRole('listitem').filter({ hasText: '잔금 때 내 돈' })).toContainText('4억 3,695만');
  await expect(p.getByRole('listitem').filter({ hasText: '세입자가 나갈 때 내 돈' })).toContainText('−1억');
  // 6억 − 4억 3,695만 + 300만 × 12 = 1억 9,905만 → 4억에서 2억 95만 모자란다
  await expect(p).toContainText('들어갈 때 2억 95만 모자라요');
  // 만기일을 넣기 전에는 잔금일을 권하지 않는다 (만기를 잔금 1년 뒤로 어림한 것이라 함께 밀린다)
  await expect(p).toContainText('만기가 3개월 안에 오는 집이면 3억 6,000만까지');
  const row = (name: string) => p.getByRole('row', { name: new RegExp(`^${name}`) });
  await expect(row('내 돈 모두')).toContainText('8억 3,695만5억 7,695만');
  await expect(row('대출')).toContainText('1억3억 6,000만');

  await page.locator('#tn-expiry').fill('2028-01-01');
  await expect(p).toContainText('2027. 10. 1.~2027. 11. 1. 사이로 잡으면 3억 6,000만까지');

  // 만기가 등기 후 3개월 안이면 구입 대출 한도로 돌려준다
  await page.locator('#tn-expiry').fill('2027-06-01');
  await expect(row('대출')).toContainText('3억 6,000만3억 6,000만');
  await expect(p).not.toContainText('보증금 돌려줄 대출은 1억까지');
  await expect(p).toContainText('등기는 2027. 4. 1.까지');
  // 등기가 만기 2개월 전보다 늦으면 갱신을 막기 어렵다
  await page.locator('#tn-expiry').fill('2027-05-01');
  await expect(p).toContainText('세입자가 2년 더 살 수도 있어요');
  await page.locator('#tn-expiry').fill('2027-03-01');
  await expect(p.getByRole('alert')).toContainText('만기가 잔금일보다 빨라요. 세입자가 먼저 나가면 빈집을 사는 것과 같아, 내 돈 5억 7,695만과 주담대 3억 6,000만으로 사요.');
  // 넣은 값은 새로고침해도 남는다
  await page.reload();
  await expect(page.locator('#tn-expiry')).toHaveValue('2027-03-01');
});

test('세 낀 집: 돌려받을 내 보증금은 잔금에 못 쓰고 들어갈 때만 보탠다', async ({ page }) => {
  await open(page, saved({ cash: 42000 }, { leaseDeposit: 20000 }));
  const p = page.getByRole('tabpanel');
  await expect(p).toContainText('잔금부터 1,695만 모자라요');
  await expect(p).toContainText('모을 돈 3,600만과 돌려받을 내 보증금 2억을 보탰어요');
  await page.getByRole('button', { name: '잔금일 바꾸기' }).click();
  await expect(page.getByRole('tab', { name: '돈 내는 일정' })).toHaveAttribute('aria-selected', 'true');
});

test('세 낀 집: 갈아타기는 허가구역에서 입주를 미룰 수 없다고 알리고, 분양이면 탭이 없다', async ({ page }) => {
  await open(page, saved({ owner: 'oneHomeDispose' }));
  await expect(page.getByRole('tabpanel')).toContainText('허가구역이면 이렇게 살 수 없어요.');
  await expect(page.getByRole('tabpanel')).toContainText('허가구역이 아니어도 들어갈 때');
  await expect(page.getByRole('tabpanel')).not.toContainText('등기는');
  await page.getByLabel(/분양\(청약\)으로 사요/).check();
  await expect(page.getByRole('tab', { name: '세 낀 집 사기' })).toHaveCount(0);
});

test('세 낀 집: 매달 모을 돈은 저축 로드맵을 따르고(소득의 %), 먼저 사고 나중에 팔면 판 돈을 뺀다', async ({ page }) => {
  const sale = { salePrice: 30000, acquisitionCost: 30000, holdYears: 5, resideYears: 5, adjustedAtPurchase: false, loanBalance: 0, include: true };
  await page.addInitScript(() => localStorage.setItem('homeready.savingsMode.v1', JSON.stringify({ byPct: true, pct: 50, net: false })));
  await open(page, saved({ owner: 'oneHomeDispose', cash: 40000 }, { sale }), { 'schedule.saleTiming': 'buyFirst' });
  await expect(page.locator('#tn-saving')).toHaveValue('500');
  const p = page.getByRole('tabpanel');
  await expect(p).toContainText('은 뺐어요 (돈 내는 일정에서');
  await expect(p).toContainText('잔금부터 3,695만 모자라요');
  // 여기서 고친 값은 로드맵을 바꾸지 않는다
  await page.locator('#tn-saving').fill('200');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('homeready.tools.v1')!)['savings.monthly'])).toBe(300);
});

test('전세대출로 살고 있을 때: 규제지역은 대출을 쓸 수 있는 날, 수도권은 2027년 보증 제한을 알리고 지방·갈아타기에는 없다', async ({ page }) => {
  await open(page, saved());
  const p = page.getByRole('tabpanel');
  await expect(p).toContainText('내 대출 만기와 이 세입자 만기 중 먼저 오는 날까지만');
  await page.evaluate((c) => localStorage.setItem('homeready.calculator.v2', c), saved({ region: 'metro' }, { province: 'incheon', district: '부평구' }));
  await page.reload();
  await expect(p).toContainText('2027년부터 수도권 아파트를 세놓고');
  await page.evaluate((c) => localStorage.setItem('homeready.calculator.v2', c), saved({ region: 'local' }, { province: 'other', district: '부산' }));
  await page.reload();
  await expect(p).toContainText('보증금 승계를 적으세요');
  await expect(p).not.toContainText('내가 전세대출로 살고 있다면');
});

test('돈 내는 일정: 보증금을 잔금일보다 늦게 받으면 등기하는 날 전세대출을 갚아야 한다고 알린다', async ({ page }) => {
  await open(page, saved({}, { leaseDeposit: 30000 }));
  await page.evaluate(() => {
    sessionStorage.setItem('homeready.tab', 'schedule');
    localStorage.setItem('homeready.checklist.v1', JSON.stringify({ contract: '2027-01-24', balanceDays: 45, leaseEnd: '2027-08-10' }));
  });
  await page.addInitScript(() => sessionStorage.setItem('homeready.tab', 'schedule'));
  await page.reload();
  await expect(page.getByRole('tabpanel')).toContainText('전세대출이 있다면 아파트를 등기하는 날 갚아야 해요');
});

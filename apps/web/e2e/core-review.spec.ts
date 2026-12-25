import { expect, test, type Page } from '@playwright/test';

const input = { price: 90000, cash: 60000, annualIncome: 12000, region: 'regulated', owner: 'noHome', lender: 'bank', ratePct: 4, termYears: 30, rateType: 'mixed', creditBalance: 0 };
const calc = (more: object = {}, state: object = {}) => JSON.stringify({ province: 'seoul', district: '노원구', mode: 'forward', ...state, input: { ...input, ...more } });

/** 저장된 조건과 보던 도구를 넣고 연다. 새로고침하면 화면에서 바꾼 값이 남는다 */
async function open(page: Page, saved: string | null, tab?: string, path = '/') {
  await page.addInitScript(
    ([c, t]) => {
      if (c && localStorage.getItem('homeready.calculator.v2') === null) localStorage.setItem('homeready.calculator.v2', c);
      if (t) sessionStorage.setItem('homeready.tab', t);
    },
    [saved, tab ?? null] as const,
  );
  await page.goto(path);
  await ready(page);
}
const ready = (page: Page) => page.locator('[data-ready]').waitFor({ state: 'attached' });

test('한도 늘리기(얼마짜리까지): 적힌 대출이 적용한 뒤의 대출과 같다', async ({ page }) => {
  await open(page, calc({ owner: 'firstTime', annualIncome: 8000, cash: 25000 }, { mode: 'reverse' }), 'levers');
  const row = page.getByRole('tabpanel').getByRole('listitem').filter({ hasText: '전 기간 고정금리로 바꾸기' });
  const loan = (await row.getByText(/^→ /).textContent())!.replace('→ ', '');
  await row.getByRole('button', { name: /적용/ }).click();
  await expect(page.getByLabel('계산 결과')).toContainText(loan);
});

test('한도 늘리기: 신용대출을 다 갚을 현금이 없으면 살 수 있는 집이 그대로라고 하지 않고 못 갚는다고 한다', async ({ page }) => {
  await open(page, calc({ price: 70000, annualIncome: 8000, cash: 5000, creditBalance: 10000, creditRatePct: 5.5 }, { leaseDeposit: 20000 }), 'levers');
  const row = page.getByRole('tabpanel').getByRole('listitem').filter({ hasText: '신용대출 모두 갚기' });
  await expect(row).toContainText('지금 보유 현금으로는 1억을 갚을 수 없어요');
  await expect(row).not.toContainText('그대로');
  await expect(row.getByRole('button', { name: /적용/ })).toHaveCount(0);
});

test('얼마짜리까지: 15억에 걸리면 현금이 남아도 더 안 되는 까닭을 알려 준다', async ({ page }) => {
  await open(page, calc({ annualIncome: 20000, cash: 110000 }, { mode: 'reverse' }));
  await expect(page.getByLabel('계산 결과')).toContainText('15억');
  const text = /15억을 넘는 집은 대출 총액 한도가 6억에서 4억으로 줄어요\. 현금이 11억 .+이 될 때까지는 15억이 최대예요/;
  await expect(page.getByLabel('계산 결과')).toContainText(text);
  await expect(page.getByRole('region', { name: '보유 현금별로 살 수 있는 집값' })).toContainText(text);
});

test('지도에서 고른 집의 면적으로 인테리어 비용을 다시 잡고, 면적을 바꾸면 85㎡ 초과도 따라간다', async ({ page }) => {
  await open(page, calc({ interior: 'full', areaM2: 84 }), undefined, '/#price=90000&area=59.9');
  await expect(page.locator('#areaM2')).toHaveValue('59.9');
  const over = page.getByRole('checkbox', { name: /전용 85㎡ 초과/ });
  await expect(over).not.toBeChecked();
  await page.locator('#areaM2').fill('114');
  await page.locator('#areaM2').blur();
  await expect(over).toBeChecked();
  await over.uncheck();
  await expect(page.locator('#areaM2')).toHaveValue('84');
});

test('빠른 시작: 아래에서 먼저 고친 값은 지우지 않고, 고친 뒤에는 예시 조건이라고 하지 않는다', async ({ page }) => {
  await open(page, null);
  await expect(page.getByText('아래는 예시 조건(서울 9억)으로 계산한 결과예요.')).toBeVisible();
  await page.locator('#price').fill('70000');
  await page.locator('#price').blur();
  await page.locator('#credit').fill('5000');
  await page.locator('#credit').blur();
  await expect(page.getByText('아래는 지금 칸에 있는 조건으로 계산한 결과예요.')).toBeVisible();
  await page.locator('#qs-cash').fill('30000');
  await page.locator('#qs-income').fill('8000');
  await page.getByRole('button', { name: '얼마까지 되는지 보기' }).click();
  await expect(page.locator('#credit')).toHaveValue('5,000');
  await page.getByRole('button', { name: '이 집 살 수 있나', exact: true }).click();
  await expect(page.locator('#price')).toHaveValue('70,000');
});

test('공유 링크: 비워 둔 매매가는 받는 쪽에서도 빈칸이고, 열어 둔 화면의 주소에 붙여 넣어도 열린다', async ({ page, browser }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: (t: string) => ((window as unknown as { copied: string }).copied = t) } });
  });
  await open(page, null);
  await page.locator('#qs-cash').fill('33000');
  await page.locator('#qs-income').fill('8000');
  await page.getByRole('button', { name: '얼마까지 되는지 보기' }).click();
  await page.getByRole('button', { name: /공유|링크 복사/ }).first().click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { copied?: string }).copied)).toContain('#s=');
  const link = await page.evaluate(() => (window as unknown as { copied: string }).copied);

  const other = await (await browser.newContext()).newPage();
  await open(other, calc());
  await expect(other.locator('#cash')).toHaveValue('60,000');
  await other.evaluate((h) => (window.location.hash = h), new URL(link).hash);
  await expect(other.locator('#cash')).toHaveValue('33,000');
  await other.getByRole('button', { name: '이 집 살 수 있나', exact: true }).click();
  await expect(other.locator('#price')).toHaveValue('');
  await other.context().close();
});

test('LTV가 막을 때 지금보다 나은 길만 권하고, 고금리 빚이 한도를 막지 않으면 한도가 는다고 하지 않는다', async ({ page }) => {
  // 갈아타기는 생애최초가 될 수 없다
  await open(page, calc({ owner: 'oneHomeDispose', price: 50000, cash: 40000, annualIncome: 15000, creditBalance: 2000, creditRatePct: 7 }));
  await page.getByRole('button', { name: /한도 결정 요인/ }).click();
  const why = page.getByText(/비율\(LTV\)이 막고 있어요/);
  await expect(why).toContainText('비규제지역(지방은 LTV 70%)도 검토해 보세요');
  await expect(why).not.toContainText('생애최초');
  const stage = page.getByRole('region', { name: '자산 준비 단계' });
  await expect(stage).toContainText('갚아 이자를 아끼세요');
  await expect(stage).not.toContainText('한도도 늘어나요');
});

test('지방에서 켠 유예 종료 가정은 서울로 바꾸면 쓰지 않는다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-20T12:00:00+09:00'));
  await open(page, calc({}, { scenario2027: true }));
  await expect(page.getByText(/발표 전 가정/)).toHaveCount(0);
  await expect(page.getByText(/2026년 하반기.*기준/).first()).toBeVisible();
});

test('정책대출: 신혼 맞벌이는 합산 소득을 넘어도 한 사람 소득으로 되고, 한도도 그 소득으로 본다', async ({ page }) => {
  await open(page, calc({ region: 'metro', owner: 'firstTime', price: 60000, annualIncome: 11000 }, { province: 'incheon', district: '', household: { newlywed: true, newborn: false, dualIncome: false, netAssets: 30000 } }), 'policy');
  const card = page.getByRole('tabpanel').getByRole('listitem').filter({ hasText: '보금자리론' }).first();
  await expect(card).toContainText('맞벌이 중 한 사람이 7,000만원 이하면 돼요');
  await page.getByRole('checkbox', { name: '맞벌이' }).check();
  await page.locator('#lower-income').fill('4000');
  await page.locator('#lower-income').blur();
  await expect(card).toContainText('최대 4억 2,000만');
  await expect(card).toContainText('연소득 7,000만인 사람이 혼자 빌리면 돼요');
  const didimdol = page.getByRole('tabpanel').getByRole('listitem').filter({ hasText: '디딤돌 대출' }).first();
  await expect(didimdol).toContainText('연소득 4,000만인 사람이 혼자 빌리면 돼요');
  await expect(didimdol).toContainText('금리는 연 4.4%쯤으로 높아져요');
  // 새로고침해도 남는다
  await page.reload();
  await ready(page);
  await expect(page.locator('#lower-income')).toHaveValue('4,000');
});

import { expect, test, type Page } from '@playwright/test';
import { mockMarket } from './fixtures/market';

/** 실제로 났던 버그를 다시 내지 않게 (저장된 조건을 넣고 그 도구를 바로 연다) */
const saved = (input: object = {}, more: object = {}) =>
  JSON.stringify({ province: 'seoul', district: '노원구', mode: 'forward', ...more, input: { price: 90000, cash: 35000, annualIncome: 9000, region: 'regulated', owner: 'firstTime', lender: 'bank', ratePct: 4, termYears: 30, rateType: 'mixed', ...input } });

async function open(page: Page, local: Record<string, string>, tab?: string, path = '/') {
  await page.addInitScript(
    ([l, t]) => {
      for (const [k, v] of Object.entries(l as Record<string, string>)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
      if (t && !sessionStorage.getItem('homeready.tab')) sessionStorage.setItem('homeready.tab', t as string);
    },
    [local, tab ?? ''] as const,
  );
  await page.goto(path);
  if (path === '/map') await page.getByRole('region', { name: '구 시세' }).waitFor();
  else await page.locator('[data-ready]').waitFor({ state: 'attached' });
}
const retype = async (page: Page, id: string, v: string) => {
  await page.locator(id).fill('');
  await page.locator(id).pressSequentially(v);
};

test('기존 집 팔기: 보유 기간을 고쳐 쳐도 거주 기간이 줄지 않는다', async ({ page }) => {
  await open(page, { 'homeready.calculator.v2': saved({ owner: 'oneHomeDispose' }) }, 'sale');
  await retype(page, '#salePrice', '200000');
  await retype(page, '#acq', '80000');
  await retype(page, '#hold', '10');
  await retype(page, '#reside', '8');
  await retype(page, '#hold', '12');
  await page.locator('#acq').focus();
  await expect(page.locator('#reside')).toHaveValue('8');
  // 보유보다 긴 거주는 칸을 나갈 때 맞춘다
  await retype(page, '#reside', '15');
  await page.locator('#acq').focus();
  await expect(page.locator('#reside')).toHaveValue('12');
});

test("임장 노트 '이 값으로': 숨은 기본값과 같은 9억도 채우고, 분양 설정은 끈다", async ({ page }) => {
  await open(page, { 'homeready.calculator.v2': saved({ cash: 45000, annualIncome: 12000, presale: true }, { mode: 'reverse' }), 'homeready.blank.v1': '["price"]' }, 'visits');
  await page.locator('#visit-name').fill('상계주공');
  await page.getByRole('button', { name: '노트 추가' }).click();
  const price = page.locator('[id^=visit-price-]');
  if (!(await price.isVisible())) await page.getByRole('button', { name: /상계주공/ }).first().click();
  await price.fill('90000');
  await page.getByRole('button', { name: '이 값으로 살 수 있나 보기' }).click();
  await expect(page.locator('#price')).toHaveValue(/^90,?000$/);
  await expect(page.getByText('필수 항목을 채우면 계산해요')).toHaveCount(0);
  await expect(page.getByText(/세금·중개·법무/).first()).toBeVisible();
});

test("진행 기록: '얼마짜리까지 되나'에서는 저축 목표에 필요한 현금과 견준다", async ({ page }) => {
  await open(page, { 'homeready.calculator.v2': saved({}, { mode: 'reverse' }), 'homeready.progress.v1': JSON.stringify([{ month: '2026-01', cash: 30000, needed: 50000, stage: 3 }]) }, 'savings');
  await page.locator('#progress-add').click();
  await expect(page.getByText(/동안 한 달 평균/)).toBeVisible();
  await expect(page.getByText('필요 현금을 모았어요')).toHaveCount(0);
});

test('금리가 바뀌면: 이미 월소득의 40%를 넘으면 오르면 넘는다고 하지 않는다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-10T12:00:00+09:00')); // 가짜 자료·그해 규칙과 같은 때로
  await open(page, { 'homeready.calculator.v2': saved({ price: 120000, cash: 90000, annualIncome: 9000, lender: 'nonBank', rateType: 'periodic', termYears: 20 }, { province: 'other', district: '' }) }, 'repay');
  await expect(page.getByText(/지금 금리로도 월 상환액이 월소득의 40%를 넘어요/)).toBeVisible();
  await expect(page.getByText(/까지 오르면 월 상환액이/)).toHaveCount(0);
});

test('매수 절차: 넣지 않은 계약일은 저장하지 않아 날이 지나도 지난 일이 되지 않는다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-24T03:00:00Z'));
  await open(page, { 'homeready.calculator.v2': saved() }, 'checklist');
  await expect(page.locator('#ck-contract')).toHaveValue('2027-01-07');
  await page.getByRole('checkbox', { name: /예산과 대출 한도 확정/ }).check();
  await page.clock.setFixedTime(new Date('2027-02-20T03:00:00Z'));
  await page.reload();
  await expect(page.getByRole('checkbox', { name: /예산과 대출 한도 확정/ })).toBeChecked();
  await expect(page.locator('#ck-contract')).toHaveValue('2027-03-06');
  await expect(page.getByText(/지남/)).toHaveCount(0);
  // 직접 넣은 날짜는 남는다
  await page.locator('#ck-contract').fill('2027-03-20');
  await page.clock.setFixedTime(new Date('2027-02-25T03:00:00Z'));
  await page.reload();
  await expect(page.locator('#ck-contract')).toHaveValue('2027-03-20');
});

test('비교 목록이 다시 찬 뒤 되돌리면 왜 안 되는지 알린다', async ({ page }) => {
  const one = (i: number) => ({ ...JSON.parse(saved()), id: `s${i}`, name: `조건${i}`, scenario2027: false });
  await open(page, { 'homeready.calculator.v2': saved(), 'homeready.scenarios.v1': JSON.stringify([1, 2, 3, 4, 5, 6].map(one)) }, 'compare');
  await page.locator('[data-remove="s1"]').click();
  const undo = page.getByRole('status').getByRole('button', { name: '되돌리기' });
  await expect(undo).toBeVisible();
  // 다른 탭에서 새로 담아 다시 여섯 개가 된 때
  await page.evaluate((s) => {
    const v = JSON.stringify([...JSON.parse(localStorage.getItem('homeready.scenarios.v1')!), s]);
    localStorage.setItem('homeready.scenarios.v1', v);
    window.dispatchEvent(new StorageEvent('storage', { key: 'homeready.scenarios.v1', newValue: v }));
  }, one(7));
  await expect(page.locator('[data-remove]')).toHaveCount(6);
  await undo.click();
  await expect(page.getByText(/꽉 차서\(6개\) 되돌릴 수 없어요/)).toBeVisible();
});

test('뒤로 가면 보던 자리로 돌아온다 (시세 지도는 자료가 온 뒤에 길어진다)', async ({ page }) => {
  await mockMarket(page);
  await open(page, { 'homeready.calculator.v2': saved() }, undefined, '/map');
  const use = page.getByRole('button', { name: /^이 값으로/ }).first();
  await use.scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  const y = await page.evaluate(() => window.scrollY);
  expect(y).toBeGreaterThan(300);
  await use.click();
  await page.waitForURL((u) => u.pathname === '/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(5);
  await page.goBack();
  await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - y), { timeout: 5000 }).toBeLessThan(60);
  // 새로 여는 화면은 맨 위에서 시작한다
  await page.getByRole('button', { name: '메뉴' }).click();
  await page.getByRole('navigation', { name: '화면' }).getByRole('link', { name: '살까 말까', exact: true }).click();
  await page.waitForURL(/\/decide$/);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(5);
  // 지도를 새로 열어 맨 위만 보고 떠났으면, 뒤로 와도 예전에 보던 자리로 튀지 않고 맨 위다
  const go = async (name: string, path: string) => {
    await page.getByRole('button', { name: '메뉴' }).click();
    await page.getByRole('navigation', { name: '화면' }).getByRole('link', { name, exact: true }).click();
    await page.waitForURL((u) => u.pathname === path);
  };
  await go('시세 지도', '/map');
  await page.getByRole('button', { name: /^이 값으로/ }).first().waitFor();
  await go('살까 말까', '/decide');
  await page.goBack();
  await page.waitForURL((u) => u.pathname === '/map');
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.scrollY)).toBeLessThan(5);
});

test('정책대출: 소득으로 보면 덜 나올 수 있을 때 알리고, 소득이 넉넉하면 알리지 않는다', async ({ page }) => {
  const open = async (annualIncome: number) => {
    await page.goto('/login');
    await page.evaluate((income) => {
      sessionStorage.setItem('homeready.tab', 'policy');
      localStorage.setItem('homeready.calculator.v2', JSON.stringify({ province: 'seoul', district: '노원구', mode: 'forward', input: { price: 60000, cash: 40000, annualIncome: income, region: 'regulated', owner: 'firstTime', lender: 'bank', ratePct: 4, termYears: 30 } }));
    }, annualIncome);
    await page.goto('/');
    await page.getByText('가구 조건').waitFor();
  };
  await open(2_400);
  await expect(page.getByText(/다만 소득으로 보면\(DTI 60%\) 약 [\d억,만 ]+까지로 줄어들 수 있어요/)).toBeVisible();
  await open(6_500);
  await expect(page.getByText(/까지 빌릴 수 있어요/).first()).toBeVisible();
  await expect(page.getByText(/다만 소득으로 보면/)).toHaveCount(0);
});

test('전용면적을 0이나 빈칸으로 두면 최솟값으로 맞추고, 새로고침해도 같은 값이다', async ({ page }) => {
  await open(page, { 'homeready.calculator.v2': saved({ interior: 'full', areaM2: 59 }) });
  const area = page.locator('#areaM2');
  await expect(area).toHaveValue('59');
  for (const v of ['0', '']) {
    await area.fill(v);
    await area.blur();
    await expect(area).toHaveValue('1');
    await page.reload();
    await page.locator('[data-ready]').waitFor({ state: 'attached' });
    await expect(area).toHaveValue('1');
  }
});

test('보유 비용: 2027년 하반기에는 2026년이 아니라 2027년과 견준다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-07-05T10:00:00+09:00'));
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.getByRole('button', { name: /예시값/ }).first().click();
  await page.getByLabel('도구 묶음').getByRole('button', { name: '따져 보기' }).click();
  await page.getByRole('tab', { name: '보유 비용' }).click();
  await expect(page.getByText(/2028년 기준으로 봐도 1년 보유세가 2027년과 같아요/)).toBeVisible();
  // 공시가격이 높은 집은 해마다 세금이 다르다
  await page.locator('#price').fill('500000');
  await expect(page.getByText(/^2027년 기준\(실거주\)이면 1년/)).toBeVisible();
  await page.getByRole('checkbox', { name: /2028년 바뀌는 종부세/ }).uncheck();
  await expect(page.getByText(/^2028년 기준\(실거주\)이면 1년/)).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /실거주 \(종부세/ })).toBeVisible();
});

test('밤새 켜 둔 앱: 날이 바뀐 뒤 돌아오면 새 규칙으로 다시 열고 넣은 값은 남는다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-31T22:00:00+09:00'));
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.getByRole('button', { name: /예시값/ }).first().click();
  await page.locator('#price').fill('87000');
  await expect(page.getByText('2026년 하반기 현행 규제 기준').first()).toBeVisible();
  const back = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  // 같은 날 돌아오면 그대로
  await page.evaluate(() => ((window as unknown as { same: boolean }).same = true));
  await back();
  await page.clock.setFixedTime(new Date('2027-01-01T10:00:00+09:00')); // 테스트 브라우저는 UTC라 9시가 지나야 1월 1일이다
  expect(await page.evaluate(() => (window as unknown as { same?: boolean }).same)).toBe(true);
  await Promise.all([page.waitForEvent('load'), back()]);
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(page.getByText('2027년 상반기 현행 규제 기준').first()).toBeVisible();
  await expect(page.locator('#price')).toHaveValue('87,000');
});

test('할 일: 허가구역의 세입자 있는 집은 무주택자에게만, 신청 기한까지만 입주를 미룰 수 있다고 알린다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T12:00:00+09:00'));
  await open(page, { 'homeready.calculator.v2': saved() }, 'checklist');
  await expect(page.getByText(/2026년 5월 12일부터 계속 무주택이면 계약이 끝날 때까지 입주를 미룰 수 있어요 \(2027년 12월 31일까지 신청/)).toBeVisible();
  // 허가받고 넉 달 안에 등기까지: 잔금일을 그보다 늦게 잡으면 알린다
  await expect(page.getByText(/토지거래허가구역이면 이 날짜는 늦어요/)).toHaveCount(0);
  await page.locator('#ck-days').fill('150');
  await page.locator('#ck-days').blur();
  await expect(page.getByText(/토지거래허가구역이면 이 날짜는 늦어요. 허가받고 4개월 안에 잔금과 등기를 마쳐야 해요/)).toBeVisible();
  await page.clock.setFixedTime(new Date('2028-01-01T00:10:00+09:00'));
  await page.reload();
  await expect(page.getByText(/2년 살아야 해요. 그래서 새로 전세를 끼고 살 수 없어요/)).toBeVisible();
  await expect(page.getByText(/입주를 미룰 수 있어요/)).toHaveCount(0);
});

test('할 일: 갈아타는 사람에게는 허가구역 입주 유예를 말하지 않는다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T12:00:00+09:00'));
  await open(page, { 'homeready.calculator.v2': saved({ owner: 'oneHomeDispose' }) }, 'checklist');
  await expect(page.getByText(/2년 살아야 해요. 그래서 새로 전세를 끼고 살 수 없어요/)).toBeVisible();
  await expect(page.getByText(/입주를 미룰 수 있어요/)).toHaveCount(0);
});

test('할 일·알림: 수도권·규제지역 주담대 6개월 전입은 생애최초가 아니어도 알리고, 지방에는 말하지 않는다', async ({ page }) => {
  await open(page, { 'homeready.calculator.v2': saved({ owner: 'noHome' }) }, 'checklist');
  await expect(page.getByText('주담대 전입 의무')).toBeVisible();
  await page.getByRole('button', { name: '반영한 조건 설명' }).click();
  await expect(page.getByText('수도권·규제지역은 주담대를 받고 6개월 안에 전입해야 해요.')).toBeVisible();
  await page.evaluate((v) => localStorage.setItem('homeready.calculator.v2', v), saved({ owner: 'noHome', region: 'local', price: 40000 }, { province: 'other', district: '' }));
  await page.reload();
  await expect(page.getByText('취득세 신고·납부')).toBeVisible();
  await expect(page.getByText('주담대 전입 의무')).toHaveCount(0);
  await expect(page.getByText(/6개월 안에 전입해야/)).toHaveCount(0);
});

test('할 일: 분양이면 분양 절차를 보여 주고, 입주 예정일부터 날짜를 센다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-01-10T12:00:00+09:00'));
  await open(page, { 'homeready.calculator.v2': saved({ presale: true }), 'homeready.checklist.v1': JSON.stringify({ balanceDays: 90, done: { deposit: true } }) }, 'checklist');
  await expect(page.getByText('흔한 비율(10%)이면 9,000만이에요.')).toBeVisible();
  await expect(page.locator('#ck-permit, #ck-deposit, #ck-days')).toHaveCount(0);
  // 입주일을 넣기 전에는 입주 쪽 날짜를 지어내지 않는다
  const visit = page.locator('label[for="ck-p-visit"]');
  await expect(visit).toContainText('입주 45일 전까지');
  await expect(visit).not.toContainText('·');
  await page.locator('#ck-movein').fill('2029-06-15');
  await expect(visit).toContainText('2029년 5/1(화)');
  await expect(page.locator('label[for="ck-tax"]')).toContainText('2029년 8/14(화)');
  await page.locator('#ck-p-notice').check();
  await page.reload();
  await expect(page.locator('#ck-movein')).toHaveValue('2029-06-15');
  await expect(page.locator('#ck-p-notice')).toBeChecked();
  // 일반 매매로 바꾸면 원래 목록과 체크가 그대로다
  await page.evaluate((v) => localStorage.setItem('homeready.calculator.v2', v), saved());
  await page.reload();
  await expect(page.locator('#ck-deposit')).toBeChecked();
  await expect(page.locator('#ck-days')).toHaveValue('90');
  await expect(page.locator('#ck-p-notice')).toHaveCount(0);
});

test('돈 내는 일정: 분양이면 중도금 회차와 입주 때 낼 돈, 매달 모을 돈을 보여 주고 날짜를 할 일과 같이 쓴다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-01-10T12:00:00+09:00'));
  await open(page, { 'homeready.calculator.v2': saved({ presale: true }) }, 'schedule');
  await expect(page.locator('#dep, #bal')).toHaveCount(0);
  await page.locator('#ps-contract').fill('2027-02-01');
  await page.locator('#ps-movein').fill('2029-08-01');
  const row = (t: string) => page.getByRole('listitem').filter({ hasText: t });
  // 규제지역: 분양가의 40%(1~4회)까지만 대출, 5·6회는 내 돈
  await expect(page.locator('#ps-loan')).toHaveValue('40');
  await expect(row('중도금 1~4회')).toContainText('2027. 8. ~ 2028. 8. 무렵');
  await expect(row('중도금 1~4회')).toContainText('대출 3억 6,000만 (한 번에 9,000만)');
  await expect(row('중도금 5회')).toContainText('내 돈 9,000만 · 누적 내 돈 1억 8,000만');
  await expect(page.getByText('미뤄 둔 중도금 대출 이자 약 2,160만 포함')).toBeVisible();
  // 단지가 60%까지 된다면 고쳐 넣는다
  await retype(page, '#ps-loan', '60');
  await expect(row('중도금 6회')).toContainText('대출 5억 4,000만 (한 번에 9,000만)');
  await expect(page.getByText('미뤄 둔 중도금 대출 이자 약 2,520만 포함')).toBeVisible();
  const note = page.getByRole('note').filter({ hasText: '계약 뒤 매달' });
  await expect(note).toContainText('입주까지 30개월 동안');
  const before = await note.innerText();
  await page.locator('#ps-way').click();
  await page.getByRole('option', { name: '무이자 대출' }).click();
  await expect(page.getByText(/미뤄 둔 중도금 대출 이자/)).toHaveCount(0);
  await expect(note).not.toHaveText(before);
  // 내 돈으로 내면 회차마다 모자란지 보여 준다
  await page.locator('#ps-way').click();
  await page.getByRole('option', { name: '내 돈으로' }).click();
  await expect(row('중도금 1회')).toContainText('내 돈 9,000만 · 누적 내 돈 1억 8,000만');
  await expect(row('중도금 4회')).toContainText('여기까지 현금이 1억 모자라요.');
  await expect(note).toContainText('내 돈으로 내는 중도금 날짜에 맞춘 금액이에요.');
  // 입주일이 계약일보다 빠르면 알리고 흔한 기간으로 본다
  await page.locator('#ps-movein').fill('2026-08-01');
  await expect(page.getByText(/입주 예정일이 계약일보다 빨라요/)).toBeVisible();
  // 입주가 한 달 앞이면 '매달'이라고 하지 않는다
  await page.locator('#ps-movein').fill('2027-03-01');
  await expect(page.getByText(/^입주 전까지 .+이 더 필요해요\.$/)).toBeVisible();
  await page.locator('#ps-movein').fill('2029-08-01');
  await page.evaluate(() => sessionStorage.setItem('homeready.tab', 'checklist'));
  await page.reload();
  await expect(page.locator('#ck-movein')).toHaveValue('2029-08-01');
  await expect(page.locator('#ck-contract')).toHaveValue('2027-02-01');
  // 일반 매매의 계약일은 그대로다 (따로 둔다)
  await page.evaluate((v) => localStorage.setItem('homeready.calculator.v2', v), saved());
  await page.reload();
  await expect(page.locator('#ck-contract')).toHaveValue('2027-01-24');
});

test('돈 내는 일정: 분양 계약금이 모자라면 매달 모으라고 하지 않고 계약 전에 마련하라고 한다', async ({ page }) => {
  await open(page, { 'homeready.calculator.v2': saved({ presale: true, cash: 5000 }) }, 'schedule');
  await expect(page.getByText('계약금부터 4,000만 모자라요.')).toBeVisible();
  await expect(page.getByText(/계약 뒤 매달/)).toHaveCount(0);
});

test('분양 대금 나눠 내기: 돌려받을 보증금은 계약금·중도금 낼 현금으로 세지 않는다', async ({ page }) => {
  await open(page, { 'homeready.calculator.v2': saved({ presale: true, cash: 5000 }, { leaseDeposit: 40000 }) });
  const box = page.getByRole('note', { name: '분양 대금 나눠 내기' });
  await expect(box).toContainText('지금 현금보다 4,000만 많아요');
  await expect(box).toContainText('돌려받을 보증금은 나중에 들어와서 뺐어요.');
  // 현금 2억: 계약금 9,000만을 내고 1억 1,000만이 남아, 내 돈으로 낼 중도금 1억 8,000만에 7,000만 모자란다
  await retype(page, '#cash', '20000');
  await expect(box).toContainText('지금 현금으로 낼 수 있어요');
  await expect(box).toContainText('지금 현금으로는 7,000만 모자라요');
  await expect(box).toContainText('돌려받을 보증금은 나중에 들어와서 뺐어요.');
  // 입주까지 모아야 하는데 '5년 안에 모으려면'이라고 하지 않는다
  await retype(page, '#leaseDeposit', '0');
  await expect(box).not.toContainText('나중에 들어와서');
  await expect(box).toContainText(/입주\(보통 2~3년 뒤\) 전까지 .+을 더 마련해야 해요/);
  await expect(page.getByText(/5년 안에 모으려면/)).toHaveCount(0);
});

test('돈 내는 일정: 분양 일정을 캘린더 파일로 (회차마다 하나, 이미 지난 날은 뺀다)', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-03-10T12:00:00+09:00'));
  await open(page, { 'homeready.calculator.v2': saved({ presale: true }), 'homeready.checklist.v1': JSON.stringify({ presaleContract: '2027-02-01', moveIn: '2029-08-01' }) }, 'schedule');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '캘린더에 일정 넣기 (.ics)' }).click()]);
  const ics = (await (await import('node:fs/promises')).readFile((await dl.path())!, 'utf8')).replace(/\r\n /g, '');
  // 중도금 6 + 잔금 + 취득세·법무비 + 사전방문 + 취득세 기한 (계약금과 거래 신고 기한은 지났다)
  expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(10);
  expect(ics).not.toContain('SUMMARY:계약금');
  expect(ics).toContain('SUMMARY:중도금 5회 9\\,000만');
  expect(ics).toContain('DTSTART;VALUE=DATE:20290617'); // 입주 45일 전
  expect(ics).toContain('DTSTART;VALUE=DATE:20290930'); // 잔금 후 60일
});

test('한도 늘리기: 지난 소득을 넣은 사람이 소득 10% 늘리기를 적용하면 적힌 만큼 한도가 는다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-01-10T12:00:00+09:00'));
  await open(page, { 'homeready.calculator.v2': saved({ owner: 'noHome', annualIncome: 6000, incomeBefore: 5050, ratePct: 4.5, rateType: 'variable' }) }, 'levers');
  const card = page.getByRole('listitem').filter({ hasText: '소득 10% 늘리기' });
  await expect(card).toContainText('+2,900만→ 2억 2,300만살 수 있는 집 +2,800만');
  await card.getByRole('button', { name: /^적용/ }).click();
  await expect(page.locator('main')).toContainText('2억 2,300만');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('homeready.calculator.v2')!).input.incomeBefore)).toBe(5555);
});

test('분양 대금 나눠 내기: 이미 판 집 돈은 계약금에 쓸 수 있고, 후불 이자까지 치면 모자란다고 알린다', async ({ page }) => {
  const calc = saved({ presale: true, cash: 1000, owner: 'oneHomeDispose' }, { sale: { salePrice: 60000, acquisitionCost: 60000, holdYears: 5, resideYears: 5, adjustedAtPurchase: false, loanBalance: 0, include: true } });
  await open(page, { 'homeready.calculator.v2': calc }, 'schedule');
  const box = page.getByRole('note', { name: '분양 대금 나눠 내기' });
  await expect(box).toContainText('기존 집 판 돈은 나중에 들어와서 뺐어요.');
  await page.getByLabel('이미 팔아서 돈을 받았어요').check();
  await expect(box).toContainText('지금 현금으로 낼 수 있어요');
  await expect(box).not.toContainText('나중에 들어와서');
});

test('은행 견적: 한도가 큰 은행도 지금 대출만큼 빌린다고 보고 비교한다', async ({ page }) => {
  const o = (id: string, name: string, amount: number | null, ratePct: number) => ({ id, name, amount, ratePct, prepayFeePct: 0.6, upfront: 15 });
  await open(page, { 'homeready.calculator.v2': saved(), 'homeready.offers.v1': JSON.stringify({ offers: [o('1', '가은행', 90000, 4), o('2', '나은행', null, 4.3)], years: 5 }) }, 'offers');
  const row = page.getByRole('row').filter({ hasText: '가은행' });
  await expect(row).toContainText('가장 적어요');
  await expect(page.getByRole('row').filter({ hasText: '나은행' })).not.toContainText('가장 적어요');
});

test('살까 말까: 지도에서 가져온 보증금을 고치면 다른 칸을 비웠다 채워도 남고, 비우면 자동값, 다른 집을 고르면 비워진다', async ({ page }) => {
  await open(page, { 'homeready.calculator.v2': saved() });
  await page.evaluate(() => sessionStorage.setItem('homeready.decide.handoff.v1', JSON.stringify({ prefill: { deposit: 50000, monthlyRent: 0, label: '가단지', type: 'apt' } })));
  await page.goto('/decide');
  const dep = page.locator('#rvb-deposit');
  await expect(dep).toHaveValue('50,000');
  await dep.fill('40000');
  await page.locator('#cash').fill('');
  await expect(dep).toHaveCount(0);
  await page.locator('#cash').fill('35000');
  await expect(dep).toHaveValue('40,000');
  const saving = () => page.evaluate(() => JSON.parse(localStorage.getItem('homeready.decide.shared.v1')!).deposit);
  await dep.fill('');
  expect(await saving()).toBeNull();
  // 지도에서 가져온 그대로면 전세 자료가 없는 다른 집을 고를 때 비운다. 직접 넣은 값은 둔다
  for (const [fromMap, want] of [[true, null], [false, 61000]] as const) {
    await page.evaluate((m) => {
      localStorage.setItem('homeready.decide.shared.v1', JSON.stringify({ deposit: 61000, monthlyRent: 0, jeonseRate: 4, growth: 2, yearEnd: true, fromMap: m }));
      sessionStorage.setItem('homeready.decide.handoff.v1', JSON.stringify({ prefill: { deposit: 61000, monthlyRent: 0, label: '가단지', type: 'apt' } }));
    }, fromMap);
    await page.goto('about:blank');
    await page.goto('/#price=50000&area=59&name=%EB%82%98%EB%8B%A8%EC%A7%80');
    await expect(page.locator('#price')).toHaveValue('50,000');
    await expect.poll(saving).toBe(want);
    expect(await page.evaluate(() => sessionStorage.getItem('homeready.decide.handoff.v1'))).toBeNull();
  }
});

test('정책대출: 소득으로 줄어드는 한도로 필요한 현금을 계산한다', async ({ page }) => {
  await open(page, { 'homeready.calculator.v2': saved({ price: 60000, annualIncome: 3000, region: 'metro', creditBalance: 0 }, { province: 'incheon', district: '' }) }, 'policy');
  const card = page.getByRole('listitem').filter({ hasText: '보금자리론' }).first();
  await expect(card).toContainText('소득으로 보면(DTI 60%) 약 2억 7,900만까지라 그만큼 빌린다고 봤어요');
  await expect(card).toContainText('필요한 현금 3억 2,994만');
});

test('저축 로드맵: 소득보다 많이 모아야 하는 시점을 누르면 비율 대신 그 금액을 넣는다', async ({ page }) => {
  await open(page, { 'homeready.calculator.v2': saved({ price: 120000, annualIncome: 6000 }), 'homeready.savingsMode.v1': JSON.stringify({ byPct: true, pct: 30, net: false }) }, 'savings');
  const row = page.getByRole('list', { name: '목표 시점별 필요한 월 저축' }).getByRole('button', { name: /^3년 안에/ });
  const need = (await row.innerText()).match(/월\s+([\d,]+)만/)![1]!;
  await row.click();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('homeready.savingsMode.v1')!).byPct)).toBe(false);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('homeready.tools.v1')!)['savings.monthly'])).toBe(Number(need.replace(',', '')));
});

test('한 달 살림: 보유 비용처럼 청약 가점에 넣은 나이로 보유세를 낸다', async ({ page }) => {
  const calc = saved({ price: 400000, cash: 400000 });
  await open(page, { 'homeready.calculator.v2': calc, 'homeready.subscription.v1': JSON.stringify({ age: 65 }) }, 'budget');
  // 도구는 결과보다 한 박자 늦게 그려지니 보유세 줄이 나온 뒤에 읽는다
  const text = async () => {
    await expect(page.getByRole('tabpanel')).toContainText('보유세');
    return page.getByRole('tabpanel').innerText();
  };
  const withAge = await text();
  await page.evaluate(() => localStorage.setItem('homeready.holding.v1', JSON.stringify({ age: null })));
  await page.reload();
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  // 저장한 나이는 그린 뒤에 읽는다
  await expect.poll(text).not.toBe(withAge);
});

test("'얼마짜리까지': 부모님 지원은 늘어나는 최대 매매가를, 진행 기록은 목표 집값의 단계를 쓴다", async ({ page }) => {
  await open(page, { 'homeready.calculator.v2': saved({ creditBalance: 0 }, { mode: 'reverse' }) }, 'funding');
  const panel = page.getByRole('tabpanel');
  await expect(panel).toContainText(/반영하면 최대 매매가 .+ → .+/);
  await expect(panel).not.toContainText('반영하면 현금');
  await page.evaluate(() => sessionStorage.setItem('homeready.tab', 'savings'));
  await page.reload();
  await page.getByRole('button', { name: /기록하기/ }).click();
  await page.getByText(/^기록 1개/).click();
  await expect(page.getByRole('tabpanel')).toContainText('3단계');
});

test('조건 비교: 생애최초와 무주택처럼 결과를 가른 조건을 줄로 보여 준다', async ({ page }) => {
  const input = (owner: string) => ({ ...(JSON.parse(saved({ price: 80000, annualIncome: 15000 })) as { input: object }).input, owner });
  const sc = ['firstTime', 'noHome'].map((o) => ({ id: o, name: o, place: '서울 노원구', input: input(o), scenario2027: false }));
  await open(page, { 'homeready.calculator.v2': saved(), 'homeready.scenarios.v1': JSON.stringify(sc) }, 'compare');
  await expect(page.getByRole('row', { name: /보유 상태 생애최초 무주택/ })).toBeVisible();
});

test('기존 집 팔기: 차익이 없으면 15억 집이어도 차익이 없다고 말한다', async ({ page }) => {
  const sale = { salePrice: 150000, acquisitionCost: 150000, holdYears: 5, resideYears: 5, adjustedAtPurchase: false, loanBalance: 0, include: true };
  await open(page, { 'homeready.calculator.v2': saved({ owner: 'oneHomeDispose' }, { sale }) }, 'sale');
  await expect(page.getByRole('tabpanel')).toContainText('양도차익이 없어 양도세가 없어요.');
});

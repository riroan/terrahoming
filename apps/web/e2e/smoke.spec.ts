import { expect, test, type Page } from '@playwright/test';
import { mockMarket } from './fixtures/market';

/** 맨 위 메뉴(햄버거)를 열고 그 화면으로 간다 */
async function goNav(page: import('@playwright/test').Page, name: '계산기' | '시세 지도' | '살까 말까') {
  await page.getByRole('button', { name: '메뉴' }).click();
  await page.getByRole('navigation', { name: '화면' }).getByRole('link', { name, exact: true }).click();
}

/** 맨 위 '살까 말까' 탭으로 가서 그 안의 도구 탭을 연다 (전월세 vs 매수, 매수 vs 주식) */
async function openDecide(page: import('@playwright/test').Page, tab: '전월세 vs 매수' | '매수 vs 주식') {
  await goNav(page, '살까 말까');
  await page.waitForURL(/\/decide$/);
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  // 탭 없이 두 비교가 위아래로 있다: 그 비교로 내려간다
  await page.getByRole('heading', { name: tab, exact: true }).scrollIntoViewIfNeeded();
}


// 첫 방문이 아닌 상태(예시값)로 시작
async function openWithExample(page: Page) {
  await page.addInitScript(() => {
    if (!localStorage.getItem('homeready.calculator.v2')) localStorage.setItem('homeready.calculator.v2', '{}');
  });
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
}

function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return errors;
}

test('첫 방문: 네 가지 입력 후 최대 매매가', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(page.getByRole('heading', { name: '처음이면 몇 가지만 알려 주세요' })).toBeVisible();
  await page.locator('#qs-cash').fill('30000');
  await page.locator('#qs-income').fill('8000');
  await page.getByRole('button', { name: '얼마까지 되는지 보기' }).click();
  await expect(page.getByRole('heading', { name: '처음이면 몇 가지만 알려 주세요' })).toBeHidden();
  await expect(page.getByText('살 수 있는 최대 매매가', { exact: true })).toBeVisible();
  await expect(page.locator('#cash')).toHaveValue('30,000');
  // 집값은 묻지 않았으니 '이 집 살 수 있나'로 바꾸면 예시 9억 대신 빈칸으로 채우라고 한다 (새로고침해도 그대로)
  await page.getByRole('button', { name: '이 집 살 수 있나', exact: true }).click();
  await expect(page.locator('#price')).toHaveValue('');
  await expect(page.getByText('필수 항목을 채우면 계산해요.')).toBeVisible();
  await page.reload();
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(page.locator('#price')).toHaveValue('');
  await page.locator('#price').fill('60000');
  await expect(page.getByText('받을 수 있는 최대 주담대')).toBeVisible();
  expect(errors).toEqual([]);
});

test('예시값: 서울 9억, 한도 3억 4,100만, DSR이 결정', async ({ page }) => {
  const errors = collectErrors(page);
  await openWithExample(page);
  await expect(page.getByText('3억 4,100만').first()).toBeVisible();
  await expect(page.getByText('DSR이 결정').first()).toBeVisible();
  await expect(page.getByLabel('자산 준비 단계')).toContainText('3/5');
  expect(errors).toEqual([]);
});

test('모든 도구 탭이 오류 없이 열리고 가로로 넘치지 않는다', async ({ page }) => {
  const errors = collectErrors(page);
  await mockMarket(page);
  await openWithExample(page);
  const groups = page.getByLabel('도구 묶음').getByRole('button');
  const n = await groups.count();
  expect(n).toBe(4);
  let opened = 0;
  for (let g = 0; g < n; g++) {
    await groups.nth(g).click();
    const tabs = page.getByRole('tab');
    const tn = await tabs.count();
    for (let i = 0; i < tn; i++) {
      await tabs.nth(i).click();
      await expect(page.getByRole('tabpanel')).toBeVisible();
      opened++;
    }
  }
  expect(opened).toBeGreaterThanOrEqual(11);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  expect(errors).toEqual([]);
});

test('입력을 바꾸면 결과가 바뀌고 새로고침해도 남는다', async ({ page }) => {
  await openWithExample(page);
  await page.locator('#income').fill('15000');
  // 소득이 늘면 DSR 대신 총액 한도(서울 15억 이하 6억)가 막는다
  await expect(page.getByText('총액 한도가 결정').first()).toBeVisible();
  await page.reload();
  await expect(page.locator('#income')).toHaveValue('15,000');
});

test('헬스체크', async ({ request }) => {
  const r = await request.get('/healthz');
  expect(r.ok()).toBe(true);
  expect(await r.text()).toBe('ok');
});

test('키보드: 화살표로 탭 이동', async ({ page }) => {
  await openWithExample(page);
  await page.getByRole('tab', { name: '한도 늘리기' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: '정책대출' })).toBeFocused();
  await expect(page.getByRole('tab', { name: '정책대출' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('End');
  await expect(page.getByRole('tab', { name: '상환 계획' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: '한도 늘리기' })).toBeFocused();
});

test('진행 기록: 지난 기록으로 한 달 평균과 도달 시점', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('homeready.calculator.v2', '{}');
    // 6개월 동안 3,000만 → 한 달 500만
    localStorage.setItem(
      'homeready.progress.v1',
      JSON.stringify([
        { month: '2020-01', cash: 32_000, needed: 55_795, stage: 3 },
        { month: '2020-07', cash: 35_000, needed: 55_795, stage: 3 },
      ]),
    );
  });
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '저축 로드맵' }).click();
  await expect(page.getByText(/세전 월소득의 3[01]%예요/)).toBeVisible();
  await expect(page.getByText('한 달 평균')).toContainText('+500만');
  // 부족 2억 4,395만 ÷ 500만 = 49개월 → 4년 1개월
  await expect(page.getByText('한 달 평균')).toContainText('4년 1개월');
  await page.getByRole('button', { name: /기록하기/ }).click();
  await expect(page.getByText(/기록 3개/)).toBeVisible();
});

test('드롭다운: 마우스·키보드로 고르기', async ({ page }) => {
  await openWithExample(page);
  const box = page.locator('#district');
  await box.click();
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.getByRole('option', { name: '송파구' }).click();
  await expect(box).toContainText('송파구');
  await expect(page.getByRole('listbox')).toBeHidden();
  // 키보드: ↓로 열고 ↓↓로 옮긴 뒤 Enter (서울 → 경기 → 인천)
  await page.locator('#province').focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('#province')).toContainText('인천');
  await expect(page.getByText('수도권 비규제').first()).toBeVisible();
});

test('설명 아이콘: 올리면 보이고 Esc로 닫힌다', async ({ page }) => {
  await openWithExample(page);
  const icon = page.getByRole('button', { name: '한도 결정 요인 설명' });
  await icon.hover();
  await expect(page.getByRole('tooltip')).toContainText('DSR');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tooltip')).toBeHidden();
});

test('2027년 상반기는 발표된 현행 규칙(지방 유예 연장)으로 계산한다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-01-05T10:00:00+09:00'));
  await page.addInitScript(() => localStorage.setItem('homeready.calculator.v2', JSON.stringify({ province: 'other', district: '' })));
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(page.getByText('2027년 상반기 현행 규제 기준')).toBeVisible();
  await expect(page.getByText('새 규제가 아직 앱에 반영되지 않아')).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: /유예 종료 가정/ })).toBeVisible();
});

test('2027년이 되면 보유세와 4대보험이 모든 화면에서 2027년 기준', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-01-05T10:00:00+09:00'));
  // 공시가격이 14억을 넘어 종부세가 붙는 집이라야 해에 따라 보유세가 달라진다
  await page.addInitScript(() => localStorage.setItem('homeready.calculator.v2', JSON.stringify({ mode: 'forward', input: { price: 300000 } })));
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.getByLabel('도구 묶음').getByRole('button', { name: '따져 보기' }).click();
  await page.getByRole('tab', { name: '보유 비용' }).click();
  const tax = page.getByRole('tabpanel').getByText(/^보유세 \d/).first();
  await expect(page.getByRole('checkbox', { name: /2027년 바뀌는 종부세/ })).toBeChecked();
  const now = await tax.innerText();
  await page.getByRole('checkbox', { name: /2027년 바뀌는 종부세/ }).uncheck();
  await expect(tax).not.toHaveText(now);
  const tab = page.getByRole('tab', { name: '한 달 살림' });
  if (!(await tab.isVisible())) await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await tab.click();
  await expect(page.getByRole('tabpanel').getByRole('listitem').filter({ hasText: '보유세' })).toContainText(now.replace('보유세 ', ''));
  await expect(page.getByText(/2027년 4대보험·근로소득세 기준/)).toBeVisible();
});

test('규칙 기한이 지나면 유예 종료 가정으로 계산하고 알린다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-07-05T10:00:00+09:00'));
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(page.getByText('새 규제가 아직 앱에 반영되지 않아')).toBeVisible();
  await expect(page.getByText(/2027년 하반기 가정.*기준 \(발표 전 가정\)/)).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /유예 종료 가정/ })).toHaveCount(0);
});

test('2026년 12월에는 현행 규칙과 유예 종료 가정 선택 (지방에서만)', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-20T10:00:00+09:00'));
  await page.addInitScript(() => localStorage.setItem('homeready.calculator.v2', JSON.stringify({ province: 'other', district: '' })));
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(page.getByRole('checkbox', { name: /유예 종료 가정/ })).toBeVisible();
  await expect(page.getByText('2026년 하반기 현행 규제 기준')).toBeVisible();
  // 2027년 상반기도 유예가 이어지니 그 끝 날짜로 알린다
  await page.getByRole('button', { name: '반영한 조건 설명' }).click();
  await expect(page.getByRole('tooltip')).toContainText('지방 주담대는 2027년 6월 30일까지 스트레스 금리를 절반만');
});

test('잔금일이 새 규칙 기간이면 그 규칙으로 본 대출 한도 차이를 알린다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-20T10:00:00+09:00'));
  await page.addInitScript(() => localStorage.setItem('homeready.calculator.v2', JSON.stringify({ province: 'other', district: '' })));
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.getByLabel('도구 묶음').getByRole('button', { name: '살 준비' }).click();
  await page.getByRole('tab', { name: '매수 절차' }).click();
  await page.locator('#ck-contract').fill('2026-12-21');
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '돈 내는 일정' }).click();
  // 2027년 상반기도 지방 2단계 그대로라 한도는 같다
  await expect(page.getByText('2027년 상반기 현행 규제 기준으로 계산해도 대출 한도는 거의 같아요')).toBeVisible();
});

test('전월세 vs 매수: 전세보증보험료를 전세 비용에 넣고 뺄 수 있다', async ({ page }) => {
  await openWithExample(page);
  await openDecide(page, '전월세 vs 매수');
  const row = page.getByRole('row', { name: /전세보증보험/ });
  await expect(row).toBeVisible();
  await page.getByRole('checkbox', { name: /전세보증보험 가입/ }).uncheck();
  await expect(row).toHaveCount(0);
});

test('이사·입주 비용을 넣으면 필요 현금 내역에 더해진다', async ({ page }) => {
  await openWithExample(page);
  await expect(page.getByText(/^세금·중개·법무 /)).toBeVisible();
  await page.locator('#moving').fill('500');
  await expect(page.getByText(/^세금·중개·법무·이사 /)).toBeVisible();
  await page.getByText('계산 과정 보기').click();
  await expect(page.getByText(/이사·입주 500만/)).toBeVisible();
});

test('빠른 시작은 서울 구를 몰래 고르지 않는다', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(page.locator('#qs-dist')).toContainText('아직 몰라요');
  await page.locator('#qs-cash').fill('20000');
  await page.locator('#qs-income').fill('6000');
  await page.getByRole('button', { name: '얼마까지 되는지 보기' }).click();
  await expect(page.locator('#district')).toContainText('아직 몰라요');
  await expect(page.getByText('규제지역', { exact: true }).first()).toBeVisible();
});

test('얼마짜리까지 모드: 현금이 너무 적어 0원이면 대출 불가가 아니라 현금 부족으로 알린다', async ({ page }) => {
  await openWithExample(page);
  await page.getByRole('button', { name: '얼마짜리까지 되나' }).click();
  await page.locator('#cash').fill('0');
  await page.locator('#income').focus();
  await expect(page.getByText('현금 부족', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('계약금·취득세 같은 현금 몫이 모자라요')).toBeVisible();
  await expect(page.getByText('대출 불가', { exact: true })).toHaveCount(0);
  await expect(page.getByText('현금 여유', { exact: true })).toHaveCount(0);
  // 0원짜리 집을 두고 '준비 완료'·'살 수 있어요'라고 하지 않는다
  await expect(page.getByText(/준비 점검 \d가지 중/)).toHaveCount(0);
  await expect(page.getByText('지금 현금으로는 살 수 있는 집값이 나오지 않아 이 도구는 계산하지 않아요.', { exact: false })).toBeVisible();
  // 몇백만 원이면 0원은 아니어도 살 집이 없으니 같은 안내를 한다
  await page.locator('#cash').fill('300');
  await page.locator('#income').focus();
  await expect(page.getByText('5,000만원짜리 집도 사기 어려운 현금이에요.')).toBeVisible();
  await expect(page.getByText(/준비 점검 \d가지 중/)).toHaveCount(0);
  // 소득이 0이라 대출이 막힌 경우는 현금 탓이 아니라 '대출 불가'
  await page.locator('#cash').fill('3000');
  await page.locator('#income').fill('0');
  await page.locator('#rate').focus();
  await expect(page.getByText('대출 불가', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('현금 부족', { exact: true })).toHaveCount(0);
});

test('얼마짜리까지 모드: 준비 단계가 최대 매매가 기준임을 알리고, 이 집 모드로 바꾼다', async ({ page }) => {
  await openWithExample(page);
  await page.getByRole('button', { name: '얼마짜리까지 되나' }).click();
  const note = page.getByText(/최대 매매가 기준이에요/);
  await expect(note).toBeVisible();
  await page.getByRole('button', { name: "'이 집 살 수 있나'로 바꿔 보세요" }).click();
  await expect(page.getByRole('button', { name: '이 집 살 수 있나' })).toHaveAttribute('aria-pressed', 'true');
  await expect(note).toHaveCount(0);
  await expect(page.locator('#price')).toBeFocused();
});

test('청약 가점: 예시 값 없이 비워 두고, 필수 칸을 채우면 계산하고 다시 열어도 남는다', async ({ page }) => {
  await openWithExample(page);
  await page.getByLabel('도구 묶음').getByRole('button', { name: '살 준비' }).click();
  await page.getByRole('tab', { name: '청약 가점' }).click();
  await expect(page.locator('#sub-age')).toHaveValue('');
  const pending = page.getByRole('status').filter({ hasText: '표시한 칸을 채우면 가점을 계산해요' });
  await expect(pending).toContainText('만 나이(19세 이상), 부양가족 수, 청약통장 가입 기간');
  await page.locator('#sub-age').fill('29');
  await page.locator('#sub-dep').fill('0');
  await page.locator('#sub-acc').fill('5');
  await expect(pending).toHaveCount(0);
  await expect(page.getByText('/ 84점')).toBeVisible();
  // 나이를 지우면 19 같은 값으로 채우지 않고 빈칸으로 둔다
  await page.locator('#sub-age').fill('');
  await page.locator('#sub-dep').focus();
  await expect(page.locator('#sub-age')).toHaveValue('');
  await expect(page.getByText('필수 항목이에요. 값을 넣어 주세요.')).toBeVisible();
  await expect(pending).toContainText('만 나이');
  await page.locator('#sub-age').fill('3');
  await expect(page.locator('#sub-age')).toHaveValue('3');
  // 만 19세 미만이면 19세로 바꿔 계산하지 않고 아직 채울 칸으로 본다
  await expect(page.getByText('만 19세 이상이어야 해요')).toBeVisible();
  await expect(pending).toContainText('만 나이(19세 이상)');
  await page.locator('#sub-age').fill('31');
  await page.reload();
  await page.getByLabel('도구 묶음').getByRole('button', { name: '살 준비' }).click();
  await page.getByRole('tab', { name: '청약 가점' }).click();
  await expect(page.locator('#sub-age')).toHaveValue('31');
  await expect(page.locator('#sub-dep')).toHaveValue('0');
  await expect(pending).toHaveCount(0);
});

test('청약 가점: 집을 판 적이 있으면 판 뒤 무주택 기간만 센다', async ({ page }) => {
  await openWithExample(page);
  await page.getByLabel('도구 묶음').getByRole('button', { name: '살 준비' }).click();
  await page.getByRole('tab', { name: '청약 가점' }).click();
  await page.locator('#sub-age').fill('35');
  await page.locator('#sub-dep').fill('0');
  await page.locator('#sub-acc').fill('3');
  await expect(page.locator('#sub-hy')).toHaveCount(0);
  await page.getByLabel('예전에 집을 가졌다가 판 적이 있어요').check();
  await page.locator('#sub-hy').fill('1');
  await expect(page.getByText('지금 1년 인정, 집을 판 날부터 세어요')).toBeVisible();
});

test('돈 내는 일정: 전세 만기가 잔금일보다 늦으면 보증금을 빼고 보고, 통지 기한을 알린다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-10T10:00:00+09:00'));
  await openWithExample(page);
  await page.locator('#leaseDeposit').fill('30000');
  await page.getByLabel('도구 묶음').getByRole('button', { name: '살 준비' }).click();
  await page.getByRole('tab', { name: '매수 절차' }).click();
  await page.locator('#ck-contract').fill('2026-12-21');
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '돈 내는 일정' }).click();
  await expect(page.getByText('이날 돌려받는 보증금 3억을 보태요.')).toBeVisible();
  await page.locator('#lease-end').fill('2027-03-31');
  await expect(page.getByText(/1\/31\(일\)까지 집주인에게 나간다고 알리세요 \(52일 남음\)/)).toBeVisible();
  await expect(page.getByText('잔금일이 보증금 받는 날보다 40일 빨라요.')).toBeVisible();
  // 계산기 본문의 보증금 칸 아래에도 잔금일에 쓸 수 없다고 알린다
  await expect(page.getByRole('button', { name: /보증금은 3\/31\(수\)에 돌려받아 잔금일에 쓸 수 없어요/ })).toBeVisible();
  // 매수 절차 탭을 열었다 와도 만기일이 지워지지 않는다
  await page.getByLabel('도구 묶음').getByRole('button', { name: '살 준비' }).click();
  await page.getByRole('tab', { name: '매수 절차' }).click();
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '돈 내는 일정' }).click();
  await expect(page.locator('#lease-end')).toHaveValue('2027-03-31');
  await expect(page.getByRole('button', { name: /보증금은 3\/31\(수\)에 돌려받아/ })).toBeVisible();
  // 모자라는 돈은 보증금을 뺀 현금 기준이라 음수가 나오지 않는다
  await expect(page.getByText(/여기까지 현금이 \d/).first()).toBeVisible();
  await expect(page.getByText(/여기까지 현금이 -/)).toHaveCount(0);
  await expect(page.getByText('이날 돌려받는 보증금 3억을 보태요.')).toHaveCount(0);
  await page.locator('#lease-end').fill('2027-02-19');
  await expect(page.getByText('잔금일과 보증금 받는 날이 같아요.')).toBeVisible();
  // 만기가 이미 지났으면 지난 통지 기한을 안내하지 않고, 지금 알렸을 때 끝나는 날로 본다
  await page.locator('#lease-end').fill('2026-11-30');
  await expect(page.getByText('만기일이 이미 지났어요.')).toBeVisible();
  await expect(page.getByText(/3\/10\(수\)에 끝나고/)).toBeVisible();
  await expect(page.getByText(/나간다고 알리세요/)).toHaveCount(0);
});

test('매수 절차의 계약일을 돈 내는 일정도 쓰고, 주말이면 알린다', async ({ page }) => {
  await openWithExample(page);
  await page.getByLabel('도구 묶음').getByRole('button', { name: '살 준비' }).click();
  await page.getByRole('tab', { name: '매수 절차' }).click();
  await page.locator('#ck-contract').fill('2027-01-09');
  await expect(page.getByText('주말이에요. 은행 영업일로 잡으세요')).toBeVisible();
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '돈 내는 일정' }).click();
  await expect(page.getByText('1/9(토) · 계약일')).toBeVisible();
  await expect(page.getByText('3/10(수) · D+60').first()).toBeVisible();
  await expect(page.getByText('주말이에요. 앞뒤 평일로 옮기세요.')).toHaveCount(1);
});

test('정책대출: 그 대출로 살 수 있는 가장 비싼 집값으로 계산해 보고 되돌릴 수 있다', async ({ page }) => {
  await openWithExample(page);
  await page.locator('#income').fill('5000');
  await page.getByLabel('도구 묶음').getByRole('button', { name: '대출' }).click();
  await page.getByRole('tab', { name: '정책대출' }).click();
  const tryBtn = page.getByRole('button', { name: /최대 .+ 집까지 · 이 값으로 계산/ }).first();
  await expect(tryBtn).toBeVisible();
  const before = await page.locator('#price').inputValue();
  await tryBtn.click();
  await expect(page.locator('#price')).not.toHaveValue(before);
  await page.getByRole('status').getByRole('button', { name: '되돌리기' }).click();
  await expect(page.locator('#price')).toHaveValue(before);
});

test('한도 늘리기: 늘어나는 한도와 함께 살 수 있는 집값 변화도 보인다', async ({ page }) => {
  await openWithExample(page);
  await page.getByLabel('도구 묶음').getByRole('button', { name: '대출' }).click();
  await page.getByRole('tab', { name: '한도 늘리기' }).click();
  await expect(page.getByText(/^살 수 있는 집 \+/).first()).toBeVisible();
});

test('돈 내는 일정에서 잔금일을 먼저 바꿔도 매수 절차에 계약일이 남는다', async ({ page }) => {
  await openWithExample(page);
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '돈 내는 일정' }).click();
  await page.locator('#bal').fill('90');
  await page.getByLabel('도구 묶음').getByRole('button', { name: '살 준비' }).click();
  await page.getByRole('tab', { name: '매수 절차' }).click();
  await expect(page.locator('#ck-contract')).not.toHaveValue('');
  await expect(page.locator('#ck-days')).toHaveValue('90');
});

test('한 달 상환 상한을 넣으면 그 상한이 대출을 정한다', async ({ page }) => {
  await openWithExample(page);
  await expect(page.getByText('DSR이 결정').first()).toBeVisible();
  await page.locator('#maxMonthly').fill('100');
  await expect(page.getByText('내 월 상환 상한이 결정').first()).toBeVisible();
  await expect(page.getByText('상환 상한', { exact: true })).toBeVisible();
});

test('전월세 vs 매수: 전세 쪽에도 중개보수가 들어간다', async ({ page }) => {
  await openWithExample(page);
  await openDecide(page, '전월세 vs 매수');
  await expect(page.getByRole('row', { name: /^중개보수/ })).toBeVisible();
});

test('예시값으로 바꾸기는 알림에서 취소할 수 있다', async ({ page }) => {
  await openWithExample(page);
  await page.locator('#income').fill('12345');
  await page.getByRole('button', { name: '예시값으로 바꾸기' }).click();
  await expect(page.locator('#income')).not.toHaveValue('12,345');
  await page.getByRole('status').getByRole('button', { name: '되돌리기' }).click();
  await expect(page.locator('#income')).toHaveValue('12,345');
  await page.getByText(/^근거 자료 \d+개$/).click();
  await expect(page.getByText(/10·15 가계대출/)).toBeVisible();
});

test('돌려받을 전세 보증금은 잔금에 보태고 계약금에는 못 쓴다', async ({ page }) => {
  await openWithExample(page);
  await page.locator('#cash').fill('5000');
  await page.locator('#leaseDeposit').fill('60000');
  await expect(page.getByText('합계 6억 5,000만원으로 계산 중')).toBeVisible();
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '돈 내는 일정' }).click();
  await expect(page.getByText('이날 돌려받는 보증금 6억을 보태요.')).toBeVisible();
  await expect(page.getByText('여기까지 현금이 4,000만 모자라요. 보증금은 잔금일에야')).toBeVisible();
});

test('정책대출: 미혼 단독세대주는 만 30세 전이면 디딤돌이 안 된다', async ({ page }) => {
  await openWithExample(page);
  await page.getByRole('tab', { name: '정책대출' }).click();
  await page.getByLabel('미혼 1인 가구 (단독세대주)').check();
  // 나이를 넣기 전에는 나이 조건으로 떨어뜨리지 않고 먼저 채우게 한다
  await expect(page.getByText('를 넣으면 정책대출 자격을 판단해요', { exact: false })).toBeVisible();
  await expect(page.getByText(/만 30세부터 신청할 수 있어요/)).toHaveCount(0);
  await page.locator('#single-age').fill('29');
  await expect(page.getByText('미혼 단독세대주는 만 30세부터 신청할 수 있어요')).toBeVisible();
  await expect(page.getByText(/집값 3억원? 이하 · 전용 60㎡ 이하/)).toBeVisible();
  await page.getByLabel('혼인 7년 이내 신혼부부').check();
  await expect(page.locator('#single-age')).toHaveCount(0);
  await expect(page.getByText('미혼 단독세대주는 만 30세부터 신청할 수 있어요')).toHaveCount(0);
});

test('정책대출: 받을 수 있는 상품은 그 대출로 살 때 현금·월 상환을 보여 준다', async ({ page }) => {
  await openWithExample(page);
  await page.getByRole('tab', { name: '정책대출' }).click();
  await expect(page.getByText('미성년 자녀가 있으면 가구 조건을 넣어 보세요')).toBeVisible();
  await page.getByLabel('2년 안에 출산(입양)').check();
  await page.getByLabel('맞벌이').check();
  await expect(page.getByText('이 대출로 사면 필요한 현금').first()).toBeVisible();
  await expect(page.getByText('연 3% 30년 원리금균등 가정')).toBeVisible();
  await expect(page.getByText(/월 상환이 세전 월소득의 \d+%/).first()).toBeVisible();
  await expect(page.getByText(/[가-힣]론로 최대/)).toHaveCount(0);
});

test('첫 방문: 전세 사는 중이면 보증금도 넣어 계산', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.locator('#qs-cash').fill('10000');
  await page.getByLabel('지금 전세·월세로 살고 있어요').check();
  await page.locator('#qs-lease').fill('25000');
  await page.locator('#qs-income').fill('6000');
  await page.getByRole('button', { name: '얼마까지 되는지 보기' }).click();
  await expect(page.locator('#leaseDeposit')).toHaveValue('25,000');
  await expect(page.getByText('합계 3억 5,000만원으로 계산 중')).toBeVisible();
});

test('첫 방문: 갈아타기면 기존 집 시세와 남은 대출을 묻고 판 돈을 더한다', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.getByRole('button', { name: '1채 있음, 팔고 갈아타기' }).click();
  await expect(page.getByLabel('지금 전세·월세로 살고 있어요')).toHaveCount(0);
  await page.locator('#qs-cash').fill('10000');
  await page.locator('#qs-sale').fill('120000');
  await page.locator('#qs-saleLoan').fill('10000');
  await page.locator('#qs-income').fill('6000');
  await page.getByRole('button', { name: '얼마까지 되는지 보기' }).click();
  await expect(page.getByText('기존 집 판 돈을 더해 최대 매매가를 계산했어요')).toBeVisible();
  await expect(page.getByText('+ 기존 집 팔고 남는 돈')).toBeVisible();
  await expect(page.getByText('기존 집 대출(1억)은 새 대출을 받기 전에 갚는다고 봤어요')).toBeVisible();
  // 묻지 않은 취득가·보유·거주 기간은 비워 두고, 넣기 전엔 양도세 반영 전이라고 알린다
  await expect(page.getByText('(양도세는 아직 반영 전)')).toBeVisible();
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '기존 집 팔기' }).click();
  await expect(page.locator('#acq')).toHaveValue('');
  await expect(page.locator('#hold')).toHaveValue('');
  await expect(page.getByText('취득가, 보유 기간, 거주 기간을 넣으면 양도세를 계산해요.')).toBeVisible();
  await page.locator('#acq').fill('40000');
  await page.locator('#hold').fill('1');
  await page.locator('#reside').fill('1');
  await page.locator('#reside').blur();
  await expect(page.getByText(/양도세 .+을 내요/)).toBeVisible();
  await expect(page.getByText('(양도세는 아직 반영 전)')).toHaveCount(0);
});

test('돈 내는 일정: 갈아타기에서 먼저 사면 판 돈을 빼고 본다', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.getByRole('button', { name: '1채 있음, 팔고 갈아타기' }).click();
  await page.locator('#qs-cash').fill('10000');
  await page.locator('#qs-sale').fill('120000');
  await page.locator('#qs-saleLoan').fill('10000');
  await page.locator('#qs-income').fill('6000');
  await page.getByRole('button', { name: '얼마까지 되는지 보기' }).click();
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '돈 내는 일정' }).click();
  // 팔고 사더라도 판 돈은 기존 집 잔금 때 들어오니 계약금은 따로 마련해야 한다
  await expect(page.getByText(/기존 집 판 돈은 그 집 잔금 때 들어와요/).first()).toBeVisible();
  // 이미 팔아 돈을 받았으면 그 안내는 없다
  await page.getByLabel('이미 팔아서 돈을 받았어요').check();
  await expect(page.getByText(/기존 집 판 돈은 그 집 잔금 때 들어와요/)).toHaveCount(0);
  await page.getByLabel(/먼저 사고 나중에 팔기/).check();
  await expect(page.getByText('먼저 사면 판 돈이 아직 없어요.')).toBeVisible();
  // 계약금만이 아니라 잔금 단계의 큰 부족분도 보인다
  const summary = page.getByText(/이 일정대로면 현금이 최대 .+ 모자라요/);
  await expect(summary).toBeVisible();
  const big = await summary.textContent();
  expect(big).toMatch(/[0-9]억/);
  await expect(page.getByText('모든 단계를 지금 현금으로 낼 수 있어요')).toHaveCount(0);
});

test('첫 방문: 단위에 안 맞는 금액(4,200만)도 제출된다', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.locator('#qs-cash').fill('6500');
  await page.locator('#qs-income').fill('4200');
  await page.getByRole('button', { name: '얼마까지 되는지 보기' }).click();
  await expect(page.locator('#income')).toHaveValue('4,200');
  await expect(page.locator('#cash')).toHaveValue('6,500');
});

test('첫 방문: 금액은 비어 있고, 안 채우면 제출하지 않고 첫 빈칸으로 간다', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(page.locator('#qs-cash')).toHaveValue('');
  await expect(page.locator('#qs-income')).toHaveValue('');
  await page.getByRole('button', { name: '얼마까지 되는지 보기' }).click();
  await expect(page.getByRole('alert').filter({ hasText: '표시한 칸을 채워 주세요' })).toContainText('2칸 남았어요');
  await expect(page.locator('#qs-cash')).toBeFocused();
  await expect(page.getByText('필수 항목이에요. 값을 넣어 주세요.')).toHaveCount(2);
  await expect(page.getByRole('heading', { name: '처음이면 몇 가지만 알려 주세요' })).toBeVisible();
  await page.locator('#qs-cash').fill('10000');
  await page.locator('#qs-income').fill('5000');
  await page.getByRole('button', { name: '얼마까지 되는지 보기' }).click();
  await expect(page.locator('#cash')).toHaveValue('10,000');
});

test('계산기: 필수 칸을 비우면 0으로 계산하지 않고 채우라고 알린다', async ({ page }) => {
  await openWithExample(page);
  await page.locator('#income').fill('');
  await page.locator('#cash').focus();
  await expect(page.locator('#income')).toHaveValue('');
  await expect(page.getByText('필수 항목을 채우면 계산해요.')).toBeVisible();
  await expect(page.getByRole('button', { name: '연소득 넣기' })).toBeVisible();
  await expect(page.getByRole('region', { name: '보유 현금별로 살 수 있는 집값' })).toHaveCount(0);
  await expect(page.getByText('칸을 채우면 도구도 다시 계산해요')).toBeVisible();
  await page.getByRole('button', { name: '연소득 넣기' }).click();
  await expect(page.locator('#income')).toBeFocused();
  await page.keyboard.type('7000');
  await expect(page.getByText('필수 항목을 채우면 계산해요.')).toHaveCount(0);
  await expect(page.getByRole('region', { name: '보유 현금별로 살 수 있는 집값' })).toBeVisible();
});

test('계산기: 비운 칸은 모드를 바꿔도 빈칸이고, 증감 버튼은 0부터, 되돌리기로 값이 돌아오면 풀린다', async ({ page }) => {
  await openWithExample(page);
  await page.locator('#price').fill('');
  await page.locator('#cash').focus();
  await page.getByRole('button', { name: '얼마짜리까지 되나' }).click();
  await expect(page.getByText('필수 항목을 채우면 계산해요.')).toHaveCount(0);
  await page.getByRole('button', { name: '이 집 살 수 있나', exact: true }).click();
  await expect(page.locator('#price')).toHaveValue('');
  await expect(page.getByText('필수 항목을 채우면 계산해요.')).toBeVisible();
  await page.getByRole('button', { name: '매매가 +1억' }).click();
  await expect(page.locator('#price')).toHaveValue('10,000');
  await expect(page.getByText('필수 항목을 채우면 계산해요.')).toHaveCount(0);
  // 다시 비우고, 예시값으로 되돌렸다가 되돌리기(Ctrl+Z)
  await page.locator('#price').fill('');
  await page.locator('#cash').focus();
  await page.getByRole('button', { name: '예시값으로 바꾸기' }).click();
  await expect(page.locator('#price')).toHaveValue('90,000');
  await expect(page.getByText('필수 항목을 채우면 계산해요.')).toHaveCount(0);
});

test('보유 현금별 집값: 지금 현금 줄을 표시하고 현금이 늘면 집값도 는다', async ({ page }) => {
  await openWithExample(page);
  const box = page.getByRole('region', { name: '보유 현금별로 살 수 있는 집값' });
  const now = box.locator('tr[aria-current="true"]');
  await expect(now).toContainText('3억 5,000만');
  await expect(now).toContainText('지금');
  await expect(box.locator('tbody tr')).toHaveCount(7);
  // 예시 조건은 어느 단계든 DSR이 한도라 대출이 같다는 설명이 붙는다
  await expect(box).toContainText('이 구간에서는 대출이 3억 4,100만으로 같아요 (DSR 한도)');
});

test('첫 방문: 아무것도 안 하고 새로고침하면 빠른 시작이 다시 나온다', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.reload();
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(page.getByRole('heading', { name: '처음이면 몇 가지만 알려 주세요' })).toBeVisible();
});

test('첫 방문: 깨진 공유 링크여도 빠른 시작이 보인다', async ({ page }) => {
  await page.goto('/#s=broken');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(page.getByRole('heading', { name: '처음이면 몇 가지만 알려 주세요' })).toBeVisible();
});

test('키보드: Ctrl+Z로 되돌리고 포커스는 누른 버튼으로', async ({ page }) => {
  await openWithExample(page);
  await page.locator('#cash').fill('12345');
  const reset = page.getByRole('button', { name: '예시값으로 바꾸기' });
  await reset.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#cash')).toHaveValue('35,000');
  await page.keyboard.press('Control+z');
  await expect(page.locator('#cash')).toHaveValue('12,345');
  await expect(reset).toBeFocused();
});

test('보유 비용: 2027년 기준이면 비거주라도 공시 14억 이하 1주택은 종부세가 없다고 알린다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-10T12:00:00+09:00')); // 가짜 자료·그해 규칙과 같은 때로
  await openWithExample(page);
  // 시세 18억 × 75.3% → 추정 공시가격 약 13억 5,500만 (12억 공제는 넘지만 14억 기준선 아래)
  await page.locator('#price').fill('180000');
  await page.getByLabel('도구 묶음').getByRole('button', { name: '따져 보기' }).click();
  await page.getByRole('tab', { name: '보유 비용' }).click();
  await page.getByLabel(/2027년 바뀌는 종부세로 보기/).check();
  await expect(page.getByText('공시가격 14억 이하 1주택이라 거주 여부와 관계없이 종부세가 없어요.')).toBeVisible();
});

test('공유 링크: 내 조건을 덮어쓴 뒤 되돌릴 수 있고, 주소에서 링크 값을 지운다', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  // 링크 만들기: 매매가 6억 조건
  await openWithExample(page);
  await page.locator('#price').fill('60000');
  await page.locator('#cash').focus();
  await page.getByRole('button', { name: '조건 링크 복사' }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toContain('#s=');
  // 내 조건은 매매가 9억으로 바꿔 둔 뒤 링크를 연다
  await page.locator('#price').fill('90000');
  await page.locator('#cash').focus();
  await page.goto('about:blank');
  await page.goto(link);
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(page.locator('#price')).toHaveValue('60,000');
  expect(page.url()).not.toContain('#s=');
  await page.getByRole('status').getByRole('button', { name: '되돌리기' }).click();
  await expect(page.locator('#price')).toHaveValue('90,000');
});

test('비워 둔 칸: 공유 링크로 연 값은 새로고침해도 보이고, 되돌리면 내 빈칸도 돌아온다', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openWithExample(page);
  await page.locator('#cash').fill('41234');
  await page.locator('#income').focus();
  await page.getByRole('button', { name: '조건 링크 복사' }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  // 내 조건은 현금 칸을 비워 둔 상태
  await page.locator('#cash').fill('');
  await page.locator('#income').focus();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('homeready.blank.v1'))).toContain('cash');
  const open = async () => {
    await page.goto('about:blank');
    await page.goto(link);
    await page.locator('[data-ready]').waitFor({ state: 'attached' });
    await expect(page.locator('#cash')).toHaveValue('41,234');
  };
  await open();
  await page.getByRole('status').getByRole('button', { name: '되돌리기' }).click();
  await expect(page.locator('#cash')).toHaveValue('');
  await open();
  await page.reload();
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(page.locator('#cash')).toHaveValue('41,234');
});

test('비워 둔 칸: 예시값으로 바꿨다가 되돌리면 다시 빈칸이다', async ({ page }) => {
  await openWithExample(page);
  await page.locator('#cash').fill('');
  await page.locator('#income').focus();
  await page.getByRole('button', { name: '예시값으로 바꾸기' }).click();
  await expect(page.locator('#cash')).toHaveValue('35,000');
  await page.getByRole('status').getByRole('button', { name: '되돌리기' }).click();
  await expect(page.locator('#cash')).toHaveValue('');
});

test('전월세 vs 매수: 집값 상승률에 음수(하락)를 넣을 수 있다', async ({ page }) => {
  await openWithExample(page);
  await openDecide(page, '전월세 vs 매수');
  await page.locator('#rvb-growth').fill('-3');
  await page.locator('#rvb-growth').blur();
  await expect(page.locator('#rvb-growth')).toHaveValue('-3');
  await expect(page.getByText(/집값이 매년 [\d.]+% 넘게 (오르면|내리지만 않으면) 사는 쪽이 유리해요/)).toBeVisible();
});

test('전월세 vs 매수: 사기에 현금이 모자라거나 전세대출이 과하면 알린다', async ({ page }) => {
  await openWithExample(page);
  await page.locator('#cash').fill('5000');
  await page.locator('#income').focus();
  await openDecide(page, '전월세 vs 매수');
  await expect(page.getByText(/지금 현금으로는 이 집\(9억\)을 사기에 .+ 모자라요/)).toBeVisible();
  await expect(page.getByText(/전세대출은 보통 보증금의 80%까지라/)).toBeVisible();
});

test('조건 비교: 같은 이름은 번호로 구분, 다른 입력은 줄로, 삭제는 되돌릴 수 있다', async ({ page }) => {
  await openWithExample(page);
  await page.getByLabel('도구 묶음').getByRole('button', { name: '따져 보기' }).click();
  await page.getByRole('tab', { name: '조건 비교' }).click();
  await page.locator('form').filter({ has: page.locator('#scName') }).getByRole('button', { name: '비교에 추가' }).click();
  await page.locator('#rate').fill('6');
  await page.locator('#rate').blur();
  await page.locator('form').filter({ has: page.locator('#scName') }).getByRole('button', { name: '비교에 추가' }).click();
  const table = page.locator('table').filter({ hasText: '현금 합계' });
  await expect(table.locator('th').filter({ hasText: /\(2\)/ })).toHaveCount(1);
  await expect(table.getByRole('cell', { name: '금리', exact: true })).toBeVisible();
  await expect(table.getByRole('cell', { name: '연소득', exact: true })).toHaveCount(0);
  const del = table.getByRole('button', { name: /삭제$/ });
  await del.first().click();
  await expect(del).toHaveCount(1);
  // 포커스는 남은 조건의 삭제 버튼으로
  await expect(del.first()).toBeFocused();
  await page.getByRole('status').getByRole('button', { name: '되돌리기' }).click();
  await expect(del).toHaveCount(2);
  // 단축키(Ctrl+Z)로도 되돌린다
  await del.first().click();
  await expect(del).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(del).toHaveCount(2);
});

test('저축 로드맵: 얼마짜리까지 되나 모드에서는 목표 집값을 따로 넣는다', async ({ page }) => {
  await openWithExample(page);
  await page.getByRole('button', { name: '얼마짜리까지 되나' }).click();
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '저축 로드맵' }).click();
  await expect(page.locator('#target-price')).toBeVisible();
  // 기본 목표는 지금 최대보다 비싸서 '지금 바로'가 아니라 달성 시점이 나온다
  await expect(page.getByText('목표 달성 시점')).toBeVisible();
  await expect(page.getByText(/집은 지금 바로 살 수 있어요/)).toHaveCount(0);
});

test('한 달 살림: 연소득으로 실수령을 어림하고, 생활비를 넣으면 남는 돈을 보여 준다', async ({ page }) => {
  await openWithExample(page);
  await page.getByLabel('도구 묶음').getByRole('button', { name: '따져 보기' }).click();
  await page.getByRole('tab', { name: '한 달 살림' }).click();
  await expect(page.getByText(/세전 연소득 .+ 기준 어림이에요/)).toBeVisible();
  await expect(page.getByText('집·대출에 쓰고 매달 남는 돈 (생활비 빼기 전)')).toBeVisible();
  await expect(page.getByText(/실수령액의 \d+%가 집/)).toBeVisible();
  // 생활비를 아주 크게 넣으면 모자란다고 알린다
  await page.locator('#living').fill('5000');
  await page.locator('#living').blur();
  await expect(page.getByText('생활비까지 쓰고 매달 남는 돈')).toBeVisible();
  await expect(page.getByRole('heading', { name: '나빠지면 버틸 수 있나' })).toBeVisible();
  await expect(page.getByText('금리가 2%p 오르면')).toBeVisible();
  await expect(page.getByText(/내 몫 .+ → /)).toBeVisible();
  await expect(page.getByRole('note').filter({ hasText: /매달 .+이 모자라요/ })).toBeVisible();
  // 실수령액을 직접 넣으면 되돌리기 버튼이 생긴다
  // 한 글자씩 쳐도 칸이 다시 그려지지 않아 포커스가 남는다
  await page.locator('#take-home').fill('');
  await page.locator('#take-home').pressSequentially('900');
  await expect(page.locator('#take-home')).toBeFocused();
  await expect(page.locator('#take-home')).toHaveValue(/^900/);
  await page.locator('#take-home').blur();
  await page.getByRole('button', { name: /연소득으로 어림한 .+으로 되돌리기/ }).click();
  await expect(page.getByText(/세전 연소득 .+ 기준 어림이에요/)).toBeVisible();
  await expect(page.locator('#take-home')).not.toHaveValue(/^900/);
});

test('돈 내는 일정: 캘린더 파일(.ics)로 계약·잔금·취득세 기한을 내보낸다', async ({ page }) => {
  await openWithExample(page);
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '돈 내는 일정' }).click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '캘린더에 일정 넣기 (.ics)' }).click()]);
  expect(dl.suggestedFilename()).toMatch(/\.ics$/);
  const fs = await import('node:fs');
  const text = fs.readFileSync((await dl.path())!, 'utf8');
  expect(text).toContain('BEGIN:VCALENDAR');
  expect(text).toMatch(/SUMMARY:계약금 /);
  expect(text).toMatch(/SUMMARY:잔금 /);
  expect(text).toMatch(/SUMMARY:취득세 신고·납부 기한/);
  expect(text).toMatch(/SUMMARY:거래 신고·자금조달계획서 기한/);
  // 하루짜리 일정은 0시에 시작하니 15시간 전 = 전날 오전 9시 (전날 자정에 울리지 않게)
  expect(text).toContain('TRIGGER:-PT15H');
  // RFC 5545: 한 줄은 75바이트까지 (긴 설명은 접는다)
  for (const line of text.split('\r\n')) expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
  expect(text).toMatch(/DTSTART;VALUE=DATE:\d{8}/);
});

test('임장 노트: 본 집을 추가해 항목을 표시하고, 부르는 값으로 계산기를 바꾼다', async ({ page }) => {
  await openWithExample(page);
  await page.getByLabel('도구 묶음').getByRole('button', { name: '살 준비' }).click();
  await page.getByRole('tab', { name: '임장 노트' }).click();
  await page.locator('#visit-name').fill('푸른마을 102동');
  await page.getByRole('button', { name: '노트 추가' }).click();
  await expect(page.getByRole('button', { name: /푸른마을 102동/ })).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('group', { name: /채광·방향/ }).getByRole('button', { name: '좋음' }).click();
  await page.getByRole('group', { name: /누수·곰팡이/ }).getByRole('button', { name: '아쉬움' }).click();
  await expect(page.getByText(/좋음 1 · 아쉬움 1 · 2\/14 확인/)).toBeVisible();
  await page.locator('input[id^="visit-price-"]').fill('70000');
  await page.locator('input[id^="visit-price-"]').blur();
  await page.getByRole('button', { name: '이 값으로 살 수 있나 보기' }).click();
  await expect(page.getByRole('status').filter({ hasText: '푸른마을 102동 7억짜리 집을 살 수 있는지 계산했어요.' })).toBeVisible();
  // 새로고침해도 남는다
  await page.reload();
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.getByLabel('도구 묶음').getByRole('button', { name: '살 준비' }).click();
  await page.getByRole('tab', { name: '임장 노트' }).click();
  await expect(page.getByText(/7억 · 좋음 1 · 아쉬움 1/)).toBeVisible();
  // 두 번째 집을 추가하면 나란히 비교할 수 있다
  await page.locator('#visit-name').fill('햇살마을 301동');
  await page.getByRole('button', { name: '노트 추가' }).click();
  await page.getByText('본 집 나란히 비교').click();
  const table = page.locator('table').filter({ hasText: '햇살마을 301동' });
  await expect(table.getByRole('row', { name: /채광·방향/ })).toContainText('좋음');
  await expect(table.getByRole('row', { name: /누수·곰팡이/ })).toContainText('아쉬움');
});

test('용어 사전: 펼쳐서 검색하면 맞는 용어만 보인다', async ({ page }) => {
  await openWithExample(page);
  await page.getByText(/^용어 사전 \(\d+개\)$/).click();
  await expect(page.getByText('DSR (총부채원리금상환비율)')).toBeVisible();
  await page.locator('#glossary-q').fill('확정일자');
  await expect(page.getByText('전입신고·확정일자')).toBeVisible();
  await expect(page.getByText('DSR (총부채원리금상환비율)')).toHaveCount(0);
  await page.locator('#glossary-q').fill('없는말');
  await expect(page.getByText('찾는 용어가 없어요.')).toBeVisible();
});

test('매수 절차: 서류 준비물을 펼쳐 볼 수 있다', async ({ page }) => {
  await openWithExample(page);
  await page.getByLabel('도구 묶음').getByRole('button', { name: '살 준비' }).click();
  await page.getByRole('tab', { name: '매수 절차' }).click();
  await page.getByText('서류 준비물').click();
  await expect(page.getByText('근로소득 원천징수영수증 또는 소득금액증명원')).toBeVisible();
  await expect(page.getByText('부동산 거래신고필증')).toBeVisible();
});

test('요약 복사: 메신저에 붙일 한 줄 결과를 복사한다', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openWithExample(page);
  await page.getByRole('button', { name: '요약 복사' }).click();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toMatch(/짜리 집: 대출 .+, 필요한 현금 .+, 월 상환 .+/);
  await expect(page.getByRole('status').filter({ hasText: '결과 요약을 복사했어요.' })).toBeVisible();
});

test('은행 견적 비교: 금리를 넣으면 기간 동안 드는 돈으로 비교한다', async ({ page }) => {
  await openWithExample(page);
  await page.getByLabel('도구 묶음').getByRole('button', { name: '대출' }).click();
  await page.getByRole('tab', { name: '은행 견적 비교' }).click();
  await expect(page.getByText('금리를 넣으면 비교해요.')).toBeVisible();
  await page.locator('#offer-rate-0').fill('4.1');
  await page.locator('#offer-rate-1').fill('3.9');
  await page.locator('#offer-rate-1').blur();
  const table = page.getByRole('tabpanel').locator('table').filter({ hasText: '월 상환' });
  await expect(table.getByRole('row', { name: /은행 B/ })).toContainText('가장 적어요');
  await expect(page.getByText(/가장 비싼 견적과 차이는 5년 동안/)).toBeVisible();
  // 1년 뒤 갚으면 중도상환수수료가 붙는다
  await page.locator('#offer-years').fill('1');
  await page.locator('#offer-years').blur();
  await expect(table.getByRole('columnheader', { name: /^1년 (이자|합계)$/ })).toBeVisible();
  // 휴대폰에서도 합계 칸까지 옆으로 밀지 않고 보인다
  expect(await table.evaluate((t) => t.parentElement!.scrollWidth - t.parentElement!.clientWidth)).toBeLessThanOrEqual(1);
});

test('자금조달계획서: 대출과 예금으로 매매가를 맞추고, 넣은 돈이 넘치면 알린다', async ({ page }) => {
  await openWithExample(page);
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '자금조달계획서' }).click();
  await expect(page.getByText(/자금조달계획서 \(미리 보기\)/)).toBeVisible();
  await expect(page.getByText('합계가 매매가와 같아요.')).toBeVisible();
  await page.locator('#plan-gift').fill('5000');
  await page.locator('#plan-gift').blur();
  await expect(page.getByRole('cell', { name: '증여·상속' })).toBeVisible();
  await page.locator('#plan-family').fill('900000');
  await page.locator('#plan-family').blur();
  await expect(page.getByText(/합계가 매매가보다 .+ 많아요/)).toBeVisible();
});

test('협상 포인트: 9억 집은 경계 바로 아래로 맞추면 부대비용이 줄어든다고 알린다', async ({ page }) => {
  await openWithExample(page);
  await page.getByRole('button', { name: '이 집 살 수 있나', exact: true }).click();
  await page.locator('#price').fill('90000');
  await page.locator('#price').blur();
  await expect(page.getByText(/협상 포인트: .+ 낮춰 8억 9,999만 \(경계 바로 아래\)로 맞추면 .+ 줄어요/)).toBeVisible();
  // 대출이 100만 단위라 비용이 준 만큼 대출도 줄면 현금은 그대로: '0만 줄어요'라고 하지 않는다
  await page.locator('#owner').click();
  await page.getByRole('option', { name: '무주택 (생애최초 아님)' }).click();
  await page.locator('#income').fill('15000');
  await page.locator('#income').blur();
  await expect(page.getByText(/협상 포인트: 1만 낮춰 8억 9,999만 \(경계 바로 아래\)로 맞추면 취득세·중개보수 등이 99만 줄어요\.$/)).toBeVisible();
  // 분양가는 깎을 수 없으니 분양이면 알리지 않는다
  await page.getByRole('checkbox', { name: /분양\(청약\)으로 사요/ }).check();
  await expect(page.getByText(/^협상 포인트/)).toHaveCount(0);
});

test('임장 노트: 부르는 값이 경계 바로 위면 협상 포인트를 보여 준다', async ({ page }) => {
  await openWithExample(page);
  await page.getByLabel('도구 묶음').getByRole('button', { name: '살 준비' }).click();
  await page.getByRole('tab', { name: '임장 노트' }).click();
  await page.getByRole('button', { name: '노트 추가' }).click();
  await page.locator('input[id^="visit-price-"]').fill('90500');
  await page.locator('input[id^="visit-price-"]').blur();
  await expect(page.getByText(/협상 포인트: 501만 깎아 8억 9,999만 \(경계 바로 아래\)로 맞추면/)).toBeVisible();
});

test('협상 포인트: 정책대출 집값 상한을 조금 넘으면 그 값으로 맞추라고 알린다', async ({ page }) => {
  await openWithExample(page);
  await page.getByRole('button', { name: '이 집 살 수 있나', exact: true }).click();
  await page.locator('#income').fill('6000');
  await page.locator('#price').fill('62000');
  await page.locator('#price').blur();
  await expect(page.getByText(/협상 포인트: 2,000만 낮춰 6억 이하로 맞추면 보금자리론 대상이 돼요/)).toBeVisible();
});

test('맨 위 탭: 시세 지도는 입력 없이 바로 열리고, 지도에서 고른 값은 계산기로 넘어간다', async ({ page }) => {
  await openWithExample(page);
  await goNav(page, '시세 지도');
  await expect(page).toHaveURL(/\/map$/);
  await expect(page.getByRole('heading', { name: '시세 지도', level: 1 })).toBeVisible();
  // 테스트 서버에는 DB·카카오 키가 없어 구별 색칠 지도와 준비 중 안내가 나온다
  await expect(page.getByText(/실거래가 데이터는 아직 준비 중이에요/)).toBeVisible();
  // 메뉴 줄 왼쪽에 지금 화면 이름이 나오고, 펼치면 지금 화면이 표시된다. Esc로 닫는다
  const menu = page.getByRole('button', { name: '메뉴' });
  await expect(page.getByRole('link', { name: '테라호밍 · 시세 지도' })).toBeVisible();
  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('navigation', { name: '화면' }).getByRole('link', { name: '시세 지도', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('navigation', { name: '화면' })).toBeHidden();
  await expect(menu).toBeFocused();
  // 지도에서 '이 값으로 살 수 있나 보기'를 누르면 이 주소로 온다
  await page.goto('/#price=62000&area=84.9&name=%EA%B0%80%EB%8B%A8%EC%A7%80');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(page.locator('#price')).toHaveValue('62,000');
  await expect(page.getByText('가단지 6억 2,000만짜리 집을 살 수 있는지 계산했어요.')).toBeVisible();
  await expect(page).not.toHaveURL(/#price=/);
});

test('금액 칸: 0이 든 칸에 이어 쳐도 앞에 0이 붙어 보이지 않는다', async ({ page }) => {
  await openWithExample(page);
  const credit = page.locator('#credit');
  await credit.fill('0');
  await credit.press('End');
  await credit.pressSequentially('3000');
  // 치는 동안은 친 그대로, 칸을 벗어나면 쉼표
  await expect(credit).toHaveValue('3000');
  // 1억이 안 되면 칸과 같은 말을 옆에 또 쓰지 않는다
  await expect(page.getByText('3,000만원', { exact: true })).toHaveCount(0);
  await credit.blur();
  await expect(credit).toHaveValue('3,000');
});

test('금액 칸: 쉼표로 보이고, 전체 선택해 치면 덮어쓰고, 쉼표 섞인 값도 읽는다', async ({ page }) => {
  await openWithExample(page);
  const cash = page.locator('#cash');
  await expect(cash).toHaveValue('35,000');
  // 칸에 들어와 전체를 선택한 채 치면 바꿔 쓴다 (누를 때 값을 바꾸면 선택이 풀려 뒤에 붙는다)
  await cash.focus();
  await cash.press('ControlOrMeta+a');
  await page.keyboard.type('41000');
  await expect(cash).toHaveValue('41000');
  await page.keyboard.press('Tab');
  await expect(cash).toHaveValue('41,000');
  // 쉼표 섞인 채 고쳐도 읽는다
  await cash.click();
  await cash.press('End');
  await cash.press('Backspace');
  await cash.press('Backspace');
  await cash.press('Backspace');
  await cash.pressSequentially('500');
  await expect(page.getByText('4억 1,500만원', { exact: true })).toBeVisible();
  await cash.blur();
  await expect(cash).toHaveValue('41,500');
});

test('결과 안내의 바로 가기: 현금이 부족하면 저축 로드맵을 바로 연다', async ({ page }) => {
  await openWithExample(page);
  await page.getByRole('button', { name: '이 집 살 수 있나', exact: true }).click();
  await page.locator('#price').fill('150000');
  await page.locator('#price').blur();
  await expect(page.getByText(/현금이 .+ 부족해요\./)).toBeVisible();
  await page.getByRole('button', { name: '언제 살 수 있는지 보기' }).click();
  await expect(page.getByRole('tab', { name: '저축 로드맵' })).toHaveAttribute('aria-selected', 'true');
});

test('소득이 크게 올랐으면 1년 전 소득을 넣어 평균 소득으로 한도를 본다 (2027년부터)', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-01-05T10:00:00+09:00'));
  await openWithExample(page);
  const fill = async (id: string, v: string) => { await page.locator(id).fill(v); await page.locator(id).blur(); };
  await fill('#income', '6,500');
  const status = page.getByRole('status').filter({ hasText: '심사' });
  await fill('#incomeBefore', '6,000');
  await expect(status).toHaveText('크게 오르지 않아 연소득 그대로 심사해요.');
  await expect(page.locator('#incomeBefore2')).toHaveCount(0);
  await fill('#incomeBefore', '4,500');
  await fill('#incomeBefore2', '4,000');
  await expect(status).toHaveText('DSR 심사 소득 5,000만 (최근 3년 평균)');
  await page.locator('summary', { hasText: '계산 과정 보기' }).click();
  await expect(page.getByText(/③ DSR: 심사 소득 5,000만\(최근 3년 평균\) × 40%/)).toBeVisible();
  // 2026년 말이어도 잔금일(기본 두세 달 뒤)이 2027년이면 그때 규칙으로 심사하니 평균 소득을 쓰고, 오늘 규칙과의 차이를 알린다
  await page.clock.setFixedTime(new Date('2026-12-28T10:00:00+09:00'));
  await page.reload();
  await expect(status).toHaveText('DSR 심사 소득 5,000만 (최근 3년 평균)');
  await expect(page.getByText(/잔금 무렵 규칙\(.+\)으로 심사해서 그 기준으로 계산했어요/)).toBeVisible();
  // 올해 안에 잔금을 치르면 오늘 규칙이라 연소득 그대로
  await page.evaluate(() => localStorage.setItem('homeready.checklist.v1', JSON.stringify({ contract: '2026-10-28', balanceDays: 60 })));
  await page.reload();
  await expect(status).toHaveText('2027년부터 DSR 심사 소득 5,000만 (최근 3년 평균)');
  await page.locator('summary', { hasText: '계산 과정 보기' }).click();
  await expect(page.getByText(/③ DSR: 연소득 6,500만 × 40%/)).toBeVisible();
});

test('다른 대출·추가 조건: 값이 없으면 접혀 있고, 입력하다 0이 돼도 접히지 않는다', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.locator('#qs-cash').fill('30000');
  await page.locator('#qs-income').fill('8000');
  await page.getByRole('button', { name: '얼마까지 되는지 보기' }).click();
  await expect(page.locator('#credit')).toBeHidden();
  await page.locator('summary', { hasText: '다른 대출·추가 조건' }).click();
  await page.locator('#credit').fill('2000');
  await expect(page.locator('summary', { hasText: '1개 넣음' })).toBeVisible();
  await page.locator('#credit').fill('0');
  await expect(page.locator('#credit')).toBeVisible();
});

test('이 집 살 수 있나: 결과 맨 위에 살 수 있는지 한 줄로 답한다', async ({ page }) => {
  await openWithExample(page);
  const result = page.getByRole('region', { name: '계산 결과' });
  await page.locator('#price').fill('150000');
  await expect(result.getByText(/15억 집, 현금 .+ 부족해요/)).toBeVisible();
  await page.locator('#price').fill('30000');
  await expect(result.getByText('3억 집, 살 수 있어요')).toBeVisible();
});

test('인테리어를 고르면 전용면적 평당 비용이 필요 현금에 더해진다', async ({ page }) => {
  await openWithExample(page);
  // 예시값에 신용대출이 있어 이미 열려 있다
  await page.locator('#interior').click();
  await page.getByRole('option', { name: /전체 수리/ }).click();
  await expect(page.locator('#areaM2')).toHaveValue('84');
  await expect(page.getByText(/^세금·중개·법무·인테리어 /)).toBeVisible();
  await page.getByText('계산 과정 보기').click();
  // 84㎡ ÷ 3.3058 × 평당 700만 = 1억 7,787만
  await expect(page.getByText(/인테리어 1억 7,787만/)).toBeVisible();
});

test('돈 내는 일정: 지금 사는 집 주변 신규 전세가 보증금의 90%보다 낮으면 역전세를 알리고, 갱신요구권 기간도 알린다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-10T10:00:00+09:00'));
  await page.route('**/api/market/jeonse-check?**', (r) =>
    r.fulfill({ json: { bench: { median: 25_000, samples: 7, windowMonths: 3, scope: new URL(r.request().url()).searchParams.get('name') ? 'complex' : 'district' } } }),
  );
  await openWithExample(page);
  await page.locator('#leaseDeposit').fill('30000');
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '돈 내는 일정' }).click();
  await page.locator('#lease-end').fill('2027-06-30');
  await expect(page.getByText(/12\/30\(수\)부터\)에 계약갱신요구권을 써서 2년 더, 보증금 인상 5% 안에서/)).toBeVisible();
  await page.locator('#home-district').click();
  await page.getByRole('option', { name: '노원구' }).click();
  const note = page.getByRole('note').filter({ hasText: '역전세' });
  await expect(note.getByText('보증금을 제때 돌려받기 어려울 수 있어요 (역전세).')).toBeVisible();
  await expect(note.getByText(/구 전체 같은 면적대 · 최근 3개월 7건/)).toBeVisible();
  await page.locator('#home-name').fill('래미안');
  await expect(note.getByText(/같은 단지·비슷한 면적/)).toBeVisible();
  // 이름이 여러 단지에 걸리면 한 단지 시세로 보이지 않게 알린다
  await page.route('**/api/market/jeonse-check?**', (r) =>
    r.fulfill({ json: { bench: { median: 25_000, samples: 7, windowMonths: 3, scope: 'district', ambiguous: { count: 5, names: ['상계동 현대1차', '상계동 현대2차', '하계동 현대'] } } } }),
  );
  await page.locator('#home-name').fill('현대');
  await expect(note.getByText(/단지가 5곳\(상계동 현대1차, 상계동 현대2차, 하계동 현대 등\)이라/)).toBeVisible();
  // 60.4㎡를 60으로 보내면 60㎡ 이하 전세와 비교된다
  const exact = page.waitForRequest((r) => r.url().includes('jeonse-check') && new URL(r.url()).searchParams.get('area') === '60.4');
  await page.locator('#home-area').fill('60.4');
  await exact;
  // 면적을 지우면 '불러오는 중'에 머물지 않는다
  await page.locator('#home-area').fill('');
  await expect(page.getByText('전용면적을 넣으면 주변 전세와 견줘요.')).toBeVisible();
  await page.locator('#home-area').fill('84');
  await expect(note.getByText('보증금을 제때 돌려받기 어려울 수 있어요 (역전세).')).toBeVisible();
  await page.locator('#home-name').fill('래미안');
  // 다시 열어도 지금 사는 집이 남는다
  await page.reload();
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '돈 내는 일정' }).click();
  await expect(page.locator('#home-district')).toContainText('노원구');
});

test('금액 칸: 한글 단위를 받고, 원 단위로 넣은 것 같으면 고칠 수 있게 묻는다', async ({ page }) => {
  await openWithExample(page);
  await page.locator('#cash').fill('2억 5천');
  await expect(page.locator('label[for="cash"]').locator('..').getByText('2억 5,000만원')).toBeVisible();
  await page.locator('#cash').fill('200000000');
  const alert = page.getByRole('alert').filter({ hasText: '원으로 넣으셨나요?' });
  await expect(alert).toBeVisible();
  await alert.getByRole('button', { name: '2억원으로 고치기' }).click();
  await expect(page.locator('#cash')).toHaveValue('20,000');
  await expect(alert).toHaveCount(0);
});

test('금리가 법정 최고금리보다 높으면 알린다', async ({ page }) => {
  await openWithExample(page);
  await page.locator('#rate').fill('150');
  await expect(page.getByRole('alert').filter({ hasText: '법정 최고금리(연 20%)보다 높아요' })).toBeVisible();
  await page.locator('#rate').fill('4.5');
  await expect(page.getByRole('alert').filter({ hasText: '법정 최고금리' })).toHaveCount(0);
});

test('갈아타기를 처음 고르면 넣지 않은 기존 집 값이 결과를 바꾸지 않고, 매도가 링크는 아래 탭으로 내려간다', async ({ page }) => {
  await openWithExample(page);
  await page.locator('#owner').click();
  await page.getByRole('option', { name: /갈아타기/ }).click();
  await expect(page.getByText(/기존 집 팔고 남는 돈/)).toHaveCount(0);
  const link = page.getByRole('button', { name: '기존 집 매도가를 넣으면 판 돈을 보유 현금에 더해요' });
  await link.click();
  await expect(page.locator('#salePrice')).toBeInViewport();
  await page.locator('#salePrice').fill('60000');
  await expect(page.getByText(/기존 집 팔고 남는 돈/)).toBeVisible();
});

test('저축 로드맵: 소득의 %로 넣고, 비율별 달성 시점을 누르면 그 비율로 바뀌며 다시 열어도 기억한다', async ({ page }) => {
  await openWithExample(page);
  await page.getByRole('button', { name: '얼마짜리까지 되나' }).click();
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '저축 로드맵' }).click();
  const list = page.getByRole('list', { name: '저축 비율별 달성 시점' });
  await expect(list.getByRole('button')).toHaveCount(4);
  // 많이 모을수록 빨리 된다: 50% 줄의 달성 시점이 20% 줄보다 짧다
  const months = async (p: number) => {
    const t = (await list.getByRole('button', { name: new RegExp(`^소득의 ${p}%`) }).textContent()) ?? '';
    const m = t.match(/(?:(\d+)년)?\s*(?:(\d+)개월)? 뒤/);
    return m ? Number(m[1] ?? 0) * 12 + Number(m[2] ?? 0) : Infinity;
  };
  expect(await months(50)).toBeLessThan(await months(20));
  await list.getByRole('button', { name: /^소득의 40%/ }).click();
  await expect(page.getByRole('group', { name: '저축 넣는 방식' }).getByRole('button', { name: '소득의 %로' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#monthly-pct')).toHaveValue('40');
  await expect(list.getByRole('button', { name: /^소득의 40%/ })).toHaveAttribute('aria-pressed', 'true');
  // 달성 시점 제목도 40% 줄과 같다
  const row = (await list.getByRole('button', { name: /^소득의 40%/ }).textContent())!;
  await expect(page.getByText('목표 달성 시점').locator('..')).toContainText(row.split(' · ')[0]!.replace(/^.*\)/, '').trim());
  // 금액으로 돌아가면 같은 금액이 남는다
  await page.getByRole('button', { name: '금액으로' }).click();
  await expect(page.getByText(/세전 월소득의 40%예요/)).toBeVisible();
  await page.getByRole('button', { name: '소득의 %로' }).click();
  await page.reload();
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '저축 로드맵' }).click();
  await expect(page.locator('#monthly-pct')).toHaveValue('40');
});

test('저축 로드맵: n년 안에 사려면 매달 얼마인지 거꾸로 보여 주고, 누르면 그 금액으로 맞춰 그 안에 된다', async ({ page }) => {
  await openWithExample(page);
  await page.getByRole('button', { name: '얼마짜리까지 되나' }).click();
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '저축 로드맵' }).click();
  const list = page.getByRole('list', { name: '목표 시점별 필요한 월 저축' });
  await expect(list.getByRole('button')).toHaveCount(4);
  const need = async (y: number) => Number(((await list.getByRole('button', { name: new RegExp(`^${y}년 안에`) }).textContent()) ?? '').match(/월 ([\d,]+)만/)?.[1]?.replace(/,/g, '') ?? NaN);
  // 빨리 살수록 더 모아야 한다
  expect(await need(3)).toBeGreaterThan(await need(10));
  await list.getByRole('button', { name: /^5년 안에/ }).click();
  const head = (await page.getByText('목표 달성 시점').locator('..').textContent()) ?? '';
  const m = head.match(/(?:(\d+)년)?\s*(?:(\d+)개월)? 뒤/);
  expect(m).not.toBeNull();
  expect(Number(m![1] ?? 0) * 12 + Number(m![2] ?? 0)).toBeLessThanOrEqual(60);
});

test('저축 로드맵: 시세 지도 관심 단지를 누르면 그 거래가를 목표 집값으로', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('homeready.apt.watch.v1', JSON.stringify([
      { id: 'c1', name: '가단지', lat: 37.5, lng: 127, deals: 3, lastPrice: 123000, lastArea: 84.9, lawd: '11680', dong: '역삼동', jibun: '1' },
      { id: 'c2', name: '값없는단지', lat: 37.5, lng: 127, deals: 0, lastPrice: null },
    ])));
  await openWithExample(page);
  await page.getByRole('button', { name: '얼마짜리까지 되나' }).click();
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '저축 로드맵' }).click();
  const group = page.getByRole('group', { name: '관심 단지로 목표 정하기' });
  await expect(group.getByRole('button')).toHaveCount(1);
  await group.getByRole('button', { name: /가단지/ }).click();
  await expect(page.locator('#target-price')).toHaveValue('123,000');
  await expect(group.getByRole('button', { name: /가단지/ })).toHaveAttribute('aria-pressed', 'true');
});

test('준비 단계: 현금이 모자라면 5년 안에 모으려면 매달 얼마인지 알려 주고, 저축 로드맵의 5년 줄과 같다', async ({ page }) => {
  await openWithExample(page);
  await page.getByRole('button', { name: '이 집 살 수 있나', exact: true }).click();
  await page.locator('#price').fill('150000');
  await page.locator('#price').blur();
  const strip = page.getByRole('region', { name: '자산 준비 단계' });
  await expect(strip).toContainText(/5년 안에 모으려면 매달 [\d,억 ]+만/);
  const hint = ((await strip.textContent()) ?? '').match(/매달 ([\d,억 ]+만)/)![1]!;
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '저축 로드맵' }).click();
  await expect(page.getByRole('list', { name: '목표 시점별 필요한 월 저축' }).getByRole('button', { name: /^5년 안에/ })).toContainText(`월 ${hint}`);
});

test('예전 버전에 저장된 기존 집 예시값(6억·4억·1.5억)은 갈아타기를 골라도 현금에 더하지 않고, 직접 넣은 값은 그대로 둔다', async ({ page }) => {
  const legacy = { salePrice: 60000, acquisitionCost: 40000, holdYears: 5, resideYears: 5, adjustedAtPurchase: false, loanBalance: 15000, include: true };
  await page.addInitScript((sale) => {
    if (!localStorage.getItem('homeready.calculator.v2')) localStorage.setItem('homeready.calculator.v2', JSON.stringify({ sale }));
  }, legacy);
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.locator('#owner').click();
  await page.getByRole('option', { name: /갈아타기/ }).click();
  await expect(page.getByText(/기존 집 팔고 남는 돈/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: '기존 집 매도가를 넣으면 판 돈을 보유 현금에 더해요' })).toBeVisible();
  // 직접 바꾼 값(매도가 7억)은 예시값이 아니니 남는다
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('homeready.calculator.v2')!);
    s.sale = { salePrice: 70000, acquisitionCost: 40000, holdYears: 5, resideYears: 5, adjustedAtPurchase: false, loanBalance: 15000, include: true };
    localStorage.setItem('homeready.calculator.v2', JSON.stringify(s));
  });
  await page.reload();
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(page.getByText(/기존 집 팔고 남는 돈/)).toBeVisible();
});

test('저축 로드맵: 소득의 %는 세전과 실수령 중 기준을 고르고, 실수령은 한 달 살림에 넣은 값을 쓴다', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('homeready.budget.v1', JSON.stringify({ takeHome: 400, living: null })));
  await openWithExample(page);
  await page.getByRole('button', { name: '얼마짜리까지 되나' }).click();
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '저축 로드맵' }).click();
  await page.getByRole('button', { name: '소득의 %로' }).click();
  await page.locator('#monthly-pct').fill('50');
  await page.locator('#monthly-pct').blur();
  await page.getByRole('button', { name: '실수령 기준' }).click();
  await expect(page.getByText('실수령액 중 저축')).toBeVisible();
  // 실수령 400만의 50% = 200만
  await expect(page.getByText(/매달 200만이에요/)).toBeVisible();
  await expect(page.getByRole('list', { name: '저축 비율별 달성 시점' }).getByRole('button', { name: /^소득의 50%/ })).toContainText('월 200만');
  await page.getByRole('button', { name: '세전 기준' }).click();
  await expect(page.getByText('세전 월소득 중 저축')).toBeVisible();
});

test('매수 vs 주식: 내가 정한 수익률로 N년 뒤 순자산을 견주고(전세·집값 가정은 위 전월세 vs 매수와 같이), 손익분기·민감도 표, 다시 열어도 기억한다', async ({ page }) => {
  await openWithExample(page);
  await openDecide(page, '매수 vs 주식');
  // 예시 집값은 현금이 모자라 비교 대신 안내가 나온다
  await expect(page.getByRole('status').filter({ hasText: /현금이 .+모자라요/ })).toBeVisible();
  await page.getByRole('button', { name: '살 수 있는 집값으로 비교' }).click();
  await expect(page.getByText(/10년 뒤 순자산/)).toBeVisible();
  // 두 쪽 다 같은 '매달 쓸 수 있는 돈'에서 주거비를 내고 남는 돈을 주식에 (처음 값은 첫 달 주거비 중 큰 쪽)
  await expect(page.getByText(/첫 달: 집을 사면 원리금·보유세 .+ → 주식 .+ · 전세면 이자 .+ → 주식/)).toBeVisible();
  await page.locator('#bvi-budget').fill('1000');
  await page.locator('#bvi-budget').blur();
  await page.locator('#bvi-bg').fill('5');
  await page.locator('#bvi-bg').blur();
  await expect(page.getByRole('status').filter({ hasText: /쪽이 .+ 많아요/ })).toBeVisible();
  // 집값 상승률·전세는 위 '전월세 vs 매수'와 같이 쓴다 (아래에는 칸 없이 한 줄로)
  await expect(page.locator('#bvi-growth')).toHaveCount(0);
  await page.locator('#rvb-deposit').fill('40000');
  await page.locator('#rvb-deposit').blur();
  await expect(page.getByText(/전세 4억 · 집값 연 2% · 전세대출 4\.4%: 위 ‘전월세 vs 매수’와 같아요/)).toBeVisible();
  // 주식이 많이 벌면 주식 쪽, 집값이 많이 오르고 주식이 못 벌면 매수 쪽
  await page.locator('#bvi-stock').fill('15');
  await page.locator('#rvb-growth').fill('0');
  await page.locator('#rvb-growth').blur();
  await expect(page.getByRole('status').filter({ hasText: '주식 쪽이' })).toBeVisible();
  await page.locator('#bvi-stock').fill('1');
  await page.locator('#rvb-growth').fill('8');
  await page.locator('#rvb-growth').blur();
  await expect(page.getByRole('status').filter({ hasText: '집을 사는 쪽이' })).toBeVisible();
  await expect(page.getByRole('table', { name: /매수가 많으면/ })).toContainText('집값 \\ 주식');
  await page.getByRole('group', { name: '비교 기간' }).getByRole('button', { name: '20년' }).click();
  await expect(page.getByText(/20년 뒤 순자산/)).toBeVisible();
  await page.reload();
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await openDecide(page, '매수 vs 주식');
  await expect(page.getByText(/20년 뒤 순자산/)).toBeVisible();
  await expect(page.locator('#rvb-growth')).toHaveValue('8');
  await expect(page.locator('#bvi-budget')).toHaveValue('1,000');
  await expect(page.locator('#bvi-bg')).toHaveValue('5');
  // ISA: 20년이면 넣는 돈이 총 한도 1억을 넘어 일반 계좌로 가는 몫이 생긴다
  await page.locator('#bvi-account').click();
  await page.getByRole('option', { name: 'ISA' }).click();
  await page.getByText('어떻게 계산했나').click();
  await expect(page.getByText('ISA 한도 넘어 일반 계좌로')).toBeVisible();
});

test('맨 위 살까 말까 탭: 계산기 조건을 이어받고, 여기서 바꾼 매매가는 계산기에도 남는다. 계산기에서는 두 비교 탭이 빠진다', async ({ page }) => {
  await openWithExample(page);
  await page.locator('#price').fill('70000');
  await page.locator('#price').blur();
  await page.getByLabel('도구 묶음').getByRole('button', { name: '따져 보기' }).click();
  await expect(page.getByRole('tab', { name: '전월세 vs 매수' })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: '매수 vs 주식' })).toHaveCount(0);
  await openDecide(page, '전월세 vs 매수');
  await expect(page.getByRole('heading', { name: '살까, 빌려 살까', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: '테라호밍 · 살까 말까' })).toBeVisible();
  await expect(page.locator('#price')).toHaveValue('70,000');
  // 탭 없이 두 비교가 한 화면에
  await expect(page.getByRole('tab')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: '전월세 vs 매수', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: '매수 vs 주식', exact: true })).toBeVisible();
  await page.locator('#price').fill('80000');
  await page.locator('#price').blur();
  await goNav(page, '계산기');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(page.locator('#price')).toHaveValue('80,000');
});

test('공유 링크: 로그인 화면을 거쳐도(#s=…가 로그인 화면에 붙어 와도) 로그인 뒤 그 조건으로 열린다', async ({ browser }) => {
  const a = await (await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] })).newPage();
  await a.addInitScript(() => { if (!localStorage.getItem('homeready.calculator.v2')) localStorage.setItem('homeready.calculator.v2', '{}'); });
  await a.goto('/');
  await a.locator('[data-ready]').waitFor({ state: 'attached' });
  await a.locator('#price').fill('60000');
  await a.locator('#cash').focus();
  await a.getByRole('button', { name: '조건 링크 복사' }).click();
  const link = await a.evaluate(() => navigator.clipboard.readText());
  const hash = link.slice(link.indexOf('#'));
  // 처음 쓰는 기기: 로그인 화면으로 넘어온 모습 → Google로 다녀와 첫 화면으로
  const b = await (await browser.newContext()).newPage();
  const sent: string[] = [];
  b.on('request', (r) => sent.push(r.url()));
  await b.goto('/login' + hash);
  await expect.poll(() => b.url()).not.toContain('#s=');
  await b.goto('/');
  await b.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(b.locator('#price')).toHaveValue('60,000');
  expect(b.url()).not.toContain('#s=');
  // 조건은 서버로 가지 않는다
  expect(sent.some((u) => u.includes(hash.slice(3, 20)))).toBe(false);
});

test('비율 칸에 금액을 잘못 넣어도 말이 되는 값까지만: 살까 말까가 무한대로 깨지지 않는다', async ({ page }) => {
  const errors = collectErrors(page);
  await openWithExample(page);
  await page.goto('/decide');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.locator('#cash').fill('120000');
  for (const id of ['#rvb-jrate', '#bvi-bg']) {
    await page.locator(id).fill('45000');
    await page.locator(id).blur();
    await expect(page.locator(id)).toHaveValue('30');
  }
  expect(await page.locator('main').innerText()).not.toMatch(/Infinity|NaN/);
  expect(errors).toEqual([]);
});

test('금리 0%면 상환 계획이 \'총이자 −0만\'을 쓰지 않는다', async ({ page }) => {
  await openWithExample(page);
  await page.locator('#rate').fill('0');
  await page.locator('#rate').blur();
  await page.getByLabel('도구 묶음').getByRole('button', { name: '대출' }).click();
  await page.getByRole('tab', { name: '상환 계획' }).click();
  await expect(page.getByRole('tabpanel')).toContainText('첫 달 상환액');
  await expect(page.getByRole('tabpanel')).not.toContainText('−0만');
});

test('매수 절차: 체크한 게 있을 때만 모두 지우기가 나오고, 나와도 목록이 밀리지 않는다', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.getByLabel('도구 묶음').getByRole('button', { name: '살 준비' }).click();
  await page.getByRole('tab', { name: '매수 절차' }).click();
  const clear = page.getByRole('button', { name: '체크 모두 지우기' });
  const first = page.getByRole('tabpanel').getByRole('listitem').first();
  await expect(first).toBeVisible();
  await expect(clear).toHaveCount(0);
  const h = async () => (await first.boundingBox())!.y - (await page.getByRole('tabpanel').boundingBox())!.y;
  const before = await h();
  await first.getByRole('checkbox').check();
  await expect(clear).toBeVisible();
  expect(Math.abs((await h()) - before)).toBeLessThanOrEqual(1);
  await clear.click();
  await expect(first.getByRole('checkbox')).not.toBeChecked();
  await expect(clear).toHaveCount(0);
});

test('살까 말까를 처음 열면 예시값인 칸을 알려 주고, 바꾼 칸부터 빠진다', async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('e2e.first')) localStorage.clear();
    sessionStorage.setItem('e2e.first', '1');
  });
  await page.goto('/decide');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  const note = page.getByRole('region', { name: '비교할 집과 내 돈' }).getByRole('note');
  await expect(note).toHaveText('매매가, 보유 현금, 연소득은 예시값이에요. 내 값으로 바꿔 보세요.');
  await page.getByLabel('보유 현금').fill('52000');
  await expect(note).toHaveText('매매가, 연소득은 예시값이에요. 내 값으로 바꿔 보세요.');
  await page.getByLabel('세전 연소득').fill('12000');
  await expect(note).toHaveText('매매가는 예시값이에요. 내 값으로 바꿔 보세요.');
  await page.getByLabel('매매가').first().fill('80000');
  await expect(note).toHaveCount(0);
});

test('인쇄: 탭 줄 대신 열어 둔 도구 이름이 제목으로 나온다', async ({ page }) => {
  await openWithExample(page);
  await page.getByLabel('도구 묶음').getByRole('button', { name: '대출' }).click();
  await page.getByRole('tab', { name: '상환 계획' }).click();
  const title = page.getByRole('tabpanel').locator('p').filter({ hasText: /^상환 계획$/ });
  await expect(title).toBeHidden();
  await page.emulateMedia({ media: 'print' });
  await expect(title).toBeVisible();
  await expect(page.getByRole('tab', { name: '상환 계획' })).toBeHidden();
  // 아래 고정 막대 자리(여백)가 종이에 남으면 끝에 빈 쪽이 생긴다
  await expect(page.locator('main')).toHaveCSS('padding-bottom', '0px');
  // 접힌 항목은 제목만 남기지 않는다. 제목에 결과가 있는 준비 점검은 남긴다
  await expect(page.getByText('계산 과정 보기')).toBeHidden();
  await expect(page.getByText(/^준비 점검 6가지 중/)).toBeVisible();
});

test('도구에 넣은 값은 다른 탭에 다녀와도, 새로고침해도 남는다', async ({ page }) => {
  await openWithExample(page);
  const group = (name: string) => page.getByLabel('도구 묶음').getByRole('button', { name }).click();
  const open = (name: string) => page.getByRole('tab', { name, exact: true }).click();
  const fill = async (id: string, v: string) => { await page.locator(id).fill(v); await page.locator(id).blur(); };
  await group('대출');
  await open('상환 계획');
  // 손대지 않은 칸은 저장하지 않고 계산기 값을 따라간다
  const balance = await page.locator('#rf-bal').inputValue();
  await fill('#rf-new', '3.1');
  await fill('#pp-extra', '77');
  await open('정책대출');
  await open('상환 계획');
  await expect(page.locator('#rf-new')).toHaveValue('3.1');
  await fill('#price', '30,000');
  await expect(page.locator('#rf-bal')).not.toHaveValue(balance);
  await group('돈 마련');
  await open('부모님 지원');
  await fill('#f-amount', '12,300');
  await page.getByRole('button', { name: '모두 빌리기' }).click();
  await group('따져 보기');
  await open('보유 비용');
  await fill('#ratio', '80');
  const tax = await page.getByRole('tabpanel').getByText(/^보유세 \d/).first().innerText();
  await page.reload();
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await group('따져 보기');
  await open('보유 비용');
  await expect(page.locator('#ratio')).toHaveValue('80');
  // 한 달 살림도 같은 공시가격 비율로
  await open('한 달 살림');
  await expect(page.getByRole('tabpanel').getByRole('listitem').filter({ hasText: '보유세' })).toContainText(tax.replace('보유세 ', ''));
  await group('돈 마련');
  await open('부모님 지원');
  await expect(page.locator('#f-amount')).toHaveValue('12,300');
  await expect(page.getByRole('button', { name: '모두 빌리기' })).toHaveAttribute('aria-pressed', 'true');
});

test('부모님 지원: 결혼 전에 받은 돈이 많아도 혼인 공제 1억은 이번 증여에 쓴다', async ({ page }) => {
  await openWithExample(page);
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '부모님 지원' }).click();
  await page.getByRole('button', { name: '모두 증여' }).click();
  await page.locator('#f-prior').fill('20,000');
  const used = page.locator('#f-prior-used');
  await expect(used).toHaveCount(0);
  await page.locator('#f-marriage').check();
  await expect(page.getByText('남은 공제 1억 안이라 증여세가 없어요')).toBeVisible();
  // 그때 이미 혼인 공제를 받았으면 세금이 붙는다
  await used.check();
  await expect(page.getByText(/공제 후 1억에 세금이 붙어요/)).toBeVisible();
});

test('도구 저장값이 깨져 있으면 기본값으로 연다', async ({ page }) => {
  const errors = collectErrors(page);
  await page.addInitScript(() => localStorage.setItem('homeready.tools.v1', JSON.stringify({ 'parents.mode': 'x', 'parents.amount': 'abc', 'holding.ratio': null })));
  await openWithExample(page);
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '부모님 지원' }).click();
  await expect(page.locator('#f-amount')).toHaveValue('10,000');
  await expect(page.getByRole('button', { name: '증여 + 빌리기' })).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('보던 도구는 새로고침하거나 시세 지도에 다녀와도 그대로 열려 있다', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('도구 묶음').getByRole('button', { name: '살 준비' }).click();
  await page.getByRole('tab', { name: '매수 절차' }).click();
  const tab = page.getByRole('tab', { name: '매수 절차' });
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  await page.reload();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: '메뉴' }).click();
  await page.getByRole('navigation', { name: '화면' }).getByRole('link', { name: /시세 지도/ }).click();
  await expect(page).toHaveURL(/\/map/);
  await page.goBack();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  // 모르는 값이면 첫 도구
  await page.evaluate(() => sessionStorage.setItem('homeready.tab', 'nope'));
  await page.reload();
  await expect(page.getByRole('tab', { name: '한도 늘리기' })).toHaveAttribute('aria-selected', 'true');
});

test('두 탭에서 번갈아 적어도 임장 노트·비교 목록·매수 절차가 서로를 지우지 않는다', async ({ page, context }) => {
  const open = async (p: typeof page, group: string, tab: string) => {
    await p.getByLabel('도구 묶음').getByRole('button', { name: group }).click();
    await p.getByRole('tab', { name: tab }).click();
  };
  const other = await context.newPage();
  for (const p of [page, other]) {
    await p.goto('/');
    await open(p, '살 준비', '임장 노트');
  }
  const add = async (p: typeof page, name: string) => {
    await p.getByLabel('본 집 이름 (단지·동·호)').fill(name);
    await p.getByRole('button', { name: '노트 추가' }).click();
  };
  await add(page, '첫째집');
  await expect(other.getByText('첫째집').first()).toBeVisible();
  await add(other, '둘째집');
  await expect(page.getByText('둘째집').first()).toBeVisible();
  const names = () => page.evaluate(() => (JSON.parse(localStorage.getItem('homeready.visits.v1')!) as { name: string }[]).map((v) => v.name));
  expect(await names()).toEqual(['첫째집', '둘째집']);

  for (const p of [page, other]) await open(p, '살 준비', '매수 절차');
  await page.getByRole('tabpanel').getByRole('checkbox').nth(0).click();
  await expect(other.getByRole('tabpanel').getByRole('checkbox').nth(0)).toBeChecked();
  await other.getByRole('tabpanel').getByRole('checkbox').nth(1).click();
  await expect(page.getByRole('tabpanel').getByRole('checkbox').nth(1)).toBeChecked();
  await expect(page.getByRole('tabpanel').getByRole('checkbox').nth(0)).toBeChecked();

  const saved = (p: typeof page) => p.evaluate(() => (JSON.parse(localStorage.getItem('homeready.scenarios.v1') ?? '[]') as unknown[]).length);
  await page.getByRole('button', { name: '비교에 추가' }).click();
  await expect.poll(() => saved(other)).toBe(1);
  await other.getByRole('button', { name: '비교에 추가' }).click();
  await expect.poll(() => saved(page)).toBe(2);
});

test('연 금리·상승률에 4.5를 45로 잘못 넣어도 30%까지만 받고 화면이 넘치지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 693 });
  await page.goto('/decide');
  const growth = page.getByLabel('집값 연 상승률');
  await growth.fill('999999');
  await growth.blur();
  await expect(growth).toHaveValue('30');
  await page.getByRole('button', { name: '30년', exact: true }).first().click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('지난달 진행 기록은 다시 넣을 수 없으니 지우기 전에 묻는다', async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('homeready.progress.v1')) localStorage.setItem('homeready.progress.v1', JSON.stringify([{ month: '2020-01', cash: 10000, needed: 50000, stage: 1 }]));
  });
  await page.goto('/');
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '저축 로드맵' }).click();
  await page.getByText('기록 1개').click();
  const del = page.getByRole('button', { name: '2020-01 기록 지우기' });
  const months = () => page.evaluate(() => (JSON.parse(localStorage.getItem('homeready.progress.v1')!) as { month: string }[]).length);
  let asked = '';
  page.once('dialog', (d) => { asked = d.message(); void d.dismiss(); });
  await del.click();
  expect(asked).toContain('다시 넣을 수 없어요');
  expect(await months()).toBe(1);
  page.once('dialog', (d) => void d.accept());
  await del.click();
  await expect.poll(months).toBe(0);
});

test('백업 가져오기: 저장 공간이 모자라면 일부만 바꾸지 않고 원래대로 둔다', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.evaluate(() => {
    localStorage.setItem('homeready.visits.v1', JSON.stringify([{ id: '1', name: '원래 집', price: 90000, memo: '', marks: {} }]));
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (k === 'homeready.offers.v1' && v.includes('가져온')) throw new DOMException('full', 'QuotaExceededError');
      set.call(this, k, v);
    };
  });
  page.once('dialog', (d) => void d.accept());
  await page.locator('#my-data input[type=file]').setInputFiles({
    name: 'b.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ app: 'homeready', version: 1, data: { 'homeready.visits.v1': [{ id: '2', name: '가져온 집', price: 1, memo: '', marks: {} }], 'homeready.offers.v1': [{ name: '가져온 은행' }] } })),
  });
  await expect(page.getByText(/저장할 공간이 모자라/)).toBeVisible();
  const [visits, offers] = await page.evaluate(() => [localStorage.getItem('homeready.visits.v1'), localStorage.getItem('homeready.offers.v1')]);
  expect(visits).toContain('원래 집');
  expect(offers ?? '').not.toContain('가져온');
});

test('은행 견적: 값을 적은 견적은 빼기 전에 묻고, 빈 견적은 바로 뺀다', async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('homeready.offers.v1')) return;
    const o = { amount: null, ratePct: null, prepayFeePct: 1.2, upfront: 15 };
    localStorage.setItem('homeready.offers.v1', JSON.stringify({ years: 5, offers: [{ ...o, id: 'a', name: '적은 은행', ratePct: 3.9 }, { ...o, id: 'b', name: '빈 은행' }, { ...o, id: 'c', name: '남는 은행' }] }));
  });
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.getByLabel('도구 묶음').getByRole('button', { name: '대출' }).click();
  await page.getByRole('tab', { name: '은행 견적 비교' }).click();
  const drop = (name: string) => page.getByRole('group', { name: `${name} 견적` }).getByRole('button', { name: '이 견적 빼기' });
  let asked = 0;
  page.on('dialog', (d) => { asked++; void d.dismiss(); });
  await drop('빈 은행').click();
  await expect(page.getByRole('group', { name: '빈 은행 견적' })).toHaveCount(0);
  expect(asked).toBe(0);
  await drop('적은 은행').click();
  expect(asked).toBe(1);
  await expect(page.getByRole('group', { name: '적은 은행 견적' })).toBeVisible();
});

test('갈아타기: 거주 기간이 짧으면 2028·2029년에 팔 때 늘어나는 양도세를 알린다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-10T12:00:00+09:00')); // 가짜 자료·그해 규칙과 같은 때로
  await page.addInitScript(() => {
    const sale = { salePrice: 200000, acquisitionCost: 100000, holdYears: 10, resideYears: 2, adjustedAtPurchase: false, loanBalance: 0, include: true };
    localStorage.setItem('homeready.calculator.v2', JSON.stringify({ input: { price: 200000, cash: 30000, annualIncome: 15000, ratePct: 4, owner: 'oneHomeDispose' }, sale }));
  });
  await page.goto('/');
  await page.getByLabel('도구 묶음').getByRole('button', { name: '돈 마련' }).click();
  await page.getByRole('tab', { name: '기존 집 팔기' }).click();
  const note = page.getByRole('note').filter({ hasText: '늦게 팔면 양도세가 늘어요' });
  await expect(note).toContainText('2028년에 팔면');
  await expect(note).toContainText('공제 32%');
  await expect(note).toContainText('공제 16%');
  // 산 내내 살았으면 공제율이 그대로라 안내가 없다
  await page.locator('#reside').fill('10');
  await expect(note).toHaveCount(0);
});

test('살까 말까: 연말정산 환급을 두 비교에 반영하고, 끄면 두 곳 모두 빠진다', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('homeready.calculator.v2', JSON.stringify({ input: { price: 60000, cash: 40000, annualIncome: 7000, ratePct: 4, owner: 'firstTime' }, province: 'other' }));
    if (!localStorage.getItem('homeready.decide.shared.v1')) localStorage.setItem('homeready.decide.shared.v1', JSON.stringify({ deposit: 5000, monthlyRent: 100, jeonseRate: 4, growth: 2 }));
  });
  await page.goto('/decide');
  // 월세 1,200만의 15% × 지방세 1.1 × 5년 = 990만
  const row = page.getByRole('row', { name: /연말정산 환급/ });
  await expect(row).toHaveCount(2);
  await expect(row.nth(1)).toContainText('−990만');
  await page.getByText('어떻게 계산했나').click();
  await expect(page.getByRole('definition').filter({ hasText: /./ }).first()).toBeVisible();
  await expect(page.getByText('연말정산 환급', { exact: true })).toHaveCount(2);
  await page.getByRole('checkbox', { name: /연말정산 공제 반영/ }).uncheck();
  await expect(row).toHaveCount(0);
  await expect(page.getByText('연말정산 환급', { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('checkbox', { name: /연말정산 공제 반영/ })).not.toBeChecked();
});

test('갈아타기: 기존 집을 팔아도 대출을 다 못 갚으면 모자란 만큼 보유 현금에서 뺀다', async ({ page }) => {
  await page.addInitScript(() => {
    const sale = { salePrice: 50000, acquisitionCost: 50000, holdYears: 3, resideYears: 3, adjustedAtPurchase: false, loanBalance: 52000, include: true };
    localStorage.setItem('homeready.calculator.v2', JSON.stringify({ input: { price: 60000, cash: 30000, annualIncome: 8000, ratePct: 4, owner: 'oneHomeDispose' }, sale }));
  });
  await page.goto('/');
  // 5억 − 대출 5.2억 − 중개보수 220만(부가세 포함) = −2,220만
  const line = page.getByRole('button', { name: /기존 집을 팔아도 모자란 돈/ });
  await expect(line).toContainText('2,220만원, 2억 7,780만원으로 계산 중');
  await line.click();
  await expect(page.getByRole('note').filter({ hasText: '더 필요해요' })).toContainText('2,220만');
  await expect(page.getByText('−2,220만원', { exact: true })).toBeVisible();
});

test('은행 견적 비교: 상한(30%)까지 적은 금리도 새로고침하면 남아 있다', async ({ page }) => {
  await openWithExample(page);
  await page.getByLabel('도구 묶음').getByRole('button', { name: '대출' }).click();
  await page.getByRole('tab', { name: '은행 견적 비교' }).click();
  await expect(page.getByText('금리를 넣으면 비교해요.')).toBeVisible();
  await page.locator('#offer-rate-0').fill('30');
  await page.locator('#offer-rate-0').blur();
  await page.reload();
  await expect(page.locator('#offer-rate-0')).toHaveValue('30');
});

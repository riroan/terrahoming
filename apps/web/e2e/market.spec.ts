import { expect, test, type Page } from '@playwright/test';
import { detail, mockMarket } from './fixtures/market';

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


/**
 * 계산기 조건(예시값: 서울 노원구, 현금 3.5억, 연소득 9천)을 저장해 두고 시세 지도를 연다.
 * 테스트에는 카카오 키가 없어 구별 색칠 지도가 나온다. 저장은 처음 한 번만 (다른 화면에 다녀와도 그대로)
 */
async function openMarket(page: Page, input: Record<string, unknown> = {}) {
  await page.addInitScript((inp) => {
    if (sessionStorage.getItem('e2e.market')) return;
    sessionStorage.setItem('e2e.market', '1');
    localStorage.setItem(
      'homeready.calculator.v2',
      JSON.stringify({ province: 'seoul', district: '노원구', mode: 'forward', input: { region: 'regulated', owner: 'firstTime', price: 90000, cash: 35000, annualIncome: 9000, ratePct: 4, termYears: 30, rateType: 'mixed', lender: 'bank', creditBalance: 3000, creditRatePct: 5.5, otherAnnualDebt: 0, over85: false, ...inp } }),
    );
  }, input);
  await page.goto('/map');
  await page.getByRole('region', { name: '구 시세' }).waitFor();
}

test('시세 지도: 구별 색칠 지도에서 구를 고르면 구 시세가 바뀐다', async ({ page }) => {
  await mockMarket(page);
  await openMarket(page);
  // 기본 지역(노원구) 시세
  await expect(page.getByRole('heading', { name: /노원구 최근 6개월/ })).toBeVisible();
  await expect(page.getByText('국토교통부 자료 12월 9일 13:05에 받음')).toBeVisible();
  await page.locator('svg[aria-label="서울 구 지도"]').getByRole('button', { name: /^강남구/ }).click();
  await expect(page.getByRole('heading', { name: /강남구 최근 6개월/ })).toBeVisible();
  await expect(page.locator('#market-gu')).toContainText('강남구');
  // 키보드로도 고를 수 있다
  await page.locator('svg[aria-label="서울 구 지도"]').getByRole('button', { name: /^마포구/ }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#market-gu')).toContainText('마포구');
  // 순위 목록에서 고르기
  await page.getByRole('button', { name: /^1\s*도봉구/ }).click();
  await expect(page.locator('#market-gu')).toContainText('도봉구');
});

test('실거래가: 거래 가격으로 다시 계산', async ({ page }) => {
  await mockMarket(page);
  await openMarket(page);
  const first = page.getByRole('button', { name: /^이 값으로/ }).first();
  const label = (await first.getAttribute('aria-label'))!;
  await first.click();
  // 시세 지도에서 계산기로 넘어가며 그 구로 지역을 맞춘다
  await expect(page.getByRole('status').filter({ hasText: /살 수 있는지 서울 노원구 기준으로 계산했어요/ })).toBeVisible();
  // 지금 매매가 입력이 그 거래 가격이 된다 (테스트단지1 49.9㎡, 노원 수준)
  expect(label).toContain('테스트단지1');
  await expect(page.locator('#price')).not.toHaveValue('90,000');
});

test('실거래가: 키가 없으면 지도로 지역만 고른다', async ({ page }) => {
  await mockMarket(page, { noKey: true });
  await openMarket(page);
  await expect(page.getByText('실거래가 데이터는 아직 준비 중이에요')).toBeVisible();
  await page.locator('svg[aria-label="서울 구 지도"]').getByRole('button', { name: '송파구' }).click();
  await expect(page.locator('#market-gu')).toContainText('송파구');
});

test('실거래가: 단지 찾아서 면적별 시세로 계산', async ({ page }) => {
  await mockMarket(page);
  // 분양으로 보던 계산기 조건이어도 실거래(되파는 집) 값을 쓰면 중개보수를 다시 넣는다
  await openMarket(page, { presale: true });
  await page.getByRole('searchbox', { name: '단지 찾기', exact: true }).fill('푸른 숲');
  await page.getByRole('list', { name: '찾은 단지' }).getByRole('button', { name: /푸른숲마을/ }).click();
  await expect(page.getByRole('cell', { name: /^59㎡/ })).toBeVisible();
  await expect(page.getByRole('cell', { name: /전세/ }).first()).toBeVisible();
  await page.getByRole('button', { name: /^이 값으로: 푸른숲마을 84㎡/ }).click();
  await expect(page.getByRole('status').filter({ hasText: '푸른숲마을' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /분양\(청약\)으로 사요/ })).not.toBeChecked();
});

test('실거래가: 역산 결과에서 바로 지도로', async ({ page }) => {
  await mockMarket(page);
  await page.addInitScript(() => localStorage.setItem('homeready.calculator.v2', '{}'));
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.getByRole('button', { name: '얼마짜리까지 되나' }).click();
  await page.getByRole('button', { name: '이 가격으로 살 수 있는 동네 보기' }).click();
  await expect(page).toHaveURL(/\/map$/);
  await expect(page.getByText('살 수 있는 비율이 높은 구')).toBeVisible();
});

test('전월세 vs 매수: 지역 전세가율로 보증금 채우기', async ({ page }) => {
  await mockMarket(page);
  await page.addInitScript(() => localStorage.setItem('homeready.calculator.v2', '{}'));
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await openDecide(page, '전월세 vs 매수');
  await page.getByRole('button', { name: '노원구 전세가율 55%로 채우기' }).click();
  // 예시 매매가 9억 × 55% = 4억 9,500만 → 천만 단위 반올림
  await expect(page.locator('#rvb-deposit')).toHaveValue('50,000');
  await expect(page.getByRole('note')).toHaveCount(0);
  await page.locator('#rvb-deposit').fill('80000');
  await expect(page.getByRole('note')).toContainText('보증금이 집값의 89%예요');
  // 보증금을 1억으로 줄이고 전환율로 월세 채우기: (5억 − 1억) × 5% ÷ 12 ≈ 167만
  await page.locator('#rvb-deposit').fill('10000');
  await page.getByRole('button', { name: /노원구 전환율 연 5%로 월세 채우기/ }).click();
  await expect(page.locator('#rvb-rent')).toHaveValue('167');
  // 월세일 때는 전세가율 채우기를 숨긴다 (보증금이 전세만큼 되어 버리므로)
  await expect(page.getByRole('button', { name: /전세가율 55%로 채우기/ })).toHaveCount(0);
  await expect(page.getByRole('columnheader', { name: '월세로 살 때' })).toBeVisible();
  await expect(page.locator('label[for="rvb-deposit"]')).toHaveText('같은 집 월세 보증금');
});

test('실거래가: 경기 규제지역 순위에서 고르기', async ({ page }) => {
  await mockMarket(page);
  await openMarket(page);
  await page.getByRole('button', { name: '경기 규제지역' }).click();
  await expect(page.locator('svg[aria-label="서울 구 지도"]')).toBeHidden();
  await expect(page.locator('svg[aria-label="경기 규제지역 지도"]')).toBeVisible();
  await page.locator('svg[aria-label="경기 규제지역 지도"]').getByRole('button', { name: /^성남시 분당구/ }).click();
  await expect(page.locator('#market-gu')).toContainText('경기 성남시 분당구');
  await expect(page.getByRole('heading', { name: /성남시 분당구 최근 6개월/ })).toBeVisible();
});

test('실거래가: 관심 단지 저장, 다시 열기, 빼기', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-10T12:00:00+09:00')); // 가짜 자료·그해 규칙과 같은 때로
  await mockMarket(page);
  await openMarket(page);
  await page.getByRole('searchbox', { name: '단지 찾기', exact: true }).fill('푸른숲');
  await page.getByRole('list', { name: '찾은 단지' }).getByRole('button', { name: /푸른숲마을/ }).click();
  await page.getByRole('button', { name: '☆ 관심 단지' }).click();
  await expect(page.getByRole('heading', { name: '관심 단지' })).toBeVisible();
  // 다른 구로 옮겼다가 관심 단지에서 다시 열기
  await page.locator('svg[aria-label="서울 구 지도"]').getByRole('button', { name: /^강남구/ }).click();
  await page.reload();
  await page.getByRole('region', { name: '관심 단지' }).getByRole('button', { name: /^푸른숲마을/ }).click();
  await expect(page.locator('#market-gu')).toContainText('노원구');
  await expect(page.getByRole('button', { name: '★ 관심 단지' })).toBeVisible();
  // 담은 때의 값이 사라지니 먼저 묻는다: 아니요면 그대로
  page.once('dialog', (d) => void d.dismiss());
  await page.getByRole('button', { name: '관심 단지에서 빼기: 푸른숲마을' }).click();
  await expect(page.getByRole('button', { name: '관심 단지에서 빼기: 푸른숲마을' })).toBeVisible();
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: '관심 단지에서 빼기: 푸른숲마을' }).click();
  await expect(page.getByRole('heading', { name: '관심 단지' })).toBeHidden();
});

test('실거래가: 기간 1년', async ({ page }) => {
  await mockMarket(page);
  await openMarket(page);
  await page.getByRole('group', { name: '기간' }).getByRole('button', { name: '1년' }).click();
  await expect(page.getByRole('heading', { name: /노원구 최근 1년/ })).toBeVisible();
});

test('실거래가: 지도 면적 고르기', async ({ page }) => {
  await mockMarket(page);
  await openMarket(page);
  const first = page.getByRole('button', { name: /^1\s/ });
  const before = await first.innerText();
  await page.locator('#market-map-band').click();
  await page.getByRole('option', { name: '85㎡ 초과' }).click();
  await expect(page.getByText(/85㎡ 초과 거래 중/)).toBeVisible();
  await expect(first).not.toHaveText(before);
});

test('실거래가: 예산 안의 단지에서 단지 열기', async ({ page }) => {
  await mockMarket(page);
  await openMarket(page);
  await page.getByRole('list', { name: '예산 안의 단지' }).getByRole('button', { name: /^푸른숲마을/ }).click();
  await expect(page.getByRole('button', { name: '☆ 관심 단지' })).toBeVisible();
});

test('매매가: 지역 시세 중앙값으로 채우기', async ({ page }) => {
  await mockMarket(page);
  await page.addInitScript(() => localStorage.setItem('homeready.calculator.v2', '{}'));
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.getByRole('group', { name: '매매가를 노원구 시세 중앙값으로' }).getByRole('button', { name: /^60~85㎡/ }).click();
  // 노원 수준 0.85 × 96,000
  await expect(page.locator('#price')).toHaveValue('81,600');
});

test('키가 없으면 매매가 시세 버튼도 없다', async ({ page }) => {
  await mockMarket(page, { noKey: true });
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.addInitScript(() => localStorage.setItem('homeready.calculator.v2', '{}'));
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(page.locator('#price')).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.getByRole('group', { name: /^매매가를/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('실거래가: 예산 안의 단지에 필요 현금, 연소득 배수, 가격 변화', async ({ page }) => {
  await mockMarket(page);
  await openMarket(page);
  const list = page.getByRole('list', { name: '예산 안의 단지' });
  await expect(list.getByText(/^현금 .+ (부족|남음)$/).first()).toBeVisible();
  await expect(list.getByText(/^· 월 \d/).first()).toBeVisible();
  await expect(page.getByText(/연소득 \d+\.\d년치/).first()).toBeVisible();
  // 지도 '최근 가격 변화'와 같은 값 (같은 단지·면적끼리 비교)
  await expect(page.getByText(/^최근 3개월 가격 변화 [+−]?\d+\.\d%/)).toBeVisible();
});

test('실거래가: 예산 안의 단지에 정책대출 표시', async ({ page }) => {
  await mockMarket(page);
  // 소득 6천, 생애최초: 5억 이하 85㎡ 이하면 디딤돌 대상
  await openMarket(page, { annualIncome: 6000, cash: 20000, creditBalance: 0 });
  await page.locator('svg[aria-label="서울 구 지도"]').getByRole('button', { name: /^도봉구/ }).click();
  await expect(page.getByRole('list', { name: '예산 안의 단지' }).getByText(/디딤돌|보금자리론/).first()).toBeVisible();
});

test('단지 중앙값보다 크게 낮은 거래에 표시', async ({ page }) => {
  await mockMarket(page);
  await openMarket(page);
  await expect(page.getByText(/단지 중앙값보다 1\d% 낮음/)).toHaveCount(1);
});

test('관심 단지: 스무 곳이 차면 오래된 단지를 지우지 않고 더 담지 못한다고 알리고, ★로 뺄 때도 묻는다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-10T12:00:00+09:00')); // 가짜 자료·그해 규칙과 같은 때로
  await mockMarket(page);
  await page.addInitScript(() => {
    if (localStorage.getItem('homeready.watch.v1')) return;
    const w = (i: number) => ({ key: `옛동|옛단지${i}`, lawd: '11350', province: 'seoul', district: '노원구', aptName: `옛단지${i}`, dong: '옛동' });
    localStorage.setItem('homeready.watch.v1', JSON.stringify(Array.from({ length: 19 }, (_, i) => w(i))));
  });
  await openMarket(page);
  const pick = async (q: string) => {
    await page.getByRole('searchbox', { name: '단지 찾기', exact: true }).fill(q);
    await page.getByRole('list', { name: '찾은 단지' }).getByRole('button').first().click();
  };
  const names = () => page.evaluate(() => (JSON.parse(localStorage.getItem('homeready.watch.v1')!) as Array<{ aptName: string }>).map((w) => w.aptName));
  await pick('푸른숲');
  await page.getByRole('button', { name: '☆ 관심 단지' }).click();
  expect(await names()).toHaveLength(20);
  await page.getByRole('button', { name: /^다른 / }).click();
  await pick('테스트단지1');
  await expect(page.getByRole('button', { name: '관심 단지가 꽉 찼어요 (20곳)' })).toBeDisabled();
  expect((await names())[0]).toBe('옛단지0');
  // ★를 다시 눌러 뺄 때: 담은 날 값이 있으면 묻고, 취소하면 남는다
  await page.getByRole('button', { name: /^다른 / }).click();
  await pick('푸른숲');
  page.once('dialog', (d) => void d.dismiss());
  await page.getByRole('button', { name: '★ 관심 단지' }).click();
  expect(await names()).toHaveLength(20);
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: '★ 관심 단지' }).click();
  await expect.poll(async () => (await names()).length).toBe(19);
});

test('관심 단지: 담은 뒤 가격 변화', async ({ page }) => {
  await mockMarket(page);
  await page.addInitScript(() =>
    localStorage.setItem(
      'homeready.watch.v1',
      JSON.stringify([{ key: '연습동|푸른숲마을|1995', lawd: '11350', province: 'seoul', district: '노원구', aptName: '푸른숲마을', dong: '연습동', base: { areaM2: 59, median: 50_000, at: '2026-01-01' } }]),
    ),
  );
  await openMarket(page);
  await expect(page.getByRole('region', { name: '관심 단지' }).getByText(/담은 뒤 \+\d+\.\d%/)).toBeVisible();
  await expect(page.getByRole('region', { name: '관심 단지' }).getByText(/11\.10 거래가 중앙값보다 1\d% 낮아요/)).toBeVisible();
  await expect(page.getByRole('region', { name: '관심 단지' }).getByText(/^전세 /)).toBeVisible();
});

test('실거래가: 월별 거래량', async ({ page }) => {
  await mockMarket(page);
  await openMarket(page);
  const bars = page.getByRole('list', { name: '월별 거래량' }).getByRole('listitem');
  await expect(bars).toHaveCount(6);
  await expect(page.getByRole('img', { name: /^평당 중앙값: \d+월 .+에서 \d+월 .+$/ })).toBeVisible();
  await expect(bars.first()).toContainText(/\d+월 30건/);
  await expect(bars.last()).toContainText('(신고 중)');
});

test('실거래가: 휴대폰에서 구를 고르면 자세한 시세로 내려간다', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone');
  await mockMarket(page);
  await openMarket(page);
  await page.getByRole('button', { name: /^1\s*도봉구/ }).click();
  await expect(page.getByRole('heading', { name: /도봉구 최근 6개월/ })).toBeInViewport();
});

test('정책대출 가구 조건이 실거래가 예산 단지에도 반영되고 저장된다', async ({ page }) => {
  await mockMarket(page);
  await openMarket(page);
  await expect(page.getByText(/^신생아 특례 디딤돌/)).toHaveCount(0);
  // 계산기 정책대출에서 가구 조건을 바꾸고 시세 지도로 돌아온다
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.getByLabel('도구 묶음').getByRole('button', { name: '대출' }).click();
  await page.getByRole('tab', { name: '정책대출' }).click();
  await page.getByLabel('2년 안에 출산(입양)').check();
  await page.goto('/map');
  await expect(page.getByText(/^신생아 특례 디딤돌/).first()).toBeVisible();
  // 계산기 상태와 함께 저장된다
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('homeready.calculator.v2') ?? '{}'));
  expect(saved.household).toMatchObject({ newborn: true, newlywed: false });
});

test('실거래가: 월세 시세와 최근 전월세 거래', async ({ page }) => {
  await mockMarket(page);
  await openMarket(page);
  // 면적대 카드의 월세 (보증금/월세)
  await expect(page.getByText(/^월세 .+\/150만$/)).toBeVisible();
  const list = page.getByRole('list', { name: '최근 전월세 거래 목록' });
  await expect(list.getByRole('listitem')).toHaveCount(5);
  await page.getByRole('group', { name: '전월세 종류' }).getByRole('button', { name: '월세' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(4);
  await expect(list.getByRole('listitem').first()).toContainText('1억/120만');
  await page.getByRole('group', { name: '전월세 종류' }).getByRole('button', { name: '전세' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(4);
  await expect(list).not.toContainText('/120만');
  // 갱신 계약은 표시한다 (5% 상한이라 시세보다 낮다)
  await expect(list.getByRole('listitem').filter({ hasText: '전세단지3' })).toContainText('갱신');
  await expect(list.getByRole('listitem').filter({ hasText: '전세단지1' })).not.toContainText('갱신');
  // 단지 찾기의 면적별 월세
  await page.getByRole('button', { name: /^푸른숲마을 연습동/ }).first().click();
  await expect(page.getByText(/^월세 .+\/110만$/)).toBeVisible();
});

test('실거래가 지도: 전세 중앙값·전세가율로 색칠', async ({ page }) => {
  await mockMarket(page);
  await openMarket(page);
  await page.locator('#market-color').click();
  await page.getByRole('option', { name: '전세가율' }).click();
  await expect(page.getByText(/^전세가율이 높은 구$/)).toBeVisible();
  await expect(page.locator('svg[aria-label="서울 구 지도"]').getByRole('button', { name: /^강남구, 전세가율 \d+%$/ })).toBeVisible();
  await page.locator('#market-color').click();
  await page.getByRole('option', { name: '전세 중앙값' }).click();
  await expect(page.locator('svg[aria-label="서울 구 지도"]').getByRole('button', { name: /^강남구, 전세 중앙값 .+, 전세 100건$/ })).toBeVisible();
  // 전세 자료가 없는 경기로 바꾸면 살 수 있는 비율로 돌아간다
  await page.getByRole('button', { name: '경기 규제지역' }).click();
  await expect(page.locator('#market-color')).toContainText('살 수 있는 비율');
  await page.locator('#market-color').click();
  await expect(page.getByRole('option', { name: '전세 중앙값' })).toHaveCount(0);
});

test('실거래가: 전월세 거래로 매수와 비교', async ({ page }) => {
  await mockMarket(page);
  await openMarket(page);
  await page.getByRole('button', { name: /^매수와 비교: 전세단지2 월세 1억\/120만/ }).click();
  await expect(page).toHaveURL(/\/decide$/);
  await expect(page.locator('#rvb-deposit')).toHaveValue('10,000');
  await expect(page.locator('#rvb-rent')).toHaveValue('120');
  await expect(page.getByText(/실거래로 채웠어요: 전세단지2 월세 1억\/120만 \(같은 단지 매매가 없어 위 매매가 기준\)/)).toBeVisible();
  await expect(page.locator('#price')).toHaveValue('90,000');
  // 알림의 '시세 지도로'로 보던 구 시세에 돌아간다
  await page.getByRole('status').getByRole('button', { name: '시세 지도로' }).click();
  await expect(page).toHaveURL(/\/map$/);
  // 같은 단지 매매가 있으면 그 중앙값으로 사는 경우와 비교
  await page.getByRole('button', { name: /^매수와 비교: 푸른숲마을 월세/ }).click();
  await expect(page.getByText(/실거래로 채웠어요: 푸른숲마을 월세 1억\/120만, 같은 단지 매매 중앙값 /)).toBeVisible();
  await expect(page.locator('#price')).not.toHaveValue('90,000');
  // 매매가를 바꿨다고 알리고 되돌릴 수 있다
  await expect(page.getByRole('status').filter({ hasText: /매매가를 .+으로 바꿔 전월세 vs 매수에서 비교했어요/ })).toBeVisible();
  await page.getByRole('status').getByRole('button', { name: '되돌리기' }).click();
  await expect(page.locator('#price')).toHaveValue('90,000');
});

test('실거래가: 빌라로 바꿔 보고 관심 단지로 담기', async ({ page }) => {
  await mockMarket(page);
  await openMarket(page);
  const villaReq = page.waitForRequest((r) => r.url().includes('/api/market/') && r.url().includes('type=villa'));
  await page.getByRole('group', { name: '주택 종류' }).getByRole('button', { name: '빌라' }).click();
  await villaReq;
  await expect(page.locator('#market-detail')).toContainText('빌라');
  await page.getByRole('searchbox', { name: '건물 찾기', exact: true }).fill('햇살');
  await page.getByRole('list', { name: '찾은 건물' }).getByRole('button', { name: /햇살빌라/ }).click();
  await page.getByRole('button', { name: '☆ 관심 단지' }).click();
  const watch = page.getByRole('region', { name: '관심 단지' });
  await expect(watch.getByRole('button', { name: /^빌라 햇살빌라/ })).toBeVisible();
  // 아파트로 돌아가면 빌라 관심 단지는 ★로 보이지 않고, 관심 목록에서 열면 다시 빌라로 간다
  await page.getByRole('group', { name: '주택 종류' }).getByRole('button', { name: '아파트' }).click();
  await expect(page.locator('#market-detail')).not.toContainText('빌라');
  await watch.getByRole('button', { name: /^빌라 햇살빌라/ }).click();
  await expect(page.getByRole('group', { name: '주택 종류' }).getByRole('button', { name: '빌라' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: '★ 관심 단지' })).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('homeready.watch.v1') ?? '[]'));
  expect(saved[0].type).toBe('villa');
});

test('실거래가: 빌라 API가 막히면 신청 안내', async ({ page }) => {
  await mockMarket(page);
  await page.route(/type=villa/, (route) => route.fulfill({ status: 502, json: { error: 'upstream' } }));
  await openMarket(page);
  await page.getByRole('group', { name: '주택 종류' }).getByRole('button', { name: '빌라' }).click();
  await expect(page.getByText('연립다세대 실거래가 API 활용 신청')).toBeVisible();
});

test('실거래가: 같은 단지·면적 기간 안 최고가 표시', async ({ page }) => {
  await mockMarket(page);
  await openMarket(page);
  const rows = page.getByRole('list', { name: '최근 매매 거래 목록' }).getByRole('listitem').filter({ hasText: '6개월 안 최고가' });
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('테스트단지1');
});

test('실거래가: 빌라 전월세로 비교하면 빌라 시세로 채운다', async ({ page }) => {
  await mockMarket(page);
  await openMarket(page);
  await page.getByRole('group', { name: '주택 종류' }).getByRole('button', { name: '빌라' }).click();
  await page.getByRole('button', { name: /^매수와 비교: 전세단지2 월세/ }).click();
  await expect(page).toHaveURL(/\/decide$/);
  await expect(page.getByRole('button', { name: /노원구 빌라 전환율 연 \d+%로 월세 채우기/ })).toBeVisible();
});

test('실거래가: 빌라 선택은 다시 열어도 기억한다', async ({ page }) => {
  await mockMarket(page);
  await openMarket(page);
  await page.getByRole('group', { name: '주택 종류' }).getByRole('button', { name: '빌라' }).click();
  await page.reload();
  await expect(page.getByRole('group', { name: '주택 종류' }).getByRole('button', { name: '빌라' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#market-detail')).toContainText('빌라');
});

test('실거래가: 매매가 분포와 최대 매매가 표시', async ({ page }, info) => {
  await mockMarket(page);
  await openMarket(page);
  const bars = page.getByRole('list', { name: '가격대별 매매 건수' });
  await expect(bars.getByRole('listitem')).toHaveCount(8);
  await expect(bars.getByText('5억 미만 10건')).toBeAttached();
  await expect(bars.getByText('11억 이상 5건')).toBeAttached();
  // 비율은 칸이 아니라 거래를 하나씩 센다 (칸 폭이 2억이면 최대 매매가가 든 칸이 통째로 빠졌다)
  const line = (await page.getByText(/^최대 매매가 .+ 이하 \d+%$/).textContent())!;
  const [, eok, man] = line.match(/최대 매매가 (\d+)억 ?([\d,]+)?만? 이하/)!;
  const max = Number(eok) * 10_000 + Number((man ?? '0').replace(/,/g, ''));
  const prices = detail('11350').complexes!.flatMap((c) => c.trades.map((t) => Number(t[3])));
  expect(line).toContain(`${Math.round((prices.filter((x) => x <= max).length / prices.length) * 100)}%`);
  // 휴대폰은 눌러서 본다 (손을 떼도 값이 남아 있어야 한다)
  if (info.project.name === 'phone') await bars.getByRole('listitem').nth(3).tap();
  else await bars.getByRole('listitem').nth(3).hover();
  await expect(page.getByText('7억~8억 · 45건 (25%)')).toBeVisible();
});

test('실거래가 지도: 최근 가격 변화로 색칠', async ({ page }) => {
  await mockMarket(page);
  await openMarket(page);
  await page.locator('#market-color').click();
  await page.getByRole('option', { name: '최근 가격 변화' }).click();
  await expect(page.getByRole('list', { name: '색 범례' })).toContainText('3% 넘게 오름');
  await expect(page.getByText('최근 많이 오른 구')).toBeVisible();
  const map = page.locator('svg[aria-label="서울 구 지도"]');
  await expect(map.getByRole('button', { name: /같은 단지·면적 가격 변화 \+4\.0%/ }).first()).toBeAttached();
  await expect(map.getByRole('button', { name: /같은 단지·면적 가격 변화 −4\.0%/ }).first()).toBeAttached();
});

test('실거래가: 전세가율 80% 넘는 단지 주의 목록', async ({ page }) => {
  await mockMarket(page);
  await openMarket(page);
  const list = page.getByRole('list', { name: '전세가율 높은 단지' });
  await expect(list.getByRole('button', { name: /테스트단지2.*8\d%/ })).toBeVisible();
  await expect(list.getByRole('button', { name: /푸른숲마을/ })).toHaveCount(0);
  await list.getByRole('button', { name: /테스트단지2/ }).click();
  await expect(page.getByRole('button', { name: '☆ 관심 단지' })).toBeVisible();
  await expect(page.locator('#complex-q').locator('xpath=ancestor::section[1]')).toContainText('테스트단지2');
  // 단지 면적 표에도 전세가율이 붙는다
  await expect(page.locator('table').getByText(/^전세가율 8\d%$/)).toBeVisible();
});

test('실거래가: 단지 이름으로 전체에서 찾아 열기', async ({ page }) => {
  await mockMarket(page);
  await openMarket(page);
  await page.getByRole('searchbox', { name: /전체에서 단지 찾기/ }).fill('테스트단지3');
  const list = page.getByRole('list', { name: '전체에서 찾은 단지' });
  await expect(list.getByRole('button')).toHaveCount(2); // 노원구·강남구
  await list.getByRole('button', { name: /강남구/ }).click();
  await expect(page.locator('#market-gu')).toContainText('강남구');
  await expect(page.getByRole('button', { name: '☆ 관심 단지' })).toBeVisible();
  await expect(page.locator('#complex-q').locator('xpath=ancestor::section[1]')).toContainText('테스트단지3');
  // 찾는 말이 없으면 안내
  await page.getByRole('searchbox', { name: /전체에서 단지 찾기/ }).fill('없는단지');
  await expect(page.getByText(/거래된 ‘없는단지’ 단지가 없어요/)).toBeVisible();
});

test('시세 지도: 매수와 비교로 살까 말까에 갔다가 알림에서 돌아오면, 열어 둔 단지가 다시 열린다', async ({ page }) => {
  await mockMarket(page);
  await openMarket(page);
  await page.getByRole('list', { name: '예산 안의 단지' }).getByRole('button').first().click();
  await expect(page.locator('#complex-card')).toBeInViewport();
  await page.getByRole('button', { name: /^매수와 비교: 전세단지2/ }).click();
  await expect(page).toHaveURL(/\/decide$/);
  await page.getByRole('status').getByRole('button', { name: '시세 지도로' }).click();
  await expect(page).toHaveURL(/\/map$/);
  await expect(page.locator('#complex-card')).toBeInViewport();
});

test('실거래가: 설명 말풍선이 화면 밖으로 나가지 않는다', async ({ page }) => {
  await mockMarket(page);
  await openMarket(page);
  await page.getByRole('heading', { name: /최근 6개월/ }).waitFor();
  const helps = page.getByRole('region', { name: '구 시세' }).getByRole('button', { name: / 설명$/ });
  const n = await helps.count();
  const vw = page.viewportSize()!.width;
  for (let i = 0; i < n; i++) {
    const b = helps.nth(i);
    if (!(await b.isVisible())) continue;
    await b.scrollIntoViewIfNeeded();
    await b.click();
    const tip = page.getByRole('tooltip');
    await expect(tip).toBeVisible();
    const box = (await tip.boundingBox())!;
    expect(box.x, `${await b.getAttribute('aria-label')}`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, `${await b.getAttribute('aria-label')}`).toBeLessThanOrEqual(vw + 0.5);
    await page.keyboard.press('Escape');
  }
});

test('실거래가: 단지를 연 뒤 기간을 바꿔도 화면이 단지로 튀지 않고, 같은 단지를 다시 누르면 다시 내려간다', async ({ page }) => {
  await mockMarket(page);
  await openMarket(page);
  const affordable = page.getByRole('list', { name: '예산 안의 단지' }).getByRole('button').first();
  await affordable.click();
  await expect(page.locator('#complex-card')).toBeInViewport();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole('button', { name: '1년', exact: true }).click();
  await page.getByRole('heading', { name: /최근 1년/ }).waitFor();
  await page.waitForTimeout(600);
  await expect(page.locator('#complex-card')).not.toBeInViewport();
  await affordable.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -400));
  await affordable.click();
  await expect(page.locator('#complex-card')).toBeInViewport();
});

test('실거래가: 같은 단지 매매가 없는 전세는 구 전세가율로 매매가를 어림해 비교한다', async ({ page }) => {
  await mockMarket(page);
  await openMarket(page);
  await page.getByRole('button', { name: /^매수와 비교: 전세단지1 전세/ }).click();
  await expect(page.getByText(/같은 단지 매매가가 없어 구 전세가율 55%로 어림한 매매가 /)).toBeVisible();
  await expect(page.locator('#price')).not.toHaveValue('90,000');
});

test('카카오 지도를 못 불러오면 구별 색칠 지도로 바꾼다', async ({ page }) => {
  await mockMarket(page);
  await page.route('**/api/market/status', (r) => r.fulfill({ json: { available: true, kakaoJsKey: 'test' } }));
  await page.route('https://dapi.kakao.com/**', (r) => r.abort());
  await openMarket(page);
  await expect(page.getByRole('group', { name: '지도 종류' }).getByRole('button', { name: '구별 색칠' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('지도를 불러오지 못했어요')).toBeHidden();
});

test('실거래가: 동 급변·거래량 급증 신호를 보여 준다', async ({ page }) => {
  await mockMarket(page);
  await page.route('**/api/market/11350?**', (r) =>
    r.fulfill({ json: { ...detail('11350'), months: 6, signals: { jumps: [{ dong: '연습동', pct: 7.2, pairs: 6 }], volume: { month: '2026-11', count: 120, mean: 60, z: 2.4 } } } }),
  );
  await openMarket(page);
  await page.locator('svg[aria-label="서울 구 지도"]').getByRole('button', { name: /^노원구/ }).click();
  const note = page.getByRole('note').filter({ hasText: '눈에 띄는 변화' });
  await expect(note.getByText('11월 거래 120건, 평소(월 60건)보다 크게 많아요')).toBeVisible();
  await expect(note.getByText(/연습동 이번 달 \+7\.2% \(같은 단지·면적 6곳\)/)).toBeVisible();
});

test('관심 단지: 담은 지 한 달이 넘으면 같은 기간 예금과 견준다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-10T10:00:00+09:00'));
  await mockMarket(page);
  await page.addInitScript(() =>
    localStorage.setItem(
      'homeready.watch.v1',
      JSON.stringify([{ key: '연습동|푸른숲마을|1995', lawd: '11350', province: 'seoul', district: '노원구', aptName: '푸른숲마을', dong: '연습동', base: { areaM2: 59, median: 50_000, at: '2025-12-10' } }]),
    ),
  );
  await openMarket(page);
  // 1년 연 3.5% 예금 = +3.5%
  await expect(page.getByRole('region', { name: '관심 단지' }).getByText('예금이면 +3.5%')).toBeVisible();
});

test('시세 지도: 계산기의 돌려받을 보증금과 2027 가정 규칙을 그대로 써서 최대 매매가가 계산기와 같다', async ({ page }) => {
  await mockMarket(page);
  await page.addInitScript(() => {
    if (sessionStorage.getItem('e2e.basis')) return;
    sessionStorage.setItem('e2e.basis', '1');
    localStorage.setItem('homeready.calculator.v2', JSON.stringify({ province: 'seoul', district: '노원구', mode: 'reverse', leaseDeposit: 20000, input: { region: 'regulated', owner: 'firstTime', price: 90000, cash: 15000, annualIncome: 9000, ratePct: 4, termYears: 30, rateType: 'mixed', lender: 'bank', creditBalance: 3000, creditRatePct: 5.5, otherAnnualDebt: 0, over85: false } }));
  });
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  // 계산기가 보여 주는 최대 매매가 (보유 현금 1.5억 + 돌려받을 보증금 2억)
  const shown = (await page.getByRole('status').filter({ hasText: '최대 매매가' }).first().innerText()).match(/최대 매매가 ([\d억,만 ]+)원/)![1]!.trim();
  await page.goto('/map');
  await expect(page.getByText(new RegExp(`내 최대 매매가\\(${shown}\\) 이하인 비율`))).toBeVisible();
});

test('시세 지도: 계산기 조건이 없으면 예산 안의 단지·매매가 분포가 "없어요·0만 이하" 대신 조건을 넣으라고 안내한다', async ({ page }) => {
  await mockMarket(page);
  await page.goto('/map');
  await page.getByRole('heading', { name: /최근 6개월/ }).waitFor();
  await expect(page.getByText('계산기에 조건을 넣으면 살 수 있는 가격대를 초록으로 보여 줘요')).toBeVisible();
  await expect(page.getByText(/계산기에 보유 현금과 소득을 넣으면 이 구에서 예산 안에 드는 단지를 골라 줘요/)).toBeVisible();
  await expect(page.getByText(/최대 매매가 0/)).toHaveCount(0);
  await expect(page.getByText(/예산 안에 드는 단지가 없어요/)).toHaveCount(0);
});

test('시세 지도: 소득 0(대출 없이 현금)으로 계산해도 예산 안의 단지를 보여 준다', async ({ page }) => {
  await mockMarket(page);
  await page.addInitScript(() => localStorage.setItem('homeready.calculator.v2', JSON.stringify({ mode: 'reverse', province: 'seoul', district: '노원구', input: { price: 90000, cash: 200000, annualIncome: 0, ratePct: 4, owner: 'noHome', creditBalance: 0 } })));
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  const shown = (await page.getByRole('status').filter({ hasText: '최대 매매가' }).first().innerText()).match(/최대 매매가 ([\d억,만 ]+)원/)![1]!.trim();
  await page.goto('/map');
  await expect(page.getByText(new RegExp(`내 최대 매매가\\(${shown}\\) 이하인 비율`))).toBeVisible();
  await expect(page.getByText(/계산기에 보유 현금과 소득을 넣으면/)).toHaveCount(0);
  await expect(page.getByRole('list', { name: '예산 안의 단지' })).toBeVisible();
});

test('구 시세: 넓은 화면에서는 매매와 전월세 거래가 나란히, 좁은 화면에서는 위아래로', async ({ page }, info) => {
  await mockMarket(page);
  await openMarket(page);
  const sale = page.getByRole('list', { name: '최근 매매 거래 목록' });
  const rent = page.getByRole('list', { name: '최근 전월세 거래 목록' });
  await expect(sale).toBeVisible();
  await expect(rent).toBeVisible();
  const [a, b] = [(await sale.boundingBox())!, (await rent.boundingBox())!];
  if (info.project.name === 'desktop') expect(b.x).toBeGreaterThan(a.x + a.width);
  else expect(b.y).toBeGreaterThan(a.y + a.height);
  // 면적 고르기는 이름을 읽어 주기만 한다
  await expect(page.locator('#market-band')).toHaveAccessibleName('면적');
  await expect(page.locator('#market-band')).toContainText('모든 면적');
});

test('시세 지도: 구별 자료가 늦게 와도 지도와 아래 내용이 밀리지 않는다', async ({ page }) => {
  await mockMarket(page);
  let release = () => {};
  const gate = new Promise<void>((r) => (release = r));
  await page.route('**/api/market/overview?**', async (r) => {
    await gate;
    await r.fallback();
  });
  await openMarket(page);
  const map = page.getByRole('group', { name: '서울 구 지도' });
  const next = page.getByText('서울·경기 전체에서 단지 찾기');
  await expect(page.getByText('서울 25개 구 실거래가를 모으는 중…')).toBeVisible();
  const y = async () => [(await map.boundingBox())!.y, (await next.boundingBox())!.y];
  const [a, b] = await y();
  release();
  await expect(page.getByRole('combobox', { name: '색으로 보기' })).toBeVisible();
  const [c, d] = await y();
  expect(Math.abs(c! - a!)).toBeLessThanOrEqual(2);
  expect(Math.abs(d! - b!)).toBeLessThanOrEqual(24);
});

test('단지 그래프가 열리는 순간에도 화면보다 넓게 그려지지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await mockMarket(page);
  await openMarket(page);
  // 그래프가 붙은 뒤 화면에 그려지는 프레임마다 폭을 적는다
  await page.evaluate(() => {
    const w = window as unknown as { __w: number[] };
    w.__w = [];
    const tick = () => {
      const s = document.querySelector('svg[aria-label*="거래"][aria-label*="건, "]');
      if (s) w.__w.push(Number(s.getAttribute('width')));
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.getByRole('list', { name: '예산 안의 단지' }).getByRole('button').first().click();
  await expect(page.getByRole('img', { name: /㎡ 거래 \d+건/ })).toBeVisible();
  await page.waitForTimeout(200);
  const widths = await page.evaluate(() => (window as unknown as { __w: number[] }).__w);
  expect(widths.length).toBeGreaterThan(0);
  expect(Math.max(...widths)).toBeLessThanOrEqual(402);
});

test('시세 지도: 저장된 조건에 칸이 빠졌거나 관심 단지 하나가 틀려도 화면이 죽지 않고, 계산기와 같은 기본값으로 계산한다', async ({ page }) => {
  await mockMarket(page);
  await page.addInitScript(() => {
    // 예전 버전이 저장한 값처럼 지역·금리 유형이 없다
    localStorage.setItem('homeready.mapBasis.v1', JSON.stringify({ rulesId: 'x', input: { owner: 'firstTime', cash: 30000, annualIncome: 9000, ratePct: 4, termYears: 30 } }));
    const ok = { lawd: '11350', province: 'seoul', district: '노원구', dong: '상계동' };
    localStorage.setItem('homeready.watch.v1', JSON.stringify([{ ...ok, key: 'a', aptName: {} }, { ...ok, key: 'b', aptName: '멀쩡한단지' }]));
    localStorage.setItem('homeready.apt.watch.v1', JSON.stringify([{ id: 'x', name: {}, lat: 37.6, lng: 127 }, 5]));
  });
  await page.goto('/map');
  await expect(page.getByRole('region', { name: '구 시세' })).toBeVisible();
  await expect(page.getByText('멀쩡한단지').first()).toBeVisible();
  await expect(page.getByText(/최대 매매가 \d억[\d,만 ]* 이하/).first()).toBeVisible();
  await expect(page.getByText('문제가 생겼어요')).toHaveCount(0);
});

test('관심 단지: 지도 카드·단지 페이지에서 담은 단지도 구 시세에서 ★로 보이고, 빼면 목록에서도 빠진다', async ({ page }) => {
  await mockMarket(page);
  await page.addInitScript(() => {
    if (!localStorage.getItem('homeready.apt.watch.v1')) localStorage.setItem('homeready.apt.watch.v1', JSON.stringify([{ id: 'a', lawd: '11350', dong: '연습동', jibun: '1', name: '푸른숲마을', lat: 37.6, lng: 127, gu: '노원구' }]));
  });
  await openMarket(page);
  await page.getByRole('searchbox', { name: '단지 찾기', exact: true }).fill('푸른 숲');
  const hit = page.getByRole('list', { name: '찾은 단지' }).getByRole('button', { name: /푸른숲마을/ });
  await hit.focus();
  await page.keyboard.press('Enter');
  // 고르면 초점이 그 카드로 (페이지 맨 위로 떨어지지 않는다)
  await expect(page.locator('#complex-card')).toBeFocused();
  await expect(page.getByRole('heading', { name: /관심 단지 1곳/ })).toBeVisible();
  const star = page.locator('#complex-card').getByRole('button', { name: /관심 단지/ });
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('heading', { name: /관심 단지 \d+곳/ })).toHaveCount(0);
});

test('최근 거래: 면적을 고르면 최근 30건 안이 아니라 그 면적의 거래 전체에서 찾는다', async ({ page }) => {
  await mockMarket(page);
  await openMarket(page);
  const list = page.getByRole('list', { name: '최근 매매 거래 목록' });
  const all = detail('11350').complexes!.flatMap((c) => c.trades).filter((t) => Number(t[1]) > 60 && Number(t[1]) <= 85).length;
  await page.locator('#market-band').click();
  await page.getByRole('option', { name: '60~85㎡' }).click();
  while (await page.getByRole('button', { name: /건 더 보기/ }).first().isVisible().catch(() => false)) await page.getByRole('button', { name: /건 더 보기/ }).first().click();
  await expect(list.getByRole('listitem')).toHaveCount(Math.min(30, all));
});

test('구별 색칠: 구 시세에서 다른 시·도의 구를 고르면 지도도 그 지역으로 바뀌고, 전세가율에는 면적 고르기가 없다', async ({ page }) => {
  await mockMarket(page);
  await openMarket(page);
  await page.getByRole('button', { name: '경기 규제지역' }).click();
  await expect(page.locator('svg[aria-label="경기 규제지역 지도"]')).toBeVisible();
  await page.locator('#market-gu').click();
  await page.getByRole('option', { name: /송파구/ }).click();
  await expect(page.locator('svg[aria-label="서울 구 지도"]')).toBeVisible();
  await expect(page.locator('#market-map-band')).toBeVisible();
  await page.locator('#market-color').click();
  await page.getByRole('option', { name: '전세가율' }).click();
  await expect(page.locator('#market-map-band')).toHaveCount(0);
});

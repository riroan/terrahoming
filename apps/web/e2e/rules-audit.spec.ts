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
  await expect(page.getByText('집값이 8억을 넘어 적용되지 않았어요.')).toBeVisible();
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
  await expect(didimdol).toContainText('수도권 아파트는 최우선변제금 5,500만을 빼요. 빌라·단독이면 최대 2억 8,000만이에요.');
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

test('얼마짜리까지 되나: 정책대출이면 더 비싼 집도 된다고 알리고, 누르면 전체를 그 대출로 계산한다', async ({ page }) => {
  await open(page, { cash: 15000, annualIncome: 6000, ratePct: 4.5 }, { mode: 'reverse' });
  const tip = page.getByText(/보금자리론으로는 최대 4억 [\d,]+만 집까지 살 수 있어요/);
  await expect(tip).toBeVisible();
  await tip.getByRole('button', { name: '이 대출로 계산' }).click();
  await expect(page.getByText('보금자리론으로 계산 중')).toBeVisible();
  await expect(tip).toHaveCount(0);
  await expect(page.locator('#rate')).toHaveValue('5');
  // 새로고침해도 남고, 은행 주담대로 돌아가면 넣어 둔 금리가 그대로다
  await page.reload();
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(page.getByText('보금자리론으로 계산 중')).toBeVisible();
  await page.getByRole('button', { name: '은행 주담대로 보기' }).click();
  await expect(tip).toBeVisible();
  await expect(page.locator('#rate')).toHaveValue('4.5');
});

test('정책대출 탭에서 고르면 상환 계획·결과가 그 대출이고, 자격을 잃으면 까닭을 알린다', async ({ page }) => {
  await open(page, { price: 45000, cash: 20000, annualIncome: 6000, ratePct: 4.5 }, {}, 'policy');
  const card = page.getByRole('tabpanel').locator('li').filter({ hasText: '한국주택금융공사' });
  await card.getByRole('button', { name: '이 대출로 계산', exact: true }).click();
  await expect(card.getByText('이 대출로 계산 중')).toBeVisible();
  await expect(page.getByText('4억 5,000만 집, 살 수 있어요')).toBeVisible();
  await page.locator('#price').fill('61000');
  await expect(page.getByText(/지금 조건으로는 보금자리론을 받을 수 없어요\. 집값이 6억원을 .+ 넘어요\./).first()).toBeVisible();
  await page.getByRole('button', { name: '은행 주담대로 보기' }).first().click();
  await expect(page.getByText(/지금 조건으로는 보금자리론을 받을 수 없어요/)).toHaveCount(0);
});

test('정책대출로 저장한 조건을 불러오면 그 대출로, 은행 주담대 금리는 저장한 값으로 돌아온다', async ({ page }) => {
  await open(page, { price: 45000, cash: 20000, annualIncome: 6000, ratePct: 4.5 }, { policy: { id: 'bogeumjari', ratePct: 4.9 } }, 'compare');
  await page.getByRole('button', { name: '비교에 추가' }).last().click();
  await page.getByRole('button', { name: '은행 주담대로 보기' }).click();
  await page.locator('#rate').fill('6');
  await page.getByRole('tabpanel').getByRole('button', { name: '비교에 추가' }).click();
  await expect(page.getByRole('row', { name: /^대출 보금자리론 은행 주담대/ })).toBeVisible();
  await page.getByRole('tabpanel').getByRole('button', { name: /불러오기/ }).first().click();
  await expect(page.getByText('보금자리론으로 계산 중')).toBeVisible();
  await expect(page.locator('#rate')).toHaveValue('4.9');
  await page.getByRole('button', { name: '은행 주담대로 보기' }).click();
  await expect(page.locator('#rate')).toHaveValue('4.5');
});

test('저축 로드맵: 정책대출이면 더 빨리 살 수 있다고 알리고, 소득이 올라 우대가 빠지는 때도 알린다', async ({ page }) => {
  await open(page, { price: 45000, cash: 10000, annualIncome: 6000, ratePct: 4.5 }, {}, 'savings');
  const panel = page.getByRole('tabpanel');
  await expect(panel.getByText(/보금자리론으로 사면 \d{4}년 \d+월에 살 수 있어요 \(.+ 빨라요\)/)).toBeVisible();
  await expect(panel.getByText(/우대가 빠진다고 봤어요/)).toHaveCount(0);
  await page.getByRole('checkbox', { name: /무주택 세대주, 부부합산/ }).check();
  await page.locator('#price').fill('75000');
  await page.locator('#income').fill('9000');
  await expect(panel.getByText('2027년 12월부터는 소득이 9,000만을 넘어 LTV 60% 우대가 빠진다고 봤어요.')).toBeVisible();
});

test('소형 빌라를 켠 채 다른 집을 불러오면 꺼진다', async ({ page }) => {
  await open(page, { owner: 'firstTime', price: 50000, smallHome: true, interior: 'partial' });
  await expect(page.getByRole('checkbox', { name: /전용 60㎡ 이하 빌라/ })).toBeChecked();
  await page.goto('/?x=1#price=45000&area=59.9&name=%EC%83%81%EA%B3%84');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect(page.locator('#price')).toHaveValue('45,000');
  await expect(page.getByRole('checkbox', { name: /전용 60㎡ 이하 빌라/ })).not.toBeChecked();
});

test('협상 포인트: 소득이 낮으면 3억 이하로 맞출 때 디딤돌 한도가 는다고 알린다', async ({ page }) => {
  await open(page, { price: 30100, cash: 20000, annualIncome: 4000 }, { household: { newlywed: false, newborn: false, dualIncome: false, netAssets: 20000 } });
  await expect(page.getByText(/협상 포인트: 100만 낮춰 3억 이하로 맞추면 디딤돌 대출 한도가 4,500만 늘어요/)).toBeVisible();
});

test('정책대출 금리: 비우면 계산을 멈추고, 직접 넣은 값은 다른 집값을 눌러도 남는다', async ({ page }) => {
  await open(page, { price: 50000, cash: 20000, annualIncome: 7000, ratePct: 4.5 }, { policy: { id: 'bogeumjari' } }, 'policy');
  const rate = page.locator('#rate');
  await expect(rate).toHaveValue('5');
  await rate.fill('');
  await rate.blur();
  await expect(page.getByRole('button', { name: '정책대출 금리 넣기' })).toBeVisible();
  await rate.fill('4');
  await expect(page.getByText('보금자리론으로 계산 중')).toBeVisible();
  const card = page.getByRole('tabpanel').locator('li').filter({ hasText: '한국주택금융공사' });
  await expect(card.getByText(/연 4% 30년/)).toBeVisible();
  await card.getByRole('button', { name: /최대 .+ 이 값으로 계산/ }).click();
  await expect(rate).toHaveValue('4');
});

test('정책대출로 저장한 조건: 순자산을 넣지 않았으면 불러와도 현금을 따라간다', async ({ page }) => {
  await open(page, { price: 85000, cash: 40000, annualIncome: 12000, ratePct: 4.5 }, { policy: { id: 'newborn' }, household: { newborn: true, netAssets: null } }, 'compare');
  await page.getByRole('tabpanel').getByRole('button', { name: '비교에 추가' }).click();
  await page.getByRole('tabpanel').getByRole('button', { name: /불러오기/ }).first().click();
  await page.locator('#cash').fill('55000');
  await expect(page.getByText(/순자산이 5억 1,100만원을 .+ 넘어요/).first()).toBeVisible();
});

test('정책대출: 저축하는 사이 자격을 잃으면 은행 주담대로 잇고 알린다', async ({ page }) => {
  await open(page, { price: 60000, cash: 15000, annualIncome: 7000, ratePct: 4.5 }, { policy: { id: 'bogeumjari' } }, 'savings');
  await expect(page.getByText(/부터는 보금자리론을 받을 수 없어 은행 주담대로 계산했어요 \(집값이 6억원을 넘어요/)).toBeVisible();
});

test('기금 대출이면 매수 절차에 1개월 전입을 적는다', async ({ page }) => {
  await open(page, { price: 42000, cash: 20000, annualIncome: 6000, ratePct: 4.5 }, { policy: { id: 'didimdol' } }, 'checklist');
  await expect(page.getByText('디딤돌 대출 전입 의무')).toBeVisible();
  await expect(page.getByText('주담대 전입 의무')).toHaveCount(0);
});

test('월 상환 상한이 있으면 정책대출 안내의 최대 집값도 상한을 지키고, 눌러도 그대로다', async ({ page }) => {
  await open(page, { cash: 20000, annualIncome: 7000, ratePct: 4.5, maxMonthlyPayment: 100, owner: 'noHome' }, { mode: 'reverse' }, 'policy');
  const card = page.getByRole('tabpanel').locator('li').filter({ hasText: '한국주택금융공사' });
  const text = (await card.getByRole('button', { name: /최대 .+ 이 값으로 계산/ }).innerText()).match(/최대 (.+) 집까지/)![1]!;
  await card.getByRole('button', { name: /최대 .+ 이 값으로 계산/ }).click();
  await expect(page.getByText(`${text} 집, 살 수 있어요`)).toBeVisible();
});

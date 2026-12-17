import { expect, test } from '@playwright/test';
import { mockMarket } from './fixtures/market';

const findOverflow = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    // 부모 상자 밖으로 삐져나온 요소 (가로 스크롤 영역, 그래프, 절대 위치·화면 낭독기 전용은 뺀다)
    const skip = (e: Element) => {
      if (e.closest('svg') || e.closest('.sr-only')) return true;
      const cs = getComputedStyle(e);
      return cs.position === 'absolute' || cs.position === 'fixed';
    };
    const out: string[] = [];
    for (const e of document.querySelectorAll('main *')) {
      const p = e.parentElement;
      if (!p || skip(e) || /auto|scroll/.test(getComputedStyle(p).overflowX)) continue;
      const r = e.getBoundingClientRect();
      const pr = p.getBoundingClientRect();
      if (r.width === 0 || pr.width === 0) continue;
      if (r.right > pr.right + 1 || r.left < pr.left - 1) out.push(`${e.tagName} "${(e.textContent ?? '').trim().slice(0, 20)}" +${Math.round(r.right - pr.right)}px`);
      // 상자는 그대로인데 글자가 상자 밖으로 넘친 경우 (줄바꿈 금지 글자 등)
      const cs = getComputedStyle(e);
      if (e.clientWidth > 0 && cs.overflowX === 'visible' && e.scrollWidth > e.clientWidth + 1)
        out.push(`${e.tagName} "${(e.textContent ?? '').trim().slice(0, 20)}" 글자 넘침 +${e.scrollWidth - e.clientWidth}px`);
    }
    return out;
  });

// 홈 화면에 추가한 PWA에서 본문 폭이 300px 안팎까지 좁아진다. 모든 탭이 가로로 넘치지 않아야 한다
test('좁은 화면(320px)에서 모든 탭이 가로로 넘치지 않는다', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone');
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 320, height: 800 });
  await mockMarket(page);
  await page.addInitScript(() => localStorage.setItem('homeready.calculator.v2', '{}'));
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  const groups = page.getByLabel('도구 묶음').getByRole('button');
  const problems: string[] = [];
  for (let g = 0; g < (await groups.count()); g++) {
    await groups.nth(g).click();
    const tabs = page.getByRole('tab');
    for (let t = 0; t < (await tabs.count()); t++) {
      await tabs.nth(t).click();
      const over = await findOverflow(page);
      if (over.length) problems.push(`${await tabs.nth(t).innerText()}: ${over.slice(0, 3).join(', ')}`);
    }
  }
  // 맨 위 '살까 말까' 탭도 같은 기준
  await page.goto('/decide');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  {
    const over = await findOverflow(page);
    if (over.length) problems.push(`살까 말까: ${over.slice(0, 3).join(', ')}`);
  }
  // 시세 지도 (테스트에는 카카오 키가 없어 구별 색칠 지도): 구 시세에서 단지 하나를 열고 월세만 보기로 바꾼 상태까지
  await page.goto('/map');
  await page.getByRole('heading', { name: /최근 6개월/ }).waitFor();
  await page.getByRole('list', { name: '찾은 단지' }).getByRole('button').first().click();
  await page.getByRole('group', { name: '전월세 종류' }).getByRole('button', { name: '월세' }).click();
  {
    const over = await findOverflow(page);
    if (over.length) problems.push(`시세 지도: ${over.slice(0, 3).join(', ')}`);
  }
  expect(problems).toEqual([]);
});

test('시세 지도: 좁은 휴대폰(320px)에서 집 종류·지도 종류·지역 토글이 넘치지 않는다', async ({ page }) => {
  // 카카오 키는 있지만 SDK를 못 불러와 구별 색칠 지도로 (지도 종류 토글도 보인다)
  await page.route('**/api/market/status', (r) => r.fulfill({ json: { available: true, kakaoJsKey: 'test' } }));
  await page.route('https://dapi.kakao.com/**', (r) => r.abort());
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/map');
  await expect(page.getByRole('group', { name: '지도 종류' }).getByRole('button', { name: '구별 색칠' })).toHaveAttribute('aria-pressed', 'true');
  const over = await findOverflow(page);
  expect(over).toEqual([]);
});

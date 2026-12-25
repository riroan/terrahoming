import { expect, test } from '@playwright/test';

for (const back of [true, false]) {
  test(`새 버전이 배포돼 옛 파일이 없어지면 ${back ? '화면을 한 번 새로 열어 이어 간다' : '그래도 안 되면 끝없이 새로 열지 않는다'}`, async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    let gone = true;
    let docs = 0;
    let missed = 0;
    await page.route('**/_next/static/**/*.js', (r) => {
      if (!gone) return r.continue();
      missed += 1;
      return r.fulfill({ status: 404, body: '' });
    });
    page.on('request', (r) => {
      if (!r.isNavigationRequest()) return;
      docs += 1;
      if (back) gone = false;
    });
    await page.getByRole('button', { name: /메뉴|열기/ }).first().click();
    // 지도 코드는 첫 화면에 들어 있지 않아 반드시 새로 받는다 ('살까 말까'는 번들 나누기에 따라 이미 받아 둔 것일 수 있다)
    await page.getByRole('link', { name: /시세 지도/ }).first().click();
    if (back) {
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(/지도/);
    } else {
      await expect.poll(() => docs).toBe(1);
      await page.waitForTimeout(1500);
    }
    expect(missed).toBeGreaterThan(0);
    expect(docs).toBe(1);
  });
}

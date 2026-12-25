import { expect, test } from '@playwright/test';

for (const back of [true, false]) {
  test(`새 버전이 배포돼 옛 파일이 없어지면 ${back ? '화면을 한 번 새로 열어 이어 간다' : '그래도 안 되면 끝없이 새로 열지 않는다'}`, async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    let gone = true;
    let docs = 0;
    await page.route('**/_next/static/**/*.js', (r) => (gone ? r.fulfill({ status: 404, body: '' }) : r.continue()));
    page.on('request', (r) => {
      if (!r.isNavigationRequest()) return;
      docs += 1;
      if (back) gone = false;
    });
    await page.getByRole('button', { name: /메뉴|열기/ }).first().click();
    await page.getByRole('link', { name: /살까 말까/ }).first().click();
    if (back) {
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('살까, 빌려 살까');
    } else {
      await expect.poll(() => docs).toBe(1);
      await page.waitForTimeout(1500);
    }
    expect(docs).toBe(1);
  });
}

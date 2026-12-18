import { expect, test } from '@playwright/test';

test('로그인 안 했으면 내 데이터에 Google 로그인 링크', async ({ page }) => {
  await page.route('**/api/auth/me', (r) => r.fulfill({ json: { user: null } }));
  await page.goto('/');
  await expect(page.locator('#my-data').getByRole('link', { name: 'Google로 로그인' })).toHaveAttribute('href', '/api/auth/google');
});

test('로그인했으면 이메일과 로그아웃', async ({ page }) => {
  let loggedIn = true;
  await page.route('**/api/auth/me', (r) =>
    r.fulfill({ json: r.request().method() === 'DELETE' ? { ok: true } : { user: loggedIn ? { email: 'me@example.com', name: null } : null } }),
  );
  await page.goto('/');
  const footer = page.locator('#my-data');
  await expect(footer.getByText('me@example.com')).toBeVisible();
  loggedIn = false;
  await footer.getByRole('button', { name: '로그아웃' }).click();
  await expect(footer.getByRole('link', { name: 'Google로 로그인' })).toBeVisible();
});

test('state가 안 맞는 콜백은 로그인하지 않고 실패를 알린다', async ({ page, request }) => {
  const res = await request.get('/api/auth/google/callback?code=x&state=forged', { maxRedirects: 0 });
  expect(res.status()).toBe(307);
  expect(res.headers()['location']).toMatch(/\/\?login=failed#my-data$/);
  expect(res.headers()['set-cookie'] ?? '').not.toContain('homeready_session=');

  await page.route('**/api/auth/me', (r) => r.fulfill({ json: { user: null } }));
  await page.goto('/?login=failed#my-data');
  await expect(page.locator('#my-data').getByRole('alert')).toHaveText('로그인하지 못했어요. 다시 해 주세요');
});

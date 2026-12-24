import { expect, test } from '@playwright/test';

// e2e 서버에는 GOOGLE_CLIENT_ID 가 없어 로그인을 요구하지 않는다 (proxy.ts). 요구하는 쪽은 배포 뒤 실제 사이트로 확인

test('로그인했으면 내 데이터에 이메일, 로그아웃하면 로그인 화면으로', async ({ page }) => {
  await page.route('**/api/auth/me', (r) =>
    r.fulfill({ json: r.request().method() === 'DELETE' ? { ok: true } : { user: { email: 'me@example.com', name: null } } }),
  );
  await page.goto('/');
  const footer = page.locator('#my-data');
  await expect(footer.getByText('me@example.com')).toBeVisible();
  await footer.getByRole('button', { name: '로그아웃' }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test('로그인 화면: Google 버튼은 보던 화면(next)을 넘긴다', async ({ page }) => {
  await page.goto('/login?next=%2Fmap%3Fgu%3D11680');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('이 집, 내가 살 수 있을까');
  await expect(page.getByRole('link', { name: 'Google로 로그인' })).toHaveAttribute('href', '/api/auth/google?next=%2Fmap%3Fgu%3D11680');
  await expect(page.getByText('로그인하지 못했어요')).toHaveCount(0);
});

test('state가 안 맞는 콜백은 로그인하지 않고 로그인 화면에 실패를 알린다', async ({ page, request }) => {
  const res = await request.get('/api/auth/google/callback?code=x&state=forged', { maxRedirects: 0 });
  expect(res.status()).toBe(307);
  expect(res.headers()['location']).toMatch(/\/login\?error=1$/);
  expect(res.headers()['set-cookie'] ?? '').not.toContain('homeready_session=');

  await page.goto('/login?error=1');
  await expect(page.getByText('로그인하지 못했어요. 다시 해 주세요.')).toBeVisible();
});

test('열어 둔 채 세션이 끝나 API가 401이면 로그인 화면으로, 로그인 뒤 보던 화면으로', async ({ page }) => {
  await page.route('**/api/market/status', (r) => r.fulfill({ status: 401, json: { error: 'login_required' } }));
  await page.goto('/map?gu=11680');
  await expect(page).toHaveURL(/\/login\?next=%2Fmap%3Fgu%3D11680$/);
  await expect(page.getByRole('link', { name: 'Google로 로그인' })).toHaveAttribute('href', '/api/auth/google?next=%2Fmap%3Fgu%3D11680');
});

test('다른 이유의 401(예: 로그인 왕복)은 화면을 옮기지 않는다', async ({ page }) => {
  await page.route('**/api/market/status', (r) => r.fulfill({ status: 401, json: { error: 'nope' } }));
  await page.goto('/map');
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/map$/);
});

test('Google 화면에서 취소해도 보던 화면(next)을 잊지 않는다', async ({ request }) => {
  const go = async (next: string) => (await request.get('/api/auth/google/callback?error=access_denied&state=s', { maxRedirects: 0, headers: { cookie: `homeready_google_state=s; homeready_next=${encodeURIComponent(next)}` } })).headers()['location'];
  expect(await go('/map?gu=11680')).toMatch(/\/login\?error=1&next=%2Fmap%3Fgu%3D11680$/);
  expect(await go('//evil.com')).toMatch(/\/login\?error=1$/);
});

test('로그인 콜백은 꾸민 X-Forwarded-Host로도 다른 사이트에 보내지 않는다', async ({ request }) => {
  const res = await request.get('/api/auth/google/callback?error=access_denied&state=s', { maxRedirects: 0, headers: { 'x-forwarded-host': 'evil.com', cookie: 'homeready_google_state=s' } });
  expect(res.status()).toBe(307);
  expect(res.headers()['location']).toBe('/login?error=1');
});

test('로그인 화면의 공유 미리보기 이미지는 접속한 주소로 나간다', async ({ request }) => {
  const image = async (headers: Record<string, string>) =>
    /property="og:image" content="([^"]+)"/.exec(await (await request.get('/login', { headers })).text())?.[1];
  expect(await image({ 'x-forwarded-host': 'home.example.com', 'x-forwarded-proto': 'https' })).toMatch(/^https:\/\/home\.example\.com\/opengraph-image/);
  // 주소가 될 수 없는 값이 와도 화면은 뜬다
  expect((await request.get('/login', { headers: { 'x-forwarded-host': 'a b' } })).status()).toBe(200);
});

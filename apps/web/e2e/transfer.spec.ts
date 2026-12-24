import { expect, test, type Page } from '@playwright/test';

/** 서버 대신 암호문을 맡아 두는 가짜 /api/transfer */
function fakeServer() {
  const store = new Map<string, string>();
  const bodies: string[] = [];
  const attach = (page: Page) =>
    page.route('**/api/transfer**', (r) => {
      if (r.request().method() === 'POST') {
        const body = r.request().postData() ?? '';
        bodies.push(body);
        const id = 'A'.repeat(21) + String(store.size);
        store.set(id, (JSON.parse(body) as { data: string }).data);
        return r.fulfill({ json: { id, hours: 24 } });
      }
      const id = new URL(r.request().url()).searchParams.get('id') ?? '';
      const data = store.get(id);
      return data ? r.fulfill({ json: { data } }) : r.fulfill({ status: 404, json: { error: 'not_found' } });
    });
  return { attach, bodies };
}

test('링크로 옮기기: 암호화해 맡기고, 다른 기기에서 링크를 열면 그대로 가져온다', async ({ browser }) => {
  const server = fakeServer();
  const a = await (await browser.newContext()).newPage();
  await server.attach(a);
  await a.addInitScript(() => {
    if (!localStorage.getItem('homeready.calculator.v2')) localStorage.setItem('homeready.calculator.v2', JSON.stringify({ input: { price: 123456 } }));
  });
  await a.goto('/');
  await a.locator('[data-ready]').waitFor({ state: 'attached' });
  await a.getByRole('button', { name: '링크로 옮기기' }).click();
  const link = await a.locator('#transfer-link').inputValue();
  expect(link).toMatch(/\/#t=[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/);
  // 서버로 가는 건 암호문뿐: 입력값도, 키도 없다
  const key = link.split('.').pop()!;
  expect(server.bodies[0]).not.toContain('123456');
  expect(server.bodies[0]).not.toContain(key);

  const b = await (await browser.newContext()).newPage();
  await server.attach(b);
  b.on('dialog', (d) => void d.accept());
  await b.goto(link.replace(/^https?:\/\/[^/]+/, ''));
  // 가져온 뒤 다시 불러오므로, 그사이에는 읽기가 실패할 수 있다
  await expect.poll(() => b.evaluate(() => JSON.parse(localStorage.getItem('homeready.calculator.v2') ?? '{}')?.input?.price).catch(() => null)).toBe(123456);
  await b.locator('[data-ready]').waitFor({ state: 'attached' });
  // 링크의 키는 주소에서 지운다
  expect(b.url()).not.toContain('#t=');
});

test('링크로 옮기기: 만료됐거나 키가 틀리면 알리고 아무것도 바꾸지 않는다', async ({ page }) => {
  const server = fakeServer();
  await server.attach(page);
  let asked = false;
  page.on('dialog', (d) => {
    asked = true;
    void d.dismiss();
  });
  await page.goto(`/#t=${'B'.repeat(22)}.${'C'.repeat(43)}`);
  await expect(page.getByText('옮기기 링크가 만료됐거나 잘못됐어요.')).toBeVisible();
  expect(asked).toBe(false);
});

test('링크로 옮기기: 서버에 맡길 곳(DB)이 없으면 파일로 안내', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  await page.getByRole('button', { name: '링크로 옮기기' }).click();
  await expect(page.getByText('지금은 링크로 옮길 수 없어요. 파일로 내보내 주세요.')).toBeVisible();
});

test('링크로 옮기기: 로그인 화면을 거쳐도(#t=…가 로그인 화면에 붙어 와도) 로그인 뒤 가져오고, 키는 서버로 가지 않는다', async ({ browser }) => {
  const server = fakeServer();
  const a = await (await browser.newContext()).newPage();
  await server.attach(a);
  await a.addInitScript(() => {
    if (!localStorage.getItem('homeready.calculator.v2')) localStorage.setItem('homeready.calculator.v2', JSON.stringify({ input: { price: 123456 } }));
  });
  await a.goto('/');
  await a.locator('[data-ready]').waitFor({ state: 'attached' });
  await a.getByRole('button', { name: '링크로 옮기기' }).click();
  const link = await a.locator('#transfer-link').inputValue();
  const hash = link.slice(link.indexOf('#'));
  const key = hash.split('.').pop()!;

  const b = await (await browser.newContext()).newPage();
  await server.attach(b);
  const sent: string[] = [];
  b.on('request', (r) => sent.push(r.url() + (r.postData() ?? '')));
  b.on('dialog', (d) => void d.accept());
  // 로그인 화면으로 넘어온 모습: 브라우저가 리디렉션에 #t=…를 붙여 준다
  await b.goto('/login' + hash);
  await expect.poll(() => b.url()).not.toContain('#t=');
  // Google로 다녀와 계산기로 돌아온 모습
  await b.goto('/');
  await expect.poll(() => b.evaluate(() => JSON.parse(localStorage.getItem('homeready.calculator.v2') ?? '{}')?.input?.price).catch(() => null)).toBe(123456);
  expect(sent.some((s) => s.includes(key))).toBe(false);
  // 한 번 쓰면 맡겨 둔 링크는 지운다 (가져온 뒤 다시 불러오므로 그사이 읽기가 실패할 수 있다)
  await b.locator('[data-ready]').waitFor({ state: 'attached' });
  await expect.poll(() => b.evaluate(() => sessionStorage.getItem('homeready.pendingHash')).catch(() => 'reloading')).toBeNull();
});

test('링크로 옮기기: 이미 열어 둔 화면에 붙여 넣어도 받고, 일부가 빠졌거나 연결이 안 되면 그렇다고 알린다', async ({ page }) => {
  const server = fakeServer();
  await server.attach(page);
  await page.goto('/');
  await page.locator('[data-ready]').waitFor({ state: 'attached' });
  const paste = (h: string) => page.evaluate((x) => { window.location.hash = x; }, h);
  await paste(`#t=${'B'.repeat(22)}.${'C'.repeat(40)}`);
  await expect(page.getByText('옮기기 링크의 일부가 빠졌어요.')).toBeVisible();
  await expect.poll(() => page.url()).not.toContain('#t=');
  await page.route('**/api/transfer**', (r) => r.fulfill({ status: 503, json: { error: 'db' } }));
  await paste(`#t=${'B'.repeat(22)}.${'C'.repeat(43)}`);
  await expect(page.getByText('잠시 뒤 같은 링크를 다시 여세요.')).toBeVisible();
});

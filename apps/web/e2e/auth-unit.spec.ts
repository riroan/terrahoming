import { expect, test } from '@playwright/test';
import { safeNext } from '../lib/auth';
import { clampMonths } from '../lib/molit';
import { allow, clientIp, oneHost } from '../lib/rateLimit';
import { config } from '../proxy';

// 로그인 뒤 돌아갈 주소(next)는 같은 사이트 안 경로만 (다른 사이트로 보내는 open redirect를 막는다)
test('safeNext: 같은 사이트 경로만 받고 나머지는 / 로', ({}, info) => {
  test.skip(info.project.name !== 'desktop');
  for (const ok of ['/', '/map', '/map?gu=11680', '/decide#x', '/complex?name=%EA%B0%80']) expect(safeNext(ok)).toBe(ok);
  for (const bad of [null, undefined, '', 'map', 'https://evil.com', '//evil.com', '/\\evil.com', '\\\\evil.com', '/%0d%0aSet-Cookie:x', '/\u0000x', '/\tx', 'javascript:alert(1)', '///evil.com', '/.//evil.com', '/x/..//evil.com'])
    expect(safeNext(bad as string | null | undefined), String(bad)).toBe(bad === '/%0d%0aSet-Cookie:x' ? bad : '/');
});

test('로그인 관문(proxy): 화면·시세 API는 막고, 자기 방식으로 막는 곳과 로그인 전에 필요한 것은 지나간다', ({}, info) => {
  test.skip(info.project.name !== 'desktop');
  const guarded = (p: string) => new RegExp(`^${config.matcher[0]}$`).test(p);
  for (const p of ['/', '/map', '/decide', '/complex', '/api/market/status', '/api/market/11680', '/api/moneger', '/api/transfer']) expect(guarded(p), p).toBe(true);
  // /api/usage: 보기는 USAGE_TOKEN으로 따로 막는다. 관문에 걸리면 운영자가 토큰을 넣어도 401이었다
  for (const p of ['/login', '/api/auth/me', '/api/auth/google/callback', '/api/usage', '/api/health/data', '/healthz', '/sw.js', '/icon-192.png', '/robots.txt', '/fonts/noto-sans-kr/000.woff2']) expect(guarded(p), p).toBe(false);
});

test('개월 수는 1~12 정수로만: 소수로 값마다 무거운 계산과 캐시를 새로 만들게 하지 못한다', ({}, info) => {
  test.skip(info.project.name !== 'desktop');
  for (const [v, want] of [['3', 3], ['3.0001', 3], ['11.4', 11], ['0', 3], ['-5', 1], ['1e9', 12], ['Infinity', 12], ['NaN', 3], ['x', 3], [null, 3]] as const) expect(clampMonths(v, 3), String(v)).toBe(want);
});

test('횟수 제한: 창 안에서만 세고, IPv6는 한 집(/64)을 하나로 본다', ({}, info) => {
  test.skip(info.project.name !== 'desktop');
  const t = 1_000_000;
  expect([1, 2, 3].map(() => allow('t1', 'a', 2, 1000, t))).toEqual([true, true, false]);
  expect(allow('t1', 'b', 2, 1000, t)).toBe(true);
  expect(allow('t1', 'a', 2, 1000, t + 1000)).toBe(true);
  // 주소를 많이 바꿔도 상한까지만 기억하고 느려지지 않는다
  const began = process.cpuUsage(); // 벽시계로 재면 다른 검사가 바쁠 때 틀린다
  for (let i = 0; i < 50_000; i++) allow('t2', `k${i}`, 1, 1000, t);
  expect(process.cpuUsage(began).user / 1000).toBeLessThan(2_000);
  expect(allow('t2', 'k49999', 1, 1000, t)).toBe(false);
  expect(oneHost('2001:db8:1:2:3:4:5:6')).toBe(oneHost('2001:0db8:1:2::9'));
  expect(oneHost('2001:db8:1:2::1')).not.toBe(oneHost('2001:db8:1:3::1'));
  expect(oneHost('::1')).toBe('0:0:0:0');
  expect(oneHost('::ffff:1.2.3.4')).toBe('::ffff:1.2.3.4');
  // 보낸 쪽이 꾸밀 수 있는 앞 값은 쓰지 않는다
  expect(clientIp(new Request('http://x', { headers: { 'x-forwarded-for': '6.6.6.6, 1.2.3.4' } }))).toBe('1.2.3.4');
});

import { expect, test } from '@playwright/test';
import { safeNext } from '../lib/auth';
import { config } from '../proxy';

// 로그인 뒤 돌아갈 주소(next)는 같은 사이트 안 경로만 (다른 사이트로 보내는 open redirect를 막는다)
test('safeNext: 같은 사이트 경로만 받고 나머지는 / 로', ({}, info) => {
  test.skip(info.project.name !== 'desktop');
  for (const ok of ['/', '/map', '/map?gu=11680', '/decide#x', '/complex?name=%EA%B0%80']) expect(safeNext(ok)).toBe(ok);
  for (const bad of [null, undefined, '', 'map', 'https://evil.com', '//evil.com', '/\\evil.com', '\\\\evil.com', '/%0d%0aSet-Cookie:x', '/\u0000x', '/\tx', 'javascript:alert(1)', '///evil.com'])
    expect(safeNext(bad as string | null | undefined), String(bad)).toBe(bad === '/%0d%0aSet-Cookie:x' ? bad : '/');
});

test('로그인 관문(proxy): 화면·시세 API는 막고, 자기 방식으로 막는 곳과 로그인 전에 필요한 것은 지나간다', ({}, info) => {
  test.skip(info.project.name !== 'desktop');
  const guarded = (p: string) => new RegExp(`^${config.matcher[0]}$`).test(p);
  for (const p of ['/', '/map', '/decide', '/complex', '/api/market/status', '/api/market/11680', '/api/moneger', '/api/transfer']) expect(guarded(p), p).toBe(true);
  // /api/usage: 보기는 USAGE_TOKEN으로 따로 막는다. 관문에 걸리면 운영자가 토큰을 넣어도 401이었다
  for (const p of ['/login', '/api/auth/me', '/api/auth/google/callback', '/api/usage', '/api/health/data', '/healthz', '/sw.js', '/icon-192.png', '/robots.txt', '/fonts/noto-sans-kr/000.woff2']) expect(guarded(p), p).toBe(false);
});

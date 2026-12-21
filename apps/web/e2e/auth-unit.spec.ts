import { expect, test } from '@playwright/test';
import { safeNext } from '../lib/auth';

// 로그인 뒤 돌아갈 주소(next)는 같은 사이트 안 경로만 (다른 사이트로 보내는 open redirect를 막는다)
test('safeNext: 같은 사이트 경로만 받고 나머지는 / 로', ({}, info) => {
  test.skip(info.project.name !== 'desktop');
  for (const ok of ['/', '/map', '/map?gu=11680', '/decide#x', '/complex?name=%EA%B0%80']) expect(safeNext(ok)).toBe(ok);
  for (const bad of [null, undefined, '', 'map', 'https://evil.com', '//evil.com', '/\\evil.com', '\\\\evil.com', '/%0d%0aSet-Cookie:x', '/\u0000x', '/\tx', 'javascript:alert(1)', '///evil.com'])
    expect(safeNext(bad as string | null | undefined), String(bad)).toBe(bad === '/%0d%0aSet-Cookie:x' ? bad : '/');
});

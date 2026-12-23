import { expect, test } from '@playwright/test';
import { readBody } from '../lib/readBody';

// 화면 없이 함수만
test('요청 본문: 한도까지만 읽고, 넘으면 남은 것을 받지 않고 멈춘다', async ({}, info) => {
  test.skip(info.project.name !== 'desktop');
  const post = (body: BodyInit, headers: Record<string, string> = {}) => new Request('http://x', { method: 'POST', body, headers, duplex: 'half' } as RequestInit);
  expect(await readBody(post('{"가":1}'), 100)).toBe('{"가":1}');
  expect(await readBody(post('a'.repeat(100)), 100)).toBe('a'.repeat(100));
  expect(await readBody(post('a'.repeat(101)), 100)).toBeNull();
  expect(await readBody(new Request('http://x', { method: 'POST' }), 100)).toBe('');
  // 길이를 숨긴 끝없는 본문: 몇 조각만 읽고 끊는다
  let sent = 0;
  let cancelled = false;
  const endless = new ReadableStream<Uint8Array>({
    pull(c) {
      sent++;
      c.enqueue(new Uint8Array(60));
    },
    cancel() {
      cancelled = true;
    },
  });
  expect(await readBody(post(endless), 100)).toBeNull();
  expect(cancelled).toBe(true);
  expect(sent).toBeLessThan(6);
});

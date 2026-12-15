/**
 * Response.json + content-type. 압축은 Next에 맡긴다.
 * (예전 Next 16.2는 라우트 핸들러 응답을 압축하지 않아 여기서 gzip했는데, 16.4부터 Next가 압축해서
 * 두 번 압축된 응답을 브라우저가 한 번만 풀어 지도·실거래가 자료가 깨졌다.)
 */
export function json(_req: Request, body: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set('content-type', 'application/json');
  return new Response(JSON.stringify(body), { ...init, headers });
}

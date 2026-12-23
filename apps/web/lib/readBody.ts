/**
 * 본문을 max바이트까지만 읽는다. 넘으면 읽기를 멈추고 null.
 * req.text()는 크기를 따지기 전에 전부 메모리에 올려서, 큰 본문 몇 개로 서버(메모리 한도 512Mi)가 죽을 수 있다.
 */
export async function readBody(req: Request, max: number): Promise<string | null> {
  if (Number(req.headers.get('content-length') ?? 0) > max) return null;
  const reader = req.body?.getReader();
  if (!reader) return '';
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        await reader.cancel().catch(() => {});
        return null;
      }
      parts.push(value);
    }
  } catch {
    return ''; // 보내다 끊김
  }
  return Buffer.concat(parts).toString('utf8');
}

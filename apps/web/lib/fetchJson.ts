/** 이보다 오래 걸리면 실패로 본다. 연결이 끊긴 채 '불러오는 중'에 머물지 않게 (구 시세를 처음 모을 때는 10초를 넘기도 한다) */
export const FETCH_TIMEOUT_MS = 30_000;

/** GET 후 JSON. 200대가 아니거나, JSON이 아니거나, 너무 오래 걸리면 거절한다 */
export async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  if (signal?.aborted) stop();
  signal?.addEventListener('abort', stop);
  const timer = setTimeout(stop, FETCH_TIMEOUT_MS);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error(String(r.status));
    return (await r.json()) as T;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

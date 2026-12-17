/**
 * 아주 단순한 IP별 횟수 제한 (파드 메모리에서만 센다. IP는 어디에도 저장하지 않고 창이 지나면 잊는다).
 * 파드가 여러 개면 파드마다 따로 세므로 상한은 대략적이다.
 * 주의: ingress-nginx가 X-Real-IP를 실제 접속 주소로 덮어쓴다는 전제다. ingress 없이 앱을 바로 열면
 * (port-forward 등) 보내는 쪽이 이 헤더를 꾸며 제한을 피할 수 있으니 바깥에 그렇게 열지 않는다.
 */
const buckets = new Map<string, Map<string, { n: number; until: number }>>();

/**
 * 요청을 보낸 곳. ingress가 덮어쓰는 x-real-ip를 먼저 본다 (x-forwarded-for의 앞 값은 보낸 쪽이 꾸밀 수 있어서),
 * 없으면 x-forwarded-for의 마지막 값(가장 가까운 프록시가 붙인 것), 그것도 없으면 'unknown'
 */
export const clientIp = (req: Request) =>
  req.headers.get('x-real-ip')?.trim() || req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'unknown';

/** name 창(windowMs) 안에서 ip가 max번을 넘으면 false */
export function allow(name: string, ip: string, max: number, windowMs: number, now = Date.now()): boolean {
  let b = buckets.get(name);
  if (!b) buckets.set(name, (b = new Map()));
  // 오래된 칸은 가끔 치운다 (메모리가 계속 늘지 않게)
  if (b.size > 5_000) for (const [k, v] of b) if (v.until <= now) b.delete(k);
  const cur = b.get(ip);
  if (!cur || cur.until <= now) {
    b.set(ip, { n: 1, until: now + windowMs });
    return true;
  }
  cur.n++;
  return cur.n <= max;
}

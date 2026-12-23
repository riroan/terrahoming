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
  oneHost(req.headers.get('x-real-ip')?.trim() || req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'unknown');

/** IPv6는 한 집이 /64(주소 1,800경 개)를 통째로 받으므로 앞 네 마디만 본다 (주소를 바꿔 가며 제한을 피하지 못하게) */
export function oneHost(ip: string): string {
  if (!ip.includes(':') || ip.includes('.')) return ip.slice(0, 64); // IPv4, ::ffff:1.2.3.4
  const [head = '', tail] = ip.toLowerCase().split('%')[0]!.split('::');
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const all = tail === undefined ? h : [...h, ...Array<string>(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t];
  return all.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':').slice(0, 64);
}

/** 기억하는 칸 수 상한 (창 하나에) */
const MAX_KEYS = 10_000;

/** name 창(windowMs) 안에서 ip가 max번을 넘으면 false */
export function allow(name: string, ip: string, max: number, windowMs: number, now = Date.now()): boolean {
  let b = buckets.get(name);
  if (!b) buckets.set(name, (b = new Map()));
  const cur = b.get(ip);
  if (!cur || cur.until <= now) {
    b.delete(ip); // 다시 넣어 맨 뒤로
    // 창 길이가 같아 앞에 있는 칸이 먼저 끝난다: 끝난 것과 상한을 넘은 것만 앞에서 치운다 (전부 훑지 않게)
    for (const [k, v] of b) {
      if (v.until > now && b.size < MAX_KEYS) break;
      b.delete(k);
    }
    b.set(ip, { n: 1, until: now + windowMs });
    return true;
  }
  cur.n++;
  return cur.n <= max;
}

import { createHash, randomBytes } from 'node:crypto';
import type { NextRequest } from 'next/server';
import type { RowDataPacket } from 'mysql2/promise';
import { dbEnabled, exec, query } from '@/lib/db';

/**
 * Google 로그인 (선택). 계산기 데이터는 계속 브라우저에만 두고, 서버 기능(자산 알림 등)이 '누구'인지 알 때만 쓴다.
 * 라이브러리 없이 Google 엔드포인트 두 개(authorize, token)만 쓴다. 환경변수: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET
 */
export const SESSION_COOKIE = 'homeready_session';
export const STATE_COOKIE = 'homeready_google_state';
/** 로그인 뒤 돌아갈 화면 (/login?next=…) */
export const NEXT_COOKIE = 'homeready_next';

/** Google 로그인 값이 있는 곳(운영)에서만 로그인을 요구한다. 로컬·e2e는 값이 없어 그냥 쓴다 */
export const loginRequired = () => Boolean(process.env.GOOGLE_CLIENT_ID);

/** 같은 사이트 안의 경로만 (open redirect 방지: //evil.com, /\evil.com 거절) */
export function safeNext(p: string | null | undefined): string {
  if (!p || !p.startsWith('/') || p.startsWith('//') || p.includes('\\') || /[\u0000-\u001f]/.test(p)) return '/';
  try {
    const base = 'http://x.invalid';
    const u = new URL(p, base);
    // '/.//evil.com'은 풀면 '//evil.com'이 된다
    return u.origin === base && !u.pathname.startsWith('//') ? p : '/';
  } catch {
    return '/';
  }
}
const SESSION_DAYS = 180; // 가끔 여는 앱이라 길게

export const secure = () => process.env.NODE_ENV === 'production';

const clientId = () => {
  const id = process.env.GOOGLE_CLIENT_ID;
  if (!id) throw new Error('GOOGLE_CLIENT_ID missing');
  return id;
};

/** 리버스 프록시(Traefik) 뒤에서는 원래 주소가 X-Forwarded-* 에 있다 */
export function appOrigin(req: NextRequest): string {
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? req.nextUrl.host;
  const proto = req.headers.get('x-forwarded-proto') ?? req.nextUrl.protocol.replace(':', '');
  return `${proto}://${host}`;
}

/** Google 콘솔에 등록한 리디렉션 URI와 글자 하나까지 같아야 한다 */
const redirectUri = (req: NextRequest) => `${appOrigin(req)}/api/auth/google/callback`;

export const newState = () => randomBytes(16).toString('base64url');

export function authUrl(req: NextRequest, state: string): string {
  const params = new URLSearchParams({
    client_id: clientId(),
    redirect_uri: redirectUri(req),
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

export interface GoogleIdentity {
  sub: string;
  email: string;
  name: string | null;
}

/**
 * 코드 → ID 토큰. Google에서 HTTPS로 직접 받으므로 서명 검증 대신 TLS를 믿는다 (OIDC Core 3.1.3.7).
 * Google이 이메일을 확인하지 않았거나 다른 앱용 토큰이면 null.
 */
export async function exchangeCode(req: NextRequest, code: string): Promise<GoogleIdentity | null> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId(),
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? '',
      redirect_uri: redirectUri(req),
      grant_type: 'authorization_code',
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) return null;
  const payload = ((await res.json()) as { id_token?: string }).id_token?.split('.')[1];
  if (!payload) return null;
  const c = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Record<string, unknown>;
  if (c.iss !== 'https://accounts.google.com' && c.iss !== 'accounts.google.com') return null;
  if (c.aud !== clientId() || typeof c.sub !== 'string') return null;
  if (c.email_verified !== true || typeof c.email !== 'string') return null;
  return { sub: c.sub, email: c.email.toLowerCase(), name: typeof c.name === 'string' ? c.name.slice(0, 100) : null };
}

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

/** Google 계정으로 사용자를 찾거나 만들고 세션 토큰(쿠키 값)을 준다 */
export async function signIn(g: GoogleIdentity): Promise<{ token: string; maxAge: number }> {
  await exec(
    'INSERT INTO users (google_sub, email, name) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE email = VALUES(email), name = VALUES(name)',
    [g.sub, g.email, g.name],
  );
  const [u] = await query<RowDataPacket>('SELECT id FROM users WHERE google_sub = ?', [g.sub]);
  const token = randomBytes(32).toString('base64url');
  await exec('DELETE FROM sessions WHERE expires_at < UTC_TIMESTAMP()');
  await exec(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL ${SESSION_DAYS} DAY)`, [hash(token), u!.id]);
  return { token, maxAge: SESSION_DAYS * 86_400 };
}

export interface SessionUser {
  id: number;
  email: string;
  name: string | null;
}

/**
 * 확인한 세션을 잠깐 기억한다: 화면 요청과 API 요청(지도를 움직이면 여러 번)마다 DB를 부르지 않게.
 * 이 서버 안에서만 쓰고 60초가 지나면 다시 본다 (다른 서버에서 로그아웃하면 이 서버는 최대 60초 늦게 안다).
 * 없는 세션은 기억하지 않는다 (방금 로그인한 세션을 바로 알아보게)
 */
const SESSION_CACHE_MS = 60_000;
const SESSION_CACHE_MAX = 1_000;
// 화면 관문(proxy)과 API는 따로 묶여 모듈이 둘이므로, 로그아웃이 양쪽 기억을 다 지우게 프로세스에 하나만 둔다
const g = globalThis as typeof globalThis & { __hrSessionCache?: Map<string, { user: SessionUser; until: number }> };
const sessionCache = (g.__hrSessionCache ??= new Map());

export async function currentUser(req: NextRequest): Promise<SessionUser | null> {
  return userOfToken(req.cookies.get(SESSION_COOKIE)?.value);
}

/** 세션 쿠키 값으로 사용자를 찾는다 (서버 화면은 요청 대신 next/headers의 쿠키로 부른다) */
export async function userOfToken(token: string | undefined): Promise<SessionUser | null> {
  if (!token || !dbEnabled()) return null;
  const key = hash(token);
  const now = Date.now();
  const hit = sessionCache.get(key);
  if (hit && hit.until > now) return hit.user;
  const [u] = await query<RowDataPacket>(
    'SELECT u.id, u.email, u.name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at >= UTC_TIMESTAMP()',
    [key],
    3_000, // 모든 화면이 이 조회를 거친다: DB가 멈추면 오래 붙잡지 않고 들여보낸다 (proxy.ts)
  );
  if (!u) {
    sessionCache.delete(key);
    return null;
  }
  const user = { id: u.id, email: u.email, name: u.name };
  if (sessionCache.size >= SESSION_CACHE_MAX) sessionCache.delete(sessionCache.keys().next().value!);
  sessionCache.set(key, { user, until: now + SESSION_CACHE_MS });
  return user;
}

export async function signOut(req: NextRequest): Promise<void> {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return;
  sessionCache.delete(hash(token));
  if (dbEnabled()) await exec('DELETE FROM sessions WHERE token_hash = ?', [hash(token)]);
}

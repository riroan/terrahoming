// 운영처럼 로그인이 필수인 서버를 띄워 관문·세션·옮기기·DB 장애를 확인한다 (e2e는 로그인 없는 서버만 본다)
// 사용법: pnpm --filter web build 뒤 DATABASE_URL=mysql://user:pass@localhost:3306/테스트DB pnpm --filter web check:login
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import mysql from 'mysql2/promise';

const { DATABASE_URL } = process.env;
if (!DATABASE_URL) throw new Error('DATABASE_URL (테스트 DB)이 필요해요');
const servers = [];
const start = async (port, url) => {
  const child = spawn('node', ['.next/standalone/apps/web/server.js'], { stdio: 'ignore', env: { ...process.env, PORT: String(port), HOSTNAME: '127.0.0.1', DATABASE_URL: url, GOOGLE_CLIENT_ID: 'check', GOOGLE_CLIENT_SECRET: 'check' } });
  servers.push(child);
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 60; i++) {
    if (await fetch(`${base}/healthz`).then((r) => r.ok, () => false)) return base;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('서버가 뜨지 않아요');
};
let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : `기대 ${JSON.stringify(want)}, 실제 ${JSON.stringify(got)}`);
};

try {
  const base = await start(3301, DATABASE_URL);
  const TOKEN = 'login-check-token';
  const cookie = `homeready_session=${TOKEN}`;
  /** 상태 코드와, 있으면 옮겨 가는 곳 */
  const go = async (path, headers = {}, init = {}) => {
    const r = await fetch(base + path, { redirect: 'manual', headers, ...init });
    const to = r.headers.get('location');
    return to ? `${r.status} ${to.replace(base, '')}` : r.status;
  };
  check('로그인 전: 첫 화면은 로그인 화면으로', await go('/'), '307 /login');
  check('로그인 전: 보던 화면을 기억한다', await go('/map?gu=11680'), '307 /login?next=%2Fmap%3Fgu%3D11680');
  check('로그인 전: API는 401', [await go('/api/market/status'), await go('/api/moneger'), await go('/api/transfer?id=x')], [401, 401, 401]);
  check('로그인 전에도 열리는 것', [await go('/login'), await go('/healthz'), await go('/manifest.webmanifest'), await go('/opengraph-image.png'), await go('/robots.txt')], [200, 200, 200, 200, 200]);
  check('없는 세션', await go('/', { cookie }), '307 /login');

  // 세션 넣기 (표는 위 요청들이 만들었다)
  const db = await mysql.createConnection(DATABASE_URL);
  await db.query("INSERT INTO users (google_sub, email, name) VALUES ('login-check', 'check@example.com', NULL) ON DUPLICATE KEY UPDATE email = VALUES(email)");
  const add = (token, hours) =>
    db.query("REPLACE INTO sessions (token_hash, user_id, expires_at) SELECT ?, id, UTC_TIMESTAMP() + INTERVAL ? HOUR FROM users WHERE google_sub = 'login-check'", [createHash('sha256').update(token).digest('hex'), hours]);
  await add(TOKEN, 1);
  await add('old', -1);

  check('로그인 뒤: 화면 셋과 API', [await go('/', { cookie }), await go('/map', { cookie }), await go('/decide', { cookie }), await go('/api/market/status', { cookie })], [200, 200, 200, 200]);
  check('로그인 뒤: 로그인 화면은 보던 곳으로', await go('/login?next=%2Fmap', { cookie }), '307 /map');
  check('끝난 세션', await go('/', { cookie: 'homeready_session=old' }), '307 /login');
  check('내 계정', (await (await fetch(`${base}/api/auth/me`, { headers: { cookie } })).json()).user, { email: 'check@example.com', name: null });
  const data = 'A'.repeat(60);
  const { id } = await (await fetch(`${base}/api/transfer`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ data }) })).json();
  check('옮기기: 맡긴 것을 그대로 돌려준다', await (await fetch(`${base}/api/transfer?id=${id}`, { headers: { cookie } })).json(), { data });
  check('로그아웃하면 바로 막힌다', [await go('/api/auth/me', { cookie }, { method: 'DELETE' }), await go('/', { cookie }), await go('/api/market/status', { cookie })], [200, '307 /login', 401]);
  await db.end();

  // DB가 안 되면 잠그지 않고 들여보낸다
  const down = await start(3302, 'mysql://nobody:x@127.0.0.1:1/none');
  const began = Date.now();
  check('DB가 안 될 때: 화면은 열린다', (await fetch(`${down}/`, { redirect: 'manual', headers: { cookie } })).status, 200);
  check('DB가 안 될 때: 5초 안에', Date.now() - began < 5_000, true);
} finally {
  for (const s of servers) s.kill();
}
if (failed) process.exit(1);

import { AsyncLocalStorage } from 'node:async_hooks';
import mysql, { type Pool, type ResultSetHeader, type RowDataPacket } from 'mysql2/promise';

/**
 * 실거래 자료 저장소 (MySQL 8 / MariaDB 10.5+).
 * DATABASE_URL (mysql://user:pass@host:3306/db) 이 없으면 쓰지 않고, 예전처럼 메모리 캐시만 쓴다.
 * 부하 원칙: 국토부·카카오 API는 새벽 배치(lib/ingest.ts)만 부르고, 사용자 요청은 여기서 읽기만 한다.
 */
let pool: Pool | null = null;
let schemaReady: Promise<void> | null = null;

export const dbEnabled = () => Boolean(process.env.DATABASE_URL?.trim());

export function db(): Pool {
  if (!pool) {
    pool = mysql.createPool({
      uri: process.env.DATABASE_URL!.trim(),
      // 앱 파드 하나가 기존 MySQL을 같이 쓰므로 연결은 적게
      connectionLimit: 4,
      waitForConnections: true,
      // 넘치면 화면이 비므로 넉넉히 (자료 읽기는 lib/molit.ts가 쿼리 하나로 묶는다)
      queueLimit: 500,
      connectTimeout: 5_000,
      timezone: 'Z',
      charset: 'utf8mb4',
    });
  }
  return pool;
}

const SCHEMA = [
  // 국토부 응답을 구·월·종류별로 그대로 (정규화한 행 배열 JSON) 저장한다
  `CREATE TABLE IF NOT EXISTS molit_months (
    kind VARCHAR(16) NOT NULL,
    lawd CHAR(5) NOT NULL,
    ymd CHAR(6) NOT NULL,
    rows_json LONGTEXT NOT NULL,
    row_count INT NOT NULL,
    fetched_at DATETIME NOT NULL,
    PRIMARY KEY (kind, lawd, ymd)
  ) DEFAULT CHARSET=utf8mb4`,
  // 배치 기록 (언제 몇 번 불렀나)
  `CREATE TABLE IF NOT EXISTS ingest_runs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    started_at DATETIME NOT NULL,
    finished_at DATETIME NULL,
    api_calls INT NOT NULL DEFAULT 0,
    geocode_calls INT NOT NULL DEFAULT 0,
    failed INT NOT NULL DEFAULT 0,
    note VARCHAR(500) NULL
  ) DEFAULT CHARSET=utf8mb4`,
  // 다른 기기로 옮기기: 브라우저에서 암호화한 덩어리만 (키는 링크의 # 뒤에만 있어 서버는 못 읽는다). 하루 뒤 지운다
  `CREATE TABLE IF NOT EXISTS transfers (
    id VARCHAR(32) NOT NULL PRIMARY KEY,
    data MEDIUMTEXT NOT NULL,
    expires_at DATETIME NOT NULL
  ) DEFAULT CHARSET=utf8mb4`,
  // 사용 집계 (쿠키·IP·입력값 없이 날짜별 합계만): 화면·도구 열람 수와 화면 오류 (lib/usage.ts)
  `CREATE TABLE IF NOT EXISTS usage_daily (
    day DATE NOT NULL,
    kind VARCHAR(10) NOT NULL,
    page VARCHAR(20) NOT NULL,
    label VARCHAR(200) NOT NULL,
    count INT NOT NULL DEFAULT 0,
    PRIMARY KEY (day, kind, page, label)
  ) DEFAULT CHARSET=utf8mb4`,
  // 단지 좌표 (카카오 주소 검색으로 한 번만 바꿔 둔다). lat/lng가 NULL이면 찾지 못한 것
  `CREATE TABLE IF NOT EXISTS complexes (
    lawd CHAR(5) NOT NULL,
    dong VARCHAR(40) NOT NULL,
    jibun VARCHAR(40) NOT NULL,
    name VARCHAR(100) NOT NULL,
    kind VARCHAR(8) NOT NULL,
    lat DOUBLE NULL,
    lng DOUBLE NULL,
    geocoded_at DATETIME NULL,
    last_price INT NULL,
    last_area DOUBLE NULL,
    last_date CHAR(10) NULL,
    deals_12m INT NOT NULL DEFAULT 0,
    median_per_pyeong INT NULL,
    PRIMARY KEY (lawd, dong, jibun, name),
    KEY idx_latlng (lat, lng)
  ) DEFAULT CHARSET=utf8mb4`,
  // 구·동별 월 집계 (지도 색칠용, 배치가 만든다)
  `CREATE TABLE IF NOT EXISTS area_stats (
    kind VARCHAR(8) NOT NULL,
    lawd CHAR(5) NOT NULL,
    dong VARCHAR(40) NOT NULL,
    months TINYINT NOT NULL,
    deals INT NOT NULL,
    median_price INT NULL,
    median_per_pyeong INT NULL,
    updated_at DATETIME NOT NULL,
    PRIMARY KEY (kind, lawd, dong, months)
  ) DEFAULT CHARSET=utf8mb4`,
  // 청약홈 분양 공고 (배치가 쌓는다). models_json: 주택형별 [{type, areaM2, units, price}]
  // 공동주택관리정보(K-apt) 단지 정보 (배치가 단지마다 한 번 받는다, lib/kapt.ts)
  `CREATE TABLE IF NOT EXISTS kapt (
    kapt_code VARCHAR(20) NOT NULL,
    lawd CHAR(5) NOT NULL,
    dong VARCHAR(40) NULL,
    jibun VARCHAR(40) NULL,
    name VARCHAR(100) NOT NULL,
    households INT NULL,
    buildings INT NULL,
    hall VARCHAR(10) NULL,
    heat VARCHAR(10) NULL,
    parking INT NULL,
    subway VARCHAR(80) NULL,
    subway_min TINYINT NULL,
    builder VARCHAR(60) NULL,
    fetched_at DATETIME NOT NULL,
    PRIMARY KEY (kapt_code),
    KEY idx_lawd_jibun (lawd, jibun)
  ) DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS presales (
    id VARCHAR(20) NOT NULL PRIMARY KEY,
    pblanc_no VARCHAR(20) NOT NULL,
    kind VARCHAR(8) NOT NULL,
    name VARCHAR(200) NOT NULL,
    address VARCHAR(300) NOT NULL,
    region VARCHAR(40) NOT NULL,
    units INT NOT NULL,
    notice_date CHAR(10) NULL,
    receipt_begin CHAR(10) NULL,
    receipt_end CHAR(10) NULL,
    winner_date CHAR(10) NULL,
    contract_begin CHAR(10) NULL,
    contract_end CHAR(10) NULL,
    move_in CHAR(6) NULL,
    url VARCHAR(500) NULL,
    models_json TEXT NULL,
    min_price INT NULL,
    max_price INT NULL,
    lat DOUBLE NULL,
    lng DOUBLE NULL,
    geocoded_at DATETIME NULL,
    updated_at DATETIME NOT NULL,
    KEY idx_notice (notice_date)
  ) DEFAULT CHARSET=utf8mb4`,
  // Google 로그인 (선택). 계산기 데이터는 여기 두지 않는다 — 자산 알림 같은 서버 기능이 '누구'인지 알 때만 쓴다
  `CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    google_sub VARCHAR(64) NOT NULL UNIQUE,
    email VARCHAR(255) NOT NULL,
    name VARCHAR(100) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  // 로그인 세션. 토큰 원본은 쿠키에만, 여기에는 sha256만
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash CHAR(64) PRIMARY KEY,
    user_id INT NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    INDEX (user_id)
  )`,
];
// 이미 있는 표에 나중에 더한 칸 (이미 있으면 1060 오류라 넘긴다)
const ALTERS = ['ALTER TABLE complexes ADD COLUMN build_year SMALLINT NULL', 'ALTER TABLE presales ADD COLUMN rules VARCHAR(40) NULL', 'ALTER TABLE presales ADD COLUMN results_json TEXT NULL', 'ALTER TABLE complexes ADD COLUMN bands JSON NULL',
  // K-apt에서 옮겨 적는 단지 정보 (lib/kapt.ts)
  ...['kapt_code VARCHAR(20)', 'households INT', 'buildings INT', 'hall VARCHAR(10)', 'heat VARCHAR(10)', 'parking INT', 'subway VARCHAR(80)', 'subway_min TINYINT', 'builder VARCHAR(60)'].map((c) => `ALTER TABLE complexes ADD COLUMN ${c} NULL`)];

export function ensureSchema(): Promise<void> {
  schemaReady ??= (async () => {
    for (const sql of SCHEMA) await run(sql, [], WRITE_TIMEOUT_MS);
    for (const sql of ALTERS) await run(sql, [], WRITE_TIMEOUT_MS).catch((e: { errno?: number }) => { if (e.errno !== 1060) throw e; });
  })().catch((e) => {
    schemaReady = null; // 다음에 다시 시도
    throw e;
  });
  return schemaReady;
}

/** 읽기는 이 안에 첫 응답이 와야 한다. 화면이 기다리므로 짧게 */
const READ_TIMEOUT_MS = 10_000;
/** 쓰기는 배치가 한 번에 많이 넣어서 넉넉히 */
const WRITE_TIMEOUT_MS = 120_000;
/** 배치 안에서는 기다리는 화면이 없으니 읽기도 넉넉히 (느린 읽기 한 번에 배치가 통째로 멈추지 않게) */
const inBatch = new AsyncLocalStorage<true>();

/**
 * DB가 거절도 답도 없이 멈추면(노드 장애로 끊긴 연결 등) 시간이 지나 오류로 끝낸다.
 * mysql2의 timeout은 오류만 내고 멈춘 연결을 풀에 돌려놓으므로, 그 연결은 여기서 버린다
 */
async function run<T extends RowDataPacket[] | ResultSetHeader>(sql: string, params: unknown[], timeout: number): Promise<T> {
  const conn = await db().getConnection();
  let stuck = false;
  try {
    const [r] = await conn.query<T>({ sql, timeout }, params);
    return r;
  } catch (e) {
    stuck = (e as { code?: string }).code === 'PROTOCOL_SEQUENCE_TIMEOUT';
    throw e;
  } finally {
    if (stuck) conn.destroy();
    else conn.release();
  }
}

export async function query<T extends RowDataPacket>(sql: string, params: unknown[] = [], timeout = inBatch.getStore() ? WRITE_TIMEOUT_MS : READ_TIMEOUT_MS): Promise<T[]> {
  await ensureSchema();
  return run<T[]>(sql, params, timeout);
}

/** 쓰기. INSERT면 새 행 id를 돌려준다 */
export async function exec(sql: string, params: unknown[] = []): Promise<number> {
  await ensureSchema();
  return (await run<ResultSetHeader>(sql, params, WRITE_TIMEOUT_MS)).insertId;
}

/** 여러 파드가 떠도 배치는 하나만 돈다 (MySQL 이름 잠금). 못 잡으면 null */
export async function withLock<T>(name: string, fn: () => Promise<T>): Promise<T | null> {
  await ensureSchema();
  const conn = await db().getConnection();
  let lost = false;
  try {
    const [r] = await conn.query<RowDataPacket[]>('SELECT GET_LOCK(?, 0) AS ok', [name]);
    if (r[0]?.ok !== 1) return null;
    try {
      return await inBatch.run(true, fn);
    } finally {
      // 몇 시간 쉬던 연결이라 끊겨 있을 수 있다. 끊기면 잠금은 저절로 풀리니, 끝난 일을 실패로 만들지 않는다
      await conn.query({ sql: 'SELECT RELEASE_LOCK(?)', timeout: READ_TIMEOUT_MS }, [name]).catch(() => {
        lost = true;
      });
    }
  } finally {
    if (lost) conn.destroy();
    else conn.release();
  }
}

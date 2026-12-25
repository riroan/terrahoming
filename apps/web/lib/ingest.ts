import { bandOf, recentDealMonths, type AreaBand, type Trade } from '@terrahoming/engine';
import type { RowDataPacket } from 'mysql2';
import { exec, query, withLock } from './db';
import { apiCalls, fetchMonthUncached, forgetMonth, isAuthError, KINDS, readMonthFromDb, saveMonthToDb, type Kind } from './molit';
import { SEOUL_DISTRICTS } from './seoulMap';
import { GYEONGGI_DISTRICTS } from './capitalMap';
import { ingestKapt, type KaptIngestResult } from './kapt';
import { ingestPresales, type PresaleIngestResult } from './presaleIngest';

/**
 * 새벽 배치: 지도에 쓰는 구(서울 25 + 경기 규제지역 15)의 실거래를 DB에 쌓고,
 * 동별 집계를 만들고, 아파트 단지 좌표를 카카오 주소 검색으로 조금씩 채운다.
 *
 * 부하 관리
 * - 국토부 API는 한 번에 동시 2개, 호출 사이 쉬고, 한 번 돌 때 최대 maxCalls번까지만 부른다.
 * - 이번 달·지난달·그 전달(신고가 아직 들어오는 달)만 매일 새로 받고, 그 전 달은 DB에 없거나 신고가 덜 들어온 채 저장됐을 때만 받는다.
 * - 전월세 등 활용 신청이 안 된 API는 세 번 잇달아 거절되면 그 배치에서 다시 부르지 않는다.
 * - 카카오 좌표는 단지마다 한 번만 찾고(결과는 DB에. 새 단지라 못 찾았으면 2주 뒤 다시), 한 번 돌 때 maxGeocode개까지만.
 * - MySQL 이름 잠금으로 배치는 한 곳에서만 돈다.
 */
export const INGEST_DEFAULTS = {
  /** DB에 쌓아 둘 개월 수 */
  months: 12,
  /** 매일 새로 받는 최근 개월 수 (실거래 신고 기한 30일 + 여유) */
  refreshMonths: 3,
  maxCalls: 1500,
  maxGeocode: 10000, // 카카오 주소 검색 무료 하루 10만 건
  /** K-apt 단지 정보를 새로 받는 단지 수 (단지마다 2번 호출. 개발 계정 하루 한도 안에서, 처음 며칠에 걸쳐 채운다) */
  maxKapt: 2500,
  concurrency: 2,
  pauseMs: 250,
} as const;

export const MAP_AREAS = [
  ...SEOUL_DISTRICTS.map((d) => ({ code: d.code, name: `서울특별시 ${d.name}` })),
  ...GYEONGGI_DISTRICTS.map((d) => ({ code: d.code, name: `경기도 ${d.name}` })),
];

async function savedMonth(kind: Kind, lawd: string, ymd: string): Promise<{ at: number; count: number } | null> {
  const r = await query<RowDataPacket>('SELECT fetched_at, row_count FROM molit_months WHERE kind = ? AND lawd = ? AND ymd = ?', [kind, lawd, ymd]);
  return r[0] ? { at: new Date(r[0].fetched_at as Date).getTime(), count: Number(r[0].row_count) } : null;
}

/** 신고가 다 들어온 뒤에 받은 달인가: 계약 뒤 30일까지 신고하므로 다다음 달 1일(한국 시간)부터. 배치가 몇 달 멈췄다 다시 돌 때 덜 들어온 달을 다시 받으려고 본다 */
const settled = (ymd: string, at: number) => at >= Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(4)) + 1, 1) - 9 * 3600_000;

/**
 * 신고가 끝난 지난 달도 하루에 한 달씩 돌아가며 매매를 다시 받는다: 계약을 해제하면 해제한 날부터 30일 안에 신고하므로,
 * 몇 달 전 거래가 이제 취소될 수 있다 (다시 받지 않으면 취소된 최고가가 1년 동안 남는다)
 */
export const rotatingMonth = (months: string[], refreshMonths: number, now = new Date()): string | undefined => {
  const past = months.slice(0, -refreshMonths);
  return past[Math.floor((now.getTime() + 9 * 3600_000) / 86_400_000) % past.length];
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return Math.round(s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2);
};
const PYEONG = 3.305785;

export interface IngestResult {
  apiCalls: number;
  geocodeCalls: number;
  fetched: number;
  skipped: number;
  failed: number;
  stoppedByBudget: boolean;
  presale?: PresaleIngestResult;
  kapt?: KaptIngestResult;
}

export async function runIngest(opts: Partial<typeof INGEST_DEFAULTS> & { now?: Date } = {}): Promise<IngestResult | null> {
  // 쿠버네티스 secret/env로 한 번 돌 때 최대 호출 수를 바꿀 수 있다
  const envNum = (k: string) => {
    const v = Number(process.env[k]);
    return Number.isFinite(v) && v >= 0 ? v : undefined;
  };
  const o = { ...INGEST_DEFAULTS, ...Object.fromEntries(Object.entries({ maxCalls: envNum('INGEST_MAX_CALLS'), maxGeocode: envNum('INGEST_MAX_GEOCODE'), maxKapt: envNum('INGEST_MAX_KAPT'), months: envNum('INGEST_MONTHS') }).filter(([, v]) => v !== undefined)), ...opts };
  return withLock('homeready_ingest', async () => {
    const id = await exec('INSERT INTO ingest_runs (started_at) VALUES (UTC_TIMESTAMP())');
    const start = apiCalls.count;
    const res: IngestResult = { apiCalls: 0, geocodeCalls: 0, fetched: 0, skipped: 0, failed: 0, stoppedByBudget: false };
    const months = recentDealMonths(o.months, o.now);
    const fresh = new Set(months.slice(-o.refreshMonths));
    const again = rotatingMonth(months, o.refreshMonths, o.now);
    const refusedKinds = new Set<Kind>();
    /** 잇달아 거절된 횟수. 순간 과부하(429)도 거절로 보이므로 세 번 이어질 때만 그 API를 그만 부른다 */
    const refusals = new Map<Kind, number>();
    /** 최근 달 아파트 매매를 받은·못 받은 구 수: 하나도 못 받으면 배치 실패로 알린다 */
    const recent = { ok: 0, failed: 0 };
    const todo: Array<[Kind, string, string]> = [];
    // 최근 달부터 (예산이 모자라면 오래된 달을 다음 날로 미룬다)
    // 지도 지역 + 사용자가 검색해 DB에 한 번 들어온 지역 (그 지역도 최근 달은 배치가 새로 받는다)
    const saved = await query<RowDataPacket>('SELECT kind, lawd, ymd, fetched_at FROM molit_months');
    const codes = [...new Set([...MAP_AREAS.map((a) => a.code), ...saved.map((r) => r.lawd as string)])];
    const unsettled = new Set(saved.filter((r) => !settled(r.ymd as string, new Date(r.fetched_at as Date).getTime())).map((r) => `${r.kind}:${r.lawd}:${r.ymd}`));
    const mapCodes = new Set(MAP_AREAS.map((a) => a.code));
    for (const ymd of [...months].reverse())
      for (const kind of KINDS)
        for (const code of codes) {
          // 검색으로 들어온 지역은 이미 받은 달만 새로 고친다 (안 본 달까지 채우지 않는다)
          if (!mapCodes.has(code) && !fresh.has(ymd) && !unsettled.has(`${kind}:${code}:${ymd}`)) continue;
          todo.push([kind, code, ymd]);
        }

    let i = 0;
    let inFlight = 0;
    /** 거절(활용신청)이 아닌 실패 몇 건 (로그로 원인을 보게) */
    const errors: string[] = [];
    await Promise.all(
      Array.from({ length: o.concurrency }, async () => {
        while (i < todo.length) {
          const [kind, lawd, ymd] = todo[i++]!;
          if (refusedKinds.has(kind)) continue;
          if (apiCalls.count - start + inFlight >= o.maxCalls) {
            res.stoppedByBudget = true;
            return;
          }
          // 확인하는 동안 다른 쪽이 예산을 넘지 않게 먼저 자리를 잡아 둔다
          inFlight++;
          try {
            const have = await savedMonth(kind, lawd, ymd);
            // 지난 달 자료는 신고가 다 들어온 뒤에 받았으면 다시 받지 않는다. 최근 달은 6시간 안에 받았을 때만 건너뛴다
            // (실패 뒤 바로 다시 돌릴 때용. 20시간으로 두었더니 낮에 수동으로 한 번 돌리면 다음 날 새벽 갱신이 빠졌다)
            if (have !== null && ((!fresh.has(ymd) && settled(ymd, have.at) && !(ymd === again && (kind === 'trade' || kind === 'villaTrade'))) || Date.now() - have.at < 6 * 3600_000)) {
              res.skipped++;
              if (kind === 'trade' && fresh.has(ymd)) recent.ok++; // 방금 받은 자료가 있다
              continue;
            }
            // 받는 동안은 자리와 실제 호출이 겹쳐 세져 예산보다 조금 일찍 멈출 수 있다 (넘지는 않는다)
            const rows = await fetchMonthUncached(kind, lawd, ymd);
            // 거래가 여럿 있던 달이 갑자기 0건이면 API 쪽 문제로 보고 있던 자료를 지킨다 (취소 신고로 다 사라질 수는 없다)
            if (!rows.length && (have?.count ?? 0) >= 10) throw new Error(`0건 응답 (있던 ${have!.count}건을 그대로 둠)`);
            await saveMonthToDb(kind, lawd, ymd, rows);
            forgetMonth(kind, lawd, ymd);
            res.fetched++;
            refusals.delete(kind);
            if (kind === 'trade' && fresh.has(ymd)) recent.ok++;
          } catch (e) {
            res.failed++;
            const msg = e instanceof Error ? e.message : String(e);
            if (kind === 'trade' && fresh.has(ymd)) recent.failed++;
            if (isAuthError(msg)) {
              refusals.set(kind, (refusals.get(kind) ?? 0) + 1);
              if (refusals.get(kind)! >= 3) refusedKinds.add(kind);
            } else if (errors.length < 5) errors.push(`${kind} ${lawd} ${ymd}: ${msg.slice(0, 80)}`);
          } finally {
            inFlight--;
          }
          await sleep(o.pauseMs);
        }
      }),
    );
    res.apiCalls = apiCalls.count - start;

    // 한 단계가 실패해도 뒤 단계는 돌린다. 이 둘이 실패하면 끝에서 실패로 알려 다시 돌게 한다
    const broken: string[] = [];
    if (!recent.ok && recent.failed) broken.push('최근 매매를 하나도 받지 못함 (키·한도·국토부 장애 확인)');
    const step = async (name: string, run: () => Promise<void>) => {
      try {
        await run();
      } catch (e) {
        broken.push(`${name}: ${(e instanceof Error ? e.message : String(e)).slice(0, 120)}`);
      }
    };
    await step('구·동 집계', () => buildAreaStats(o.now));
    await step('단지 등록·좌표', async () => {
      res.geocodeCalls = await geocodeComplexes(o.maxGeocode, o.now);
    });
    // 청약홈 분양 공고 (실패해도 실거래 배치는 끝까지)
    try {
      res.presale = await ingestPresales({ now: o.now, kakaoKey: kakaoRestKey() });
    } catch (e) {
      console.warn('[ingest] 분양 단계 실패', e instanceof Error ? e.message : e);
    }
    const ps = res.presale;
    // K-apt 단지 정보 (세대수·주차·지하철 등, 실패해도 배치는 끝까지)
    try {
      res.kapt = await ingestKapt(MAP_AREAS.map((a) => a.code), o.maxKapt);
    } catch (e) {
      console.warn('[ingest] K-apt 단계 실패', e instanceof Error ? e.message : e);
    }
    const kp = res.kapt;

    const note = [
      broken.length ? `실패한 단계: ${broken.join('; ')}` : '',
      refusedKinds.size ? `거절된 API: ${[...refusedKinds].join(',')}` : '',
      res.stoppedByBudget ? '호출 예산 소진' : '',
      errors.length ? `실패 예: ${errors.join('; ')}` : '',
      ps?.refused.length ? `청약홈 거절(활용신청 확인): ${ps.refused.join(',')}` : '',
      ps?.resultsRefused ? '청약 경쟁률 API 거절(활용신청 확인)' : '',
      kp?.refused ? `${kp.refused}(활용신청 확인)` : '',
    ].filter(Boolean).join(' / ').slice(0, 500) || null; // note VARCHAR(500)
    if (broken.length) {
      await exec('UPDATE ingest_runs SET api_calls = ?, geocode_calls = ?, failed = ?, note = ? WHERE id = ?', [res.apiCalls, res.geocodeCalls, res.failed, note, id]);
      throw new Error(note ?? '실패');
    }
    await exec('UPDATE ingest_runs SET finished_at = UTC_TIMESTAMP(), api_calls = ?, geocode_calls = ?, failed = ?, note = ? WHERE id = ?', [res.apiCalls, res.geocodeCalls, res.failed, note, id]);
    console.log(`[ingest] 국토부 ${res.apiCalls}번 (받음 ${res.fetched}, 건너뜀 ${res.skipped}, 실패 ${res.failed}), 카카오 ${res.geocodeCalls}번${ps ? `, 청약홈 ${ps.calls}번 (공고 ${ps.notices}, 분양가 ${ps.models}, 좌표 ${ps.geocoded}, 당첨 결과 ${ps.results})` : ''}${kp ? `, K-apt ${kp.calls}번 (단지 ${kp.fetched}, 실거래와 짝 ${kp.matched})` : ''}${note ? ` / ${note}` : ''}`);
    return res;
  });
}

/** 최근 3개월 매매로 구·동별 중위가와 평당가 (지도 색칠용) */
export async function buildAreaStats(now?: Date) {
  const months = recentDealMonths(3, now);
  for (const [type, kind] of [['apt', 'trade'], ['villa', 'villaTrade']] as const) {
    for (const a of MAP_AREAS) {
      const trades: Trade[] = [];
      // 자료 시각은 집계한 때가 아니라 거래를 받은 때 (국토부가 막혀 못 받은 날에도 '오늘 자료'로 보이지 않게)
      let got = 0;
      for (const ymd of months) {
        const m = await readMonthFromDb(kind, a.code, ymd);
        if (!m) continue;
        trades.push(...(m.rows as Trade[]));
        got = Math.max(got, m.fetchedAt);
      }
      if (!got) continue; // 아직 받은 적 없는 곳
      const at = new Date(got);
      const byDong = new Map<string, Trade[]>([['', trades]]);
      for (const t of trades) if (t.dong) byDong.set(t.dong, [...(byDong.get(t.dong) ?? []), t]);
      for (const [dong, ts] of byDong) {
        await exec(
          'INSERT INTO area_stats (kind, lawd, dong, months, deals, median_price, median_per_pyeong, updated_at) VALUES (?, ?, ?, 3, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE deals = VALUES(deals), median_price = VALUES(median_price), median_per_pyeong = VALUES(median_per_pyeong), updated_at = VALUES(updated_at)',
          [type, a.code, dong, ts.length, median(ts.map((t) => t.price)), median(ts.filter((t) => t.areaM2 > 0).map((t) => t.price / (t.areaM2 / PYEONG))), at],
        );
      }
      // 3개월 안에 거래가 없어진 동은 예전 값이 지도에 남지 않게 0건으로
      await exec('UPDATE area_stats SET deals = 0, median_price = NULL, median_per_pyeong = NULL, updated_at = ? WHERE kind = ? AND lawd = ? AND months = 3 AND deals > 0 AND dong NOT IN (?)', [at, type, a.code, [...byDong.keys()]]);
    }
  }
}

/** 카카오 REST 키 (서버 전용). 없으면 좌표 채우기를 건너뛴다 */
export const kakaoRestKey = () => process.env.KAKAO_REST_KEY?.trim() || null;

/** '동|지번|단지명' → 셋으로 (단지명에 '|'가 있어도 뒤는 모두 이름이다) */
const partsOf = (k: string): [string, string, string] => {
  const [dong = '', jibun = '', ...name] = k.split('|');
  return [dong, jibun, name.join('|')];
};

/** 최근 12개월 아파트 매매에 나온 단지를 등록하고, 좌표가 없는 단지를 최대 max개 찾는다 */
export async function geocodeComplexes(max: number, now?: Date): Promise<number> {
  const months = recentDealMonths(12, now);
  for (const a of MAP_AREAS) {
    // 단지별 최근 12개월 거래: 마지막 거래와 평당가 중앙값
    const byComplex = new Map<string, Trade[]>();
    let complete = true;
    for (const ymd of months) {
      const m = await readMonthFromDb('trade', a.code, ymd);
      if (!m) complete = false;
      for (const t of (m?.rows ?? []) as Trade[]) {
        if (!t.dong || !t.jibun || !t.aptName) continue;
        const k = `${t.dong}|${t.jibun}|${t.aptName.slice(0, 100)}`;
        byComplex.set(k, [...(byComplex.get(k) ?? []), t]);
      }
    }
    for (const [k, ts] of byComplex) {
      const [dong, jibun, name] = partsOf(k);
      const last = ts.reduce((x, y) => (y.date > x.date ? y : x));
      const ppy = median(ts.filter((t) => t.areaM2 > 0).map((t) => t.price / (t.areaM2 / PYEONG)));
      const built = Math.max(0, ...ts.map((t) => t.buildYear || 0)) || null;
      // 평형 구간(60㎡ 이하·60~85·85 초과)별 마지막 거래와 건수: 지도 평형 필터가 그 구간 값으로 핀을 그린다
      const bands: Partial<Record<AreaBand, { p: number; a: number; d: string; n: number }>> = {};
      for (const t of ts) {
        const b = bands[bandOf(t.areaM2)];
        if (!b) bands[bandOf(t.areaM2)] = { p: t.price, a: t.areaM2, d: t.date, n: 1 };
        else {
          b.n++;
          if (t.date > b.d) Object.assign(b, { p: t.price, a: t.areaM2, d: t.date });
        }
      }
      await exec(
        'INSERT INTO complexes (lawd, dong, jibun, name, kind, last_price, last_area, last_date, deals_12m, median_per_pyeong, build_year, bands) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE last_price = VALUES(last_price), last_area = VALUES(last_area), last_date = VALUES(last_date), deals_12m = VALUES(deals_12m), median_per_pyeong = VALUES(median_per_pyeong), build_year = VALUES(build_year), bands = VALUES(bands)',
        [a.code, dong, jibun, name, 'apt', last.price, last.areaM2, last.date, ts.length, ppy, built, JSON.stringify(bands)],
      );
    }
    // 거래가 모두 취소됐거나 단지 이름·지번이 바뀐 옛 줄은 0건으로 (12개월을 다 읽었을 때만: 못 읽은 달의 거래일 수 있다)
    if (complete && byComplex.size)
      await exec('UPDATE complexes SET deals_12m = 0 WHERE lawd = ? AND deals_12m > 0 AND (dong, jibun, name) NOT IN (?)', [a.code, [...byComplex.keys()].map(partsOf)]);
  }
  // 마지막 거래가 12개월보다 오래된 단지는 예전 건수로 지도·검색에 남지 않게 0건으로 (좌표는 남겨 다시 거래되면 바로 나온다)
  const first = months[0]!;
  await exec('UPDATE complexes SET deals_12m = 0 WHERE deals_12m > 0 AND last_date < ?', [`${first.slice(0, 4)}-${first.slice(4)}-01`]);
  const key = kakaoRestKey();
  if (!key || max <= 0) return 0;
  const names = new Map(MAP_AREAS.map((a) => [a.code, a.name]));
  const todo = await query<RowDataPacket>('SELECT lawd, dong, jibun, name FROM complexes WHERE geocoded_at IS NULL OR (lat IS NULL AND deals_12m > 0 AND geocoded_at < UTC_TIMESTAMP() - INTERVAL 14 DAY) LIMIT ?', [max]);
  let calls = 0;
  for (const c of todo) {
    calls++;
    const q = `${names.get(c.lawd as string) ?? ''} ${c.dong} ${c.jibun}`.trim();
    try {
      const r = await fetch(`https://dapi.kakao.com/v2/local/search/address.json?query=${encodeURIComponent(q)}&size=1`, {
        headers: { Authorization: `KakaoAK ${key}` },
        signal: AbortSignal.timeout(10_000),
      });
      // 키 문제·한도 초과면 이번 배치에서는 그만 부른다 (다음 날 다시)
      if (r.status === 401 || r.status === 403 || r.status === 429) {
        console.warn(`[ingest] 카카오 주소 검색 ${r.status}, 좌표 채우기를 멈춤`);
        break;
      }
      if (!r.ok) continue;
      const j = (await r.json()) as { documents?: Array<{ x: string; y: string }> };
      const d = j.documents?.[0];
      await exec('UPDATE complexes SET lat = ?, lng = ?, geocoded_at = UTC_TIMESTAMP() WHERE lawd = ? AND dong = ? AND jibun = ? AND name = ?', [
        d ? Number(d.y) : null,
        d ? Number(d.x) : null,
        c.lawd,
        c.dong,
        c.jibun,
        c.name,
      ]);
    } catch {
      /* 다음 단지 */
    }
    await sleep(100);
  }
  return calls;
}

/** 마지막으로 끝난 배치 시각 (없으면 null) */
export async function lastIngestAt(): Promise<Date | null> {
  const r = await query<RowDataPacket>('SELECT MAX(finished_at) AS at FROM ingest_runs');
  return r[0]?.at ? new Date(r[0].at as Date) : null;
}

/** 매일 새벽(한국 시간 hh:mm)에 돌리고, 서버가 뜰 때 마지막 배치가 26시간 넘게 지났으면 1분 뒤 한 번 돌린다 */
export function scheduleIngest(hour = 4, minute = 10) {
  const run = () =>
    runIngest().catch((e) => console.warn('[ingest] 실패', e instanceof Error ? e.message : e));
  const next = () => {
    const now = Date.now();
    const kst = new Date(now + 9 * 3600_000);
    let at = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate(), hour, minute) - 9 * 3600_000;
    if (at <= now) at += 24 * 3600_000;
    setTimeout(() => {
      void run().finally(next);
    }, at - now).unref?.();
  };
  next();
  setTimeout(() => {
    lastIngestAt()
      .then((at) => {
        if (!at || Date.now() - at.getTime() > 26 * 3600_000) void run();
      })
      .catch((e) => console.warn('[ingest] 상태 확인 실패', e instanceof Error ? e.message : e));
  }, 60_000).unref?.();
}

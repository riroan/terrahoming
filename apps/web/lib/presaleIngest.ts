import type { RowDataPacket } from 'mysql2';
import { exec, query } from './db';
import { addressForGeocode, ApplyhomeError, areaForGeocode, applyhomeCalls, fetchModels, fetchPresales, fetchResults, type PresaleKind } from './applyhome';

/**
 * 새벽 배치의 분양 단계: 청약홈 공고를 presales에 쌓고, 주택형별 분양가와 좌표를 한 번씩 채운다.
 *
 * 부하 관리
 * - 공고 목록은 최근 lookbackDays일치만 (전국 하루 수십 건이라 몇 쪽이면 끝난다).
 * - 주택형(분양가)은 공고마다 한 번만(비어 있으면 14일까지 다시), 한 번 돌 때 maxModelCalls번까지.
 * - 좌표는 찾을 때까지 공고마다 배치 한 번에 한 번씩(최대 세 번 검색), 한 번 돌 때 maxGeocode개까지.
 * - 활용신청이 안 돼 거절되면(401·403) 그 종류는 이번 배치에서 다시 부르지 않는다.
 * - 당첨 결과(경쟁률·당첨 가점)는 발표 뒤 60일 안의 APT 공고만, 받으면 다시 부르지 않는다 (발표 직후 비어 있으면 14일까지 다시). 한 번 돌 때 maxResults개(공고당 2번).
 */
export const PRESALE_DEFAULTS = { lookbackDays: 120, keepDays: 400, maxModelCalls: 300, maxGeocode: 200, maxResults: 100, pauseMs: 200 } as const;

export interface PresaleIngestResult {
  calls: number;
  notices: number;
  models: number;
  geocoded: number;
  refused: PresaleKind[];
  /** 당첨 결과 */
  results: number;
  /** 경쟁률 API 활용신청 전이면 true */
  resultsRefused: boolean;
  failed: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ymd = (d: Date) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10); // 한국 날짜

export async function ingestPresales(opts: Partial<typeof PRESALE_DEFAULTS> & { now?: Date; kakaoKey?: string | null } = {}): Promise<PresaleIngestResult> {
  const o = { ...PRESALE_DEFAULTS, ...opts };
  const now = o.now ?? new Date();
  const start = applyhomeCalls.count;
  const res: PresaleIngestResult = { calls: 0, notices: 0, models: 0, geocoded: 0, refused: [], results: 0, resultsRefused: false, failed: 0 };
  const since = ymd(new Date(now.getTime() - o.lookbackDays * 86_400_000));

  for (const kind of ['apt', 'remndr'] as const) {
    try {
      const list = await fetchPresales(kind, since);
      for (const p of list) {
        await exec(
          `INSERT INTO presales (id, pblanc_no, kind, name, address, region, units, notice_date, receipt_begin, receipt_end, winner_date, contract_begin, contract_end, move_in, url, rules, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
           -- 정정 공고로 주소가 바뀌면 자리를 다시 찾는다 (lat을 address보다 먼저 적어야 옛 주소와 견준다)
           ON DUPLICATE KEY UPDATE lat = IF(address <=> VALUES(address), lat, NULL), pblanc_no = VALUES(pblanc_no), name = VALUES(name), address = VALUES(address), region = VALUES(region), units = VALUES(units),
             notice_date = VALUES(notice_date), receipt_begin = VALUES(receipt_begin), receipt_end = VALUES(receipt_end), winner_date = VALUES(winner_date),
             contract_begin = VALUES(contract_begin), contract_end = VALUES(contract_end), move_in = VALUES(move_in), url = VALUES(url), rules = VALUES(rules), updated_at = VALUES(updated_at)`,
          [p.id, p.pblancNo, p.kind, p.name, p.address, p.region, p.units, p.noticeDate, p.receiptBegin, p.receiptEnd, p.winnerDate, p.contractBegin, p.contractEnd, p.moveIn, p.url, p.rules],
        );
        res.notices++;
      }
    } catch (e) {
      res.failed++;
      if (e instanceof ApplyhomeError && (e.status === 401 || e.status === 403)) res.refused.push(kind);
      else console.warn(`[ingest] 청약홈 ${kind} 목록 실패`, e instanceof Error ? e.message : e);
    }
  }

  // 주택형별 분양가: 아직 없는 공고만, 최근 공고부터. 공고보다 늦게 올라오기도 해서 분양가가 빈 공고는 공고일부터 14일까지 다시 받는다.
  // 접수가 끝나지 않은 공고는 정정될 수 있어 사흘에 한 번 다시 받는다 (빈 공고를 먼저)
  const needModels = await query<RowDataPacket>(
    `SELECT id, pblanc_no, kind, min_price FROM presales
     WHERE models_json IS NULL OR (min_price IS NULL AND notice_date >= ?) OR (receipt_end >= ? AND MOD(DATEDIFF(?, notice_date), 3) = 0)
     ORDER BY min_price IS NULL DESC, notice_date DESC LIMIT ?`,
    [ymd(new Date(now.getTime() - 14 * 86_400_000)), ymd(now), ymd(now), o.maxModelCalls],
  );
  for (const r of needModels) {
    if (res.refused.includes(r.kind as PresaleKind)) continue;
    try {
      const models = await fetchModels(r.kind as PresaleKind, r.id as string, r.pblanc_no as string);
      const prices = models.map((m) => m.price).filter((v): v is number => v !== null);
      // 다시 받은 것이 비었으면 전에 받은 분양가를 지우지 않는다
      if (prices.length === 0 && r.min_price != null) continue;
      await exec('UPDATE presales SET models_json = ?, min_price = ?, max_price = ? WHERE id = ?', [
        JSON.stringify(models),
        prices.length ? Math.min(...prices) : null,
        prices.length ? Math.max(...prices) : null,
        r.id,
      ]);
      res.models++;
    } catch (e) {
      res.failed++;
      if (e instanceof ApplyhomeError && (e.status === 401 || e.status === 403 || e.status === 429)) break;
    }
    await sleep(o.pauseMs);
  }

  // 당첨 결과: 발표가 끝난 APT 공고. 가점은 경쟁률보다 늦게 올라올 수 있어 2주 동안은 가점이 없으면 다시 받는다
  const today = ymd(now);
  const needResults = await query<RowDataPacket>(
    `SELECT id, pblanc_no FROM presales WHERE kind = 'apt' AND winner_date IS NOT NULL AND winner_date < ? AND winner_date >= ?
       AND (results_json IS NULL OR (results_json NOT REGEXP '"avgScore":[0-9]' AND winner_date >= ?)) ORDER BY winner_date DESC LIMIT ?`,
    [today, ymd(new Date(now.getTime() - 60 * 86_400_000)), ymd(new Date(now.getTime() - 14 * 86_400_000)), o.maxResults],
  );
  for (const r of needResults) {
    try {
      const results = await fetchResults(r.id as string, r.pblanc_no as string);
      // 빈 응답이 이미 받아 둔 경쟁률을 지우지 않게
      await exec(`UPDATE presales SET results_json = ${results.length ? '?' : 'COALESCE(results_json, ?)'} WHERE id = ?`, [JSON.stringify(results), r.id]);
      if (results.length) res.results++;
    } catch (e) {
      res.failed++;
      if (e instanceof ApplyhomeError && (e.status === 401 || e.status === 403 || e.status === 429)) {
        res.resultsRefused = e.status !== 429;
        break;
      }
    }
    await sleep(o.pauseMs);
  }
  res.calls = applyhomeCalls.count - start;

  // 좌표: 주소로 찾고, 못 찾으면 단지 이름으로, 그래도 없으면 동네(도로명·동)까지만. 못 찾은 공고는 다음 배치에서 다시
  const key = o.kakaoKey;
  if (key && o.maxGeocode > 0) {
    // '일원동·일원로'는 예전에 '일원'에서 잘려 구 한가운데로 잡혔다. 몇 건뿐이라 하루 한 번 다시 찾아 바로잡는다
    const todo = await query<RowDataPacket>(
      `SELECT id, name, address, region FROM presales WHERE lat IS NULL OR (address REGEXP '일원(동|로|길)' AND geocoded_at < UTC_TIMESTAMP() - INTERVAL 20 HOUR)
       ORDER BY lat IS NULL DESC, notice_date DESC LIMIT ?`,
      [o.maxGeocode],
    );
    for (const r of todo) {
      try {
        let hit = await kakao(key, 'address', addressForGeocode(r.address as string));
        if (hit === 'stop') break;
        if (!hit) {
          hit = await kakao(key, 'keyword', `${addressForGeocode(r.address as string).split(' ').slice(0, 2).join(' ')} ${r.name as string}`);
          if (hit === 'stop') break;
        }
        const area = areaForGeocode(r.address as string);
        if (!hit && area !== addressForGeocode(r.address as string)) {
          hit = await kakao(key, 'address', area);
          if (hit === 'stop') break;
        }
        await exec('UPDATE presales SET lat = COALESCE(?, lat), lng = COALESCE(?, lng), geocoded_at = UTC_TIMESTAMP() WHERE id = ?', [hit?.lat ?? null, hit?.lng ?? null, r.id]);
        if (hit) res.geocoded++;
      } catch {
        /* 다음 공고 */
      }
      await sleep(100);
    }
  }

  // 오래된 공고는 지운다 (지도에는 최근 것만)
  await exec('DELETE FROM presales WHERE notice_date IS NOT NULL AND notice_date < ?', [ymd(new Date(now.getTime() - o.keepDays * 86_400_000))]);
  return res;
}

async function kakao(key: string, kind: 'address' | 'keyword', q: string): Promise<{ lat: number; lng: number } | null | 'stop'> {
  if (!q.trim()) return null;
  const r = await fetch(`https://dapi.kakao.com/v2/local/search/${kind}.json?query=${encodeURIComponent(q)}&size=1`, {
    headers: { Authorization: `KakaoAK ${key}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (r.status === 401 || r.status === 403 || r.status === 429) {
    console.warn(`[ingest] 카카오 ${kind} 검색 ${r.status}, 분양 좌표 채우기를 멈춤`);
    return 'stop';
  }
  if (!r.ok) return null;
  const d = ((await r.json()) as { documents?: Array<{ x: string; y: string }> }).documents?.[0];
  return d ? { lat: Number(d.y), lng: Number(d.x) } : null;
}

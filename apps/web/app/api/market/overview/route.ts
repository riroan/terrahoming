import { districtOverview, type DistrictOverview } from '@terrahoming/engine';
import { SEOUL_DISTRICTS } from '@/lib/seoulMap';
import { GYEONGGI_DISTRICTS } from '@/lib/capitalMap';
import { clampMonths, errorResponse, fetchRentsOrNull, fetchTrades, hasKey, parseHouseType, pool, type HouseType } from '@/lib/molit';
import { json } from '@/lib/json';

export const dynamic = 'force-dynamic';

type Result = { districts: DistrictOverview[]; failed: number; rentFailed: number; firstError: unknown };
/** 구 25곳의 석 달 거래(약 10만 줄)를 묶는 계산이라 결과를 10분 들고 있는다. 동시에 온 요청도 한 번만 계산한다 */
const memo = new Map<string, { at: number; value: Promise<Result> }>();
function overviewOf(region: 'seoul' | 'gyeonggi', months: number, type: HouseType): Promise<Result> {
  const key = `${region}:${months}:${type}`;
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.value;
  const value = compute(region === 'gyeonggi' ? GYEONGGI_DISTRICTS : SEOUL_DISTRICTS, months, type);
  const entry = { at: Date.now(), value };
  memo.set(key, entry);
  // 일부라도 실패한 결과는 붙잡아 두지 않는다
  const drop = () => memo.get(key) === entry && memo.delete(key);
  value.then((r) => (r.failed || r.rentFailed) && drop(), drop);
  return value;
}

async function compute(places: typeof SEOUL_DISTRICTS | typeof GYEONGGI_DISTRICTS, months: number, type: HouseType): Promise<Result> {
  // 한 곳이 실패해도 나머지는 보여 준다 (실패한 곳은 빼고, 모두 실패하면 오류)
  let failed = 0;
  let rentFailed = 0;
  let firstError: unknown;
  const all = await pool([...places], 4, async (d) => {
    try {
      // 전월세는 실패해도 매매 개요는 보여 준다 (전세 색칠만 빠진다)
      const [trades, rents] = await Promise.all([fetchTrades(d.code, months, type), fetchRentsOrNull(d.code, months, type)]);
      if (!rents) rentFailed++;
      return districtOverview(d.code, trades, rents);
    } catch (e) {
      failed++;
      firstError ??= e;
      return null;
    }
  });
  return { districts: all.filter((d) => d !== null), failed, rentFailed, firstError };
}

/** 서울 25개 구(지도 색칠용) 또는 경기 규제지역 요약 */
export async function GET(req: Request) {
  if (!hasKey()) return Response.json({ error: 'no_key' }, { status: 503 });
  const params = new URL(req.url).searchParams;
  const months = clampMonths(params.get('months'), 3);
  const type = parseHouseType(params.get('type'));
  const region = params.get('region') === 'gyeonggi' ? 'gyeonggi' : 'seoul';
  try {
    const { districts, failed, rentFailed, firstError } = await overviewOf(region, months, type);
    if (districts.length === 0) throw firstError;
    if (failed) console.warn(`[market] 개요 ${failed}곳 실패`, firstError instanceof Error ? firstError.message : firstError);
    return json(
      req,
      // rentPartial: 전월세를 못 받은 곳이 있다 (전세 색칠만 빠짐). 브라우저가 붙잡고 있지 않게 한다
      { months, type, districts, partial: failed > 0, rentPartial: rentFailed > 0 },
      { headers: { 'cache-control': failed || rentFailed ? 'no-store' : 'public, max-age=1800' } },
    );
  } catch (e) {
    return errorResponse(e);
  }
}

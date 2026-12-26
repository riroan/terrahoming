import { LAWD_CODES, groupByComplex, marketSignals, pairedChange, recentDealMonths, summarizeJeonse, summarizeTrades } from '@terrahoming/engine';
import { VALID_LAWD, clampMonths, dataAsOf, errorResponse, fetchRentsOrNull, fetchTrades, parseHouseType, tradeKind } from '@/lib/molit';
import { json } from '@/lib/json';

export const dynamic = 'force-dynamic';

const KNOWN = new Set(Object.values(LAWD_CODES));

/** 한 시군구의 최근 실거래 요약 */
export async function GET(req: Request, ctx: { params: Promise<{ lawd: string }> }) {
  const { lawd } = await ctx.params;
  if (!VALID_LAWD.test(lawd) || !KNOWN.has(lawd)) return Response.json({ error: 'bad_lawd' }, { status: 400 });
  const params = new URL(req.url).searchParams;
  const months = clampMonths(params.get('months'), 6);
  const type = parseHouseType(params.get('type'));
  // 구별 색칠 지도의 가격 변화와 같은 기간(최근 3개월)
  const last3 = new Set(recentDealMonths(3));
  try {
    // 이상 신호(거래량 기준선)는 늘 12개월로 본다. 배치가 DB에 12개월을 쌓아 두어 추가 호출은 거의 없다
    const [trades, rents, year] = await Promise.all([fetchTrades(lawd, months, type), fetchRentsOrNull(lawd, months, type), months >= 12 ? null : fetchTrades(lawd, 12, type).catch(() => null)]);
    return json(
      req,
      {
        lawd,
        months,
        type,
        asOf: dataAsOf(tradeKind(type), lawd, months),
        summary: summarizeTrades(trades, 30),
        jeonse: rents ? summarizeJeonse(rents, trades) : null,
        signals: marketSignals(year ?? trades),
        change: pairedChange(trades.filter((t) => last3.has(t.date.slice(0, 7).replace('-', '')))) ?? null,
        // 단지 찾기용. 화면이 면적별 중앙값·건수·기간 안 최고가를 여기서 세므로 자르지 않는다 (대단지는 한 해 수백 건)
        complexes: groupByComplex(trades),
      },
      // 전월세만 실패했으면 브라우저에 오래 두지 않는다 (서버는 1분 뒤 다시 시도)
      { headers: { 'cache-control': rents ? 'public, max-age=1800' : 'public, max-age=60' } },
    );
  } catch (e) {
    return errorResponse(e);
  }
}

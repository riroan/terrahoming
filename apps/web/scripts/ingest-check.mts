// 가짜 국토부·카카오 응답으로 새벽 배치의 호출 수와 DB 읽기 경로를 확인한다 (실제 API는 부르지 않는다)
// 사용법: DATABASE_URL=mysql://user:pass@localhost:3306/빈DB pnpm --filter web check:ingest (DB를 비우고 다시 돌린다. CI는 MySQL 8로 돌린다)
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL (빈 테스트 DB)이 필요해요');
process.env.MOLIT_SERVICE_KEY = 'dummy';
process.env.KAKAO_REST_KEY = 'dummy';
let molit = 0, kakao = 0;
/** 켜면 국토부가 정상 코드로 0건을 준다 */
let empty = false;
/** 켜면 국토부가 모두 이 상태 코드로 거절한다 */
let down = 0;
/** 이 단지의 거래를 뺀다 (계약 해제) */
let cancelled = '';
/** 켜면 청약홈 주택형 자료가 비어 있다 (공고가 먼저 올라온 때) */
let noModels = true;
const kaptAsked: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string) => {
  const u = String(url);
  if (u.includes('dapi.kakao.com')) { kakao++; return new Response(JSON.stringify({ documents: [{ x: '127.03', y: '37.50' }] }), { status: 200 }); }
  // 청약홈: 공고 하나. 주택형은 noModels가 켜져 있으면 아직 없다
  if (u.includes('api.odcloud.kr')) {
    const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
    const data = u.includes('getAPTLttotPblancDetail') ? [{ HOUSE_MANAGE_NO: '1', PBLANC_NO: '1', HOUSE_NM: '새단지', HSSPLY_ADRES: '서울특별시 강남구 역삼동 1', RCRIT_PBLANC_DE: today }] : u.includes('getAPTLttotPblancMdl') && !noModels ? [{ HOUSE_TY: '084.9800A', LTTOT_TOP_AMOUNT: '95000', SUPLY_HSHLDCO: 10 }] : [];
    return new Response(JSON.stringify({ data, matchCount: data.length }));
  }
  // K-apt: 강남구에 단지 셋. 첫 단지는 늘 500, 둘째가 실거래의 가단지(역삼동 1), 셋째는 kaptLimit이면 한도 초과
  if (u.includes('/1613000/Apt') && !u.includes('RTMS')) {
    const kapt = (body: unknown) => Response.json({ response: { header: { resultCode: '00' }, body } });
    if (u.includes('getSigunguAptList')) return kapt(u.includes('sigunguCode=11680') ? { items: ['K1', 'K2', 'K3'].map((kaptCode) => ({ kaptCode })), totalCount: 3 } : { items: [], totalCount: 0 });
    const code = /kaptCode=(\w+)/.exec(u)![1]!;
    kaptAsked.push(code);
    if (code === 'K1') return new Response('<html></html>', { status: 500 });
    if (code === 'K3') return Response.json({ OpenAPI_ServiceResponse: { cmmMsgHeader: { errMsg: 'LIMITED', returnReasonCode: '22' } } });
    return kapt({ item: { kaptName: '가단지', kaptAddr: '서울특별시 강남구 역삼동 1 가단지', kaptdaCnt: 500, kaptdPcnt: '600' } });
  }
  molit++;
  const ymd = /DEAL_YMD=(\d{6})/.exec(u)![1]!;
  const y = ymd.slice(0, 4), m = String(Number(ymd.slice(4)));
  if (down) return new Response('', { status: down });
  if (empty) return new Response('<response><header><resultCode>00</resultCode></header><body><items></items><totalCount>0</totalCount></body></response>');
  if (u.includes('Rent')) return new Response(`<response><header><resultCode>00</resultCode></header><body><items><item><deposit>40,000</deposit><monthlyRent>0</monthlyRent><dealYear>${y}</dealYear><dealMonth>${m}</dealMonth><dealDay>1</dealDay><aptNm>가단지</aptNm><mhouseNm>가빌라</mhouseNm><umdNm>역삼동</umdNm><jibun>1</jibun><excluUseAr>84.9</excluUseAr><floor>3</floor></item></items><totalCount>1</totalCount></body></response>`);
  const xml = `<response><header><resultCode>00</resultCode></header><body><items><item><aptNm>가단지</aptNm><mhouseNm>가빌라</mhouseNm><umdNm>역삼동</umdNm><jibun>1</jibun><excluUseAr>84.9</excluUseAr><floor>5</floor><dealAmount>95,000</dealAmount><dealYear>${y}</dealYear><dealMonth>${m}</dealMonth><dealDay>7</dealDay><buildYear>2001</buildYear></item><item><aptNm>나단지</aptNm><mhouseNm>나빌라</mhouseNm><umdNm>도곡동</umdNm><jibun>2</jibun><excluUseAr>59.9</excluUseAr><floor>2</floor><dealAmount>70,000</dealAmount><dealYear>${y}</dealYear><dealMonth>${m}</dealMonth><dealDay>9</dealDay><buildYear>2010</buildYear></item><item><aptNm>다|단지</aptNm><mhouseNm>다빌라</mhouseNm><umdNm>도곡동</umdNm><jibun>3</jibun><excluUseAr>59.9</excluUseAr><floor>2</floor><dealAmount>60,000</dealAmount><dealYear>${y}</dealYear><dealMonth>${m}</dealMonth><dealDay>9</dealDay><buildYear>2010</buildYear></item></items><totalCount>3</totalCount></body></response>`;
  return new Response(cancelled ? xml.replace(new RegExp(`<item><aptNm>${cancelled}.*?</item>`), '') : xml);
}) as typeof fetch;
void realFetch;

const { runIngest } = await import('../lib/ingest');
const { fetchTrades } = await import('../lib/molit');
const { query, db } = await import('../lib/db');

const r1 = await runIngest({ maxCalls: 400, pauseMs: 0, months: 12 });
console.log('1차', JSON.stringify(r1), 'molit', molit, 'kakao', kakao);
molit = 0;
const r2 = await runIngest({ maxCalls: 5000, pauseMs: 0, months: 12 });
console.log('2차(예산 남은 달 채움)', JSON.stringify(r2), 'molit', molit);
molit = 0;
const r3 = await runIngest({ maxCalls: 5000, pauseMs: 0, months: 12 });
console.log('3차(같은 날 다시: 다 건너뛰어야 함)', JSON.stringify(r3), 'molit', molit);
molit = 0;
const t = await fetchTrades('11680', 3);
console.log('사용자 요청 강남구 3개월 매매', t.length, '건, 국토부 호출', molit);
console.log(await query('SELECT kind, lawd, dong, deals, median_price, median_per_pyeong FROM area_stats WHERE lawd = ? ORDER BY kind, dong', ['11680']));
console.log(await query('SELECT COUNT(*) n, SUM(lat IS NOT NULL) geo FROM complexes'));
console.log(await query('SELECT id, api_calls, geocode_calls, failed, note FROM ingest_runs ORDER BY id'));

const { exec, withLock } = await import('../lib/db');
const must = (ok: boolean, what: string) => { console.log(ok ? 'ok  ' : '실패', what); if (!ok) process.exitCode = 1; };

// 오래 멈췄다 다시 돌 때: 신고가 덜 들어온 채 저장된 지난 달은 다시 받고, 다 들어온 뒤 받은 달은 그대로 둔다
const { recentDealMonths } = await import('@terrahoming/engine');
const months12 = recentDealMonths(12);
const { rotatingMonth } = await import('../lib/ingest');
const turn = rotatingMonth(months12, 3)!; // 오늘 다시 받을 차례인 지난 달
const old = months12[5] === turn ? months12[4]! : months12[5]!; // 매일 새로 받는 최근 3개월보다 앞선 달
const day = (ymd: string, plus: number, d: number) => new Date(Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(4)) - 1 + plus, d)).toISOString().slice(0, 10);
await exec('UPDATE molit_months SET fetched_at = ? WHERE lawd = ? AND ymd = ? AND kind = ?', [day(old, 0, 20), '11680', old, 'trade']);
await exec('UPDATE molit_months SET fetched_at = ? WHERE lawd = ? AND ymd = ? AND kind = ?', [day(old, 2, 5), '11650', old, 'trade']);
// 지도 지역이 아니라 사용자가 검색해 들어온 곳도 같다
await exec('INSERT INTO molit_months (kind, lawd, ymd, rows_json, row_count, fetched_at) VALUES (?, ?, ?, ?, 0, ?), (?, ?, ?, ?, 0, ?)', ['trade', '26350', old, '[]', day(old, 0, 20), 'trade', '26380', old, '[]', day(old, 2, 5)]);
// 거래가 끊긴 동·단지: 지난 배치가 남긴 집계
await exec("INSERT INTO area_stats (kind, lawd, dong, months, deals, median_price, median_per_pyeong, updated_at) VALUES ('apt', '11680', '없어진동', 3, 7, 50000, 3000, '2025-01-01')");
await exec("INSERT INTO complexes (lawd, dong, jibun, name, kind, lat, lng, geocoded_at, last_price, last_area, last_date, deals_12m) VALUES ('11680', '역삼동', '9', '옛단지', 'apt', 37.5, 127, '2025-01-01', 50000, 59, '2020-01-05', 4)");
const at = async (lawd: string) => String((await query('SELECT fetched_at FROM molit_months WHERE lawd = ? AND ymd = ? AND kind = ?', [lawd, old, 'trade']))[0]!.fetched_at);
const [settledMap, settledSearched] = [await at('11650'), await at('26380')];
const [staleMap, staleSearched] = [await at('11680'), await at('26350')];
await runIngest({ maxCalls: 5000, pauseMs: 0, months: 12 });
must((await at('11680')) !== staleMap && (await at('26350')) !== staleSearched, '신고가 덜 들어온 채 저장된 지난 달은 다시 받는다');
must((await at('11650')) === settledMap && (await at('26380')) === settledSearched, '신고 기한이 지난 뒤 받은 달은 다시 받지 않는다');
const [gone] = await query("SELECT deals, median_price FROM area_stats WHERE lawd = '11680' AND dong = '없어진동'");
must(Number(gone!.deals) === 0 && gone!.median_price === null, '최근 3개월 거래가 없어진 동은 0건으로');
const cs = await query("SELECT name, deals_12m FROM complexes WHERE lawd = '11680' ORDER BY name");
must(cs.length === 4 && cs.some((c) => c.name === '다|단지') && cs.every((c) => (c.name === '옛단지' ? Number(c.deals_12m) === 0 : Number(c.deals_12m) > 0)), '12개월 안에 거래가 없는 단지는 0건으로, 나머지는 그대로');

// 거래가 모두 취소된 단지는 지도에서 빠진다 (자료를 다 읽었을 때만)
cancelled = '나단지';
await exec("UPDATE molit_months SET fetched_at = '2020-01-01' WHERE kind = 'trade' AND lawd IN ('11680', '11650')");
await runIngest({ maxCalls: 5000, pauseMs: 0, months: 12 });
cancelled = '';
const deals = async (name: string) => Number((await query('SELECT deals_12m n FROM complexes WHERE lawd = ? AND name = ?', ['11680', name]))[0]!.n);
must((await deals('나단지')) === 0 && (await deals('가단지')) > 0, '거래가 모두 취소된 단지는 0건으로, 남은 단지는 그대로');

// 좌표를 못 찾은 단지는 2주 뒤 다시 찾는다
await exec("UPDATE complexes SET lat = NULL, geocoded_at = '2025-01-01' WHERE lawd = '11680' AND name = '가단지'");
await exec("UPDATE complexes SET lat = NULL, geocoded_at = UTC_TIMESTAMP() WHERE lawd = '11650' AND name = '가단지'");
await runIngest({ maxCalls: 0, pauseMs: 0, months: 3 });
const lat = async (lawd: string) => (await query("SELECT lat FROM complexes WHERE lawd = ? AND name = '가단지'", [lawd]))[0]!.lat;
must((await lat('11680')) !== null && (await lat('11650')) === null, '못 찾은 좌표는 2주가 지나야 다시 찾는다');

// 신고가 끝난 지난 달도 하루 한 달씩 매매를 다시 받는다 (뒤늦은 계약 해제)
await exec('UPDATE molit_months SET fetched_at = ? WHERE lawd = ? AND ymd IN (?)', [day(turn, 3, 5), '11680', months12]);
const before = await query('SELECT kind, ymd, fetched_at FROM molit_months WHERE lawd = ?', ['11680']);
await runIngest({ maxCalls: 5000, pauseMs: 0, months: 12 });
const after = await query('SELECT kind, ymd, fetched_at FROM molit_months WHERE lawd = ?', ['11680']);
const redone = after.filter((r) => String(r.ymd) < months12[9]! && String(before.find((b) => b.kind === r.kind && b.ymd === r.ymd)!.fetched_at) !== String(r.fetched_at)).filter((r) => r.kind === 'trade' || r.kind === 'villaTrade');
must(redone.some((r) => r.ymd === turn) && new Set(Array.from({ length: 9 }, (_, i) => rotatingMonth(months12, 3, new Date(Date.now() + i * 86_400_000)))).size === 9, '지난 달 매매를 하루 한 달씩 돌아가며 다시 받는다');

// 분양: 공고보다 주택형이 늦게 올라와도 다음 배치가 채우고, 채운 뒤에는 다시 부르지 않는다
const presale = async () => (await query('SELECT models_json, min_price FROM presales'))[0]!;
must((await presale()).min_price === null, '주택형이 아직 없으면 분양가 없이 저장한다');
noModels = false;
const p1 = await runIngest({ maxCalls: 0, pauseMs: 0, months: 3 });
must(p1!.presale!.models === 1 && Number((await presale()).min_price) === 95000, '늦게 올라온 주택형·분양가를 다음 배치가 채운다');
const p2 = await runIngest({ maxCalls: 0, pauseMs: 0, months: 3 });
must(p2!.presale!.models === 0, '분양가를 받은 공고는 다시 부르지 않는다');
// 접수가 끝나지 않은 공고는 사흘에 한 번 분양가를 다시 받는다 (정정 공고)
const kstDay = (d: number) => new Date(Date.now() + (9 + d * 24) * 3600_000).toISOString().slice(0, 10);
for (const [id, notice, end] of [['8', -3, 1], ['9', -4, 1], ['10', -3, -1]] as const)
  await exec("INSERT INTO presales (id, pblanc_no, kind, name, address, region, units, notice_date, receipt_end, models_json, min_price, updated_at) SELECT ?, ?, kind, '정정', address, region, units, ?, ?, '[]', 1, updated_at FROM presales WHERE id = '1'", [id, id, kstDay(notice), kstDay(end)]);
await runIngest({ maxCalls: 0, pauseMs: 0, months: 3 });
const priceOf = async (id: string) => Number((await query('SELECT min_price FROM presales WHERE id = ?', [id]))[0]!.min_price);
must((await priceOf('8')) === 95000 && (await priceOf('9')) === 1 && (await priceOf('10')) === 1, '접수 전·중인 공고만 사흘에 한 번 분양가를 다시 받는다');
await exec("DELETE FROM presales WHERE id IN ('8', '9', '10')");
// 정정 공고로 주소가 바뀌었거나 예전에 '일원'에서 잘려 엉뚱하게 잡힌 자리는 다시 찾고, 멀쩡한 자리는 그대로 둔다
const spot = async (id: string) => Number((await query('SELECT lat FROM presales WHERE id = ?', [id]))[0]!.lat);
await exec("INSERT INTO presales (id, pblanc_no, kind, name, address, region, units, notice_date, lat, lng, geocoded_at, updated_at) SELECT '2', '2', kind, '일원단지', '서울특별시 강남구 일원동 612', region, units, notice_date, 1, 1, '2025-01-01', updated_at FROM presales WHERE id = '1'");
await exec("INSERT INTO presales (id, pblanc_no, kind, name, address, region, units, notice_date, lat, lng, geocoded_at, updated_at) SELECT '3', '3', kind, '그대로', '서울특별시 강남구 개포동 1', region, units, notice_date, 1, 1, '2025-01-01', updated_at FROM presales WHERE id = '1'");
await exec("UPDATE presales SET lat = 1, address = '서울특별시 강남구 옛주소 9' WHERE id = '1'");
await runIngest({ maxCalls: 0, pauseMs: 0, months: 3 });
must((await spot('1')) === 37.5 && (await spot('2')) === 37.5 && (await spot('3')) === 1, '주소가 바뀐 공고와 일원동 공고는 자리를 다시 찾는다');

// K-apt: 오류 나는 단지는 일주일 건너뛰고 나머지를 받는다. 한도 초과로 멈춰도 받은 정보는 단지에 옮긴다
const [ga] = await query("SELECT households, parking FROM complexes WHERE lawd = '11680' AND name = '가단지'");
kaptAsked.length = 0;
await runIngest({ maxCalls: 0, pauseMs: 0, months: 3 });
must(ga!.households === 500 && ga!.parking === 600 && !kaptAsked.includes('K1') && kaptAsked.includes('K3'), 'K-apt 단지 하나가 계속 실패해도 나머지를 받아 단지에 옮긴다');

// 한 지번에 K-apt 단지가 여럿이면 이름이 같은 것으로, 없으면 세대수가 많은 것으로
await exec("INSERT INTO kapt (kapt_code, lawd, dong, jibun, name, households, fetched_at) SELECT 'K8', lawd, dong, jibun, '가단지 임대', 9000, fetched_at FROM kapt WHERE kapt_code = 'K2'");
await runIngest({ maxCalls: 0, pauseMs: 0, months: 3 });
const homes = async () => Number((await query("SELECT households FROM complexes WHERE lawd = '11680' AND name = '가단지'"))[0]!.households);
const same = await homes();
await exec("UPDATE kapt SET name = '옛이름' WHERE kapt_code = 'K2'");
await runIngest({ maxCalls: 0, pauseMs: 0, months: 3 });
must(same === 500 && (await homes()) === 9000, '한 지번에 K-apt 단지가 여럿이면 이름이 같은 것, 없으면 세대수가 많은 것');

// 장애: 배치가 버티고, 있던 자료를 지키는지
await exec("UPDATE molit_months SET row_count = 300, fetched_at = '2020-01-01'");
empty = true;
const e4 = await runIngest({ maxCalls: 5000, pauseMs: 0, months: 3 }).then(() => '', (e: Error) => e.message);
empty = false;
const [kept] = await query('SELECT MIN(row_count) lo FROM molit_months');
must(e4.includes('0건 응답') &&  Number(kept!.lo) === 300, '갑자기 0건이 와도 있던 달 자료를 덮지 않는다');
// 국토부가 통째로 막히면 실패로 끝나고, 자료 시각은 마지막으로 받은 때 그대로다
await exec("UPDATE molit_months SET fetched_at = '2026-01-02'");
const { DB_MONTH_CACHE, fetchTrades: again } = await import('../lib/molit');
DB_MONTH_CACHE.ttlMs = 0;
for (const code of [500, 401]) {
  down = code;
  const e = await runIngest({ maxCalls: 5000, pauseMs: 0, months: 3 }).then(() => '', (x: Error) => x.message);
  const [age] = await query("SELECT MAX(updated_at) at FROM area_stats WHERE kind = 'apt' AND dong = ''");
  must(e.includes('하나도 받지 못함') && new Date(age!.at as Date).toISOString().startsWith('2026-01-0'), `국토부가 ${code}로 막히면 배치가 실패하고 자료 시각이 새로워지지 않는다`);
}
// 새 달 첫날: 이번 달이 아직 없고 국토부도 막혔으면 받아 둔 달만으로 보여 준다
await exec('DELETE FROM molit_months WHERE lawd = ? AND ymd = ?', ['11620', months12[11]!]);
must((await again('11620', 3).catch(() => [])).length > 0, '이번 달을 못 받아도 받아 둔 달은 보인다');
// DB가 잠깐 끊긴 동안 국토부도 '권한 없음'이면 실패하지만, DB가 돌아오면 몇 초 안에 다시 보인다 (30분 붙잡지 않게)
const { fetchMonth, forgetMonth } = await import('../lib/molit');
const past = months12[10]!;
forgetMonth('trade', '11620', past);
await exec('RENAME TABLE molit_months TO molit_months_away');
const off = await fetchMonth('trade', '11620', past).then(() => 'ok', () => 'fail');
await exec('RENAME TABLE molit_months_away TO molit_months');
const back = await fetchMonth('trade', '11620', past, Date.now() + 6_000).then((x) => x.length, () => 0);
must(off === 'fail' && back > 0, 'DB가 끊겼다 돌아오면 몇 초 안에 시세가 다시 보인다');
down = 0;
await exec('DROP TABLE area_stats');
const err = await runIngest({ maxCalls: 0, pauseMs: 0, months: 3 }).then(() => '', (e: Error) => e.message);
const [last] = await query('SELECT finished_at, note FROM ingest_runs ORDER BY id DESC LIMIT 1');
must(err.includes('구·동 집계') && !err.includes('단지 등록') && last!.finished_at === null && String(last!.note).includes('구·동 집계'), '집계가 실패해도 뒤 단계를 돌리고, 실패로 기록한다');
const done = await withLock('homeready_ingest', async () => {
  const [me] = await query("SELECT IS_USED_LOCK('homeready_ingest') id");
  await exec(`KILL ${Number(me!.id)}`);
  return 'done';
}).catch((e: Error) => e.message);
must(done === 'done', '잠금 연결이 끊겨도 끝난 배치를 실패로 만들지 않는다');
await db().end();

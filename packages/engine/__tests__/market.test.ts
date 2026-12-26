import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { regionOf, complexAreaStats, LAWD_CODES, searchWords, PYEONG_M2, REGULATED_AREAS, affordableUnits, vsComplexMedian, isPeriodHigh, withLotInName, priceHistogram, pairedChange, highJeonseUnits, searchComplexes, complexAreas, basePrice, jeonseKey, parseRentsXml, summarizeJeonse, districtOverview, groupByComplex, matchComplex, parseTradesXml, quantiles, recentDealMonths, shareAtOrBelow, summarizeTrades } from '../src';

const xml = readFileSync(join(__dirname, 'fixtures/apt-trade.xml'), 'utf8');

describe('실거래가 응답 해석', () => {
  test('해제 거래는 빼고 금액 쉼표·공백 처리', () => {
    const r = parseTradesXml(xml);
    expect(r.ok).toBe(true);
    expect(r.trades).toHaveLength(4);
    expect(r.trades[0]).toEqual({ aptName: '테스트아파트A', dong: '상계동', jibun: '100', areaM2: 59.99, floor: 7, price: 82_500, date: '2026-11-03', buildYear: 1990 });
    expect(r.trades.some((t) => t.aptName === '테스트아파트C')).toBe(false);
  });
  test('오류 응답', () => {
    expect(parseTradesXml('<html><body>서비스 점검 중</body></html>').ok).toBe(false);
    expect(parseTradesXml('<response><header><resultCode>03</resultCode><resultMsg>NO_DATA</resultMsg></header></response>')).toMatchObject({ ok: false, error: '03 NO_DATA' });
    expect(parseTradesXml('<OpenAPI_ServiceResponse><cmmMsgHeader><returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg></cmmMsgHeader></OpenAPI_ServiceResponse>').ok).toBe(false);
  });
});

describe('시세 통계', () => {
  const s = summarizeTrades(parseTradesXml(xml).trades);
  test('면적대별 중앙값', () => {
    expect(s.bands.small).toEqual({ count: 2, median: (82_500 + 70_000) / 2 });
    expect(s.bands.mid).toEqual({ count: 1, median: 110_000 });
    expect(s.bands.large.count).toBe(1);
  });
  test('월별은 오래된 달부터, 최근 거래는 최신순', () => {
    expect(s.monthly.map((m) => m.month)).toEqual(['2026-10', '2026-11']);
    expect(s.recent[0]!.date).toBe('2026-11-21');
    const nov = [82_500 / (59.99 / PYEONG_M2), 110_000 / (84.97 / PYEONG_M2)];
    expect(s.monthly[1]!.medianPerPyeong).toBeCloseTo((nov[0]! + nov[1]!) / 2, 6);
  });
  test('최근 n개월', () => {
    expect(recentDealMonths(3, new Date(Date.UTC(2026, 0, 15)))).toEqual(['202511', '202512', '202601']);
    // 12월 1일 08시(한국) = 11월 30일 23시(UTC)여도 한국 달 기준
    expect(recentDealMonths(1, new Date(Date.UTC(2026, 10, 30, 23)))).toEqual(['202612']);
  });
});

describe('시군구 코드', () => {
  test('서울 25개구 모두 코드가 있다', () => {
    for (const g of REGULATED_AREAS.seoul) expect(LAWD_CODES[g]).toMatch(/^11\d{3}$/);
  });
  test('경기 규제지역도 모두 코드가 있고 겹치지 않는다', () => {
    for (const g of REGULATED_AREAS.gyeonggi) expect(LAWD_CODES[g]).toMatch(/^41\d{3}$/);
    expect(new Set(Object.values(LAWD_CODES)).size).toBe(Object.keys(LAWD_CODES).length);
  });
});

describe('분위수와 살 수 있는 비율', () => {
  const xs = Array.from({ length: 101 }, (_, i) => 50_000 + i * 1_000); // 5억~15억 균등
  const q = quantiles(xs);
  test('균등 분포면 분위수도 균등', () => {
    expect(q).toHaveLength(21);
    expect(q[0]).toBe(50_000);
    expect(q[10]).toBe(100_000);
    expect(q[20]).toBe(150_000);
  });
  test('비율 추정', () => {
    expect(shareAtOrBelow(q, 40_000)).toBe(0);
    expect(shareAtOrBelow(q, 100_000)).toBeCloseTo(0.5, 6);
    expect(shareAtOrBelow(q, 75_000)).toBeCloseTo(0.25, 6);
    expect(shareAtOrBelow(q, 200_000)).toBe(1);
    expect(shareAtOrBelow([], 1)).toBe(0);
  });
  test('구 요약', () => {
    const o = districtOverview('11350', parseTradesXml(xml).trades);
    expect(o).toMatchObject({ code: '11350', count: 4, medianMid: 110_000 });
    expect(o.q[0]).toBe(70_000);
    expect(o.q[20]).toBe(150_000);
    expect(o.bands?.small).toMatchObject({ count: 2, q: expect.arrayContaining([70_000, 82_500]) });
    expect(o.bands?.large.count).toBe(1);
  });
});

describe('단지별 묶기', () => {
  const cs = groupByComplex(parseTradesXml(xml).trades);
  test('같은 동·이름·건축년도끼리, 거래 많은 순', () => {
    expect(cs.map((c) => c.aptName)).toEqual(['테스트아파트A', '테스트아파트B', '테스트아파트D']);
    expect(cs[0]!.count).toBe(2);
    expect(cs[0]!.trades[0]).toEqual(['2026-11-03', 59.99, 7, 82_500]);
  });
  test('면적별 요약', () => {
    expect(complexAreas(cs[0]!).map((a) => [a.areaM2, a.count, a.median])).toEqual([[49, 1, 70_000], [59, 1, 82_500]]);
  });
  test('검색은 공백 무시, 동 이름도', () => {
    expect(matchComplex(cs[0]!, '테스트 아파트a')).toBe(true);
    expect(matchComplex(cs[0]!, '상계')).toBe(true);
    expect(matchComplex(cs[0]!, '중계')).toBe(false);
  });
});

describe('전세', () => {
  const rentXml = readFileSync(join(__dirname, 'fixtures/apt-rent.xml'), 'utf8');
  const rents = parseRentsXml(rentXml);
  test('전월세 해석', () => {
    expect(rents.ok).toBe(true);
    expect(rents.rents).toHaveLength(4);
    expect(rents.rents[1]).toMatchObject({ deposit: 10_000, monthlyRent: 120, date: '2026-11-09' });
  });
  test('전세가율은 같은 단지·면적 짝의 중앙값, 월세는 뺀다', () => {
    const j = summarizeJeonse(rents.rents, parseTradesXml(xml).trades);
    expect(j.count).toBe(3);
    expect(j.pairs).toBe(2); // A 59㎡, B 84㎡ (E는 매매가 없음)
    expect(j.ratio).toBeCloseTo((45_000 / 82_500 + 66_000 / 110_000) / 2, 6);
    expect(j.byComplexArea[jeonseKey({ dong: '상계동', aptName: '테스트아파트A', areaM2: 59.99 })]).toBe(45_000);
    expect(j.bands.large).toEqual({ count: 1, median: 70_000 });
  });
});

test('예전 한글 태그 응답도 읽는다', () => {
  const old = `<response><header><resultCode>00</resultCode></header><body><items><item><거래금액>    95,000</거래금액><건축년도>2001</건축년도><년>2026</년><법정동> 목동</법정동><아파트>옛단지</아파트><월>9</월><일>7</일><전용면적>84.9</전용면적><지번>9</지번><층>5</층><해제여부> </해제여부></item></items><totalCount>1</totalCount></body></response>`;
  expect(parseTradesXml(old).trades[0]).toEqual({ aptName: '옛단지', dong: '목동', jibun: '9', areaM2: 84.9, floor: 5, price: 95_000, date: '2026-09-07', buildYear: 2001 });
  const oldRent = `<response><body><items><item><보증금액>40,000</보증금액><월세금액>0</월세금액><년>2026</년><월>9</월><일>1</일><아파트>옛단지</아파트><법정동>목동</법정동><전용면적>84.9</전용면적><층>3</층></item></items></body></response>`;
  expect(parseRentsXml(oldRent).rents[0]).toMatchObject({ deposit: 40_000, monthlyRent: 0, aptName: '옛단지' });
});

describe('예산 안의 단지', () => {
  const mk = (aptName: string, trades: Array<[number, number]>) =>
    groupByComplex(trades.map(([areaM2, price], i) => ({ aptName, dong: '동', jibun: '', areaM2, floor: 1, price, date: `2026-10-${10 + i}`, buildYear: 2000 })))[0]!;
  const cs = [
    mk('가', [[59.9, 60_000], [59.9, 62_000], [84.9, 90_000], [84.9, 92_000]]),
    mk('나', [[84.9, 80_000], [84.9, 82_000]]),
    mk('다', [[59.9, 50_000]]), // 1건이라 뺀다
  ];
  test('예산에 가까운 순, 단지마다 가장 넓은 면적', () => {
    expect(affordableUnits(cs, 85_000).map((u) => [u.complex.aptName, u.areaM2, u.median])).toEqual([['나', 84, 81_000], ['가', 59, 61_000]]);
    expect(affordableUnits(cs, 100_000)[0]).toMatchObject({ areaM2: 84, median: 91_000 });
    expect(affordableUnits(cs, 40_000)).toEqual([]);
    // 큰 면적이 조건에 안 맞으면 그 단지의 작은 면적으로 본다 (자르기 전에 거른다)
    expect(affordableUnits(cs, 100_000, 6, 2, (_p, m2) => m2 <= 60).map((u) => [u.complex.aptName, u.areaM2])).toEqual([['가', 59]]);
  });
});

test('단지 중앙값 대비', () => {
  const ts = [100, 100, 100, 90].map((p, i) => ({ aptName: '가', dong: '동', jibun: '', areaM2: 84.9, floor: i + 1, price: p * 1000, date: `2026-10-1${i}`, buildYear: 2000 }));
  const cs = groupByComplex(ts);
  expect(vsComplexMedian(ts[3]!, cs)).toBeCloseTo(90 / 100 - 1, 6);
  expect(vsComplexMedian({ ...ts[0]!, areaM2: 59.9 }, cs)).toBeNull(); // 같은 면적 거래 없음
  expect(vsComplexMedian(ts[0]!, cs, 5)).toBeNull();
});

test('빌라는 이름에 지번을 붙여 같은 이름 건물을 나눈다', () => {
  const base = { dong: '상계동', areaM2: 59.9, floor: 2, price: 30_000, date: '2026-10-01', buildYear: 2002 };
  const ts = withLotInName([
    { ...base, aptName: '현대빌라', jibun: '100-1' },
    { ...base, aptName: '현대빌라', jibun: '200-3' },
    { ...base, aptName: ' ', jibun: '300' },
    { ...base, aptName: '그린빌라', jibun: '' },
  ]);
  expect(ts.map((t) => t.aptName)).toEqual(['현대빌라 (100-1)', '현대빌라 (200-3)', '이름 없는 빌라 (300)', '그린빌라']);
  expect(groupByComplex(ts)).toHaveLength(4);
});

test('같은 단지·면적 기준 가격 변화', () => {
  const mk = (name: string, date: string, price: number, areaM2 = 84.9) => ({ aptName: name, dong: '동', jibun: '', areaM2, floor: 3, price, date, buildYear: 2000 });
  const ts = [
    mk('가', '2026-09-05', 100_000), mk('가', '2026-10-05', 103_000), mk('가', '2026-11-05', 105_000), // +4%
    mk('나', '2026-09-10', 50_000), mk('나', '2026-11-10', 51_000), // +2%
    mk('다', '2026-10-01', 300_000), // 첫 달 거래가 없어 비교에서 빠진다 (비싼 단지가 몰려도 값이 튀지 않음)
    mk('라', '2026-09-01', 60_000), mk('라', '2026-10-01', 59_000, 59.9), // 면적이 달라 빠진다
  ];
  const c = pairedChange(ts)!;
  expect(c.pairs).toBe(2);
  expect(c.pct).toBeCloseTo((0.04 + 0.02) / 2, 6);
  expect(pairedChange([mk('가', '2026-09-05', 1), mk('가', '2026-09-20', 2)])).toBeUndefined();
});

test('전세가율 높은 단지·면적', () => {
  const t = (name: string, areaM2: number, price: number) => ({ aptName: name, dong: '동', jibun: '', areaM2, floor: 3, price, date: '2026-10-01', buildYear: 2000 });
  const cs = groupByComplex([t('가', 59.9, 30_000), t('가', 59.9, 30_000), t('가', 84.9, 50_000), t('가', 84.9, 50_000), t('나', 59.9, 40_000)]);
  const by = { '동|가|59': 27_000, '동|가|84': 30_000, '동|나|59': 39_000 };
  const r = highJeonseUnits(cs, by);
  // 가 59㎡: 90% (주의), 가 84㎡: 60% (빠짐), 나: 매매 1건이라 빠짐
  expect(r.map((u) => [u.complex.aptName, u.areaM2, Math.round(u.ratio * 100)])).toEqual([['가', 59, 90]]);
});

test('여러 구에서 단지 찾기', () => {
  const t = (name: string, dong: string, areaM2: number, price: number) => ({ aptName: name, dong, jibun: '', areaM2, floor: 3, price, date: '2026-10-01', buildYear: 2000 });
  const groups = [
    { code: '11680', trades: [t('래미안 대치팰리스', '대치동', 84.9, 300_000), t('래미안대치팰리스', '대치동', 84.9, 310_000)] },
    { code: '11350', trades: [t('상계 래미안', '상계동', 59.9, 60_000), t('상계 래미안', '상계동', 84.9, 80_000), t('상계 래미안', '상계동', 84.9, 82_000), t('주공', '래미동', 59.9, 1)] },
  ];
  const r = searchComplexes(groups, '래미안');
  // 이름이 '래미안'으로 시작하는 단지가 먼저, 공백은 무시하고 찾는다
  expect(r.map((h) => [h.code, h.aptName])).toEqual([['11680', '래미안 대치팰리스'], ['11680', '래미안대치팰리스'], ['11350', '상계 래미안']]);
  expect(r[2]).toMatchObject({ areaM2: 84, median: 81_000, count: 3 });
  expect(searchComplexes(groups, '래미동').map((h) => h.aptName)).toEqual(['주공']); // 동 이름으로도
  expect(searchComplexes(groups, '  ')).toEqual([]);
  // 동·구 이름을 섞어 띄어 쓰거나, 끝에 '아파트'를 붙여도 찾는다
  expect(searchComplexes(groups, '래미동 주공').map((h) => h.aptName)).toEqual(['주공']);
  expect(searchComplexes(groups, '주공아파트').map((h) => h.aptName)).toEqual(['주공']);
  expect(searchComplexes(groups, '래미안 주공')).toEqual([]);
  const placed = groups.map((g) => ({ ...g, place: '강남구' }));
  expect(searchComplexes(placed, '강남 주공').map((h) => h.aptName)).toEqual(['주공']);
  expect(searchComplexes(placed, '강남')).toEqual([]); // 구 이름 하나로 그 구 단지를 다 꺼내지 않는다
  expect(searchWords('대치 은마 아파트')).toEqual({ all: '대치은마', words: ['대치', '은마'] });
  expect(searchWords('아파트')).toEqual({ all: '아파트', words: ['아파트'] });
});

test('매매가 분포', () => {
  expect(priceHistogram([1, 2, 3])).toBeUndefined(); // 5건 미만
  // 5억~9억 사이 고르게 → 5천만 칸
  const xs = Array.from({ length: 41 }, (_, i) => 50_000 + i * 1_000);
  const h = priceHistogram(xs)!;
  expect(h.step).toBe(5_000);
  expect(h.start).toBe(50_000);
  expect(h.counts.reduce((a, b) => a + b, 0)).toBe(41); // 끝의 튀는 값도 빠짐없이 센다
  expect(h.counts.length).toBeLessThanOrEqual(10);
  // 아주 비싼 한 건은 마지막 칸에 들어간다
  const h2 = priceHistogram([...xs, 900_000])!;
  expect(h2.counts.reduce((a, b) => a + b, 0)).toBe(42);
  expect(h2.start + h2.step * h2.counts.length).toBeLessThan(900_000);
  expect(h2.max).toBe(900_000);
});

test('기간 안 최고가', () => {
  const ts = [100, 98, 101, 105, 105].map((p, i) => ({ aptName: '가', dong: '동', jibun: '', areaM2: 84.9, floor: i + 1, price: p * 1000, date: `2026-10-1${i}`, buildYear: 2000 }));
  const cs = groupByComplex(ts);
  expect(isPeriodHigh(ts[3]!, cs)).toBe(true); // 앞선 3건보다 비쌈
  expect(isPeriodHigh(ts[2]!, cs)).toBe(false); // 앞선 거래가 2건뿐
  expect(isPeriodHigh(ts[4]!, cs)).toBe(false); // 같은 값은 최고가 갱신이 아님
  expect(isPeriodHigh({ ...ts[3]!, areaM2: 59.9 }, cs)).toBe(false); // 다른 면적
  // 같은 날 거래는 앞선 거래로 세지 않는다
  const sameDay = groupByComplex(ts.map((t) => ({ ...t, date: '2026-10-10' })));
  expect(isPeriodHigh({ ...ts[3]!, date: '2026-10-10' }, sameDay)).toBe(false);
});

test('전월세 전환율', () => {
  const base = { aptName: '가', dong: '동', areaM2: 84.9, floor: 3, date: '2026-10-01', buildYear: 2000 };
  const rents = [
    { ...base, deposit: 50_000, monthlyRent: 0 },
    { ...base, deposit: 50_000, monthlyRent: 0 },
    // 보증금 2억, 월 100만 → 1,200 ÷ 30,000 = 4%
    { ...base, deposit: 20_000, monthlyRent: 100 },
    // 보증금 1억, 월 200만 → 2,400 ÷ 40,000 = 6%
    { ...base, deposit: 10_000, monthlyRent: 200 },
    // 보증금이 전세에 가까우면 제외
    { ...base, deposit: 48_000, monthlyRent: 30 },
    // 전세가 없는 단지는 제외
    { ...base, aptName: '나', deposit: 10_000, monthlyRent: 150 },
  ];
  const j = summarizeJeonse(rents, []);
  expect(j.conversionPairs).toBe(2);
  expect(j.conversionPct).toBe(5);
  expect(summarizeJeonse(rents.slice(0, 2), []).conversionPct).toBe(0);
});

test('월세 요약과 최근 전월세', () => {
  const base = { aptName: '가', dong: '동', areaM2: 84.9, floor: 3, buildYear: 2000 };
  const rents = [
    { ...base, deposit: 50_000, monthlyRent: 0, date: '2026-10-01' },
    { ...base, deposit: 10_000, monthlyRent: 150, date: '2026-10-05' },
    { ...base, deposit: 20_000, monthlyRent: 100, date: '2026-10-03' },
    { ...base, areaM2: 59.9, deposit: 5_000, monthlyRent: 120, date: '2026-09-01' },
  ];
  const j = summarizeJeonse(rents, [], 3);
  expect(j.wolse!.count).toBe(3);
  expect(j.wolse!.bands.mid).toEqual({ count: 2, deposit: 15_000, monthly: 125 });
  expect(j.wolse!.bands.small).toEqual({ count: 1, deposit: 5_000, monthly: 120 });
  expect(j.wolse!.byComplexArea['동|가|84']).toEqual({ count: 2, deposit: 15_000, monthly: 125 });
  // 섞어서 최근 3건과, 종류마다 최근 3건 (월세만 골라 봐도 3건)
  expect(j.recent!.map((r) => r.date)).toEqual(['2026-10-05', '2026-10-03', '2026-10-01', '2026-09-01']);
  expect(summarizeJeonse([...rents, { ...base, deposit: 9_000, monthlyRent: 90, date: '2026-08-01' }], [], 3).recent).toHaveLength(4);
});

test('개요에 전세 요약', () => {
  const t = { aptName: '가', dong: '동', jibun: '', areaM2: 84.9, floor: 3, price: 100_000, date: '2026-10-01', buildYear: 2000 };
  const r = { aptName: '가', dong: '동', areaM2: 84.9, floor: 3, deposit: 60_000, monthlyRent: 0, date: '2026-10-02', buildYear: 2000 };
  const o = districtOverview('11110', [t], [r, { ...r, deposit: 10_000, monthlyRent: 100 }]);
  expect(o.jeonse).toMatchObject({ count: 1, median: 60_000, ratio: 0.6, pairs: 1 });
  expect(o.jeonse!.bands.mid).toEqual({ count: 1, median: 60_000 });
  expect(districtOverview('11110', [t]).jeonse).toBeUndefined();
});

test('연립다세대(빌라) 응답도 같은 모양으로 읽는다', () => {
  const xml = `<response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header><body><items>
<item><mhouseNm>행복빌라</mhouseNm><umdNm>상계동</umdNm><jibun>12</jibun><excluUseAr>49.5</excluUseAr><floor>3</floor><dealAmount>25,000</dealAmount><dealYear>2026</dealYear><dealMonth>10</dealMonth><dealDay>5</dealDay><buildYear>2012</buildYear><houseType>다세대</houseType></item>
</items><totalCount>1</totalCount></body></response>`;
  const p = parseTradesXml(xml);
  expect(p.trades).toEqual([{ aptName: '행복빌라', dong: '상계동', jibun: '12', areaM2: 49.5, floor: 3, price: 25_000, date: '2026-10-05', buildYear: 2012 }]);
  const r = parseRentsXml(xml.replace('<dealAmount>25,000</dealAmount>', '<deposit>15,000</deposit><monthlyRent>0</monthlyRent>'));
  expect(r.rents[0]).toMatchObject({ aptName: '행복빌라', deposit: 15_000, monthlyRent: 0 });
});

describe('시세 정확도 (직거래·갱신 계약·기준가 기간)', () => {
  const item = (extra: string, amount = '80,000') =>
    `<item><aptNm>가</aptNm><umdNm>동</umdNm><jibun>1</jibun><excluUseAr>84.9</excluUseAr><floor>3</floor><dealAmount>${amount}</dealAmount><dealYear>2026</dealYear><dealMonth>11</dealMonth><dealDay>1</dealDay><buildYear>2000</buildYear>${extra}</item>`;
  test('직거래는 빼고 센다', () => {
    const r = parseTradesXml(`<response><header><resultCode>000</resultCode></header><body><items>${item('<dealingGbn>중개거래</dealingGbn>')}${item('<dealingGbn>직거래</dealingGbn>', '40,000')}${item('')}</items><totalCount>3</totalCount></body></response>`);
    expect(r.trades.map((t) => t.price)).toEqual([80_000, 80_000]);
    expect(r.direct).toBe(1);
  });

  const rent = (deposit: number, type: string, area = '84.9') =>
    `<item><aptNm>가</aptNm><umdNm>동</umdNm><excluUseAr>${area}</excluUseAr><floor>3</floor><deposit>${deposit.toLocaleString('en')}</deposit><monthlyRent>0</monthlyRent><dealYear>2026</dealYear><dealMonth>11</dealMonth><dealDay>1</dealDay><buildYear>2000</buildYear>${type ? `<contractType>${type}</contractType>` : ''}</item>`;
  test('갱신 계약은 전세 중앙값·전세가율에서 빼고 최근 목록에는 표시한다', () => {
    const rents = parseRentsXml(`<response><header><resultCode>000</resultCode></header><body><items>${rent(50_000, '신규')}${rent(52_000, '')}${rent(30_000, '갱신')}</items></body></response>`).rents;
    expect(rents.filter((r) => r.renewal)).toHaveLength(1);
    const trades = parseTradesXml(`<response><header><resultCode>000</resultCode></header><body><items>${item('', '100,000')}</items></body></response>`).trades;
    const j = summarizeJeonse(rents, trades);
    expect(j.count).toBe(2);
    expect(j.bands.mid.median).toBe(51_000);
    expect(j.ratio).toBeCloseTo(0.51);
    expect(j.renewals).toBe(1);
    expect(j.recent).toHaveLength(3);
    expect(districtOverview('11350', trades, rents).jeonse?.median).toBe(51_000);
  });

  test('기준가: 3개월에 5건이 안 되면 넓히고, 12개월로도 모자라면 거래 적음', () => {
    const today = new Date(2026, 11, 10);
    const t = (date: string, price: number): [string, number, number, number] => [date, 84.9, 5, price];
    // 최근 3개월 2건, 4~5개월 전 3건 → 5개월로 넓혀 5건
    const ts = [t('2026-12-01', 100_000), t('2026-10-01', 98_000), t('2026-08-01', 90_000), t('2026-07-20', 91_000), t('2026-07-15', 92_000), t('2025-01-01', 50_000)];
    expect(basePrice(ts, today)).toEqual({ median: 92_000, samples: 5, windowMonths: 5, thin: false });
    // 최근 3개월에 5건 이상이면 3개월
    const busy = [0, 1, 2, 3, 4].map((i) => t(`2026-11-0${i + 1}`, 100_000 + i * 1_000)).concat([t('2026-01-01', 1)]);
    expect(basePrice(busy, today)).toMatchObject({ median: 102_000, samples: 5, windowMonths: 3, thin: false });
    // 12개월에도 2건뿐
    expect(basePrice([t('2026-11-01', 80_000), t('2026-02-01', 70_000)], today)).toEqual({ median: 75_000, samples: 2, windowMonths: 12, thin: true });
    // 12개월 안에 거래가 없으면 받은 거래 전부로
    expect(basePrice([t('2024-01-01', 60_000)], today)).toMatchObject({ median: 60_000, samples: 1, thin: true });
  });
});

describe('complexAreaStats: 단지 카드의 면적별 매매·전세 중앙값', () => {
  const t = (areaM2: number, price: number) => ({ aptName: 'A', dong: '역삼동', jibun: '1', areaM2, floor: 5, price, date: '2026-10-01', buildYear: 2010 });
  const r = (areaM2: number, deposit: number, extra: { monthlyRent?: number; renewal?: boolean } = {}) => ({ aptName: 'A', dong: '역삼동', areaM2, floor: 5, deposit, monthlyRent: 0, date: '2026-10-01', buildYear: 2010, ...extra });
  it('면적은 소수점을 버려 묶고, 전세는 신규 전세만 센다 (갱신·월세 제외)', () => {
    const s = complexAreaStats(
      [t(84.97, 120_000), t(84.5, 110_000), t(84.2, 130_000), t(59.9, 80_000)],
      [r(84.97, 60_000), r(84.1, 64_000), r(84.9, 40_000, { renewal: true }), r(84.9, 10_000, { monthlyRent: 200 }), r(114.8, 90_000)],
    );
    expect(s).toEqual([
      { areaM2: 59, sale: 80_000, saleCount: 1, jeonse: null, jeonseCount: 0 },
      { areaM2: 84, sale: 120_000, saleCount: 3, jeonse: 62_000, jeonseCount: 2 },
      { areaM2: 114, sale: null, saleCount: 0, jeonse: 90_000, jeonseCount: 1 },
    ]);
  });
  it('거래가 없으면 빈 목록', () => expect(complexAreaStats([], [])).toEqual([]));
});

test('실거래 지도에 나오는 서울·경기 구는 모두 규제지역이다 (지도는 이 규제로 최대 매매가를 낸다)', () => {
  const all = Object.entries(LAWD_CODES);
  expect(all.length).toBeGreaterThan(30);
  for (const [name, code] of all) expect([name, regionOf(code.startsWith('41') ? 'gyeonggi' : 'seoul', name)]).toEqual([name, 'regulated']);
});

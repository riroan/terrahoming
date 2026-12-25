/** 시세 계산을 손으로 계산한 값으로 못 박는다 (구간 경계·보간·거르기) */
import { affordableUnits, bandOf, basePrice, highJeonseUnits, groupByComplex, isPeriodHigh, isPeriodLow, marketSignals, pairedChange, parseRentsXml, parseTradesXml, priceHistogram, quantiles, searchComplexes, shareAtOrBelow, summarizeJeonse, summarizeTrades, vsComplexMedian, type ComplexTrade, type Rent, type Trade } from '../src';

const T = (over: Partial<Trade> = {}): Trade => ({ aptName: '가', dong: '나동', jibun: '1', areaM2: 84.9, floor: 5, price: 100_000, date: '2026-10-10', buildYear: 2000, ...over });
const R = (over: Partial<Rent> = {}): Rent => ({ aptName: '가', dong: '나동', areaM2: 84.9, floor: 5, deposit: 60_000, monthlyRent: 0, date: '2026-10-10', buildYear: 2000, ...over });

describe('매매가 분포', () => {
  test('5억~9억 1천만 간격 41건: 5천만 칸 8개, 마지막 칸은 그 이상까지', () => {
    // 5% = 5.2억, 95% = 8.8억 → 1천만·2천만 칸은 10개를 넘고 5천만 칸이 8개
    const xs = Array.from({ length: 41 }, (_, i) => 50_000 + i * 1_000);
    expect(priceHistogram(xs)).toEqual({ start: 50_000, step: 5_000, counts: [5, 5, 5, 5, 5, 5, 5, 6], max: 90_000 });
    expect(priceHistogram([...xs].reverse())).toEqual(priceHistogram(xs));
    // 0·NaN은 거래로 세지 않는다
    expect(priceHistogram([...xs, 0, NaN, -5])).toEqual(priceHistogram(xs));
  });
  test('딱 5건부터, 칸은 딱 10개까지', () => {
    expect(priceHistogram([10_000, 10_000, 10_000, 10_000])).toBeUndefined();
    expect(priceHistogram([10_000, 10_000, 10_000, 10_000, 10_000])).toEqual({ start: 10_000, step: 1_000, counts: [5], max: 10_000 });
    // 1억~1.9억: 1천만 칸이면 정확히 10개
    const ten = Array.from({ length: 101 }, (_, i) => 10_000 + i * 90);
    const h = priceHistogram([...ten.map((x) => x + 5), ...Array(10).fill(10_000), ...Array(10).fill(19_000)])!;
    expect([h.start, h.step, h.counts.length]).toEqual([10_000, 1_000, 10]);
  });
  test('양 끝의 튀는 값은 맨 앞·맨 뒤 칸에 넣는다', () => {
    const mid = Array.from({ length: 40 }, () => 52_500);
    const h = priceHistogram([1_000, ...mid, 900_000])!;
    expect(h).toEqual({ start: 52_000, step: 1_000, counts: [42], max: 900_000 });
  });
});

describe('분위수', () => {
  test('사이 값은 직선으로 잇는다', () => {
    expect(quantiles([40, 10, 20], 4)).toEqual([10, 15, 20, 30, 40]);
    expect(quantiles([10, 20], 5)).toEqual([10, 12, 14, 16, 18, 20]);
    expect(quantiles([7], 2)).toEqual([7, 7, 7]);
  });
  test('경계: 가장 싼 값부터 0보다 커지고, 가장 비싼 값이면 1', () => {
    const q = [100, 200, 300];
    expect(shareAtOrBelow(q, 99)).toBe(0);
    expect(shareAtOrBelow(q, 150)).toBe(0.25);
    expect(shareAtOrBelow(q, 200)).toBe(0.5);
    expect(shareAtOrBelow(q, 300)).toBe(1);
    expect(shareAtOrBelow([100], 500)).toBe(0);
    // 같은 값에 몰리면 그 값부터 모두 포함
    expect(shareAtOrBelow([100, 100, 100, 200], 100)).toBeCloseTo(2 / 3, 10);
    expect(shareAtOrBelow([100, 100], 100)).toBe(1);
  });
});

test('면적대 경계: 60㎡와 85㎡는 작은 쪽', () => {
  expect([60, 60.01, 85, 85.01].map(bandOf)).toEqual(['small', 'mid', 'mid', 'large']);
});

describe('응답에서 거르기', () => {
  const item = (o: Record<string, string>) => `<item>${Object.entries({ aptNm: '가', umdNm: '나동', jibun: '1', excluUseAr: '84.9', floor: '3', dealAmount: '50,000', dealYear: '2026', dealMonth: '9', dealDay: '3', buildYear: '2001', ...o }).map(([k, v]) => `<${k}>${v}</${k}>`).join('')}</item>`;
  const wrap = (items: string, total = '') => `<response><header><resultCode>000</resultCode></header><body><items>${items}</items>${total}</body></response>`;
  test('금액이나 면적 하나만 이상해도 뺀다', () => {
    const bad = ([{ dealAmount: '0' }, { dealAmount: '' }, { dealAmount: '모름' }, { excluUseAr: '0' }, { excluUseAr: '' }, { excluUseAr: 'x' }] as Array<Record<string, string>>).map(item).join('');
    const r = parseTradesXml(wrap(bad + item({})));
    expect(r.trades).toHaveLength(1);
    expect(r.trades[0]).toMatchObject({ price: 50_000, areaM2: 84.9, date: '2026-09-03', floor: 3, buildYear: 2001 });
    expect(r.totalCount).toBe(1); // totalCount가 없으면 읽은 수
    expect(parseTradesXml(wrap(item({}), '<totalCount>37</totalCount>')).totalCount).toBe(37);
  });
  test('전월세도 같다. 월세 칸이 비면 전세', () => {
    const rent = (o: Record<string, string>) => item({ deposit: '30,000', monthlyRent: '0', ...o });
    const bad = ([{ deposit: '0' }, { deposit: 'x' }, { excluUseAr: '0' }, { excluUseAr: 'x' }, { monthlyRent: 'x' }] as Array<Record<string, string>>).map(rent).join('');
    const r = parseRentsXml(wrap(bad + rent({ monthlyRent: '' })));
    expect(r.rents).toHaveLength(1);
    expect(r.rents[0]).toMatchObject({ deposit: 30_000, monthlyRent: 0 });
    expect(r.totalCount).toBe(1);
  });
});

describe('순서', () => {
  test('최근 거래: 같은 날이면 비싼 것 먼저', () => {
    const s = summarizeTrades([T({ price: 1 }), T({ price: 3 }), T({ price: 2, date: '2026-10-11' })]);
    expect(s.recent.map((t) => t.price)).toEqual([2, 3, 1]);
    const c = groupByComplex([T({ price: 1 }), T({ price: 3 }), T({ price: 2, date: '2026-10-11' }), T({ aptName: '다' }), T({ aptName: '나' })]);
    expect(c.map((x) => x.aptName)).toEqual(['가', '나', '다']);
    expect(c[0]!.trades.map((t) => t[3])).toEqual([2, 3, 1]);
  });
  test('단지 찾기: 이름 앞에서 맞는 것, 거래 많은 것 먼저. 대표 면적은 거래 많은 쪽, 같으면 작은 쪽', () => {
    const trades = [T({ aptName: '새푸른' }), T({ aptName: '새푸른' }), T({ aptName: '새푸른' }), T({ aptName: '푸른1' }), T({ aptName: '푸른2', areaM2: 59 }), T({ aptName: '푸른2' })];
    const hits = searchComplexes([{ code: '1', trades }], '푸른');
    expect(searchComplexes([{ code: '1', trades: [...trades].reverse() }], '푸른')).toEqual(hits);
    expect(hits.map((h) => h.aptName)).toEqual(['푸른2', '푸른1', '새푸른']);
    expect(hits[0]!.areaM2).toBe(59);
  });
});

describe('같은 단지·면적 비교', () => {
  test('가격 변화: 첫 달 대비 그 뒤, 짝이 없으면 없음', () => {
    expect(pairedChange([T({ date: '2026-08-01', price: 100 }), T({ date: '2026-09-01', price: 110 }), T({ date: '2026-10-01', price: 130 })])).toEqual({ pct: expect.closeTo(0.2, 10), pairs: 1 });
    expect(pairedChange([T({ date: '2026-08-01' }), T({ date: '2026-09-01', areaM2: 59 })])).toBeUndefined();
    expect(pairedChange([T()])).toBeUndefined();
  });
  test('중앙값 대비·최고가·최저가는 앞선 거래 딱 3건부터, 같은 값이면 최고도 최저도 아니다', () => {
    const prior = [100, 110, 120].map((price, i) => T({ price, date: `2026-09-0${i + 1}` }));
    const now = (price: number) => T({ price, date: '2026-10-10' });
    const cs = groupByComplex(prior);
    expect(isPeriodHigh(now(121), cs)).toBe(true);
    expect(isPeriodHigh(now(120), cs)).toBe(false);
    expect(isPeriodLow(now(99), cs)).toBe(true);
    expect(isPeriodLow(now(100), cs)).toBe(false);
    const two = groupByComplex(prior.slice(0, 2));
    expect([isPeriodHigh(now(999), two), isPeriodLow(now(1), two)]).toEqual([false, false]);
    // 같은 날 거래는 앞선 거래가 아니다
    expect(isPeriodHigh(T({ price: 999, date: '2026-09-03' }), cs)).toBe(false);
    expect(vsComplexMedian(now(121), cs)).toBeCloseTo(0.1, 10);
    expect(vsComplexMedian(now(121), two)).toBeNull();
    // 이름·동·준공년도 가운데 하나만 달라도 다른 단지
    for (const o of [{ aptName: '딴' }, { dong: '딴동' }, { buildYear: 1999 }]) {
      expect(vsComplexMedian({ ...now(121), ...o }, cs)).toBeNull();
      expect(isPeriodHigh({ ...now(121), ...o }, cs)).toBe(false);
      expect(isPeriodLow({ ...now(1), ...o }, cs)).toBe(false);
    }
  });
  test('전세가율 주의: 딱 80%·매매 딱 2건부터, 높은 순', () => {
    const cs = groupByComplex([T(), T(), T({ areaM2: 59 }), T({ areaM2: 59 }), T({ areaM2: 114 })]);
    const by = { '나동|가|84': 80_000, '나동|가|59': 95_000, '나동|가|114': 99_000 };
    expect(highJeonseUnits(cs, by).map((u) => [u.areaM2, u.ratio])).toEqual([[59, 0.95], [84, 0.8]]);
    expect(highJeonseUnits(cs, { ...by, '나동|가|84': 99_000 }).map((u) => u.areaM2)).toEqual([84, 59]);
    expect(highJeonseUnits(cs, { ...by, '나동|가|84': 79_999 }).map((u) => u.areaM2)).toEqual([59]);
  });
});

test('면적은 소수점을 버려 같은 면적으로 본다 (84.2와 84.9는 같고 85.1은 다르다)', () => {
  const early = T({ date: '2026-08-01', price: 100, areaM2: 84 });
  expect(pairedChange([early, T({ date: '2026-09-01', price: 110, areaM2: 84.9 })])?.pairs).toBe(1);
  expect(pairedChange([early, T({ date: '2026-09-01', price: 110, areaM2: 85.1 })])).toBeUndefined();
});

test('예산 안의 단지: 중앙값이 예산과 딱 같아도 넣고, 비싼 순, 값이 같으면 거래 많은 순', () => {
  const two = (aptName: string, price: number, n = 2) => Array.from({ length: n }, () => T({ aptName, price }));
  const cs = groupByComplex([...two('싼', 80_000, 5), ...two('딱', 100_000), ...two('딱많음', 100_000, 3), ...two('넘음', 100_001), T({ aptName: '한건', price: 90_000 })]);
  expect(affordableUnits(cs, 100_000).map((u) => u.complex.aptName)).toEqual(['딱많음', '딱', '싼']);
});

describe('전월세 전환율', () => {
  const conv = (deposit: number, monthlyRent: number) => {
    const s = summarizeJeonse([R(), R({ deposit, monthlyRent })], []);
    return [s.conversionPct, s.conversionPairs];
  };
  test('월세×12 ÷ (전세 − 보증금)', () => expect(conv(20_000, 150)).toEqual([4.5, 1]));
  test('보증금이 전세의 딱 90%면 빼고, 바로 아래면 넣는다', () => {
    expect(conv(54_000, 25)).toEqual([0, 0]);
    expect(conv(53_999, 25)[1]).toBe(1);
  });
  test('1%와 20%는 넣고 벗어나면 뺀다', () => {
    expect(conv(12_000, 40)).toEqual([1, 1]);
    expect(conv(12_000, 39)).toEqual([0, 0]);
    expect(conv(12_000, 800)).toEqual([20, 1]);
    expect(conv(12_000, 801)).toEqual([0, 0]);
  });
  test('최근 전월세: 같은 날이면 보증금 큰 것 먼저, 갱신 계약 수', () => {
    const s = summarizeJeonse([R({ deposit: 1 }), R({ deposit: 3, renewal: true }), R({ deposit: 2, date: '2026-10-11' })], []);
    expect(s.recent!.map((r) => r.deposit)).toEqual([2, 3, 1]);
    expect([s.renewals, s.count]).toEqual([1, 2]);
  });
});

describe('기준가 기간', () => {
  const at = (date: string, price = 100): ComplexTrade => [date, 84, 1, price];
  test('3개월 전 같은 날까지 넣고, 그 전날은 뺀다', () => {
    const today = new Date('2026-12-25T12:00:00+09:00');
    const five = (d: string) => [at('2026-12-01'), at('2026-12-01'), at('2026-12-01'), at('2026-12-01'), at(d)];
    expect(basePrice(five('2026-09-25'), today)).toMatchObject({ samples: 5, windowMonths: 3, thin: false });
    expect(basePrice(five('2026-09-24'), today)).toMatchObject({ samples: 5, windowMonths: 4, thin: false });
    expect(basePrice(five('2025-12-25'), today)).toMatchObject({ samples: 5, windowMonths: 12, thin: false });
    expect(basePrice(five('2025-12-24'), today)).toMatchObject({ samples: 4, windowMonths: 12, thin: true });
  });
  test('날짜는 한국 시간으로 센다: 서버(UTC)가 아직 24일이어도 한국은 25일', () => {
    const early = new Date('2026-12-25T01:00:00+09:00');
    const ts = [at('2026-12-01'), at('2026-12-01'), at('2026-12-01'), at('2026-12-01'), at('2026-09-24')];
    expect(basePrice(ts, early).windowMonths).toBe(4);
  });
  test('없는 날이면 말일로: 5월 31일의 3개월 전은 2월 28일', () => {
    const ts = [at('2027-05-01'), at('2027-05-01'), at('2027-05-01'), at('2027-05-01'), at('2027-02-28')];
    expect(basePrice(ts, new Date('2027-05-31T12:00:00+09:00')).windowMonths).toBe(3);
  });
});

describe('이상 신호', () => {
  const today = new Date('2026-12-25T12:00:00+09:00');
  const units = (n: number, cur: number, prevDate = '2026-09-15') => Array.from({ length: n }, (_, i) => [T({ aptName: `단지${i}`, date: '2026-12-05', price: cur }), T({ aptName: `단지${i}`, date: prevDate, price: 1_000 })]).flat();
  test('짝이 딱 5개, 변화가 딱 5%부터', () => {
    expect(marketSignals(units(5, 1_050), today).jumps).toEqual([{ dong: '나동', pct: 5, pairs: 5 }]);
    expect(marketSignals(units(4, 1_500), today).jumps).toEqual([]);
    expect(marketSignals(units(5, 1_049), today).jumps).toEqual([]);
    expect(marketSignals(units(5, 900), today).jumps).toEqual([{ dong: '나동', pct: -10, pairs: 5 }]);
  });
  test('직전 3개월(9~11월)만 견준다', () => {
    expect(marketSignals(units(5, 1_100, '2026-08-31'), today).jumps).toEqual([]);
    expect(marketSignals(units(5, 1_100, '2026-09-01'), today).jumps).toHaveLength(1);
  });
  test('큰 변화 먼저', () => {
    const b = units(5, 850).map((t) => ({ ...t, dong: '다동' }));
    expect(marketSignals([...units(5, 1_100), ...b], today).jumps.map((j) => j.dong)).toEqual(['다동', '나동']);
  });
  const months = (rows: Array<[string, number]>) => rows.flatMap(([m, n]) => Array.from({ length: n }, () => T({ date: `${m}-10` })));
  const steady: Array<[string, number]> = ['2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10'].map((m, i) => [m, i % 2 ? 12 : 8]);
  test('거래량: 평균 10건·표준편차 2건이면 14건(z=2)부터 알린다. 해가 바뀌어도, 이번 달 거래와 관계없이', () => {
    expect(marketSignals(months([...steady, ['2026-11', 14], ['2026-12', 1]]), today).volume).toEqual({ month: '2026-11', count: 14, mean: 10, z: 2 });
    expect(marketSignals(months([...steady, ['2026-11', 13]]), today).volume).toBeUndefined();
    expect(marketSignals(months([...steady, ['2026-11', 15]]), today).volume?.z).toBe(2.5);
  });
  test('거래량: 견줄 달이 딱 6개월부터, 거래가 없던 달도 0건으로 센다, 늘 같으면 알리지 않는다', () => {
    expect(marketSignals(months([...steady.slice(6), ['2026-11', 14]]), today).volume).toBeDefined();
    expect(marketSignals(months([...steady.slice(7), ['2026-11', 40]]), today).volume).toBeUndefined();
    expect(marketSignals(months([['2026-05', 20], ['2026-07', 20], ['2026-09', 20], ['2026-11', 30]]), today).volume).toEqual({ month: '2026-11', count: 30, mean: 10, z: 2 });
    expect(marketSignals(months([...steady.map(([m]) => [m, 10] as [string, number]), ['2026-11', 10]]), today).volume).toBeUndefined();
  });
});

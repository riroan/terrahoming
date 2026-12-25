import { parseManwon, placeOf, regionOf, presalePlan, DEAL_RULES as DEAL, calcPurchase, holdingVsDeposit, interiorCost, isPeriodLow, jeonseBenchmark, leaseTiming, LEASE_RULES, marketSignals, maxAffordablePrice, groupByComplex, getRuleSetById, type Rent, type Trade } from '../src';
const RULES_2026 = getRuleSetById('2026H2');

const today = new Date('2026-12-15T00:00:00');
const trade = (dong: string, date: string, price: number, areaM2 = 84, aptName = 'A'): Trade => ({ aptName, dong, jibun: '1', areaM2, floor: 5, price, date, buildYear: 2000 });

describe('이상 신호 (terrahoming 레이더 기준)', () => {
  test('같은 단지·면적끼리 이번 달이 직전 3개월보다 5% 넘게 오르면 급변, 짝이 5개 미만이면 보지 않는다', () => {
    const ts: Trade[] = [];
    for (let i = 0; i < 5; i++) ts.push(trade('상계동', '2026-10-01', 80_000, 84, `A${i}`), trade('상계동', '2026-12-01', 88_000, 84, `A${i}`));
    for (let i = 0; i < 4; i++) ts.push(trade('중계동', '2026-10-01', 80_000, 84, `B${i}`), trade('중계동', '2026-12-01', 100_000, 84, `B${i}`));
    expect(marketSignals(ts, today).jumps).toEqual([{ dong: '상계동', pct: 10, pairs: 5 }]);
  });
  test('비싼 단지만 이번 달에 거래돼도(구성 차이) 같은 단지 가격이 그대로면 급변이 아니다', () => {
    const ts: Trade[] = [];
    for (let i = 0; i < 5; i++) ts.push(trade('상계동', '2026-10-01', 50_000, 84, `C${i}`), trade('상계동', '2026-10-02', 100_000, 84, `D${i}`), trade('상계동', '2026-12-01', 100_000, 84, `D${i}`));
    expect(marketSignals(ts, today).jumps).toEqual([]);
  });
  test('직전 달 거래량이 평소보다 z 2 이상 많으면 급증 (이번 달은 판정하지 않는다)', () => {
    const ts: Trade[] = [];
    const months = ['2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10'];
    months.forEach((m, i) => { for (let k = 0; k < 10 + (i % 2); k++) ts.push(trade('상계동', `${m}-10`, 80_000)); });
    for (let k = 0; k < 30; k++) ts.push(trade('상계동', '2026-11-10', 80_000));
    const v = marketSignals(ts, today).volume!;
    expect(v.month).toBe('2026-11');
    expect(v.count).toBe(30);
    expect(v.z).toBeGreaterThanOrEqual(2);
    // 기준 달이 6개월 미만이면 판정 보류
    expect(marketSignals(ts.filter((t) => t.date >= '2026-07'), today).volume).toBeUndefined();
  });
  test('기간 최저가: 앞선 거래 3건보다 모두 싸면', () => {
    const ts = [trade('상계동', '2026-08-01', 80_000), trade('상계동', '2026-09-01', 82_000), trade('상계동', '2026-10-01', 81_000), trade('상계동', '2026-11-01', 75_000)];
    const cs = groupByComplex(ts);
    expect(isPeriodLow(ts[3]!, cs)).toBe(true);
    expect(isPeriodLow(ts[1]!, cs)).toBe(false);
  });
});

describe('역전세 점검 기준가', () => {
  const rent = (dong: string, date: string, deposit: number, extra: Partial<Rent> = {}): Rent => ({ aptName: 'A', dong, areaM2: 84, floor: 3, deposit, monthlyRent: 0, date, buildYear: 2000, ...extra });
  test('단지 표본이 5건이면 단지, 모자라면 동, 그다음 구 전체로 넓힌다. 갱신·월세는 뺀다', () => {
    const rs: Rent[] = [];
    for (let i = 0; i < 5; i++) rs.push(rent('상계동', '2026-11-01', 40_000 + i, { aptName: '래미안' }));
    rs.push(rent('상계동', '2026-11-01', 10_000, { aptName: '래미안', renewal: true }), rent('상계동', '2026-11-01', 5_000, { aptName: '래미안', monthlyRent: 100 }));
    expect(jeonseBenchmark(rs, { areaM2: 84, aptName: '래 미안', dong: '상계동' }, today)).toEqual({ median: 40_002, samples: 5, windowMonths: 3, scope: 'complex' });
    // 단지·동 4건, 구 전체 5건이면 구 전체
    expect(jeonseBenchmark([...rs.slice(1), rent('중계동', '2026-11-01', 30_000)], { areaM2: 84, aptName: '래미안', dong: '상계동' }, today)?.scope).toBe('district');
    // 어디도 5건이 안 되면 가장 좁은 범위의 값 (표본 수를 같이 준다)
    expect(jeonseBenchmark(rs.slice(1), { areaM2: 84, aptName: '래미안', dong: '상계동' }, today)).toMatchObject({ scope: 'complex', samples: 4 });
    expect(jeonseBenchmark([], { areaM2: 84 }, today)).toBeNull();
  });
  test('이름이 여러 단지에 걸리면 섞지 않고 넓은 범위로 보고, 똑같은 이름이 있으면 그 단지로 본다', () => {
    const rs: Rent[] = [];
    for (let i = 0; i < 5; i++) {
      rs.push(rent('압구정동', '2026-11-01', 90_000, { aptName: '현대 8차' }));
      rs.push(rent('개포동', '2026-11-01', 40_000, { aptName: '현대' }));
      rs.push(rent('개포동', '2026-11-01', 50_000, { aptName: '현대1차' }));
    }
    // 똑같은 이름이 하나면 그 단지
    expect(jeonseBenchmark(rs, { areaM2: 84, aptName: '현대' }, today)).toEqual({ median: 40_000, samples: 5, windowMonths: 3, scope: 'complex' });
    // 일부만 맞는 단지가 둘이면 단지로 보지 않는다
    expect(jeonseBenchmark(rs, { areaM2: 84, aptName: '차' }, today)).toMatchObject({ scope: 'district', samples: 15, ambiguous: ['개포동 현대1차', '압구정동 현대 8차'] });
    // 걸린 단지가 모두 한 동이면 동까지 좁힌다
    expect(jeonseBenchmark(rs.filter((r) => r.aptName !== '현대 8차'), { areaM2: 84, aptName: '현' }, today)).toMatchObject({ scope: 'dong', samples: 10 });
    expect(jeonseBenchmark(rs, { areaM2: 84, aptName: '8차' }, today)).toMatchObject({ scope: 'complex', median: 90_000 });
    expect(jeonseBenchmark(rs, { areaM2: 84, aptName: '현대 8차 아파트' }, today)).toMatchObject({ scope: 'complex', median: 90_000 });
  });
  test('역전세 계수와 갱신요구권 구간은 규칙에 둔다', () => {
    expect(LEASE_RULES.reverseJeonseFactorPct).toBe(90);
    const t = leaseTiming('2027-06-30', undefined, '2026-12-15');
    expect(t.renewalFrom).toBe('2026-12-30');
    expect(t.noticeBy).toBe('2027-04-30');
  });
});

describe('그때 샀다면', () => {
  test('기준가 변화와 같은 기간 예금 증가를 같이 낸다', () => {
    const r = holdingVsDeposit(100_000, 105_000, '2025-12-15', '2026-12-15', 3.5);
    expect(r.days).toBe(365);
    expect(r.pricePct).toBeCloseTo(5);
    expect(r.depositPct).toBeCloseTo(3.5);
  });
});

describe('인테리어 프리셋', () => {
  test('전용 84㎡ 부분 수리 = 84/3.3058평 × 300만', () => {
    expect(interiorCost('partial', 84)).toBe(Math.round((84 / 3.3058) * 300));
    expect(interiorCost('full')).toBe(Math.round((84 / 3.3058) * 700));
    expect(interiorCost(undefined, 84)).toBe(0);
  });
  test('필요 현금에 더해지고 최대 매매가는 줄어든다', () => {
    const base = { region: 'regulated', owner: 'firstTime', price: 90_000, cash: 35_000, annualIncome: 9_000, ratePct: 4, termYears: 30, rateType: 'mixed', lender: 'bank', creditBalance: 0, creditRatePct: 5, otherAnnualDebt: 0, over85: false } as const;
    const a = calcPurchase(base, RULES_2026);
    const b = calcPurchase({ ...base, interior: 'full', areaM2: 59 }, RULES_2026);
    expect(b.costs.interior).toBe(interiorCost('full', 59));
    expect(b.costs.total - a.costs.total).toBe(b.costs.interior);
    const { price: _p, ...rest } = base;
    expect(maxAffordablePrice({ ...rest, interior: 'full' }, RULES_2026).price).toBeLessThan(maxAffordablePrice(rest, RULES_2026).price);
  });
});

describe('금액 입력 해석 (QA: 한글 단위·원 단위)', () => {
  test.each([
    ['2억', 20_000], ['2억 5천', 25_000], ['2억5000', 25_000], ['2억 5천만원', 25_000], ['3천만', 3_000], ['1,500', 1_500],
    ['2.5억', 25_000], ['200000000원', 20_000], ['500만', 500], ['35000', 35_000], ['0.5', 0.5],
  ])('%s → %d만원', (t, v) => {
    const { parseManwon } = jest.requireActual('../src') as typeof import('../src');
    expect(parseManwon(t)).toBe(v);
  });
  test.each(['', '억', '이억', '2억억x', '5천2억'])('%s → 읽지 못함', (t) => {
    const { parseManwon } = jest.requireActual('../src') as typeof import('../src');
    expect(parseManwon(t)).toBeNull();
  });
});

test('법정 최고금리는 규칙에 둔다 (연 20%)', () => {
  const { DEAL_RULES } = jest.requireActual('../src') as typeof import('../src');
  expect(DEAL_RULES.legalMaxRatePct).toBe(20);
});

describe('분양(청약)으로 사면 중개보수가 없다', () => {
  const rules = RULES_2026;
  const base = { region: 'regulated', owner: 'firstTime', price: 90_000, cash: 35_000, annualIncome: 9_000, ratePct: 4, termYears: 30, rateType: 'mixed', lender: 'bank', creditBalance: 0, creditRatePct: 5, otherAnnualDebt: 0, over85: false } as const;
  it('중개보수 0, 나머지 비용은 같다', () => {
    const a = calcPurchase(base, rules);
    const b = calcPurchase({ ...base, presale: true }, rules);
    expect(a.costs.brokerage).toBeGreaterThan(0);
    expect(b.costs.brokerage).toBe(0);
    expect(b.costs.acquisitionTax.total).toBe(a.costs.acquisitionTax.total);
    expect(b.costs.total).toBe(a.costs.total - a.costs.brokerage);
  });
  it('같은 현금이면 살 수 있는 최대 매매가가 오른다', () => {
    const { price: _p, ...rest } = base;
    expect(maxAffordablePrice({ ...rest, presale: true }, rules).price).toBeGreaterThan(maxAffordablePrice(rest, rules).price);
  });
});

describe('분양 대금 나눠 내기 (계약금 10%·중도금 60%·잔금 30%)', () => {
  test('9억: 계약금 9,000만, 중도금 5억 4,000만, 잔금 2억 7,000만', () => {
    expect(DEAL.presaleDepositPct + DEAL.presaleMiddlePct).toBeLessThan(100);
    const p = presalePlan({ price: 90_000, cashNeeded: 40_000 });
    expect(p).toEqual({ deposit: 9_000, middle: 54_000, balance: 27_000, cashAtMoveIn: 31_000, middleInterest: 0 });
  });
  test('이자후불제 중도금 이자: 5억 4,000만 × 4% × 평균 14개월 = 2,520만', () => {
    expect(DEAL.presaleMiddleYears).toBeCloseTo((24 + 20 + 16 + 12 + 8 + 4) / 6 / 12, 12);
    expect(presalePlan({ price: 90_000, cashNeeded: 40_000 }, 4).middleInterest).toBe(2_520);
  });
  test('대출이 커서 필요 현금이 계약금보다 적으면 입주 때 더 낼 돈은 0', () => {
    expect(presalePlan({ price: 90_000, cashNeeded: 5_000 }).cashAtMoveIn).toBe(0);
  });
});

describe('주소 → 계산기 지역 (지도에서 고른 집의 규제를 맞춘다)', () => {
  test.each([
    ['서울특별시 서초구 서초동 1448번지', 'seoul', '서초구', 'regulated'],
    ['경기도 성남시 분당구 정자동 1', 'gyeonggi', '성남시 분당구', 'regulated'],
    ['경기도 광명시 소하동 광명 구름산지구 A6BL', 'gyeonggi', '광명시', 'regulated'],
    ['경기도 의정부시 가능동 1', 'gyeonggi', '그 외 경기', 'metro'],
    // 규제지역이 있는 시인데 구를 못 읽으면 규제지역으로 (한도를 크게 잡지 않게)
    ['경기도 용인시', 'gyeonggi', undefined, 'regulated'],
    ['경기도 용인시 처인구 양지면 1', 'gyeonggi', '그 외 경기', 'metro'],
    ['인천광역시 연수구 송도동 1', 'incheon', undefined, 'metro'],
    ['충청북도 청주시 흥덕구 1', 'other', '충북', 'local'],
    ['부산광역시 연제구 연산동 1', 'other', '부산', 'local'],
    ['세종특별자치시 합강동 1', 'other', '세종', 'local'],
  ] as const)('%s', (addr, province, district, region) => {
    const p = placeOf(addr);
    expect(p).toEqual({ province, district });
    expect(regionOf(p.province, p.district)).toBe(region);
  });
});

describe('이상 신호의 달은 한국 시간', () => {
  test('UTC로 11월 30일 23시(한국 12월 1일 오전 8시)면 12월이 이번 달', () => {
    const ts: Trade[] = [];
    for (let i = 0; i < 5; i++) ts.push(trade('상계동', '2026-10-01', 80_000, 84, `A${i}`), trade('상계동', '2026-12-01', 88_000, 84, `A${i}`));
    expect(marketSignals(ts, new Date('2026-11-30T23:00:00Z')).jumps).toEqual([{ dong: '상계동', pct: 10, pairs: 5 }]);
  });
});


describe('원으로 끝나는 천·백', () => {
  test("'5천원'은 5,000원(0.5만), '3백원'은 300원, '5천'과 '1억5천원'은 그대로 만 단위", () => {
    expect(parseManwon('5천원')).toBe(0.5);
    expect(parseManwon('3백원')).toBe(0.03);
    expect(parseManwon('5,000원')).toBe(0.5);
    expect(parseManwon('5천')).toBe(5000);
    expect(parseManwon('1억5천원')).toBe(15000);
    expect(parseManwon('5천만원')).toBe(5000);
  });
});

import { comma, comma2, formatManwon, calcPurchase, getRuleSetById, prepay, rateShock, readiness, amortize, type PurchaseInput } from '../src';

const rules = getRuleSetById('2026H2');
const seoul: PurchaseInput = {
  region: 'regulated', owner: 'firstTime', price: 90_000, cash: 35_000, annualIncome: 9_000, ratePct: 4.0,
  termYears: 30, rateType: 'mixed', lender: 'bank', creditBalance: 3_000, creditRatePct: 5.5, otherAnnualDebt: 0, over85: false,
};

describe('자산 준비 단계', () => {
  test('고금리 신용대출이 있으면 1단계', () => {
    const i = { ...seoul, creditRatePct: 7 };
    expect(readiness(i, calcPurchase(i, rules)).stage).toBe(1);
  });
  test('필요 현금 절반 미만이면 2단계', () => {
    const i = { ...seoul, cash: 10_000 };
    const x = readiness(i, calcPurchase(i, rules));
    expect(x.stage).toBe(2);
    expect(x.cashProgressPct).toBeLessThan(50);
  });
  test('소득이 없어도 대출 없이 현금으로 사면 부담은 0이라 5단계', () => {
    const i = { ...seoul, annualIncome: 0, creditBalance: 0, cash: 100_000 };
    const r = calcPurchase(i, rules);
    expect(r.loan).toBe(0);
    const x = readiness(i, r);
    expect(x.stage).toBe(5);
    expect(x.checks.find((c) => c.id === 'burden')).toMatchObject({ ok: true, detail: '대출이 없어 갚을 돈이 없어요.' });
  });
  test('현금이 모자라면 3단계', () => {
    const r = calcPurchase(seoul, rules);
    expect(r.cashGap).toBeLessThan(0);
    expect(readiness(seoul, r).stage).toBe(3);
  });
  test('현금은 되지만 비상금이 없으면 4단계, 넉넉하면 5단계', () => {
    const r = calcPurchase(seoul, rules);
    const just = { ...seoul, cash: r.cashNeeded };
    expect(readiness(just, calcPurchase(just, rules)).stage).toBe(4);
    const rich = { ...seoul, cash: r.cashNeeded + 5_000, annualIncome: 15_000 };
    const x = readiness(rich, calcPurchase(rich, rules));
    expect(x.stage).toBe(5);
    expect(x.checks.every((c) => c.ok)).toBe(true);
  });
  test('점검 글의 금액은 다른 화면처럼 억·만 단위 (20,795만원이 아니라 2억 795만원)', () => {
    const r = calcPurchase(seoul, rules);
    const x = readiness(seoul, r);
    const cash = x.checks.map((c) => c.detail).find((d) => d.includes('모자라요'))!;
    expect(cash).toBe(`${formatManwon(-r.cashGap)}원이 모자라요.`);
    for (const c of x.checks) expect(c.detail).not.toMatch(/\d{2},\d{3}만/);
  });
});

describe('금리 상승 시나리오', () => {
  test('고정금리는 금리가 올라도 월 상환액 그대로', () => {
    const s = rateShock(30_000, 4, 30, 'fixed', 9_000);
    expect(s.resetYear).toBeNull();
    expect(new Set(s.rows.map((r) => r.monthly.toFixed(6))).size).toBe(1);
  });
  test('변동형 +0%p는 지금과 같고, 오르면 늘어남', () => {
    const s = rateShock(30_000, 4, 30, 'variable', 9_000);
    const zero = s.rows.find((r) => r.deltaPct === 0)!;
    expect(zero.increase).toBeCloseTo(0, 6);
    expect(s.rows.find((r) => r.deltaPct === 2)!.increase).toBeGreaterThan(0);
  });
  test('혼합형은 5년 뒤 잔액으로 재계산', () => {
    const s = rateShock(30_000, 4, 30, 'mixed', 9_000);
    const a = amortize(30_000, 4, 30, 'equalPayment');
    expect(s.balanceAtReset).toBeCloseTo(a.years[4]!.balance, 6);
    expect(s.rows.find((r) => r.deltaPct === 0)!.increase).toBeCloseTo(0, 4);
  });
  test('견딜 수 있는 최대 금리에서 월소득 40%', () => {
    const s = rateShock(30_000, 4, 30, 'variable', 9_000, [0], 40);
    const at = rateShock(30_000, s.maxRatePct!, 30, 'variable', 9_000, [0]);
    expect(at.rows[0]!.burdenPct).toBeCloseTo(40, 2);
  });
});

describe('중도상환', () => {
  const base = { loan: 30_000, ratePct: 4, termYears: 30, extraMonthly: 0, lumpSum: 0, lumpYear: 1, feePct: 0, feeYears: 3, freePctPerYear: 0 };
  test('더 갚지 않으면 원래와 같음', () => {
    const x = prepay(base);
    expect(x.months).toBe(360);
    expect(x.totalInterest).toBeCloseTo(amortize(30_000, 4, 30, 'equalPayment').totalInterest, 4);
    expect(x.netSaving).toBeCloseTo(0, 6);
  });
  test('매달 더 갚으면 기간과 이자가 줄어듦', () => {
    const x = prepay({ ...base, extraMonthly: 50 });
    expect(x.months).toBeLessThan(360);
    expect(x.netSaving).toBeGreaterThan(0);
  });
  test('수수료는 3년 안에만, 면제 한도만큼 빠짐', () => {
    const early = prepay({ ...base, lumpSum: 5_000, lumpYear: 1, feePct: 1.2 });
    // 12개월째 말에 갚으면 남은 24/36
    expect(early.fees).toBeCloseTo((5_000 * 1.2 * 24) / 36 / 100, 6);
    expect(prepay({ ...base, lumpSum: 5_000, lumpYear: 4, feePct: 1.2 }).fees).toBe(0);
    const free = prepay({ ...base, lumpSum: 5_000, lumpYear: 1, feePct: 1.2, freePctPerYear: 10 });
    expect(free.fees).toBeCloseTo((2_000 * 1.2 * 24) / 36 / 100, 6);
  });
});

import { affordableByCash, affordableByRegion, cashLevels, equityPath, maxAffordablePrice } from '../src';

describe('지역별 최대 매매가', () => {
  test('지역마다 maxAffordablePrice와 같고, 지방은 총액 한도가 없음', () => {
    const { price: _p, region: _r, ...rest } = seoul;
    const xs = affordableByRegion(rest, rules);
    expect(xs.map((x) => x.region)).toEqual(['regulated', 'metro', 'local']);
    for (const x of xs) expect(x.price).toBe(maxAffordablePrice({ ...rest, region: x.region }, rules).price);
    expect(xs[2]!.binding).not.toBe('cap');
  });
});

describe('보유 현금별 최대 매매가', () => {
  test('현금 단계: 지금 현금을 넣고 앞뒤로 같은 간격, 0 이하는 뺀다', () => {
    expect(cashLevels(35_000)).toEqual([20_000, 30_000, 35_000, 40_000, 50_000, 60_000, 70_000]);
    expect(cashLevels(6_000)).toEqual([5_000, 6_000, 10_000, 15_000, 20_000]);
    expect(cashLevels(0)).toEqual([0, 5_000, 10_000, 15_000]);
  });
  test('단계마다 maxAffordablePrice와 같고, 현금이 늘면 최대 매매가도 줄지 않는다', () => {
    const { price: _p, ...rest } = seoul;
    const xs = affordableByCash(rest, rules);
    expect(xs.filter((x) => x.current).map((x) => x.cash)).toEqual([35_000]);
    for (const x of xs) expect(x.price).toBe(maxAffordablePrice({ ...rest, cash: x.cash }, rules).price);
    for (let i = 1; i < xs.length; i++) expect(xs[i]!.price).toBeGreaterThanOrEqual(xs[i - 1]!.price);
  });
});

describe('순자산 추이', () => {
  test('0년은 매매가 − 대출, 상승률 0이면 집값 그대로', () => {
    const a = amortize(30_000, 4, 30, 'equalPayment');
    const pts = equityPath(90_000, 30_000, a, 0);
    expect(pts[0]!.equity).toBe(60_000);
    expect(pts).toHaveLength(31);
    expect(pts[30]!.value).toBe(90_000);
    expect(pts[30]!.equity).toBeCloseTo(90_000, 4);
  });
});

test('반올림해 0이면 부호를 붙이지 않는다 (-0만 방지)', () => {
  expect(formatManwon(-0.4)).toBe('0만');
  expect(formatManwon(-0.6)).toBe('−1만');
  expect(formatManwon(-12_345)).toBe('−1억 2,345만');
});

test('쉼표 찍기는 한국어 숫자 표기와 같다', () => {
  for (const v of [0, 7, 999, 1_000, 12_345, 999_999, 1_000_000, 123_456_789, -1_234, -999]) expect(comma(v)).toBe(v.toLocaleString('ko-KR'));
  for (const v of [0.5, 3.14, 1_234.5, 12_345.67, 1_000]) expect(comma2(v)).toBe(v.toLocaleString('ko-KR', { maximumFractionDigits: 2 }));
});

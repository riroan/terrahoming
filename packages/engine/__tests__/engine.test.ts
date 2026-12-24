import {
  acquisitionTax,
  annualPayment,
  basicAcquisitionRatePct,
  brokerageFee,
  calcLoanLimit,
  calcPurchase,
  formatManwon,
  getRuleSet,
  getRuleSetById,
  maxAffordablePrice,
  principalFromAnnual,
  priceCap,
  type PurchaseInput,
} from '../src';

const rules = getRuleSetById('2026H2');

const seoul: PurchaseInput = {
  region: 'regulated',
  owner: 'firstTime',
  price: 90_000,
  cash: 35_000,
  annualIncome: 9_000,
  ratePct: 4.0,
  termYears: 30,
  rateType: 'mixed',
  lender: 'bank',
  creditBalance: 3_000,
  creditRatePct: 5.5,
  otherAnnualDebt: 0,
  over85: false,
};

describe('상환 수식', () => {
  test('principalFromAnnual은 annualPayment의 역함수', () => {
    const p = 40_000;
    expect(principalFromAnnual(annualPayment(p, 4.5, 30), 4.5, 30)).toBeCloseTo(p, 6);
  });
  test('금리 0%면 단순 분할', () => {
    expect(annualPayment(12_000, 0, 10)).toBe(1_200);
    expect(principalFromAnnual(1_200, 0, 10)).toBe(12_000);
  });
  test('원금이나 여력이 0 이하면 0', () => {
    expect(annualPayment(0, 4, 30)).toBe(0);
    expect(principalFromAnnual(-100, 4, 30)).toBe(0);
  });
});

describe('규칙 선택', () => {
  test('2026년 12월은 현행 규칙', () => {
    expect(getRuleSet('2026-12-09').id).toBe('2026H2');
  });
  test('2026년 12월에도 가정 규칙을 요청하면 현행 규칙 (가정 규칙은 2027년 7월부터)', () => {
    expect(getRuleSet('2026-12-31', true).id).toBe('2026H2');
  });
  test('2027년 상반기는 발표된 현행 규칙: 지방 주담대 2단계(1.5% × 50%) 유지 (2026.12.10 점검회의)', () => {
    const r = getRuleSet('2027-01-01');
    expect(r.id).toBe('2027H1');
    expect(r.provisional).toBe(false);
    expect(r.mortgageStress.local).toEqual({ ratePct: 1.5, basePct: 50 });
    expect(r.mortgageStress.regulated).toEqual({ ratePct: 3.0, basePct: 100 });
    expect(getRuleSet('2027-06-30', true).id).toBe('2027H1');
  });
  test('현행 규칙 기한이 지났는데 새 확정 규칙이 없으면 가정 규칙', () => {
    // 지난 규칙(2027H1, 6월 30일까지)을 계속 쓰지 않는다
    expect(getRuleSet('2027-07-01').id).toBe('2027H2-provisional');
    expect(getRuleSet('2027-08-01').provisional).toBe(true);
    expect(getRuleSet('2027-08-01', true).id).toBe('2027H2-provisional');
  });
  test('적용 규칙이 없는 날짜는 오류', () => {
    expect(() => getRuleSet('2020-01-01')).toThrow();
  });
});

describe('주담대 총액 한도', () => {
  test.each([
    [150_000, 60_000],
    [150_100, 40_000],
    [250_000, 40_000],
    [300_000, 20_000],
  ])('규제지역 시가 %i만원 → %i만원', (price, cap) => {
    expect(priceCap(price, 'regulated', rules)).toBe(cap);
  });
  test('지방은 총액 한도 없음', () => {
    expect(priceCap(300_000, 'local', rules)).toBe(Infinity);
  });
});

describe('대출 한도', () => {
  test('서울 9억, 연봉 9천, 생애최초: DSR이 결정', () => {
    const r = calcLoanLimit(seoul, rules);
    expect(r.ltvPct).toBe(70);
    expect(r.limits.ltv).toBe(63_000);
    expect(r.limits.cap).toBe(60_000);
    expect(r.stressAddPct).toBeCloseTo(2.4, 10); // 3.0% × 100% × 혼합형 80%
    expect(r.binding).toBe('dsr');
    expect(r.loan).toBe(37_700);
    expect(r.loan % 100).toBe(0);
    expect(r.dsrAfterPct).toBeLessThanOrEqual(40);
  });

  test('소득이 충분하면 총액 한도가 결정', () => {
    const r = calcLoanLimit({ ...seoul, annualIncome: 30_000, creditBalance: 0 }, rules);
    expect(r.binding).toBe('cap');
    expect(r.loan).toBe(60_000);
  });

  test('규제지역 일반 무주택자는 LTV 40%', () => {
    const r = calcLoanLimit({ ...seoul, owner: 'noHome', annualIncome: 30_000 }, rules);
    expect(r.limits.ltv).toBe(36_000);
    expect(r.binding).toBe('ltv');
  });

  test('규제지역 다주택자는 대출 불가', () => {
    const r = calcLoanLimit({ ...seoul, owner: 'multiHome' }, rules);
    expect(r.loan).toBe(0);
    expect(r.binding).toBe('ltv');
  });

  test('수도권·규제지역은 만기 30년으로 제한, 지방은 40년 인정', () => {
    expect(calcLoanLimit({ ...seoul, termYears: 40 }, rules).termYears).toBe(30);
    expect(calcLoanLimit({ ...seoul, region: 'local', termYears: 40 }, rules).termYears).toBe(40);
  });

  test('지방 스트레스 가산: 현행 0.75% × 유형비율, 2027년 상반기도 같고, 유예 종료 가정은 두 배', () => {
    const local = { ...seoul, region: 'local' as const, rateType: 'variable' as const };
    expect(calcLoanLimit(local, rules).stressAddPct).toBeCloseTo(0.75, 10);
    expect(calcLoanLimit(local, getRuleSetById('2027H1')).stressAddPct).toBeCloseTo(0.75, 10);
    expect(calcLoanLimit(local, getRuleSetById('2027H2-provisional')).stressAddPct).toBeCloseTo(1.5, 10);
  });
  test('지방은 2단계 유지라 혼합형 60%·주기형 30% (수도권·규제지역은 3단계 80%·40%), 유예 종료 가정은 3단계', () => {
    const at = (region: 'local' | 'metro', rateType: 'mixed' | 'periodic', id = '2026H2') => calcLoanLimit({ ...seoul, region, rateType }, getRuleSetById(id)).stressAddPct;
    expect(at('local', 'mixed')).toBeCloseTo(1.5 * 0.5 * 0.6, 10);
    expect(at('local', 'periodic')).toBeCloseTo(1.5 * 0.5 * 0.3, 10);
    expect(at('local', 'mixed', '2027H1')).toBeCloseTo(1.5 * 0.5 * 0.6, 10);
    expect(at('metro', 'mixed')).toBeCloseTo(3.0 * 0.8, 10);
    expect(at('metro', 'periodic')).toBeCloseTo(3.0 * 0.4, 10);
    expect(at('local', 'mixed', '2027H2-provisional')).toBeCloseTo(1.5 * 0.8, 10);
  });

  test('고정금리는 스트레스 가산이 없어 한도가 가장 크다', () => {
    const fixed = calcLoanLimit({ ...seoul, rateType: 'fixed' }, rules);
    const variable = calcLoanLimit({ ...seoul, rateType: 'variable' }, rules);
    expect(fixed.stressAddPct).toBe(0);
    expect(fixed.limits.dsr).toBeGreaterThan(variable.limits.dsr);
  });

  test('신용대출 1억 초과 시 스트레스 1.5% 적용', () => {
    const under = calcLoanLimit({ ...seoul, creditBalance: 10_000 }, rules);
    const over = calcLoanLimit({ ...seoul, creditBalance: 10_100 }, rules);
    expect(under.creditStressApplied).toBe(false);
    expect(over.creditStressApplied).toBe(true);
    // 1억: 원금 2,000 + 이자 550
    expect(under.existingAnnualDebt).toBeCloseTo(2_550, 6);
  });

  test('기존 부채가 DSR 여력을 넘으면 한도 0', () => {
    const r = calcLoanLimit({ ...seoul, otherAnnualDebt: 5_000 }, rules);
    expect(r.annualRoom).toBeLessThan(0);
    expect(r.loan).toBe(0);
    expect(r.binding).toBe('dsr');
  });

  test('2금융권은 DSR 50%', () => {
    const bank = calcLoanLimit(seoul, rules);
    const nonBank = calcLoanLimit({ ...seoul, lender: 'nonBank' }, rules);
    expect(nonBank.dsrLimitPct).toBe(50);
    expect(nonBank.limits.dsr).toBeGreaterThan(bank.limits.dsr);
  });
});

describe('취득세와 부대비용', () => {
  test.each([
    [50_000, 1],
    [60_000, 1],
    [75_000, 2],
    [90_000, 3],
    [120_000, 3],
  ])('1주택 %i만원 → %f%%', (price, pct) => {
    expect(basicAcquisitionRatePct(price)).toBeCloseTo(pct, 2);
  });

  test('6억~9억 구간 세율은 소수 둘째 자리', () => {
    expect(basicAcquisitionRatePct(70_000)).toBe(1.67);
  });

  test('규제지역 2주택 8%, 3주택 12% 중과', () => {
    expect(acquisitionTax(90_000, { owner: 'oneHomeKeep', region: 'regulated', over85: false }, rules).ratePct).toBe(8);
    expect(acquisitionTax(90_000, { owner: 'multiHome', region: 'regulated', over85: false }, rules).ratePct).toBe(12);
    expect(acquisitionTax(90_000, { owner: 'oneHomeKeep', region: 'local', over85: false }, rules).ratePct).toBe(3);
  });

  test('생애최초 12억 이하는 최대 200만원 감면', () => {
    const t = acquisitionTax(90_000, { owner: 'firstTime', region: 'regulated', over85: false }, rules);
    expect(t.relief).toBe(200);
    expect(t.total).toBeCloseTo(2_700 + 270 - 200, 6);
    const big = acquisitionTax(130_000, { owner: 'firstTime', region: 'regulated', over85: false }, rules);
    expect(big.relief).toBe(0);
  });
  test('인구감소지역 생애최초 취득세 감면은 300만까지', () => {
    const base = acquisitionTax(40_000, { owner: 'firstTime', region: 'local', over85: false }, rules);
    const dep = acquisitionTax(40_000, { owner: 'firstTime', region: 'local', over85: false, depopulated: true }, rules);
    expect(base.relief).toBe(200);
    expect(dep.relief).toBe(300);
    // 생애최초가 아니면 감면 없음
    expect(acquisitionTax(40_000, { owner: 'noHome', region: 'local', over85: false, depopulated: true }, rules).relief).toBe(0);
  });

  test('85㎡ 초과는 농어촌특별세 0.2%', () => {
    const t = acquisitionTax(100_000, { owner: 'noHome', region: 'regulated', over85: true }, rules);
    expect(t.ruralSpecial).toBeCloseTo(200, 6);
  });

  test('중개보수 상한 (부가세 제외)', () => {
    expect(brokerageFee(3_000, false)).toBe(18);
    expect(brokerageFee(19_000, false)).toBe(80);
    expect(brokerageFee(90_000, false)).toBe(450);
    expect(brokerageFee(200_000, false)).toBe(1_400);
  });
});

describe('매수 시뮬레이션', () => {
  test('필요 현금 = 매매가 − 대출 + 부대비용', () => {
    const r = calcPurchase(seoul, rules);
    expect(r.cashNeeded).toBeCloseTo(r.price - r.loan + r.costs.total, 6);
    expect(r.cashGap).toBeCloseTo(seoul.cash - r.cashNeeded, 6);
    expect(r.monthlyPaymentPlus2).toBeGreaterThan(r.monthlyPayment);
  });

  test('이사·입주 비용은 필요 현금에 더해지고 최대 매수가를 낮춘다', () => {
    const a = calcPurchase(seoul, rules);
    const b = calcPurchase({ ...seoul, movingCost: 500 }, rules);
    expect(a.costs.moving).toBe(0);
    expect(b.costs.moving).toBe(500);
    expect(b.cashNeeded - a.cashNeeded).toBeCloseTo(500, 6);
    expect(b.loan).toBe(a.loan);
    const { price: _p, ...rest } = seoul;
    expect(maxAffordablePrice({ ...rest, movingCost: 500 }, rules).price).toBeLessThan(maxAffordablePrice(rest, rules).price);
    expect(calcPurchase({ ...seoul, movingCost: -100 }, rules).costs.moving).toBe(0);
  });

  test('월 상환 상한을 넣으면 대출이 그 안으로 줄고 상한이 한도를 정한다', () => {
    const free = calcPurchase(seoul, rules);
    const capped = calcPurchase({ ...seoul, maxMonthlyPayment: 120 }, rules);
    expect(free.limits.budget).toBe(Infinity);
    expect(capped.binding).toBe('budget');
    expect(capped.loan).toBeLessThan(free.loan);
    expect(capped.monthlyPayment).toBeLessThanOrEqual(120 + 1e-6);
    // 상한이 넉넉하면 아무 영향 없다
    expect(calcPurchase({ ...seoul, maxMonthlyPayment: 10_000 }, rules).loan).toBe(free.loan);
    const { price: _p, ...rest } = seoul;
    expect(maxAffordablePrice({ ...rest, maxMonthlyPayment: 120 }, rules).price).toBeLessThan(maxAffordablePrice(rest, rules).price);
  });

  test('최대 매수가에서는 현금이 맞고, 조금 더 비싸면 부족', () => {
    const { price: _p, ...rest } = seoul;
    const best = maxAffordablePrice(rest, rules);
    expect(best.cashGap).toBeGreaterThanOrEqual(0);
    expect(calcPurchase({ ...seoul, price: best.price + 200 }, rules).cashGap).toBeLessThan(0);
  });

  test('대출이 막힌 다주택자는 현금만큼만', () => {
    const { price: _p, ...rest } = seoul;
    const best = maxAffordablePrice({ ...rest, owner: 'multiHome' }, rules);
    expect(best.loan).toBe(0);
    expect(best.price).toBeLessThan(seoul.cash);
  });
});

describe('표시 형식', () => {
  test.each([
    [37_700, '3억 7,700만'],
    [60_000, '6억'],
    [850, '850만'],
    [-1_200, '−1,200만'],
    [Infinity, '없음'],
  ])('%p → %s', (v, s) => {
    expect(formatManwon(v)).toBe(s);
  });
});

test('DSR 심사 소득을 평균으로 보는 기준은 2027년 규칙부터 있다 (20% 초과 2년, 30% 초과 3년)', () => {
  expect(getRuleSet(new Date(2026, 11, 31)).incomeAveraging).toBeUndefined();
  expect(getRuleSet(new Date(2027, 0, 2)).incomeAveraging).toEqual([{ overPct: 20, years: 2 }, { overPct: 30, years: 3 }]);
});

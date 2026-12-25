import { COST_RULES, basicAcquisitionRatePct, brokerageFee, calcPurchase, getRuleSetById, priceCliffs, stampDuty, type PurchaseInput } from '../src';

const rules = getRuleSetById('2026H2');
const rich: PurchaseInput = {
  region: 'regulated',
  owner: 'noHome',
  price: 155_000,
  cash: 120_000,
  annualIncome: 40_000,
  ratePct: 4.0,
  termYears: 30,
  rateType: 'mixed',
  lender: 'bank',
  creditBalance: 0,
  creditRatePct: 5,
  otherAnnualDebt: 0,
  over85: false,
};

describe('매매가 경계 (priceCliffs)', () => {
  test('수도권·규제지역 15억 초과는 총액 한도가 줄어, 15억으로 맞추면 대출이 계단식으로 는다', () => {
    const c = priceCliffs(rich, rules);
    const at15 = c.find((x) => x.price === 150_000);
    expect(at15).toBeDefined();
    const [, capLow] = rules.capTiers[0]!;
    const [, capHigh] = rules.capTiers[1]!;
    expect(at15!.loanJump).toBeCloseTo(capLow - capHigh, 0);
    expect(at15!.drop).toBe(5_000);
    // 깎은 돈보다 필요한 현금이 더 많이 준다
    expect(at15!.cashSaved).toBeGreaterThan(at15!.drop);
  });
  test('지방은 총액 한도가 없어 15억 경계가 없다', () => {
    expect(priceCliffs({ ...rich, region: 'local' }, rules).some((x) => x.price === 150_000 && x.loanJump > 1)).toBe(false);
  });
  test('경계에서 멀면 아무것도 없다', () => {
    expect(priceCliffs({ ...rich, price: 135_000 }, rules, 3)).toEqual([]);
  });
  test('9억 정확히면 중개보수 구간이 바뀌어 1만원만 낮춰도 부대비용이 계단식으로 준다', () => {
    const c = priceCliffs({ ...rich, price: 90_000, owner: 'firstTime' }, rules);
    expect(c[0]?.price).toBe(89_999);
    expect(c[0]!.costJump).toBeGreaterThan(50);
  });
  test('매매가가 정확히 경계면 깎을 필요가 없다', () => {
    expect(priceCliffs({ ...rich, price: 150_000 }, rules).some((x) => x.price === 150_000)).toBe(false);
  });
});

describe('부대비용 규칙 (COST_RULES)', () => {
  test('매매 중개보수: 9억부터 요율이 0.4%에서 0.5%로 오른다 (미만 경계)', () => {
    expect(brokerageFee(89_999, false)).toBeCloseTo(89_999 * 0.004, 4);
    expect(brokerageFee(90_000, false)).toBeCloseTo(450, 4);
  });
  test('5천만 미만은 한도 25만', () => {
    expect(brokerageFee(4_999, false)).toBeCloseTo(25, 4);
  });
  test('인지세: 1억 이하 0, 10억 이하 15만, 넘으면 35만', () => {
    expect([stampDuty(10_000), stampDuty(10_001), stampDuty(100_000), stampDuty(100_001)]).toEqual([0, 15, 15, 35]);
  });
  test('취득세 1주택: 6억 이하 1%, 9억 초과 3%', () => {
    expect(basicAcquisitionRatePct(COST_RULES.acquisition.flatUpTo)).toBe(1);
    expect(basicAcquisitionRatePct(COST_RULES.acquisition.topOver + 1)).toBe(3);
  });

  test('터무니없이 큰 매매가(숫자를 잘못 이어 쳤을 때)에서도 오래 걸리지 않는다', () => {
    // 상한이 없으면 1억 단위로 수천만 번을 돌아 이 테스트가 끝나지 않는다
    expect(priceCliffs({ ...rich, price: 9_000_000_000_000 }, rules)).toEqual([]);
  });
});

test('경계로 깎았을 때 줄어드는 현금은 두 값을 따로 계산한 차이와 같다', () => {
  for (const c of priceCliffs(rich, rules)) expect(c.cashSaved).toBeCloseTo(calcPurchase(rich, rules).cashNeeded - calcPurchase({ ...rich, price: c.price }, rules).cashNeeded, 6);
});

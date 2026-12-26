import { annualPayment, checkPolicyLoans, policyIncomeCap } from '../src';

describe('소득으로 본 정책대출 가능액 (DTI 60%)', () => {
  it('원리금과 다른 대출이 연소득의 60%를 넘지 않는 가장 큰 금액이다', () => {
    const cap = policyIncomeCap(3_000, 300, 5, 30);
    expect(annualPayment(cap, 5, 30) + 300).toBeLessThanOrEqual(1_800);
    expect(annualPayment(cap + 100, 5, 30) + 300).toBeGreaterThan(1_800);
  });
  it('소득이 없거나 다른 대출이 더 크면 0', () => {
    expect(policyIncomeCap(0, 0, 5, 30)).toBe(0);
    expect(policyIncomeCap(1_000, 700, 5, 30)).toBe(0);
  });
});

describe('신혼 맞벌이: 합산 상한을 넘어도 한 사람 소득으로 (2026.10.19~)', () => {
  const h = { owner: 'firstTime' as const, region: 'metro' as const, price: 60_000, householdIncome: 11_000, newlywed: true, newborn: false, dualIncome: true, netAssets: 30_000 };
  const on = new Date(2026, 11, 26);
  const get = (id: string, more: object = {}) => checkPolicyLoans({ ...h, ...more }, on).find((c) => c.product.id === id)!;
  test('적은 쪽이 6,000만 이하면 디딤돌(금리 가산)과 보금자리론 모두, 6,000만 초과 7,000만 이하 둘이면 보금자리론만 된다', () => {
    expect(get('didimdol', { lowerIncome: 3_000 })).toMatchObject({ eligible: true, applicantIncome: 3_000, ratePct: 4.4, amount: 32_000 });
    expect(get('bogeumjari', { lowerIncome: 3_000 })).toMatchObject({ eligible: true, applicantIncome: 3_000, ratePct: 5, amount: 42_000 });
    // 7,000만 + 6,500만: 둘 다 7,000만 이하면 많은 쪽이 신청하는 것으로 본다
    expect(get('bogeumjari', { householdIncome: 13_500, lowerIncome: 6_500 })).toMatchObject({ eligible: true, applicantIncome: 7_000 });
    expect(get('didimdol', { householdIncome: 13_500, lowerIncome: 6_500 })).toMatchObject({ eligible: false, reasons: ['부부합산 소득이 8,500만원을, 한 사람 소득도 6,000만원을 넘어요'] });
    expect(get('didimdol', { lowerIncome: 6_000, householdIncome: 14_000 }).eligible).toBe(true);
  });
  test('합산 상한 안이면 예전처럼 합산으로 보고 금리도 그대로다', () => {
    expect(get('didimdol', { householdIncome: 8_500, lowerIncome: 3_000 })).toMatchObject({ eligible: true, applicantIncome: undefined, ratePct: 3.3 });
  });
  test('적은 쪽 소득을 모르거나 맞벌이가 아니면 안 되는 까닭과 함께 길을 알려 주고, 신혼이 아니면 말하지 않는다', () => {
    const hint = ['부부합산 소득이 8,500만원을 2,500만 넘어요 (맞벌이 중 한 사람이 7,000만원 이하면 돼요)'];
    expect(get('bogeumjari')).toMatchObject({ eligible: false, reasons: hint });
    expect(get('bogeumjari', { dualIncome: false, lowerIncome: 3_000 })).toMatchObject({ eligible: false, reasons: hint });
    expect(get('bogeumjari', { newlywed: false, lowerIncome: 3_000 })).toMatchObject({ eligible: false, reasons: ['부부합산 소득이 7,000만원을 4,000만 넘어요'] });
  });
  test('적은 쪽이라고 넣은 값이 합산의 반보다 크면 반으로 본다', () => {
    expect(get('bogeumjari', { householdIncome: 12_000, lowerIncome: 9_000 })).toMatchObject({ eligible: true, applicantIncome: 6_000 });
    expect(get('bogeumjari', { householdIncome: 14_002, lowerIncome: 9_000 }).eligible).toBe(false);
  });
});

import { annualPayment, policyIncomeCap } from '../src';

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

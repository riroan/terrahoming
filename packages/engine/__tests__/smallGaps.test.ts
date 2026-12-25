/** 변형 검사(코드를 일부러 틀리게 바꿔 보기)에서 아무 테스트도 못 잡던 곳을 손계산으로 채운다 */
import { giftTax, leaseBrokerageFee, monthlyAfterRateChange, subscriptionScoreIn, purchaseCosts, getRuleSetById } from '../src';

test('증여: 예전에 1억을 받았으면 이번 1억의 과세표준은 1억 (예전 몫 5,000만은 뺀다)', () => {
  const g = giftTax({ amount: 10_000, prior10y: 10_000 });
  // 합산 2억 − 공제 5,000만 = 1억 5,000만, 예전 과세표준 5,000만을 빼면 1억
  expect(g.base).toBe(10_000);
  // 1억 5,000만의 세금 2,000만(1억×10% + 5,000만×20%) − 5,000만의 세금 500만
  expect(g.tax).toBe(1_500);
});

test('청약 가점: 해가 지나면 배우자 통장 기간도 늘어난다', () => {
  const s = { age: 40, married: true, marriedYears: 10, dependents: 1, accountYears: 5, spouseAccountYears: 0.5 };
  expect(subscriptionScoreIn(s, 0).spouseBonus).toBe(1);
  // 배우자 통장은 기간의 절반만 센다: 3.5년 → 1.75년 2점, 4.5년 → 2.25년 3점
  expect(subscriptionScoreIn(s, 3).spouseBonus).toBe(2);
  expect(subscriptionScoreIn(s, 4).spouseBonus).toBe(3);
});

test('부대비용 합계는 세금·중개보수·법무비에 이사비와 인테리어를 더한 값', () => {
  const c = purchaseCosts(90_000, { owner: 'noHome', region: 'metro', over85: false, movingCost: 300, interior: 'partial', areaM2: 84 }, getRuleSetById('2027H1'));
  expect(c.moving).toBe(300);
  expect(c.interior).toBeGreaterThan(0);
  expect(c.total).toBeCloseTo(c.acquisitionTax.total + c.brokerage + c.misc + 300 + c.interior, 6);
});

test('무이자 대출 3.6억을 30년 갚다가 5년 뒤 2%가 되면 남은 3억을 25년에 갚는다: 월 127.2만', () => {
  expect(monthlyAfterRateChange(36_000, 0, 30, 'mixed', 2)).toBeCloseTo(127.16, 1);
});

test('월세 중개보수: 딱 5,000만이면 월세 × 100, 1만이라도 모자라면 × 70으로 센다', () => {
  // 보증금 1,000 + 월세 40 × 100 = 5,000 → 0.4% = 20 / 보증금 999 + 40 × 70 = 3,799 → 0.5% = 18.995
  expect(leaseBrokerageFee(1_000, 40, false)).toBeCloseTo(20, 6);
  expect(leaseBrokerageFee(999, 40, false)).toBeCloseTo(18.995, 6);
});

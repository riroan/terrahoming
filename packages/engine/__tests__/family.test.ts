import { familyLoan, giftTax, holdingTax, refinance, subscriptionScore, subscriptionScoreIn } from '../src';

describe('종부세 1세대 1주택 세액공제', () => {
  test('공제 없으면 기존과 같고, 65세·10년 보유면 30+40=70%', () => {
    const base = holdingTax(250_000);
    expect(base.comprehensive.creditPct).toBe(0);
    expect(base.comprehensive.tax).toBeCloseTo(base.comprehensive.gross, 6);
    const c = holdingTax(250_000, undefined, undefined, { age: 65, holdYears: 10 });
    expect(c.comprehensive.creditPct).toBe(70);
    expect(c.comprehensive.tax).toBeCloseTo(base.comprehensive.gross * 0.3, 6);
  });
  test('합산 한도 80%', () => {
    expect(holdingTax(250_000, undefined, undefined, { age: 72, holdYears: 16 }).comprehensive.creditPct).toBe(80);
  });
});

describe('증여세', () => {
  test('성인 자녀 5천만까지 비과세', () => {
    const g = giftTax({ amount: 5_000 });
    expect(g.total).toBe(0);
    expect(g.taxFreeLeft).toBe(5_000);
  });
  test('1억 증여: 과세표준 5천 × 10%, 신고공제 3%', () => {
    const g = giftTax({ amount: 10_000 });
    expect(g.base).toBe(5_000);
    expect(g.tax).toBeCloseTo(500, 6);
    expect(g.total).toBeCloseTo(485, 6);
  });
  test('혼인 공제 더하면 1.5억까지 비과세', () => {
    expect(giftTax({ amount: 15_000, marriageBirth: true }).total).toBe(0);
  });
  test('10년 안에 받은 돈이 있으면 공제가 줄어듦', () => {
    // 결혼 전에 2억을 받아 세금을 냈어도, 결혼하며 받는 1억은 혼인 공제로 세금이 없다
    expect(giftTax({ amount: 10_000, prior10y: 20_000, marriageBirth: true })).toMatchObject({ total: 0, taxFreeLeft: 10_000 });
    expect(giftTax({ amount: 10_000, prior10y: 20_000, marriageBirth: true, priorUsedMarriage: true }).taxFreeLeft).toBe(0);
    const g = giftTax({ amount: 5_000, prior10y: 3_000 });
    expect(g.base).toBe(3_000);
    expect(g.taxFreeLeft).toBe(2_000);
  });
  test('3억: 1억까지 10%, 나머지 20%', () => {
    const g = giftTax({ amount: 35_000 });
    expect(g.tax).toBeCloseTo(1_000 + 20_000 * 0.2, 6);
  });
});

describe('부모님께 빌리기', () => {
  test('무이자면 약 2.17억까지 증여 아님', () => {
    const l = familyLoan(20_000, 0);
    expect(l.deemedGiftPerYear).toBe(0);
    expect(l.safeMax).toBe(21_700);
    expect(familyLoan(22_000, 0).deemedGiftPerYear).toBeCloseTo(1_012, 6);
  });
  test('안전하다고 알려 주는 최대 금액은 정말 증여로 보지 않고, 한 단위 위는 증여로 본다', () => {
    for (let r = 0; r < 46; r++) {
      const rate = r / 10;
      const max = familyLoan(1, rate).safeMax;
      expect([rate, familyLoan(max, rate).deemedGiftPerYear]).toEqual([rate, 0]);
      expect(familyLoan(max + 200, rate).deemedGiftPerYear).toBeGreaterThan(0);
    }
  });
  test('적정이자율 이상이면 한도 없음', () => {
    expect(familyLoan(50_000, 4.6).safeMax).toBe(Infinity);
  });
});

describe('청약 가점', () => {
  test('만점 84', () => {
    const s = subscriptionScore({ age: 50, married: true, marriedYears: 20, dependents: 6, accountYears: 20 });
    expect(s.total).toBe(84);
  });
  test('29세 미혼은 무주택 점수 0', () => {
    const s = subscriptionScore({ age: 29, married: false, dependents: 0, accountYears: 3 });
    expect(s.homeless).toBe(0);
    expect(s.dependents).toBe(5);
    expect(s.account).toBe(5);
  });
  test('35세 기혼, 부양 2명, 통장 7년, 배우자 통장 4년', () => {
    const s = subscriptionScore({ age: 35, married: true, marriedYears: 3, dependents: 2, accountYears: 7, spouseAccountYears: 4 });
    expect(s.homeless).toBe(12); // 5년 → 2×6
    expect(s.dependents).toBe(15);
    expect(s.account).toBe(9);
    expect(s.spouseBonus).toBe(3); // 4년의 절반 2년 → 3점
    expect(s.total).toBe(39);
  });
  test('배우자 통장은 가입 기간의 절반으로: 2년 미만 1점, 4년 미만 2점, 4년부터 3점', () => {
    const at = (y: number) => subscriptionScore({ age: 35, married: true, marriedYears: 3, dependents: 1, accountYears: 5, spouseAccountYears: y }).spouseBonus;
    expect([0, 0.3, 1.9, 2, 3.9, 4, 10].map(at)).toEqual([0, 1, 1, 2, 2, 3, 3]);
  });
  test('28세에 혼인했으면 혼인일부터', () => {
    const s = subscriptionScore({ age: 31, married: true, marriedYears: 3, dependents: 1, accountYears: 2 });
    expect(s.homelessYearsCounted).toBe(3);
  });
});

describe('대출 갈아타기', () => {
  test('금리 1%p 낮추면 월 상환이 줄고, 비용 회수 개월 계산', () => {
    const r = refinance({ balance: 30_000, remainingYears: 25, oldRatePct: 5, newRatePct: 4, prepayFeePct: 0.4, newCosts: 30 });
    expect(r.monthlySaving).toBeGreaterThan(0);
    expect(r.upfront).toBeCloseTo(150, 6);
    expect(r.breakEvenMonths).toBe(Math.ceil(150 / r.monthlySaving));
    expect(r.netSaving).toBeCloseTo(r.interestSaving - 150, 6);
  });
  test('남은 기간보다 오래 걸려야 본전이면 회수 못 하는 것으로', () => {
    const r = refinance({ balance: 10_000, remainingYears: 2, oldRatePct: 5, newRatePct: 4.8, prepayFeePct: 1, newCosts: 30 });
    expect(r.netSaving).toBeLessThan(0);
    expect(r.breakEvenMonths).toBeNull();
  });
  test('금리가 같으면 회수 못 함', () => {
    expect(refinance({ balance: 30_000, remainingYears: 25, oldRatePct: 4, newRatePct: 4, prepayFeePct: 0, newCosts: 30 }).breakEvenMonths).toBeNull();
  });
});

import { TAX_2027_PROVISIONAL } from '../src';

describe('2027 종부세 가정', () => {
  test('실거주면 공제 14억, 아니면 12억, 비율 70%', () => {
    const price = 250_000;
    const res = holdingTax(price, 69, TAX_2027_PROVISIONAL, { resident: true });
    const non = holdingTax(price, 69, TAX_2027_PROVISIONAL, { resident: false });
    expect(res.comprehensive.deduction).toBe(140_000);
    expect(non.comprehensive.deduction).toBe(120_000);
    expect(res.comprehensive.base).toBeCloseTo((price * 0.69 - 140_000) * 0.7, 6);
    expect(res.total).toBeLessThan(non.total);
  });
  test('과표 6억 초과분 세율 인상 (6~12억 1.3%)', () => {
    // 시세 40억, 공시 27.6억, 비거주: 과표 (27.6억 − 12억) × 70% = 10.92억
    const r = holdingTax(400_000, 69, TAX_2027_PROVISIONAL, { resident: false });
    expect(r.comprehensive.base).toBeCloseTo(109_200, 6);
    // 150 + 210 + 4.92억 × 1.3% = 999.6, 재산세 중복분 10.92억 × 45% × 0.4% = 196.56
    expect(r.comprehensive.gross).toBeCloseTo(999.6 - 196.56, 6);
  });
  test('비거주도 공시 14억 이하면 종부세 없음, 넘으면 12억을 빼고 과세', () => {
    // 공시 13억 (시세 ÷ 69%)
    const under = holdingTax(130_000 / 0.69, 69, TAX_2027_PROVISIONAL, { resident: false });
    expect(under.comprehensive.base).toBe(0);
    expect(under.comprehensive.total).toBe(0);
    // 공시 16억: 비거주 (16 − 12)억 × 70%, 실거주 (16 − 14)억 × 70%
    const over = holdingTax(160_000 / 0.69, 69, TAX_2027_PROVISIONAL, { resident: false });
    expect(over.comprehensive.base).toBeCloseTo(40_000 * 0.7, 6);
    expect(holdingTax(160_000 / 0.69, 69, TAX_2027_PROVISIONAL, { resident: true }).comprehensive.base).toBeCloseTo(20_000 * 0.7, 6);
  });
  test('2026 규칙은 기준선이 따로 없어 비거주 공시 13억도 12억 넘는 만큼 과세', () => {
    expect(holdingTax(130_000 / 0.69, 69, undefined, { resident: false }).comprehensive.base).toBeGreaterThan(0);
  });
  test('2026 규칙은 실거주여도 12억', () => {
    expect(holdingTax(250_000, 69, undefined, { resident: true }).comprehensive.deduction).toBe(120_000);
  });
});

describe('청약 나이', () => {
  test('청약 가능 나이는 규칙에 둔다 (만 19세)', async () => {
    const { SUBSCRIPTION_SCORE } = await import('../src');
    expect(SUBSCRIPTION_SCORE.minAge).toBe(19);
  });
});

describe('몇 년 뒤 청약 가점', () => {
  test('무주택 1년마다 2점, 통장 1년마다 1점씩 오르고 만점에서 멈춘다', () => {
    const now = { age: 40, married: false, dependents: 2, accountYears: 10 };
    // 지금 22 + 15 + 12 = 49점
    expect(subscriptionScore(now).total).toBe(49);
    expect(subscriptionScoreIn(now, 3).total).toBe(49 + 6 + 3);
    // 오래 지나면 무주택 32점·통장 17점에서 멈춘다
    expect(subscriptionScoreIn(now, 30).total).toBe(32 + 15 + 17);
  });
  test('만 30세 전 미혼은 30세가 넘어야 무주택 점수가 생긴다', () => {
    const s = subscriptionScoreIn({ age: 28, married: false, dependents: 0, accountYears: 1 }, 3);
    expect(s.homeless).toBe(4); // 31세: 1년 → 2 × (1 + 1)
  });
});

test('n년 뒤 가점: 집을 판 뒤 무주택 기간도 같이 는다', () => {
  const i = { age: 40, married: true, marriedYears: 12, homelessYears: 3, dependents: 2, accountYears: 5 };
  expect(subscriptionScoreIn(i, 5)).toEqual(subscriptionScore({ ...i, age: 45, marriedYears: 17, homelessYears: 8, accountYears: 10 }));
  expect(subscriptionScoreIn(i, 5).homeless).toBe(18);
});

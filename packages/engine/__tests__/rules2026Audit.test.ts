import { acquisitionTax, findLevers, savingsPlan, assessedRatioOf, calcLoanLimit, calcPurchase, checkPolicyLoans, getRuleSet, holdingTax, jointHoldingTax, maxAffordablePrice, policyIncomeCap, priceCliffs, priceWall, TAX_2026, TAX_2027_PROVISIONAL, type HouseholdInput, type PurchaseInput } from '../src';

const R = getRuleSet('2026-12-25');
const buy: PurchaseInput = { region: 'regulated', owner: 'noHome', price: 80_000, cash: 60_000, annualIncome: 9_000, ratePct: 4, termYears: 30, rateType: 'fixed', lender: 'bank', creditBalance: 0, creditRatePct: 5, otherAnnualDebt: 0, over85: false };

describe('서민·실수요자 LTV 60%', () => {
  const ltv = (p: Partial<PurchaseInput>) => calcLoanLimit({ ...buy, lowMid: true, ...p }, R).ltvPct;
  test('규제지역 무주택, 소득 9,000만·집값 8억 이하일 때만', () => {
    expect(ltv({})).toBe(60);
    expect(ltv({ lowMid: undefined })).toBe(40);
    expect(ltv({ price: 80_001 })).toBe(40);
    expect(ltv({ annualIncome: 9_001 })).toBe(40);
    expect(ltv({ owner: 'firstTime' })).toBe(70);
    expect(ltv({ owner: 'oneHomeDispose' })).toBe(40);
    expect(ltv({ region: 'metro' })).toBe(70);
  });
  test('최대 매매가는 8억 경계를 넘나드는 현금에서도 전수 탐색과 같고, 8억에 걸리면 까닭을 안다', () => {
    const { price: _p, ...rest } = { ...buy, lowMid: true };
    for (let cash = 15_000; cash <= 60_000; cash += 1_500) {
      const got = maxAffordablePrice({ ...rest, cash }, R).price;
      let best = 0;
      for (let p = 0; p <= 130_000; p += 100) if (calcPurchase({ ...rest, cash, price: p }, R).cashGap >= 0) best = p;
      expect(got).toBe(best);
    }
    const w = priceWall({ ...rest, cash: 45_000 }, 80_000, R)!;
    expect(w).toMatchObject({ kind: 'ltv', below: 60, above: 40 });
    expect(maxAffordablePrice({ ...rest, cash: w.cashToPass + 200 }, R).price).toBeGreaterThan(80_000);
    expect(priceWall({ ...rest, lowMid: false }, 80_000, R)).toBeNull();
  });
  test('안 켰으면 한도 늘리기에서 권하고, 소득이 기준을 넘거나 켰으면 권하지 않는다', () => {
    const ids = (p: Partial<PurchaseInput>) => findLevers({ ...buy, price: 70_000, ...p }, R).map((l) => l.id);
    expect(ids({})).toContain('lowMid');
    expect(ids({ lowMid: true })).not.toContain('lowMid');
    expect(ids({ annualIncome: 9_100 })).not.toContain('lowMid');
    expect(ids({ price: 85_000 })).not.toContain('lowMid');
  });
  test('저축하는 사이 소득이나 집값이 기준을 넘으면 언제부터 빠지는지 알려 준다', () => {
    const x = { ...buy, lowMid: true, price: 75_000, cash: 25_000 };
    const p = { monthlySaving: 200, annualReturnPct: 3, priceGrowthPct: 0, incomeGrowthPct: 3 };
    expect(savingsPlan(x, p, R).lowMidEnds).toBe(12);
    expect(savingsPlan(x, { ...p, incomeGrowthPct: 0 }, R)).not.toHaveProperty('lowMidEnds');
    expect(savingsPlan({ ...x, lowMid: undefined }, p, R)).not.toHaveProperty('lowMidEnds');
    expect(savingsPlan({ ...x, price: 79_500 }, { ...p, incomeGrowthPct: 0, priceGrowthPct: 2 }, R).lowMidEnds).toBeGreaterThan(0);
  });
  test('8억을 조금 넘으면 협상 포인트로 나온다', () => {
    expect(priceCliffs({ ...buy, lowMid: true, price: 82_000 }, R).find((c) => c.price === 80_000)!.loanJump).toBeGreaterThan(10_000);
  });
});

test('소형 연립·다세대 생애최초 취득세 감면: 수도권 6억·지방 3억까지 300만', () => {
  const relief = (price: number, region: 'regulated' | 'local', smallHome: boolean) => {
    const at = (s: boolean) => acquisitionTax(price, { owner: 'firstTime', region, over85: false, smallHome: s }, R);
    return JSON.stringify(at(smallHome)) === JSON.stringify(at(false)) ? 200 : 300;
  };
  expect(relief(60_000, 'regulated', true)).toBe(300);
  expect(relief(60_100, 'regulated', true)).toBe(200);
  expect(relief(30_000, 'local', true)).toBe(300);
  expect(relief(30_100, 'local', true)).toBe(200);
});

test('공시가격 비율은 시세 구간마다 다르고, 15억부터 75.3%', () => {
  expect([89_999, 90_000, 149_999, 150_000].map((p) => assessedRatioOf(p))).toEqual([68.1, 69.2, 69.2, 75.3]);
  expect(holdingTax(200_000).assessed).toBeCloseTo(150_600, 6);
  expect(holdingTax(200_000, 60).assessed).toBe(120_000);
});

test('비거주 공동명의 종부세: 2027년부터 각자 9억까지는 없다. 2026년은 공제 9억이 곧 기준선', () => {
  const each = (rules: typeof TAX_2026, assessed: number) => jointHoldingTax(assessed, 100, rules, { resident: false }, 50) - holdingTax(assessed, 100, rules, { resident: false }).property.total;
  expect(each(TAX_2027_PROVISIONAL, 180_000)).toBeCloseTo(0, 6);
  expect(each(TAX_2027_PROVISIONAL, 180_200)).toBeGreaterThan(100);
  expect(each(TAX_2026, 180_000)).toBeCloseTo(0, 6);
});

describe('정책대출', () => {
  const h: HouseholdInput = { owner: 'noHome', region: 'regulated', price: 40_000, householdIncome: 6_000, newlywed: false, newborn: false, dualIncome: false, netAssets: 20_000 };
  const at = (id: string, p: Partial<HouseholdInput>) => checkPolicyLoans({ ...h, ...p }, new Date(2026, 11, 25)).find((c) => c.product.id === id)!;
  test('디딤돌: 수도권 아파트는 LTV 금액에서 최우선변제금을 빼고, 지방과 소득 4,000만·집값 3억 이하는 빼지 않는다', () => {
    // 3억 × 70% = 2.1억 − 5,500만
    expect(at('didimdol', { price: 30_000 })).toMatchObject({ amount: 15_500, roomDeduction: 5_500 });
    expect(at('didimdol', { price: 30_000, seoul: false })).toMatchObject({ amount: 16_200, roomDeduction: 4_800 });
    expect(at('didimdol', { price: 30_000, region: 'metro' })).toMatchObject({ amount: 16_200 });
    expect(at('didimdol', { price: 30_000, region: 'local' })).toMatchObject({ amount: 20_000 });
    expect(at('didimdol', { price: 30_000, householdIncome: 4_000 }).amount).toBe(20_000);
    expect(at('didimdol', { price: 30_000, householdIncome: 4_001 }).amount).toBe(15_500);
    // 상품 한도가 더 낮으면 빼도 달라지지 않는다
    expect(at('didimdol', { price: 45_000 })).toMatchObject({ amount: 20_000 });
    expect(at('didimdol', { price: 45_000 }).roomDeduction).toBeUndefined();
    expect(at('newborn', { price: 40_000, newborn: true }).amount).toBe(28_000);
  });
  test('디딤돌: 수도권 분양 아파트 잔금으로는 받기 어렵고, 지방과 다른 상품은 된다', () => {
    expect(at('didimdol', { presale: true }).reasons).toEqual(['수도권 분양 아파트는 등기 전이라 잔금대출로 받기 어려워요']);
    expect(at('didimdol', { presale: true, region: 'local' }).eligible).toBe(true);
    expect(at('bogeumjari', { presale: true }).eligible).toBe(true);
    expect(at('newborn', { presale: true, newborn: true }).eligible).toBe(true);
  });
  test('디딤돌: 미성년 자녀가 둘이면 소득 7,000만·집값 6억·한도 3.2억', () => {
    expect(at('didimdol', { children: 2, householdIncome: 7_000, price: 60_000 })).toMatchObject({ eligible: true, amount: 32_000 });
    expect(at('didimdol', { children: 1, householdIncome: 7_000, price: 50_000 }).eligible).toBe(false);
  });
  test('보금자리론: 규제지역은 LTV 60%·DTI 50%, 생애최초와 합산 7,000만 이하 무주택은 그대로', () => {
    expect(at('bogeumjari', { owner: 'oneHomeDispose' })).toMatchObject({ amount: 24_000, ltvPct: 60, dtiPct: 50 });
    expect(at('bogeumjari', { newlywed: true, householdIncome: 8_000 })).toMatchObject({ ltvPct: 60, dtiPct: 50 });
    expect(at('bogeumjari', { householdIncome: 7_000 })).toMatchObject({ amount: 28_000, ltvPct: 70, dtiPct: 60 });
    expect(at('bogeumjari', { owner: 'firstTime', newlywed: true, householdIncome: 8_000 })).toMatchObject({ ltvPct: 70, dtiPct: 60 });
    expect(at('bogeumjari', { owner: 'oneHomeDispose', region: 'metro' })).toMatchObject({ ltvPct: 70, dtiPct: 60 });
    expect(policyIncomeCap(6_000, 0, 5, 30, 50)).toBeLessThan(policyIncomeCap(6_000, 0, 5, 30));
  });
  test('보금자리론: 자녀 하나면 9,000만, 둘이면 1억까지. 셋이면 한도 4억', () => {
    expect([[0, 7_001], [1, 9_000], [1, 9_001], [2, 10_000], [2, 10_001]].map(([children, householdIncome]) => at('bogeumjari', { children, householdIncome }).eligible)).toEqual([false, true, false, true, false]);
    // 2년 안에 낳았으면 자녀 수를 안 골라도 한 명으로 본다
    expect(at('bogeumjari', { newborn: true, householdIncome: 9_000 }).eligible).toBe(true);
    expect(at('bogeumjari', { children: 3, region: 'metro', price: 60_000 }).amount).toBe(40_000);
  });
  test('신생아 특례: 맞벌이 합산 2억이어도 한 사람이 1.3억을 넘으면 안 된다', () => {
    const b = (householdIncome: number, lowerIncome?: number) => at('newborn', { newborn: true, dualIncome: true, householdIncome, lowerIncome });
    expect(b(18_000, 5_000).eligible).toBe(true);
    expect(b(18_000, 4_999).reasons).toEqual(['부부 중 한 사람 소득이 1억 3,000만원을 넘어요']);
    expect(b(18_000).eligible).toBe(true);
    expect(b(13_000, 0).eligible).toBe(true);
  });
});

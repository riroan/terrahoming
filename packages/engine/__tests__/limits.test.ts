import { TAX_2027_PROVISIONAL, capitalGainsOnSale, holdingTax, DEAL_RULES, LEASE_RULES, calcLoanLimit, checkPolicyLoans, getRuleSetById, holdingRulesOn, mortgageDeductionCap, tenantRefund, PAYROLL_2027, type HouseholdInput } from '../src';

/** 규칙 숫자가 잘못 바뀌면 바로 알 수 있게, 딱 상한이면 되고 1만 원만 넘어도 안 되는지 본다 (2026년 12월 기준) */
const home: HouseholdInput = { owner: 'noHome', region: 'metro', price: 25_000, householdIncome: 3_000, newlywed: false, newborn: true, dualIncome: false, netAssets: 0 };
const check = (id: string, h: Partial<HouseholdInput>, on = new Date(2026, 11, 31)) => checkPolicyLoans({ ...home, ...h }, on).find((p) => p.product.id === id)!;

describe('정책대출 상한', () => {
  test.each<[string, Partial<HouseholdInput>, 'householdIncome' | 'price' | 'netAssets' | 'areaM2', number]>([
    ['newborn', {}, 'householdIncome', 13_000],
    ['newborn', { dualIncome: true }, 'householdIncome', 20_000],
    ['newborn', {}, 'price', 90_000],
    ['newborn', {}, 'netAssets', 51_100],
    ['newborn', {}, 'areaM2', 85],
    ['didimdol', {}, 'householdIncome', 6_000],
    ['didimdol', { owner: 'firstTime' }, 'householdIncome', 7_000],
    ['didimdol', { newlywed: true }, 'householdIncome', 8_500],
    ['didimdol', {}, 'price', 50_000],
    ['didimdol', { newlywed: true }, 'price', 60_000],
    ['didimdol', {}, 'netAssets', 51_100],
    ['didimdol', {}, 'areaM2', 85],
    ['didimdol', { singleAge: 30 }, 'price', 30_000],
    ['didimdol', { singleAge: 30 }, 'areaM2', 60],
    ['bogeumjari', { newborn: false }, 'householdIncome', 7_000],
    ['bogeumjari', { newborn: false, newlywed: true }, 'householdIncome', 8_500],
    ['bogeumjari', {}, 'price', 60_000],
  ])('%s %j: %s %d까지', (id, h, key, limit) => {
    expect(check(id, { ...h, [key]: limit }).reasons).toEqual([]);
    expect(check(id, { ...h, [key]: limit + 1 }).reasons).toHaveLength(1);
    expect(check(id, { ...h, [key]: limit + 1 }).amount).toBe(0);
  });

  test.each<[string, Partial<HouseholdInput>, number]>([
    ['newborn', { price: 90_000 }, 40_000],
    ['didimdol', { price: 50_000 }, 20_000],
    ['didimdol', { price: 50_000, owner: 'firstTime' }, 24_000],
    ['didimdol', { price: 60_000, newlywed: true }, 32_000],
    ['didimdol', { price: 30_000, singleAge: 30 }, 15_000],
    ['didimdol', { price: 30_000, singleAge: 30, owner: 'firstTime' }, 20_000],
    ['bogeumjari', { price: 60_000 }, 36_000],
    ['bogeumjari', { price: 60_000, owner: 'firstTime' }, 42_000],
    ['bogeumjari', { price: 60_000, owner: 'firstTime', region: 'local' }, 42_000],
    // 집값이 싸면 LTV가 정한다: 70%, 지방 생애최초 80%
    ['bogeumjari', { price: 20_000 }, 14_000],
    ['bogeumjari', { price: 20_000, owner: 'firstTime' }, 14_000],
    ['bogeumjari', { price: 20_000, owner: 'firstTime', region: 'local' }, 16_000],
  ])('%s %j: 한도 %d', (id, h, amount) => expect(check(id, h).amount).toBe(amount));

  test('순자산 상한은 2027년 1월 1일 신청부터 5억 3,900만', () => {
    for (const id of ['newborn', 'didimdol'])
      for (const on of [new Date(2027, 0, 1), new Date(2028, 5, 1)]) {
        expect(check(id, { netAssets: 53_900 }, on).eligible).toBe(true);
        expect(check(id, { netAssets: 53_901 }, on).reasons).toEqual(['순자산이 5억 3,900만원을 1만 넘어요']);
      }
    expect(check('newborn', { netAssets: 51_101 }).eligible).toBe(false);
  });

  test('신청 자격: 무주택, 2년 안 출산, 미혼 단독세대주 만 30세', () => {
    expect(check('newborn', { newborn: false }).eligible).toBe(false);
    expect(check('newborn', { owner: 'oneHomeDispose' }).eligible).toBe(false);
    expect(check('didimdol', { owner: 'oneHomeDispose' }).eligible).toBe(false);
    expect(check('bogeumjari', { owner: 'oneHomeDispose', newborn: false }).eligible).toBe(true);
    expect(check('didimdol', { singleAge: 29 }).eligible).toBe(false);
    expect(check('didimdol', { singleAge: 30 }).eligible).toBe(true);
  });
});

test('만기는 수도권·규제지역 30년, 지방 40년까지만 쓴다', () => {
  const x = { owner: 'noHome' as const, price: 50_000, annualIncome: 5_000, ratePct: 4, rateType: 'mixed' as const, lender: 'bank' as const, creditBalance: 0, creditRatePct: 0, otherAnnualDebt: 0 };
  for (const [region, max] of [['regulated', 30], ['metro', 30], ['local', 40]] as const) {
    expect(calcLoanLimit({ ...x, region, termYears: 50 }, getRuleSetById('2026H2')).termYears).toBe(max);
  }
});

test('계약·임대차 기한: 거래 신고 30일, 취득세 60일, 갱신 때 보증금 5%까지', () => {
  expect([DEAL_RULES.reportDays, DEAL_RULES.acquisitionTaxDays, LEASE_RULES.renewalCapPct]).toEqual([30, 60, 5]);
});

test('첫 보유세의 해: 6월 1일까지 사면 그해, 그 뒤로는 다음 해', () => {
  for (let m = 0; m < 12; m++) {
    for (const d of [1, 2, 28]) {
      const first = m < 5 || (m === 5 && d === 1) ? 2027 : 2028;
      expect([m + 1, d, holdingRulesOn(new Date(2027, m, d)).id]).toEqual([m + 1, d, `tax${first}-provisional`]);
      expect(holdingRulesOn(new Date(2026, m, d), 1).id).toBe(`tax${first}-provisional`);
    }
  }
});

describe('연말정산 공제 경계 (2027년 귀속)', () => {
  test('주담대 이자: 공시 6억 이하, 만기 15년 이상 2,000만(고정·주기형)·1,800만, 10년 이상 600만', () => {
    const cap = (termYears: number, rateType: 'fixed' | 'periodic' | 'mixed' | 'variable', assessed = 60_000) => mortgageDeductionCap({ assessed, termYears, rateType });
    expect([cap(15, 'fixed'), cap(15, 'periodic'), cap(15, 'mixed'), cap(15, 'variable'), cap(14, 'fixed'), cap(10, 'variable'), cap(9, 'fixed'), cap(30, 'fixed', 60_001)]).toEqual([2_000, 2_000, 1_800, 1_800, 600, 600, 0, 0]);
  });
  test('월세: 연 1,400만까지, 총급여 5,500만 이하 17%·8,000만 이하 15%, 85㎡ 넘으면 공시 4억 이하', () => {
    // 소득세가 넉넉해 다 돌려받는 만큼만: 두 소득에서 월세를 조금 늘렸을 때 늘어나는 환급으로 공제율을 본다
    const refund = (annualIncome: number, yearRent: number, over85 = false, assessed = 40_000) =>
      tenantRefund({ annualIncome, assessed, over85, termYears: 30, rateType: 'fixed', payroll: PAYROLL_2027 }, { yearRent, yearLoanPayment: 0 });
    const rate = (income: number) => Math.round(((refund(income, 700) - refund(income, 600)) / 1.1) * 10) / 10;
    expect([rate(5_500), rate(5_501), rate(8_000), rate(8_001)]).toEqual([17, 15, 15, 0]);
    expect(refund(8_000, 1_400)).toBeGreaterThan(refund(8_000, 1_390));
    expect(refund(8_000, 2_000)).toBe(refund(8_000, 1_400));
    expect(refund(8_000, 1_000, true, 40_000)).toBeGreaterThan(0);
    expect(refund(8_000, 1_000, true, 40_001)).toBe(0);
  });
});

describe('세금 경계: 딱 그 값일 때', () => {
  const sale = { salePrice: 100_000, acquisitionCost: 60_000, holdYears: 5, resideYears: 5, adjustedAtPurchase: false, loanBalance: 20_000 };
  test('양도세: 보유 1년부터 60%, 2년부터 비과세. 조정대상지역이었으면 거주 2년부터', () => {
    const fee = (100_000 * 0.5 * 1.1) / 100;
    const base = 100_000 - 60_000 - fee - 250;
    const tax = (h: number, r = h, adjustedAtPurchase = false) => capitalGainsOnSale({ ...sale, holdYears: h, resideYears: r, adjustedAtPurchase }).totalTax;
    expect(tax(0.99)).toBeCloseTo(base * 0.77, 4);
    expect(tax(1)).toBeCloseTo(base * 0.66, 4);
    expect(tax(1.99)).toBeCloseTo(base * 0.66, 4);
    expect(tax(2)).toBe(0);
    expect(tax(5, 2, true)).toBe(0);
    expect(tax(5, 1.99, true)).toBeGreaterThan(0);
    // 손에 쥐는 돈 = 매도가 − 대출 − 중개보수 − 양도세
    expect(capitalGainsOnSale(sale).netProceeds).toBeCloseTo(100_000 - 20_000 - fee, 4);
    expect(capitalGainsOnSale({ ...sale, holdYears: 1, resideYears: 1 }).netProceeds).toBeCloseTo(100_000 - 20_000 - fee - base * 0.66, 4);
  });
  test('양도세 기본공제 2,500만 (2027년~): 거주 10년부터, 양도가 30억까지', () => {
    const base = (salePrice: number, years: number) => {
      const x = capitalGainsOnSale({ ...sale, salePrice, holdYears: 12, resideYears: years }, TAX_2027_PROVISIONAL);
      return Math.round(x.taxableGain * (1 - x.ltdPct / 100) - x.taxBase);
    };
    expect([base(300_000, 10), base(300_000, 9.99), base(300_001, 10)]).toEqual([2_500, 250, 250]);
  });
  test('재산세: 공시 3억·6억 이하 43·44%, 9억 이하 특례세율', () => {
    const at = (assessed: number) => holdingTax(assessed, 100).property;
    expect([30_000, 30_001, 60_000, 60_001].map((a) => at(a).fairRatioPct)).toEqual([43, 44, 44, 45]);
    expect([at(90_000).special, at(90_001).special]).toEqual([true, false]);
  });
  test('종부세 (2027년~): 공시 14억까지는 비거주도 없다', () => {
    const tax = (assessed: number) => holdingTax(assessed, 100, TAX_2027_PROVISIONAL, { resident: false }).comprehensive.total;
    expect(tax(140_000)).toBe(0);
    expect(tax(140_001)).toBeGreaterThan(0);
  });
});

test('화면에 보이는 DSR: (주담대 원리금 + 다른 대출) ÷ 연소득', () => {
  const x = { region: 'metro' as const, owner: 'noHome' as const, price: 60_000, annualIncome: 8_000, ratePct: 4, termYears: 30, rateType: 'fixed' as const, lender: 'bank' as const, creditBalance: 0, creditRatePct: 0, otherAnnualDebt: 0 };
  const a = calcLoanLimit(x, getRuleSetById('2026H2'));
  const b = calcLoanLimit({ ...x, otherAnnualDebt: 400 }, getRuleSetById('2026H2'));
  const r = 4 / 1200;
  const yearly = (loan: number) => ((loan * r) / (1 - (1 + r) ** -360)) * 12;
  expect(a.dsrAfterPct).toBeCloseTo((yearly(a.loan) / 8_000) * 100, 6);
  expect(b.dsrAfterPct).toBeCloseTo(((yearly(b.loan) + 400) / 8_000) * 100, 6);
});

test('정책대출 금액은 집값 × LTV를 100만 단위로 내린다', () => {
  // 3억 1,999만 × 70% = 2억 2,399.3만 → 2억 2,300만 (보금자리론 상한 3억 6,000만 아래)
  expect(check('bogeumjari', { price: 31_999, owner: 'noHome' })).toMatchObject({ ltvPct: 70, amount: 22_300 });
  expect(check('bogeumjari', { price: 32_000, owner: 'noHome' }).amount).toBe(22_400);
});

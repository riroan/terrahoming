import { capitalGainsOnSale, checkPolicyLoans, saleGain, holdingTax, progressive, TAX_2026, TAX_2027_PROVISIONAL, taxRulesOn, type HouseholdInput, type SaleInput } from '../src';

test('보유세 규칙은 해가 바뀌면 2027년 기준', () => {
  expect(taxRulesOn(new Date(2026, 11, 31))).toBe(TAX_2026);
  expect(taxRulesOn(new Date(2027, 0, 1))).toBe(TAX_2027_PROVISIONAL);
});

describe('누진세율', () => {
  test('양도세 구간', () => {
    expect(progressive(1_400, TAX_2026.capitalGains.brackets)).toBeCloseTo(84, 6);
    expect(progressive(5_000, TAX_2026.capitalGains.brackets)).toBeCloseTo(84 + 540, 6);
    expect(progressive(0, TAX_2026.capitalGains.brackets)).toBe(0);
  });
});

describe('양도소득세 (1세대 1주택)', () => {
  const base: SaleInput = { salePrice: 100_000, acquisitionCost: 60_000, holdYears: 5, resideYears: 5, adjustedAtPurchase: true, loanBalance: 30_000 };

  test('12억 이하 + 요건 충족이면 비과세', () => {
    const r = capitalGainsOnSale(base);
    expect(r.exempt).toBe(true);
    expect(r.totalTax).toBe(0);
    expect(r.sellBrokerage).toBeCloseTo(550, 6);
    expect(r.netProceeds).toBeCloseTo(100_000 - 30_000 - 550, 6);
  });

  test('양도차익은 보유 기간 없이도 계산되고 세금 계산과 같다', () => {
    expect(saleGain(base)).toBeCloseTo(100_000 - 60_000 - 550, 6);
    expect(saleGain(base)).toBe(capitalGainsOnSale(base).gain);
    expect(saleGain({ salePrice: 50_000, acquisitionCost: 60_000 })).toBe(0);
  });

  test('12억 초과분만 과세, 10년 보유·거주 장기보유공제 80%', () => {
    const r = capitalGainsOnSale({ ...base, salePrice: 150_000, acquisitionCost: 80_000, holdYears: 10, resideYears: 10 });
    expect(r.gain).toBeCloseTo(68_845, 6);
    expect(r.taxableGain).toBeCloseTo(13_769, 6);
    expect(r.ltdPct).toBe(80);
    expect(r.incomeTax).toBeCloseTo(84 + (2_503.8 - 1_400) * 0.15, 4);
    expect(r.totalTax).toBeCloseTo(r.incomeTax * 1.1, 6);
    expect(r.exempt).toBe(false);
  });

  test('조정대상지역에서 2년 안 살았으면 비과세 안 됨, 일반 장기보유공제', () => {
    const r = capitalGainsOnSale({ ...base, holdYears: 3, resideYears: 0 });
    expect(r.exemptFailReason).toMatch(/살아야/);
    expect(r.ltdPct).toBe(6);
    expect(r.totalTax).toBeGreaterThan(0);
  });

  test('2~3년 보유한 고가주택은 2년 넘게 살았어도 장기보유공제가 없다 (3년 이상 보유가 요건)', () => {
    const at = (holdYears: number) => capitalGainsOnSale({ ...base, salePrice: 150_000, acquisitionCost: 80_000, holdYears, resideYears: 2.5 });
    expect(at(2.5).exemptFailReason).toBeNull();
    expect(at(2.5).ltdPct).toBe(0);
    expect(at(2.99).ltdPct).toBe(0);
    expect(at(3).ltdPct).toBe(20); // 보유 3년 12% + 거주 2년 8%
  });

  test('비조정지역이면 거주 없이도 2년 보유로 비과세', () => {
    expect(capitalGainsOnSale({ ...base, holdYears: 2, resideYears: 0, adjustedAtPurchase: false }).exempt).toBe(true);
  });

  test('2년 미만 보유는 단기세율 60%, 1년 미만 70%', () => {
    const r = capitalGainsOnSale({ ...base, holdYears: 1.5 });
    expect(r.incomeTax).toBeCloseTo(r.taxBase * 0.6, 6);
    const r2 = capitalGainsOnSale({ ...base, holdYears: 0.5 });
    expect(r2.incomeTax).toBeCloseTo(r2.taxBase * 0.7, 6);
  });

  test('손해 보고 팔면 세금 없음', () => {
    expect(capitalGainsOnSale({ ...base, salePrice: 50_000, holdYears: 1 }).totalTax).toBe(0);
  });
});

describe('보유세 (1세대 1주택)', () => {
  test('시세 9억: 재산세 특례세율, 종부세 없음', () => {
    const r = holdingTax(90_000);
    expect(r.assessed).toBeCloseTo(62_100, 6);
    expect(r.property.fairRatioPct).toBe(45);
    expect(r.property.special).toBe(true);
    expect(r.property.tax).toBeCloseTo(3 + 9 + (27_945 - 15_000) * 0.002, 6);
    expect(r.comprehensive.total).toBe(0);
  });
  test('시세 25억: 공시 12억 초과분에 종부세', () => {
    const r = holdingTax(250_000);
    expect(r.property.special).toBe(false);
    expect(r.comprehensive.base).toBeCloseTo(31_500, 6);
    // 산출세액 160.5에서 재산세 중복분 31,500 × 45% × 0.4% = 56.7을 뺀다
    expect(r.comprehensive.propertyCredit).toBeCloseTo(56.7, 6);
    expect(r.comprehensive.tax).toBeCloseTo(103.8, 6);
    expect(r.comprehensive.rural).toBeCloseTo(20.76, 6);
  });
  test('공시가격 비율을 바꿀 수 있음', () => {
    expect(holdingTax(90_000, 80).assessed).toBeCloseTo(72_000, 6);
  });
});

describe('정책대출 자격', () => {
  const h: HouseholdInput = { owner: 'firstTime', region: 'regulated', price: 90_000, householdIncome: 9_000, newlywed: false, newborn: false, dualIncome: false, netAssets: 30_000 };
  const byId = (r: ReturnType<typeof checkPolicyLoans>, id: string) => r.find((x) => x.product.id === id)!;

  test('9억, 소득 9천: 출산 가구가 아니면 모두 불가', () => {
    const r = checkPolicyLoans(h);
    expect(r.every((x) => !x.eligible)).toBe(true);
    expect(byId(r, 'didimdol').reasons.length).toBeGreaterThanOrEqual(2);
  });
  test('전용 85㎡ 초과면 디딤돌·신생아 특례 불가, 보금자리론은 면적 제한 없음', () => {
    const base = { ...h, price: 50_000, householdIncome: 6_000, newborn: true };
    const big = checkPolicyLoans({ ...base, areaM2: 99.8 });
    expect(byId(big, 'didimdol').reasons).toContain('전용 85㎡ 이하만 가능해요');
    expect(byId(big, 'newborn').eligible).toBe(false);
    expect(byId(big, 'bogeumjari').eligible).toBe(true);
    // 면적을 모르면 따지지 않는다
    expect(byId(checkPolicyLoans(base), 'didimdol').eligible).toBe(true);
    expect(byId(checkPolicyLoans({ ...base, areaM2: 84.99 }), 'didimdol').eligible).toBe(true);
  });
  test('탈락 사유의 금액은 화면과 같은 꼴로 쓴다 (5억 1,100만)', () => {
    const r = checkPolicyLoans({ ...h, price: 50_000, householdIncome: 6_000, netAssets: 60_000 });
    expect(byId(r, 'didimdol').reasons).toContain('순자산이 5억 1,100만원을 넘어요');
  });
  test('2년 내 출산이면 신생아 특례 4억', () => {
    const n = byId(checkPolicyLoans({ ...h, newborn: true }), 'newborn');
    expect(n.eligible).toBe(true);
    expect(n.amount).toBe(40_000);
  });
  test('5억, 소득 6,500 생애최초: 디딤돌 2.4억 한도와 LTV 70% 중 작은 값', () => {
    const r = checkPolicyLoans({ ...h, price: 30_000, householdIncome: 6_500 });
    const d = byId(r, 'didimdol');
    expect(d.eligible).toBe(true);
    expect(d.amount).toBe(21_000);
    expect(byId(r, 'bogeumjari').amount).toBe(21_000);
  });
  test('보금자리론 생애최초는 4.2억, 그 밖은 3.6억', () => {
    const first = checkPolicyLoans({ ...h, price: 60_000, householdIncome: 6_000 });
    expect(byId(first, 'bogeumjari').amount).toBe(42_000);
    const dispose = checkPolicyLoans({ ...h, owner: 'oneHomeDispose', price: 60_000, householdIncome: 6_000 });
    expect(byId(dispose, 'bogeumjari').amount).toBe(36_000);
  });
  test('1주택 처분조건은 보금자리론만', () => {
    const r = checkPolicyLoans({ ...h, owner: 'oneHomeDispose', price: 50_000, householdIncome: 6_000 });
    expect(byId(r, 'didimdol').eligible).toBe(false);
    expect(byId(r, 'bogeumjari').eligible).toBe(true);
  });
  test('지방 생애최초는 LTV 80%', () => {
    expect(byId(checkPolicyLoans({ ...h, region: 'local', price: 30_000, householdIncome: 6_000 }), 'didimdol').ltvPct).toBe(80);
  });
  test('미혼 단독세대주 디딤돌: 만 30세부터, 한도 1.5억(생애최초 2억)·집값 3억', () => {
    const base = { ...h, region: 'local' as const, price: 28_000, householdIncome: 4_800 };
    const young = byId(checkPolicyLoans({ ...base, singleAge: 29 }), 'didimdol');
    expect(young.eligible).toBe(false);
    expect(young.reasons).toContain('미혼 단독세대주는 만 30세부터 신청할 수 있어요');
    const ok = byId(checkPolicyLoans({ ...base, singleAge: 30 }), 'didimdol');
    expect(ok.eligible).toBe(true);
    // 생애최초면 한도 2억, 아니면 1.5억
    expect(ok.amount).toBe(20_000);
    expect(byId(checkPolicyLoans({ ...base, owner: 'noHome', singleAge: 30 }), 'didimdol').amount).toBe(15_000);
    expect(ok.maxAreaM2).toBe(60);
    expect(byId(checkPolicyLoans({ ...base, singleAge: 32, householdIncome: 9_000 }), 'bogeumjari').reasons[0]).toMatch(/^소득이 /);
    const pricey = byId(checkPolicyLoans({ ...base, price: 40_000, singleAge: 32 }), 'didimdol');
    expect(pricey.priceLimit).toBe(30_000);
    expect(pricey.eligible).toBe(false);
    expect(byId(checkPolicyLoans({ ...base, singleAge: 32, areaM2: 70 }), 'didimdol').reasons).toContain('전용 60㎡ 이하만 가능해요');
    // 단독세대주가 아니면(나이 없음) 원래 기준
    expect(byId(checkPolicyLoans(base), 'didimdol').amount).toBe(22_400);
  });
});

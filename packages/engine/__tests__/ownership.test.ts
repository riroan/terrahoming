import { capitalGainsOnSale, GIFT_2026, holdingTax, jointHoldingTax, jointSaleTax, ownershipCompare, progressive, TAX_2026, TAX_2027_PROVISIONAL, TAX_2028_PROVISIONAL, TAX_2029_PROVISIONAL, type OwnershipInput } from '../src';

const all = [TAX_2026, TAX_2027_PROVISIONAL, TAX_2028_PROVISIONAL, TAX_2029_PROVISIONAL];
const live = { resident: true, holdYears: 0 };
const base: OwnershipInput = {
  price: 90_000, costs: 3_000, loan: 40_000, sharePct: 50, spouseCash: 0, spouseLoanPct: 0, years: 5, priceGrowthPct: 0, assessedRatioPct: 69,
  resident: true, adjusted: true, holdingRules: () => TAX_2027_PROVISIONAL, saleRules: TAX_2028_PROVISIONAL,
};

describe('공동명의 보유세', () => {
  test('2027년 실거주 공시 20억: 단독은 (20−14)억, 공동은 각자 (10−9)억에 매긴다', () => {
    const one = holdingTax(200_000, 100, TAX_2027_PROVISIONAL, live);
    // 과표 6억×70% = 4.2억: 3억×0.5% + 1.2억×0.7% = 234만, 재산세 중복 4.2억×45%×0.4% = 75.6만
    expect(one.comprehensive.tax).toBeCloseTo(234 - 75.6, 5);
    // 한 사람 1억×70% = 7,000만×0.5% = 35만 − 7,000만×45%×0.4% = 12.6만 → 22.4만, 둘이 44.8만 + 농특세 20%
    expect(jointHoldingTax(200_000, 100, TAX_2027_PROVISIONAL, live, 50) - one.property.total).toBeCloseTo(44.8 * 1.2, 5);
  });
  test('공시 18억까지는 실거주 공동명의에 종부세가 없고, 비거주도 각자 9억(과세 기준선)까지는 없다', () => {
    const joint = (v: number, resident: boolean) => jointHoldingTax(v, 100, TAX_2027_PROVISIONAL, { resident, holdYears: 0 }, 50) - holdingTax(v, 100, TAX_2027_PROVISIONAL).property.total;
    expect(joint(180_000, true)).toBeCloseTo(0, 6);
    expect(joint(181_000, true)).toBeGreaterThan(0);
    expect(joint(180_000, false)).toBeCloseTo(0, 6);
    // 넘으면 6억만 빼고 매겨 바로 크게 붙는다
    expect(joint(181_000, false)).toBeGreaterThan(joint(181_000, true) + 100);
  });
  test('세액공제가 크면 특례(단독 기준)를 골라 단독과 같고, 어느 해·지분이든 단독보다 많지 않다', () => {
    const old = { age: 75, holdYears: 15, resident: true };
    expect(jointHoldingTax(210_000, 100, TAX_2026, old, 50)).toBeCloseTo(holdingTax(210_000, 100, TAX_2026, old).total, 6);
    for (const r of all) for (const p of [50_000, 150_000, 200_000, 400_000, 900_000]) for (const s of [0, 1, 30, 50, 100])
      expect(jointHoldingTax(p, 69, r, live, s)).toBeLessThanOrEqual(holdingTax(p, 69, r, live).total + 1e-6);
  });
});

describe('공동명의 양도세', () => {
  const sale = { salePrice: 240_000, acquisitionCost: 100_000, holdYears: 2, resideYears: 2, adjustedAtPurchase: true, loanBalance: 0 };
  test('차익을 반씩 나눠 기본공제와 누진세율을 각자 쓴다', () => {
    const one = capitalGainsOnSale(sale, TAX_2026);
    const half = one.taxableGain / 2 - 250;
    const tax = 84 + 540 + 912 + 2_170 + 5_700 + ((half - 30_000) * 40) / 100;
    expect(half).toBeGreaterThan(30_000);
    expect(half).toBeLessThan(50_000);
    expect(jointSaleTax(sale, TAX_2026, 50)).toBeCloseTo(tax * 2 * 1.1, 4);
    expect(jointSaleTax(sale, TAX_2026, 50)).toBeLessThan(one.totalTax);
  });
  test('12억 이하 비과세면 0, 지분이 0%면 단독과 같다 (2년 전에 파는 단기 세율과 10년 거주 공제도)', () => {
    expect(jointSaleTax({ ...sale, salePrice: 120_000 }, TAX_2026, 50)).toBe(0);
    for (const r of all) for (const y of [0.5, 1, 2, 5, 12]) {
      const s = { ...sale, holdYears: y, resideYears: y };
      expect(jointSaleTax(s, r, 0)).toBeCloseTo(capitalGainsOnSale(s, r).totalTax, 6);
      expect(jointSaleTax(s, r, 50)).toBeLessThanOrEqual(capitalGainsOnSale(s, r).totalTax + 1e-6);
    }
  });
});

describe('단독·공동명의 비교', () => {
  test('9억 집: 종부세도 양도세도 없어 세금이 같고, 배우자 지분의 반(4억 6,500만)은 증여지만 6억 안이라 세금이 없다', () => {
    const r = ownershipCompare(base);
    expect(r.jointSaves).toBeCloseTo(0, 6);
    expect(r.joint.sale).toBe(0);
    expect(r.joint.gift).toEqual({ amount: 46_500, toSpouse: true, tax: 0 });
    expect(r.single.gift).toMatchObject({ amount: 0, tax: 0 });
  });
  test('배우자가 낸 돈만큼 지분을 가지면 증여가 없고, 단독명의면 거꾸로 배우자가 나에게 준 셈이다', () => {
    const r = ownershipCompare({ ...base, spouseCash: 26_500, spouseLoanPct: 50 });
    expect(r.joint.gift.amount).toBeCloseTo(0, 6);
    expect(r.single.gift).toMatchObject({ amount: 46_500, toSpouse: false });
    // 현금은 드는 만큼까지만 (9.3억 − 대출 4억)
    expect(ownershipCompare({ ...base, spouseCash: 999_999 }).single.gift.amount).toBe(53_000);
  });
  test('배우자 몫이 6억을 넘으면 넘는 만큼 증여세 (신고 공제 3%)', () => {
    const r = ownershipCompare({ ...base, price: 197_000, costs: 3_000, loan: 0 });
    // 10억 − 6억 = 4억: 1,000 + 3억×20% = 7,000만 × 97%
    expect(r.joint.gift.tax).toBeCloseTo(6_790, 6);
    expect(GIFT_2026.deduction.spouse).toBe(60_000);
  });
  test('비싼 집은 공동명의가 보유세와 양도세를 줄이고, 합계는 항목의 합이다', () => {
    const r = ownershipCompare({ ...base, price: 250_000, costs: 9_000, loan: 0, priceGrowthPct: 4, spouseCash: 129_500 });
    expect(r.joint.holding).toBeLessThan(r.single.holding);
    expect(r.joint.sale).toBeLessThan(r.single.sale);
    expect(r.single.total).toBeCloseTo(r.single.holding + r.single.sale + r.single.gift.tax, 6);
    expect(r.jointSaves).toBeCloseTo(r.single.total - r.joint.total, 6);
    expect(r.salePrice).toBeCloseTo(250_000 * 1.04 ** 5, 4);
  });
  test('보유세는 산 해부터 n번, 해마다 그 해 규칙·집값·나이·보유 기간으로 낸다', () => {
    const rules = [TAX_2026, TAX_2027_PROVISIONAL, TAX_2028_PROVISIONAL];
    const r = ownershipCompare({ ...base, price: 300_000, years: 3, priceGrowthPct: 5, age: 58, holdingRules: (k) => rules[k]! });
    const each = (f: typeof holdingTax | typeof jointHoldingTax) =>
      rules.reduce((sum, rule, k) => {
        const opts = { age: 58 + k, holdYears: k, resident: true };
        const v = (f as typeof jointHoldingTax)(300_000 * 1.05 ** k, 69, rule, opts, 50);
        return sum + (typeof v === 'number' ? v : (v as { total: number }).total);
      }, 0);
    expect(r.single.holding).toBeCloseTo(each(holdingTax), 6);
    expect(r.joint.holding).toBeCloseTo(each(jointHoldingTax), 6);
    // 나이를 넣으면 세액공제가 붙어 단독 보유세가 준다 (60살이 되는 셋째 해)
    expect(r.single.holding).toBeLessThan(ownershipCompare({ ...base, price: 300_000, years: 3, priceGrowthPct: 5, holdingRules: (k) => rules[k]! }).single.holding);
  });
  test('10년 거주 큰 기본공제는 두 사람이 각자 쓰고, 보유 기간보다 긴 거주 기간은 보유 기간까지만 본다', () => {
    const lr = TAX_2029_PROVISIONAL.capitalGains.longResident!;
    const at = (years: number, salePrice = lr.maxSalePrice, resideYears = years) => {
      const s = { salePrice, acquisitionCost: 80_000, holdYears: years, resideYears, adjustedAtPurchase: true, loanBalance: 0 };
      const one = capitalGainsOnSale(s, TAX_2029_PROVISIONAL);
      return { s, one, joint: jointSaleTax(s, TAX_2029_PROVISIONAL, 50) };
    };
    const hand = (one: ReturnType<typeof capitalGainsOnSale>, basic: number) => {
      const cap = TAX_2029_PROVISIONAL.capitalGains.ltdMaxAmount!;
      const g = one.taxableGain / 2;
      const b = Math.max(0, g - Math.min((g * one.ltdPct) / 100, cap / 2) - basic);
      return progressive(b, TAX_2029_PROVISIONAL.capitalGains.brackets) * 2 * 1.1;
    };
    const ten = at(lr.minResideYears);
    expect(ten.joint).toBeCloseTo(hand(ten.one, lr.basicDeduction), 6);
    const nine = at(lr.minResideYears - 1, lr.maxSalePrice, 30);
    expect(nine.joint).toBeCloseTo(hand(nine.one, 250), 6);
    const dear = at(lr.minResideYears, lr.maxSalePrice + 1);
    expect(dear.joint).toBeCloseTo(hand(dear.one, 250), 6);
    // 공제 한도에 걸리는 큰 차익
    const huge = at(12, 900_000);
    expect(huge.joint).toBeCloseTo(hand(huge.one, 250), 4);
    expect((huge.one.taxableGain * huge.one.ltdPct) / 100).toBeGreaterThan(TAX_2029_PROVISIONAL.capitalGains.ltdMaxAmount!);
  });
});

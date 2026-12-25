import { buyVsInvest, buyVsInvestBreakEven, calcPurchase, getRuleSetById, leaseBrokerageFee, type BuyVsInvestInput, type PurchaseInput, TAX_2026, TAX_2027_PROVISIONAL, holdingTax } from '../src';

const rules = getRuleSetById('2026H2');
const input: PurchaseInput = {
  region: 'metro', owner: 'firstTime', price: 60_000, cash: 30_000, annualIncome: 8_000, ratePct: 4.0,
  termYears: 30, rateType: 'mixed', lender: 'bank', creditBalance: 0, creditRatePct: 5.5, otherAnnualDebt: 0, over85: false,
};
const r = calcPurchase(input, rules);
const base: BuyVsInvestInput = {
  years: 10, priceGrowthPct: 3, stockReturnPct: 7, account: 'domestic', cash: 30_000, ratePct: 4.0,
  deposit: 35_000, monthlyRent: 0, jeonseLoanRatePct: 4.0, rentGrowthPct: 2, extraMonthlyCost: 0, adjustedAtPurchase: false,
};

describe('매수 vs 주식', () => {
  test('0년째: 주식 쪽은 보유 현금에서 임대 중개보수·이사 비용만 빠진다', () => {
    const p = buyVsInvest(r, base).points[0]!;
    expect(p.invest).toBeCloseTo(30_000 - leaseBrokerageFee(35_000, 0) - r.costs.moving, 6);
    // 매수 쪽은 사자마자 팔면 취득 비용과 매도 비용만큼 줄어 있다
    expect(p.buy).toBeLessThan(30_000);
  });
  // 현금을 집에 다 쓰는 경우 (매수 쪽에 남는 현금이 없어 주식은 주식 쪽만 크다)
  const tight: BuyVsInvestInput = { ...base, cash: r.cashNeeded, deposit: 25_000 };
  test('현금을 집에 다 쓰면: 주식 수익률이 높을수록 매수가 불리하고, 집값 상승률이 높을수록 유리하다', () => {
    const adv = (o: Partial<BuyVsInvestInput>) => buyVsInvest(r, { ...tight, ...o }).buyAdvantage;
    expect(adv({ stockReturnPct: 10 })).toBeLessThan(adv({ stockReturnPct: 5 }));
    expect(adv({ priceGrowthPct: 5 })).toBeGreaterThan(adv({ priceGrowthPct: 1 }));
  });
  test('남는 현금도 매수 쪽이 주식에 넣으므로, 대출을 크게 쓰면 주식 수익률이 높아도 매수가 꼭 불리해지지는 않는다', () => {
    const big = buyVsInvest(r, base);
    expect(big.buy.stockIn).toBeGreaterThan(0);
  });
  test('손익분기 주식 수익률에서 두 쪽이 거의 같다', () => {
    const be = buyVsInvestBreakEven(r, tight, 'stockReturnPct')!;
    expect(be).not.toBeNull();
    expect(Math.abs(buyVsInvest(r, { ...tight, stockReturnPct: be.at }).buyAdvantage)).toBeLessThan(300);
    // 현금을 집에 다 쓰면 주식 수익률이 높을수록 주식 쪽이 유리
    expect(be.buyAbove).toBe(false);
    const g = buyVsInvestBreakEven(r, tight, 'priceGrowthPct')!;
    expect(g).not.toBeNull();
    expect(Math.abs(buyVsInvest(r, { ...tight, priceGrowthPct: g.at }).buyAdvantage)).toBeLessThan(300);
    expect(g.buyAbove).toBe(true);
  });
  test('세금: 해외주식 일반 계좌(22%, 250만 공제) < 국내주식(없음)', () => {
    const net = (account: BuyVsInvestInput['account']) => buyVsInvest(r, { ...base, account }).invest;
    const d = net('domestic');
    expect(d.stockTax).toBe(0);
    expect(d.overflowIn).toBe(0);
    // 보증금을 올릴 때 꺼낸 이익도 세금을 내므로 남은 이익에 대한 세금보다 크거나 같다
    expect(net('overseas').stockTax).toBeGreaterThanOrEqual(((d.stockValue - d.stockIn - 250) * 22) / 100 - 1e-6);
    expect(net('overseas').net).toBeLessThan(d.net);
  });
  test('ISA 납입 한도: 연 2,000만(못 채운 한도 이월)·총 1억까지만 ISA, 넘는 돈은 일반 계좌(해외주식 세금)', () => {
    const d = buyVsInvest(r, { ...tight, account: 'domestic' }).invest;
    const isa = buyVsInvest(r, { ...tight, account: 'isa' }).invest;
    // 1억을 넘는 만큼은 일반 계좌로 (보증금 올릴 때는 일반 계좌부터 꺼내 원금 합은 조금 다르다)
    expect(d.stockIn).toBeGreaterThan(10_000);
    expect(isa.overflowIn).toBeGreaterThan(0);
    expect(isa.stockIn - isa.overflowIn).toBeLessThanOrEqual(10_000 + 1e-6);
    // ISA만 있으면(한도 없다고 보면) 세금이 더 적다: 한도를 넘는 돈은 22%를 낸다
    const isaOnlyTax = ((d.stockValue - d.stockIn - 200) * 9.9) / 100;
    expect(isa.stockTax).toBeGreaterThan(isaOnlyTax);
    // 해외 일반 계좌보다는 세금이 적다
    expect(isa.stockTax).toBeLessThan(buyVsInvest(r, { ...tight, account: 'overseas' }).invest.stockTax);
  });
  test('ISA 첫해에 한꺼번에 넣으면 2,000만까지만 ISA', () => {
    // 집을 안 사는 쪽: 보증금을 작게 해 첫 달에 큰돈이 주식으로 간다
    const v = buyVsInvest(r, { ...base, account: 'isa', deposit: 5_000, years: 1 }).invest;
    expect(v.stockIn - v.overflowIn).toBeLessThanOrEqual(2_000 + 1e-6);
  });
  test('현금이 모자라면 부족액을 알린다', () => {
    expect(buyVsInvest(r, { ...base, cash: 1_000 }).shortfall).toBeCloseTo(r.cashNeeded - 1_000, 6);
    expect(buyVsInvest(r, base).shortfall).toBe(0);
  });
  test('연도별 점은 0년부터 기간까지, 앞서는 해는 1년째부터 본다', () => {
    const v = buyVsInvest(r, { ...base, years: 20, priceGrowthPct: 6, stockReturnPct: 2 });
    expect(v.points).toHaveLength(21);
    expect(v.crossYear).not.toBeNull();
    expect(v.crossYear!).toBeGreaterThanOrEqual(1);
  });
});

describe('매수 vs 주식: 매달 쓸 수 있는 돈', () => {
  const flat: BuyVsInvestInput = { ...tightBase(), years: 1, rentGrowthPct: 0, stockReturnPct: 0 };
  function tightBase(): BuyVsInvestInput {
    return { ...base, cash: r.cashNeeded, deposit: 25_000, account: 'domestic' };
  }
  test('매수 쪽도 쓸 수 있는 돈에서 원리금 등을 내고 남는 돈을 주식에 넣는다 (예: 300만 − 250만 = 50만씩)', () => {
    const fm = buyVsInvest(r, flat).firstMonth;
    const v = buyVsInvest(r, { ...flat, monthlyBudget: fm.buy + 50 });
    // 수익률 0, 1년: 매수 쪽은 달마다 50만, 주식 쪽은 (예산 − 이자)를 넣는다
    expect(v.buy.stockIn).toBeCloseTo(50 * 12, 4);
    expect(v.invest.stockIn - Math.max(0, r.cashNeeded - leaseBrokerageFee(25_000, 0) - r.costs.moving - 25_000)).toBeCloseTo((fm.buy + 50 - fm.invest) * 12, 4);
  });
  test('쓸 수 있는 돈을 두 쪽 주거비 중 큰 쪽에 맞추면 예전 방식(차이만 넣기)과 같다', () => {
    const fm = buyVsInvest(r, flat).firstMonth;
    const a = buyVsInvest(r, flat);
    const b = buyVsInvest(r, { ...flat, monthlyBudget: Math.max(fm.buy, fm.invest) });
    expect(b.buy.net).toBeCloseTo(a.buy.net, 4);
    expect(b.invest.net).toBeCloseTo(a.invest.net, 4);
  });
  test('해마다 늘리면 둘째 해부터 더 넣는다', () => {
    const fm = buyVsInvest(r, flat).firstMonth;
    const two = { ...flat, years: 2, monthlyBudget: fm.buy + 50 };
    expect(buyVsInvest(r, { ...two, budgetGrowthPct: 10 }).buy.stockIn).toBeCloseTo(buyVsInvest(r, two).buy.stockIn + (fm.buy + 50) * 0.1 * 12, 4);
  });
  test('주거비가 쓸 수 있는 돈보다 크면 주식에서 꺼내고, 모자라면 빚으로 순자산에서 뺀다', () => {
    const fm = buyVsInvest(r, flat).firstMonth;
    const v = buyVsInvest(r, { ...flat, monthlyBudget: fm.buy - 10 });
    // 매수 쪽은 남는 현금이 없어 매달 10만씩 모자란다
    const a = buyVsInvest(r, { ...flat, monthlyBudget: fm.buy });
    // 모자란 120만에 이자까지 붙어 그보다 조금 더 줄어든다
    expect(v.buy.net).toBeLessThan(a.buy.net - 120);
    expect(v.buy.net).toBeGreaterThan(a.buy.net - 130);
  });
});

describe('매수 vs 주식: 리뷰에서 나온 경우', () => {
  const t0: BuyVsInvestInput = { ...base, cash: r.cashNeeded, deposit: 25_000, account: 'domestic' };
  test('손익분기 방향: 매수 쪽이 주식을 더 많이 가지면 주식 수익률이 높을수록 매수가 유리하다고 알린다', () => {
    const be = buyVsInvestBreakEven(r, { ...base, cash: 30_000, deposit: 30_000, years: 5, account: 'overseas' }, 'stockReturnPct');
    if (be) {
      const adv = (s: number) => buyVsInvest(r, { ...base, cash: 30_000, deposit: 30_000, years: 5, account: 'overseas', stockReturnPct: s }).buyAdvantage;
      expect(adv(be.at + 3) > adv(be.at - 3)).toBe(be.buyAbove);
    }
  });
  test('쓸 수 있는 돈으로 주거비를 못 내 생긴 빚에는 이자가 붙는다', () => {
    const fm = buyVsInvest(r, t0).firstMonth;
    const low = buyVsInvest(r, { ...t0, years: 10, monthlyBudget: fm.buy - 100, budgetGrowthPct: 0, stockReturnPct: 0, priceGrowthPct: 0 });
    const ok = buyVsInvest(r, { ...t0, years: 10, monthlyBudget: fm.buy, budgetGrowthPct: 0, stockReturnPct: 0, priceGrowthPct: 0 });
    // 매달 100만씩 120달 모자라면 원금만 1.2억, 이자까지 그보다 많이 줄어든다
    expect(ok.buy.net - low.buy.net).toBeGreaterThan(12_000);
  });
  test('중간에 꺼낸 돈의 이익도 세금을 낸다', () => {
    // 해외주식: 보증금을 올릴 때 주식에서 꺼내도 세금이 줄지 않는다 (꺼낸 이익도 과세)
    const v = buyVsInvest(r, { ...t0, account: 'overseas', years: 10, rentGrowthPct: 5, stockReturnPct: 10 });
    const gainLeft = v.invest.stockValue - v.invest.stockIn;
    expect(v.invest.stockTax).toBeGreaterThan(((gainLeft - 250) * 22) / 100);
  });
  test('주식이 없어도 4년마다 임대 중개보수를 낸다 (빚으로)', () => {
    const a = buyVsInvest(r, { ...base, cash: 20_000, deposit: 40_000, monthlyBudget: 30, years: 10 });
    expect(a.invest.brokerage).toBeGreaterThan(leaseBrokerageFee(40_000, 0) * 1.5);
  });
  test('매수가 잠깐 앞섰다 다시 뒤지면 앞서는 해로 치지 않는다', () => {
    const v = buyVsInvest(r, { ...t0, years: 30, priceGrowthPct: 3, stockReturnPct: 9, deposit: 35_000 });
    if (v.buyAdvantage < 0) expect(v.crossYear).toBeNull();
    else expect(v.points.slice(v.crossYear!).every((p) => p.buy >= p.invest)).toBe(true);
  });
  test('수익률이 −100% 아래거나 기간이 숫자가 아니어도 NaN·오류 없이', () => {
    const v = buyVsInvest(r, { ...t0, stockReturnPct: -150, priceGrowthPct: -150 });
    expect(Number.isFinite(v.buyAdvantage)).toBe(true);
    expect(buyVsInvest(r, { ...t0, years: Number.NaN }).points).toHaveLength(11);
  });
  test('보증금이 내리면 돌려받은 돈으로 전세대출부터 갚는다', () => {
    const v = buyVsInvest(r, { ...base, cash: 10_000, deposit: 40_000, rentGrowthPct: -10, years: 4 });
    expect(v.invest.depositBack).toBeLessThan(40_000);
    expect(v.invest.jeonseLoan).toBeLessThan(40_000 - (10_000 - leaseBrokerageFee(40_000, 0) - r.costs.moving));
  });
});

test('매수 쪽 보유세는 들어가 사는 집 기준: 실거주 공제와 5년째부터 장기보유 공제', () => {
  const p = calcPurchase({ region: 'regulated', owner: 'noHome', price: 300_000, cash: 300_000, annualIncome: 20_000, ratePct: 4, termYears: 30, rateType: 'mixed', lender: 'bank', creditBalance: 0, creditRatePct: 5, otherAnnualDebt: 0, over85: false }, rules);
  const run = (years: number) => buyVsInvest(p, { years, priceGrowthPct: 0, stockReturnPct: 5, account: 'domestic', cash: 300_000, ratePct: 4, deposit: 150_000, monthlyRent: 0, jeonseLoanRatePct: 4, rentGrowthPct: 0, extraMonthlyCost: 0, adjustedAtPurchase: true }, TAX_2027_PROVISIONAL).buy.holdingTaxPaid;
  const year = (holdYears: number) => holdingTax(300_000, undefined, TAX_2027_PROVISIONAL, { resident: true, holdYears }).total;
  expect(run(1)).toBeCloseTo(year(0), 4);
  expect(run(6) - run(5)).toBeCloseTo(year(5), 4);
  expect(year(5)).toBeLessThan(year(0));
});

test('만기까지 고정금리면 금리가 올라도 월 상환이 그대로다', () => {
  const at = (rateType: 'fixed' | 'mixed') => calcPurchase({ region: 'metro', owner: 'noHome', price: 60_000, cash: 30_000, annualIncome: 8_000, ratePct: 4, termYears: 30, rateType, lender: 'bank', creditBalance: 0, creditRatePct: 5, otherAnnualDebt: 0, over85: false }, rules);
  expect(at('fixed').monthlyPaymentPlus2).toBe(at('fixed').monthlyPayment);
  expect(at('mixed').monthlyPaymentPlus2).toBeGreaterThan(at('mixed').monthlyPayment);
});

test('세금 규칙을 함수로 주면 파는 해·보유세 내는 해의 규칙을 쓴다', () => {
  const p = calcPurchase({ region: 'regulated', owner: 'noHome', price: 300_000, cash: 300_000, annualIncome: 20_000, ratePct: 4, termYears: 30, rateType: 'mixed', lender: 'bank', creditBalance: 0, creditRatePct: 5, otherAnnualDebt: 0, over85: false }, rules);
  const i: BuyVsInvestInput = { years: 2, priceGrowthPct: 0, stockReturnPct: 5, account: 'domestic', cash: 300_000, ratePct: 4, deposit: 150_000, monthlyRent: 0, jeonseLoanRatePct: 4, rentGrowthPct: 0, extraMonthlyCost: 0, adjustedAtPurchase: true };
  const seen: number[] = [];
  const at = { sale: (m: number) => { seen.push(m); return TAX_2027_PROVISIONAL; }, holding: (k: number) => (k === 0 ? TAX_2026 : TAX_2027_PROVISIONAL) };
  const year = (r: typeof TAX_2026, holdYears: number) => holdingTax(300_000, undefined, r, { resident: true, holdYears }).total;
  expect(buyVsInvest(p, i, at).buy.holdingTaxPaid).toBeCloseTo(year(TAX_2026, 0) + year(TAX_2027_PROVISIONAL, 1), 4);
  expect(seen).toContain(24); // 2년 뒤 팔 때의 규칙
});

describe('주식 쪽을 손으로 계산한 값', () => {
  // 매달 쓸 돈을 사실상 0으로 두면 다달이 넣거나 빼는 돈이 없어 손으로 따라갈 수 있다
  const quiet: BuyVsInvestInput = { ...base, monthlyBudget: 1e-9, monthlyRent: 0, rentGrowthPct: 0, stockReturnPct: 10, account: 'overseas' };
  const start = (deposit: number, rent = 0) => leaseBrokerageFee(deposit, rent) + r.costs.moving;

  test('중간에 꺼낸 돈의 이익에도 세금을 매긴다: 1억이 2년 뒤 1억 2,100만, 보증금 2,100만을 올려 주고 1년 더', () => {
    const v = buyVsInvest(r, { ...quiet, years: 3, deposit: 10_000, rentGrowthPct: 10, cash: 10_000 + start(10_000) + 10_000 }).invest;
    // 3년 뒤 평가액 1억 × 1.1, 전체 이익 1,000 + 2,100 = 3,100 → (3,100 − 250) × 22% = 627
    expect(v.stockValue).toBeCloseTo(11_000, 3);
    expect(v.stockTax).toBeCloseTo(627, 3);
    expect(v.net).toBeCloseTo(11_000 - 627 + 12_100, 3);
  });
  test('현금이 없으면 보증금뿐 아니라 중개보수·이사 비용까지 빌린다', () => {
    const v = buyVsInvest(r, { ...quiet, years: 1, deposit: 10_000, cash: 0 }).invest;
    expect(v.jeonseLoan).toBeCloseTo(10_000 + start(10_000), 6);
  });
  test('못 메운 주거비에는 두 대출 금리 중 높은 쪽(6%)으로 이자가 붙는다: 월세 100만 × 12 → 1,239.72만', () => {
    for (const [ratePct, jeonseLoanRatePct] of [[4, 6], [6, 4]] as const) {
      const v = buyVsInvest(r, { ...quiet, years: 1, deposit: 0, monthlyRent: 100, cash: start(0, 100), ratePct, jeonseLoanRatePct }).invest;
      expect(v.net).toBeCloseTo(-1_239.72, 1);
    }
  });
});

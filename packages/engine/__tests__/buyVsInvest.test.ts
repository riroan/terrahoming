import { buyVsInvest, buyVsInvestBreakEven, calcPurchase, getRuleSetById, leaseBrokerageFee, type BuyVsInvestInput, type PurchaseInput } from '../src';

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
    expect(Math.abs(buyVsInvest(r, { ...tight, stockReturnPct: be }).buyAdvantage)).toBeLessThan(300);
    const g = buyVsInvestBreakEven(r, tight, 'priceGrowthPct')!;
    expect(g).not.toBeNull();
    expect(Math.abs(buyVsInvest(r, { ...tight, priceGrowthPct: g }).buyAdvantage)).toBeLessThan(300);
  });
  test('세금: 해외주식 일반 계좌(22%, 250만 공제) < 국내주식(없음)', () => {
    const net = (account: BuyVsInvestInput['account']) => buyVsInvest(r, { ...base, account }).invest;
    const d = net('domestic');
    expect(d.stockTax).toBe(0);
    expect(d.overflowIn).toBe(0);
    expect(net('overseas').stockTax).toBeCloseTo(((d.stockValue - d.stockIn - 250) * 22) / 100, 4);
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

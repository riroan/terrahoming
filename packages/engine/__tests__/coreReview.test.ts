import { calcPurchase, findLevers, getRuleSetById, maxAffordablePrice, priceWall, purchaseSchedule, readiness, type PurchaseInput } from '../src';

const R = getRuleSetById('2026H2');
const seoul: PurchaseInput = {
  region: 'regulated', owner: 'firstTime', price: 85_000, cash: 25_000, annualIncome: 8_000, ratePct: 4, termYears: 30, rateType: 'mixed', lender: 'bank',
  creditBalance: 0, creditRatePct: 5.5, otherAnnualDebt: 0, over85: false,
};

test('한도 늘리기(얼마짜리까지): 방법마다 적용한 뒤의 최대 매매가에서 받을 대출과 같고, 신용대출은 갚는 돈을 뺀다', () => {
  const x = { ...seoul, creditBalance: 4_000, creditRatePct: 7 };
  const { price: _p, ...rest } = x;
  const base = maxAffordablePrice(rest, R);
  const at = { ...x, price: base.price };
  const levers = findLevers(at, R, true);
  const after: Record<string, Partial<PurchaseInput>> = {
    fixedRate: { rateType: 'fixed' }, periodicRate: { rateType: 'periodic' }, nonBank: { lender: 'nonBank' }, repayCredit: { creditBalance: 0, cash: x.cash - 4_000 }, halfCredit: { creditBalance: 2_000, cash: x.cash - 2_000 },
  };
  expect(levers.map((l) => l.id)).toEqual(expect.arrayContaining(['fixedRate', 'periodicRate', 'nonBank', 'repayCredit']));
  for (const l of levers) {
    if (!after[l.id]) continue;
    const r = maxAffordablePrice({ ...rest, ...after[l.id] }, R);
    expect([l.id, l.loan, l.binding]).toEqual([l.id, r.loan, r.binding]);
    expect(l.gain).toBe(r.loan - base.loan);
  }
  // 집값을 못 박은 채 견주면 LTV에 막혀 고정금리와 주기형이 같은 숫자로 나왔다
  const gain = (id: string) => levers.find((l) => l.id === id)!.gain;
  expect(gain('fixedRate')).toBeGreaterThan(gain('periodicRate'));
});

test('총액 한도 벽: 15억에 걸리면 넘는 데 드는 현금을 알려 주고, 구간 끝이 아니거나 총액 한도가 없는 지역이면 없다', () => {
  const rich = { ...seoul, annualIncome: 12_000, cash: 105_000 };
  const { price: _p, ...rest } = rich;
  const max = maxAffordablePrice(rest, R);
  expect(max.price).toBe(150_000);
  const w = priceWall(rest, max.price, R)!;
  expect(w).toMatchObject({ price: 150_000, kind: 'cap', below: 60_000, above: 40_000 });
  expect(maxAffordablePrice({ ...rest, cash: w.cashToPass - 100 }, R).price).toBe(150_000);
  expect(maxAffordablePrice({ ...rest, cash: w.cashToPass + 200 }, R).price).toBeGreaterThan(150_000);
  expect(priceWall(rest, 149_000, R)).toBeNull();
  expect(priceWall({ ...rest, region: 'local' }, 150_000, R)).toBeNull();
  // 소득이 적어 어느 쪽이든 4억을 못 빌리면 15억은 벽이 아니다
  expect(priceWall({ ...rest, annualIncome: 3_000 }, 150_000, R)).toBeNull();
});

test('만원이 안 되게 모자라면 살 수 있는 것으로 본다 (결과·점검·일정 모두)', () => {
  const x = { ...seoul, annualIncome: 9_000, creditBalance: 3_000 };
  const need = calcPurchase(x, R).cashNeeded;
  const near = { ...x, cash: need - 0.45 };
  const r = calcPurchase(near, R);
  expect(r.cashGap).toBe(0);
  expect(readiness(near, r).checks.find((c) => c.id === 'cash')!.ok).toBe(true);
  expect(purchaseSchedule(r, near.cash).firstShortfall).toBeNull();
  const short = { ...x, cash: need - 1 };
  expect(calcPurchase(short, R).cashGap).toBeCloseTo(-1, 6);
  expect(purchaseSchedule(calcPurchase(short, R), short.cash).firstShortfall).toBe('tax');
});

test('빚 정리: DSR이 막을 때만 주담대 한도도 는다고 말한다', () => {
  const debt = { ...seoul, owner: 'noHome' as const, creditBalance: 2_000, creditRatePct: 7 };
  const ltv = { ...debt, price: 50_000, cash: 40_000, annualIncome: 9_000 };
  const byLtv = calcPurchase(ltv, R);
  expect(byLtv.binding).toBe('ltv');
  expect(readiness(ltv, byLtv)).toMatchObject({ stage: 1, debtLimits: false });
  expect(readiness(ltv, byLtv).next).not.toContain('한도');
  const dsr = { ...debt, price: 120_000, annualIncome: 5_000 };
  const byDsr = calcPurchase(dsr, R);
  expect(byDsr.binding).toBe('dsr');
  expect(readiness(dsr, byDsr)).toMatchObject({ stage: 1, debtLimits: true });
  expect(readiness(dsr, byDsr).next).toContain('한도도 늘어나요');
});

test('한도 늘리기(얼마짜리까지): 갚는 돈만큼 현금이 줄어 LTV에 막히는 집은 대출이 덜 는다', () => {
  // 현금이 집값을 정하는(LTV) 무주택: 신용대출을 갚으면 현금이 줄어 대출은 오히려 준다 → 방법에 나오지 않는다
  const x = { ...seoul, owner: 'noHome' as const, annualIncome: 15_000, cash: 30_000, creditBalance: 5_000 };
  const { price: _p, ...rest } = x;
  const base = maxAffordablePrice(rest, R);
  expect(base.binding).toBe('ltv');
  const ids = findLevers({ ...x, price: base.price }, R, true).map((l) => l.id);
  expect(ids).not.toContain('repayCredit');
  expect(ids).not.toContain('halfCredit');
});

test('한도 늘리기: 신용대출 절반 갚기는 2,000만부터, 만기는 최대보다 짧을 때만', () => {
  const dsr = { ...seoul, price: 120_000, annualIncome: 6_000 };
  const ids = (x: PurchaseInput) => findLevers(x, R).map((l) => l.id);
  expect(ids({ ...dsr, creditBalance: 2_000 })).toContain('halfCredit');
  expect(ids({ ...dsr, creditBalance: 1_999 })).not.toContain('halfCredit');
  expect(ids(dsr)).not.toContain('repayCredit');
  expect(ids({ ...dsr, termYears: 20 })).toContain('longerTerm');
  expect(ids({ ...dsr, termYears: R.maxTermYears.regulated })).not.toContain('longerTerm');
});

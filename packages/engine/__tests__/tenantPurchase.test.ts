import { addMonths, calcPurchase, DEAL_RULES, getRuleSetById, tenantPurchase, type PurchaseInput } from '../src';

const rules = getRuleSetById('2027H1')!;
/** 규제지역 9억, 무주택, 현금 5억, 연봉 1.2억. 이사비 500만 */
const base: PurchaseInput = {
  region: 'regulated', owner: 'noHome', price: 90_000, cash: 50_000, annualIncome: 12_000, ratePct: 4.5, termYears: 30, rateType: 'variable', lender: 'bank',
  creditBalance: 0, creditRatePct: 0, otherAnnualDebt: 0, over85: false, movingCost: 500,
};
const year = { balance: '2027-03-10', moveOut: '2028-03-09' };
/** 달력으로 딱 3개월 (92일) */
const soon = { balance: '2027-03-01', moveOut: '2027-06-01' };
const closingCosts = (i: PurchaseInput) => { const c = calcPurchase(i, rules).costs; return c.acquisitionTax.total + c.brokerage + c.misc; };

describe('세 낀 집 사기', () => {
  test('규제지역, 1년 뒤 입주: 잔금은 9억 − 보증금 5억 + 취득세 등, 나갈 때 대출은 1억까지라 나머지 4억과 이사비는 내 돈', () => {
    const t = tenantPurchase(base, rules, { deposit: 50_000, ...year, monthlySaving: 200 });
    const c = closingCosts(base);
    expect(t.cashAtClosing).toBeCloseTo(40_000 + c, 6);
    expect(t).toMatchObject({ shortAtClosing: 0, months: 12, saved: 2_400, asPurchaseLoan: false, loan: 10_000, returnCapped: true, moveCosts: 500, cashAtMove: 40_500 });
    // 잔금 뒤 남은 돈(1억 − c)과 모은 2,400만을 빼고 모자란 돈
    expect(t.shortAtMove).toBeCloseTo(40_500 - (10_000 - c) - 2_400, 6);
    expect(t.monthlyToSave).toBe(Math.ceil((40_500 - (10_000 - c)) / 12));
    expect(t.totalOwn).toBeCloseTo(90_000 + c + 500 - 10_000, 6);
  });
  test('등기 후 3개월 안에 나가면 구입 대출 한도(규제지역 40%)로 보증금을 돌려준다: 비어 있는 집을 살 때와 내 돈 합계가 같다', () => {
    const t = tenantPurchase(base, rules, { deposit: 50_000, ...soon, monthlySaving: 0 });
    expect(t).toMatchObject({ asPurchaseLoan: true, loan: calcPurchase(base, rules).loan, returnCapped: false });
    expect(t.totalOwn).toBeCloseTo(t.vacant.own, 6);
    // 하루만 늦어도 1억
    expect(tenantPurchase(base, rules, { deposit: 50_000, balance: '2027-02-28', moveOut: '2027-06-01', monthlySaving: 0 })).toMatchObject({ asPurchaseLoan: false, loan: 10_000 });
  });
  test('대출은 보증금까지만: 보증금이 1억보다 적으면 그만큼만 빌리고 상한에 걸렸다고 하지 않는다', () => {
    expect(tenantPurchase(base, rules, { deposit: 8_050, ...year, monthlySaving: 0 })).toMatchObject({ loan: 8_000, returnCapped: false, cashAtMove: 550 });
  });
  test('지방은 1억 상한이 없고, 3개월이 지나면 생애최초 LTV(80%)가 아니라 70%로 본다', () => {
    const local: PurchaseInput = { ...base, region: 'local', owner: 'firstTime', price: 30_000, movingCost: 0 };
    const o = { deposit: 24_000, monthlySaving: 0 };
    expect(tenantPurchase(local, rules, { ...o, ...year })).toMatchObject({ loan: 21_000, returnCapped: false });
    expect(tenantPurchase(local, rules, { ...o, ...soon })).toMatchObject({ loan: 24_000 });
  });
  test('소득이 적으면 DSR 한도가 1억보다 먼저 걸린다', () => {
    const t = tenantPurchase({ ...base, annualIncome: 1_500 }, rules, { deposit: 50_000, ...year, monthlySaving: 0 });
    expect(t.loan).toBeLessThan(10_000);
    expect(t.returnCapped).toBe(false);
  });
  test('잔금부터 모자라면 매달 모을 돈 대신 잔금 때 모자란 돈을 알리고, 지금 집 보증금은 입주할 때만 보탠다', () => {
    const o = { deposit: 50_000, ...year, monthlySaving: 0 };
    const t = tenantPurchase({ ...base, cash: 30_000 }, rules, { ...o, lateCash: 20_000 });
    expect(t.shortAtClosing).toBeCloseTo(10_000 + closingCosts(base), 6);
    expect(t.monthlyToSave).toBeNull();
    expect(tenantPurchase(base, rules, { ...o, lateCash: 20_000 }).shortAtMove).toBeCloseTo(tenantPurchase(base, rules, o).shortAtMove - 20_000, 6);
  });
  test('돈이 넉넉하면 모자란 돈과 매달 모을 돈이 0이고, 보증금은 집값을 넘지 않는다', () => {
    const t = tenantPurchase({ ...base, cash: 200_000 }, rules, { deposit: 120_000, balance: '2027-03-01', moveOut: '2027-02-24', monthlySaving: 0 });
    expect(t).toMatchObject({ leavesFirst: true, deposit: 90_000, shortAtClosing: 0, shortAtMove: 0, months: 0, monthlyToSave: null });
    expect(tenantPurchase({ ...base, cash: 200_000 }, rules, { deposit: 50_000, ...year, monthlySaving: 0 }).monthlyToSave).toBe(0);
  });
  test('만기 3개월 전 같은 날(짧은 달은 말일)에 등기하면 언제나 구입 대출로 본다', () => {
    for (let d = new Date(2027, 6, 1); d < new Date(2028, 6, 1); d.setDate(d.getDate() + 1)) {
      const moveOut = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const balance = addMonths(moveOut, -3);
      expect([moveOut, tenantPurchase(base, rules, { deposit: 50_000, balance, moveOut, monthlySaving: 0 }).asPurchaseLoan]).toEqual([moveOut, true]);
    }
  });
  test('경계: 인테리어비도 들어갈 때 내고, 만기와 잔금이 같은 날이면 바로 이어지며, 보증금이 딱 1억이면 상한 탓이 아니다', () => {
    const o = { deposit: 50_000, ...year, monthlySaving: 0 };
    const full = calcPurchase({ ...base, interior: 'full', areaM2: 84 }, rules).costs.interior;
    expect(full).toBeGreaterThan(0);
    expect(tenantPurchase({ ...base, interior: 'full', areaM2: 84 }, rules, o).moveCosts).toBe(500 + full);
    expect(tenantPurchase(base, rules, { ...o, balance: '2027-03-01', moveOut: '2027-03-01' })).toMatchObject({ leavesFirst: false, months: 0, monthlyToSave: null, asPurchaseLoan: true });
    expect(tenantPurchase(base, rules, { ...o, balance: '2027-03-01', moveOut: '2027-03-31' }).monthlyToSave).not.toBeNull();
    expect(tenantPurchase(base, rules, { ...o, deposit: DEAL_RULES.tenantReturnLoan.cap })).toMatchObject({ loan: 10_000, returnCapped: false });
  });
  test('경계: 잔금에 딱 맞거나 만원 안쪽으로 모자라면 살 수 있는 것으로 보고, 만원이 모자라면 알린다', () => {
    const o = { deposit: 50_000, ...year, monthlySaving: 0 };
    const need = 40_000 + closingCosts(base);
    for (const cash of [need, need - 0.4]) {
      const t = tenantPurchase({ ...base, cash }, rules, o);
      expect(t.shortAtClosing).toBe(0);
      expect(t.monthlyToSave).toBe(Math.ceil((40_500 - (cash - need)) / 12));
    }
    expect(tenantPurchase({ ...base, cash: need - 1 }, rules, o)).toMatchObject({ monthlyToSave: null });
    expect(tenantPurchase({ ...base, cash: need - 1 }, rules, o).shortAtClosing).toBeCloseTo(1, 6);
  });
  test('기준값', () => {
    expect(DEAL_RULES.tenantReturnLoan).toEqual({ purchaseWithinMonths: 3, cap: 10_000 });
  });
});

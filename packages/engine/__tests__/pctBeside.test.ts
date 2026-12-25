import { calcPurchase, getRuleSetById, pctBeside, readiness } from '../src';

describe('기준 옆의 % 표시', () => {
  test.each([
    [34.4, 35, '34%'], [34.6, 35, '34.6%'], [34.99, 35, '34.9%'], [35, 35, '35%'], [35.0000000001, 35, '35%'], [35.04, 35, '35.1%'], [35.4, 35, '35.4%'], [35.5, 35, '36%'],
    [99.6, 100, '99.6%'], [99.999, 100, '99.9%'], [100, 100, '100%'], [40.1, 40, '40.1%'], [0, 40, '0%'],
  ])('%p (기준 %p) → %p', (pct, limit, want) => expect(pctBeside(pct, limit)).toBe(want));

  test('준비 점검: 통과 여부와 보이는 숫자가 어긋나지 않는다', () => {
    const rules = getRuleSetById('2026H2');
    for (let annualIncome = 4_000; annualIncome <= 14_000; annualIncome += 7) {
      const x = { region: 'metro', owner: 'noHome', price: 70_000, cash: 35_000, annualIncome, ratePct: 4.2, termYears: 30, rateType: 'variable', lender: 'nonBank', creditBalance: 0, creditRatePct: 5, otherAnnualDebt: 0, over85: false } as const;
      for (const c of readiness(x, calcPurchase(x, rules)).checks.filter((k) => k.id === 'burden' || k.id === 'shock')) {
        const shown = Number(/([\d.]+)%/.exec(c.detail)![1]);
        expect([annualIncome, c.id, shown <= (c.id === 'burden' ? 35 : 40)]).toEqual([annualIncome, c.id, c.ok]);
      }
    }
  });
});

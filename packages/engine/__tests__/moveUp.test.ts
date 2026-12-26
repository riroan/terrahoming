import { amortize, moveUpCompare, type HomePath } from '../src';

const none = () => 0;
const home = (o: Partial<HomePath> = {}): HomePath => ({ value: 80_000, loan: 0, ratePct: 4, termYears: 20, growthPct: 0, cash: 0, holdingTax: none, ...o });

describe('지금 집 vs 새 집', () => {
  test('같은 집, 같은 조건이면 차이가 없다', () => {
    const h = home({ loan: 20_000, cash: 3_000, growthPct: 2 });
    const r = moveUpCompare(h, h, { years: 5, returnPct: 3 });
    expect(r.moveAdvantage).toBeCloseTo(0, 6);
    expect(r.breakEvenGrowthPct).toBeCloseTo(2, 4);
  });
  test('손으로 계산: 수익률 0이면 순자산은 집값 − 잔액 + 현금 + 덜 낸 돈', () => {
    const stay = home({ cash: 5_000 });
    const move = home({ value: 120_000, loan: 30_000, ratePct: 5, termYears: 30, cash: 1_000 });
    const r = moveUpCompare(stay, move, { years: 3, returnPct: 0 });
    const a = amortize(30_000, 5, 30, 'equalPayment');
    expect(r.move.net).toBeCloseTo(120_000 - a.years[2]!.balance + 1_000, 4);
    expect(r.stay.net).toBeCloseTo(80_000 + 5_000 + a.firstMonthly * 36, 4);
    expect(r.move.firstMonthly).toBeCloseTo(a.firstMonthly, 6);
  });
  test('지금 집 대출이 먼저 끝나면 그 뒤로는 갚는 돈이 없다', () => {
    const stay = home({ loan: 10_000, ratePct: 0, termYears: 2 });
    const r = moveUpCompare(stay, home(), { years: 5, returnPct: 0 });
    expect(r.stay.balance).toBeCloseTo(0, 6);
    // 옮긴 쪽은 2년 동안 낸 1억만큼 더 모은다
    expect(r.move.savings).toBeCloseTo(10_000, 4);
  });
  test('손익분기 상승률을 넣으면 차이가 0이 된다. 비싼 집이 더 오르면 옮기는 쪽이 낫다', () => {
    const tax = (_: number, p: number) => p * 0.002;
    const stay = home({ loan: 10_000, cash: 6_000, growthPct: 2, holdingTax: tax });
    const move = home({ value: 130_000, loan: 40_000, ratePct: 5, termYears: 30, growthPct: 2, cash: 500, holdingTax: tax });
    const o = { years: 10, returnPct: 3 };
    const be = moveUpCompare(stay, move, o).breakEvenGrowthPct!;
    expect(Math.abs(moveUpCompare(stay, { ...move, growthPct: be }, o).moveAdvantage)).toBeLessThan(1);
    expect(moveUpCompare(stay, { ...move, growthPct: be + 1 }, o).moveAdvantage).toBeGreaterThan(0);
    expect(moveUpCompare(stay, { ...move, growthPct: be - 1 }, o).moveAdvantage).toBeLessThan(0);
  });
});

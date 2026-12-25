import { DEAL_RULES, presaleSchedule, type PurchaseResult } from '../src';

/** 9억, 주담대 4억, 부대비용 3,000만. 계약 후 30개월(913일) 뒤 입주 */
const r = { price: 90_000, loan: 40_000, costs: { total: 3_000 } } as PurchaseResult;
const o = { days: 913, depositPct: 10, middlePct: 60, way: 'free', ratePct: 4 } as const;

describe('분양 대금 내는 일정', () => {
  test('무이자 중도금 대출: 계약금 9,000만 → 중도금 6회(대출) → 입주 때 8억 1,000만에서 대출 4억을 뺀 4억 1,000만과 부대비용', () => {
    const s = presaleSchedule(r, 60_000, o);
    expect(s.steps.map((x) => [x.id, x.day, x.amount, x.fromLoan, x.fromCash, x.cashUsedToDate])).toEqual([
      ['deposit', 0, 9_000, 0, 9_000, 9_000],
      // 6·10·14·18·22·26개월
      ['middle', 183, 9_000, 9_000, 0, 9_000],
      ['middle', 304, 9_000, 9_000, 0, 9_000],
      ['middle', 426, 9_000, 9_000, 0, 9_000],
      ['middle', 548, 9_000, 9_000, 0, 9_000],
      ['middle', 670, 9_000, 9_000, 0, 9_000],
      ['middle', 791, 9_000, 9_000, 0, 9_000],
      ['balance', 913, 81_000, 40_000, 41_000, 50_000],
      ['tax', 913, 3_000, 0, 3_000, 53_000],
    ]);
    expect(s.steps.slice(1, 7).map((x) => x.label)).toEqual(['중도금 1회', '중도금 2회', '중도금 3회', '중도금 4회', '중도금 5회', '중도금 6회']);
    // 금리가 0이면 '이자' 줄을 만들지 않는다
    expect(presaleSchedule(r, 60_000, { ...o, way: 'monthly', ratePct: 0 }).steps.some((x) => x.id === 'interest')).toBe(false);
    expect(s).toMatchObject({ months: 30, middleInterest: 0, shortAtContract: 0, maxShort: 0, monthlyToSave: 0 });
  });
  test('모든 방법에서 쓰는 내 돈의 합 = 매매가 − 대출 + 부대비용 + 이자', () => {
    for (const [way, interest] of [['free', 0], ['deferred', 2_520], ['monthly', 2_520]] as const) {
      const s = presaleSchedule(r, 0, { ...o, way });
      expect([way, s.middleInterest, s.steps.at(-1)!.cashUsedToDate]).toEqual([way, interest, 53_000 + interest]);
    }
  });
  test('입주까지 모자란 돈을 남은 달로 나눈다: 3억이면 입주 때 2억 3,000만 부족 → 매달 767만', () => {
    const s = presaleSchedule(r, 30_000, o);
    expect([s.shortAtContract, s.maxShort, s.monthlyToSave]).toEqual([0, 23_000, 767]);
  });
  test('중도금을 내 돈으로 내면 먼저 내는 회차가 더 급할 수 있고, 주담대는 남은 잔금까지만 쓴다', () => {
    const s = presaleSchedule(r, 10_000, { ...o, way: 'cash' });
    expect(s.steps.filter((x) => x.id === 'middle').map((x) => x.short)).toEqual([8_000, 17_000, 26_000, 35_000, 44_000, 53_000]);
    const b = s.steps.find((x) => x.id === 'balance')!;
    expect([b.label, b.amount, b.fromLoan, b.fromCash]).toEqual(['잔금', 27_000, 27_000, 0]);
    // 6개월 뒤 8,000 (1,334/월) … 26개월 뒤 5억 3,000 (2,039/월)이 가장 급하다
    expect(s.monthlyToSave).toBe(2_039);
    expect(s.maxShort).toBe(56_000);
  });
  test('보증금은 입주 때만 쓸 수 있어 계약금에는 못 쓴다', () => {
    const s = presaleSchedule(r, 53_000, o, 46_000);
    expect([s.shortAtContract, s.steps.at(-1)!.short]).toEqual([2_000, 0]);
  });
  test('중도금이 없거나 비율 합이 100%를 넘어도 분양가만큼만 낸다', () => {
    const none = presaleSchedule(r, 0, { ...o, middlePct: 0 });
    expect(none.steps.map((x) => x.id)).toEqual(['deposit', 'balance', 'tax']);
    expect(none.steps[1]!.label).toBe('잔금');
    const over = presaleSchedule(r, 0, { ...o, depositPct: 20, middlePct: 95 });
    expect(over.steps.filter((x) => x.id !== 'balance' && x.id !== 'tax').reduce((a, x) => a + x.amount, 0)).toBeCloseTo(90_000, 6);
  });
  test('한 달도 안 남았으면 한 달로 본다', () => {
    expect(presaleSchedule(r, 30_000, { ...o, days: 10 })).toMatchObject({ months: 1, monthlyToSave: 23_000 });
  });
  test('규제지역은 분양가의 40%까지만 대출: 5·6회 9,000만씩은 입주 전에 내 돈으로', () => {
    expect(DEAL_RULES.presaleMiddleLoanPct).toEqual({ regulated: 40, metro: 60, local: 60 });
    const s = presaleSchedule(r, 20_000, { ...o, way: 'deferred', loanPct: 40 });
    expect(s.middleLoan).toBe(36_000);
    expect(s.steps.filter((x) => x.id === 'middle').map((x) => [x.fromLoan, x.fromCash, x.short])).toEqual([
      [9_000, 0, 0], [9_000, 0, 0], [9_000, 0, 0], [9_000, 0, 0], [0, 9_000, 0], [0, 9_000, 7_000],
    ]);
    // 1~4회 대출은 24·20·16·12개월 쓴다: 9,000 × 4% × (72 ÷ 12) = 2,160
    expect(s.middleInterest).toBe(2_160);
    // 입주 때 잔금 2억 7,000 + 중도금 대출 3억 6,000 + 이자, 주담대 4억
    expect(s.steps.find((x) => x.id === 'balance')).toMatchObject({ label: '잔금과 중도금 대출 갚기', amount: 65_160, fromLoan: 40_000, fromCash: 25_160 });
    expect(s.steps.at(-1)!.cashUsedToDate).toBe(53_000 + 2_160);
  });
  test('대출 한도가 한 회차 중간에서 끝나면 그 회차는 나눠 낸다', () => {
    const s = presaleSchedule(r, 0, { ...o, loanPct: 45 });
    expect(s.steps.filter((x) => x.id === 'middle')[4]).toMatchObject({ fromLoan: 4_500, fromCash: 4_500 });
  });
});

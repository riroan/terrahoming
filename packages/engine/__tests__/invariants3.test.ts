import {
  RULE_SETS, TAX_2026, TAX_2027_PROVISIONAL, TAX_2028_PROVISIONAL, TAX_2029_PROVISIONAL, PAYROLL_2026, PAYROLL_2027,
  amortize, annualIncomeTax, buyVsInvest, buyVsInvestBreakEven, calcPurchase, capitalGainsOnSale, familyLoan, giftTax, grossFromNet, holdingTax,
  mortgageRefund, prepay, priceCliffs, rentVsBuy, requiredMonthlySaving, savingsPlan, subscriptionScore, subscriptionScoreIn, takeHomePay, tenantRefund,
  type PurchaseInput, type YearEndProfile,
} from '../src';

/**
 * 어떤 입력에서도 성립해야 하는 성질 중 세금·소득·상환·저축 쪽 (대출 한도·최대 매매가는 invariants, 살까 말까는 invariants2). 씨앗을 고정한 무작위 입력이라 늘 같은 결과가 나온다.
 * 규칙 수치를 바꿔도 깨지지 않아야 하므로, 여기서 실패하면 수치가 아니라 계산식을 먼저 의심한다.
 */
let seed = 20_261_224;
const rnd = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
const int = (a: number, b: number) => Math.round(a + rnd() * (b - a));
/** 부동소수 오차 허용 (만원) */
const EPS = 0.01;

const input = (): PurchaseInput => ({
  region: pick(['regulated', 'metro', 'local']), owner: pick(['firstTime', 'noHome', 'oneHomeDispose']),
  annualIncome: pick([0, 2_400, 5_000, 20_000, int(0, 30_000)]), ratePct: pick([0, 3, 4.35, rnd() * 10]), termYears: pick([1, 10, 20, 30, 40]),
  rateType: pick(['variable', 'mixed', 'periodic', 'fixed']), lender: pick(['bank', 'nonBank']),
  creditBalance: pick([0, 0, 5_000, 10_001, 20_000]), creditRatePct: 6, otherAnnualDebt: pick([0, 0, 1_200]), maxMonthlyPayment: pick([0, 0, 200]),
  price: int(1_000, 400_000), cash: pick([0, 5_000, 30_000, int(0, 300_000)]), over85: rnd() < 0.3, movingCost: pick([0, 300]), interior: pick([undefined, 'partial', 'full']),
  presale: rnd() < 0.15, depopulated: rnd() < 0.1,
});
/** 어긋난 입력을 모아 한 번에 보여 준다 */
const collect = (n: number, f: (fail: (what: string, info: unknown) => void) => void) => {
  const bad: string[] = [];
  for (let k = 0; k < n; k++) f((what, info) => bad.length < 5 && bad.push(`${what} ${JSON.stringify(info)}`));
  expect(bad).toEqual([]);
};

test('대출: 만기가 늘면 줄지 않고, 비싼 집일수록 필요한 현금이 줄지 않으며, 협상 포인트는 늘 현금을 아낀다', () => {
  collect(4_000, (fail) => {
    const i = input();
    const rules = pick(RULE_SETS);
    const a = calcPurchase(i, rules);
    if (a.loan > 0 && a.dsrAfterPct > a.dsrLimitPct + EPS) fail('DSR 초과', i);
    if (calcPurchase({ ...i, termYears: i.termYears + 5 }, rules).loan < a.loan) fail('만기', i);
    // 대출은 100만원 단위로 내리므로 그만큼은 흔들린다
    if (calcPurchase({ ...i, price: i.price + int(100, 30_000) }, rules).cashNeeded < a.cashNeeded - 100) fail('집값', i);
    for (const c of priceCliffs(i, rules)) if (!(c.cashSaved > 0 && c.price < i.price)) fail('협상 포인트', { i, c });
  });
});

test('세금: 비싸게 팔수록·비쌀수록 줄지 않고, 오래 살면 늘지 않는다 (2026~2029년 규칙)', () => {
  collect(8_000, (fail) => {
    const t = pick([TAX_2026, TAX_2027_PROVISIONAL, TAX_2028_PROVISIONAL, TAX_2029_PROVISIONAL]);
    const holdYears = pick([0.5, 1.5, 2, 3, 5, 9.9, 10, 20]);
    const s = { salePrice: int(20_000, 600_000), acquisitionCost: int(5_000, 400_000), holdYears, resideYears: Math.min(holdYears, pick([0, 1, 2, 3, 6, 10, 20])), adjustedAtPurchase: rnd() < 0.5, loanBalance: 0 };
    const tax = (p: Partial<typeof s> = {}) => capitalGainsOnSale({ ...s, ...p }, t).totalTax;
    if (!(tax() >= 0 && tax() <= capitalGainsOnSale(s, t).gain)) fail('양도세 범위', s);
    if (tax({ salePrice: s.salePrice + int(100, 20_000) }) < tax() - EPS) fail('매도가', s);
    if (tax({ acquisitionCost: s.acquisitionCost + 1_000 }) > tax() + EPS) fail('취득가', s);
    if (tax({ holdYears: s.holdYears + 1, resideYears: s.resideYears + 1 }) > tax() + EPS) fail('1년 더', s);
    const p = int(10_000, 2_000_000);
    const o = { age: pick([undefined, 40, 60, 70]), holdYears: pick([undefined, 0, 5, 15]), resident: rnd() < 0.7 };
    const hold = (x: number, more = {}) => holdingTax(x, undefined, t, { ...o, ...more }).total;
    if (!(hold(p + int(100, 50_000)) >= hold(p) - EPS)) fail('보유세 집값', { p, o });
    if (!(hold(p, { age: 70 }) <= hold(p) + EPS && hold(p, { holdYears: 15 }) <= hold(p) + EPS)) fail('보유세 공제', { p, o });
  });
});

test('소득·증여·상환: 실수령과 연봉이 서로 맞고, 증여는 나눠 받아도 세금 합이 같다', () => {
  collect(2_000, (fail) => {
    const pay = pick([PAYROLL_2026, PAYROLL_2027]);
    const gross = int(100, 60_000);
    const net = takeHomePay(gross, pay).net;
    if (takeHomePay(gross + int(1, 1_000), pay).net < net - EPS) fail('실수령', gross);
    if (Math.abs(takeHomePay(grossFromNet(net, pay), pay).net - net) > 1) fail('거꾸로', gross);
    if (annualIncomeTax(gross, pay, { deduction: int(0, 2_000) }) > annualIncomeTax(gross, pay) + EPS) fail('소득공제', gross);

    const g = { amount: int(0, 300_000), prior10y: pick([0, 3_000, 50_000]), minor: rnd() < 0.2, marriageBirth: rnd() < 0.3, priorUsedMarriage: true };
    const gift = giftTax(g);
    if (gift.total < 0 || giftTax({ ...g, amount: g.amount + 1_000 }).total < gift.total - EPS) fail('증여', g);
    const once = giftTax({ ...g, prior10y: 0, amount: g.amount + g.prior10y }).tax - giftTax({ ...g, prior10y: 0, amount: g.prior10y }).tax;
    if (Math.abs(once - gift.tax) > 1) fail('증여 나누기', g);

    const loan = int(1_000, 100_000);
    const termYears = pick([10, 20, 30]);
    const ratePct = pick([0, 3, 4.5]);
    for (const m of ['equalPayment', 'equalPrincipal'] as const)
      if (Math.abs(amortize(loan, ratePct, termYears, m).years.reduce((n, y) => n + y.principal, 0) - loan) > 1) fail('상환표', { loan, ratePct, termYears, m });
    const pre = { loan, ratePct, termYears, extraMonthly: pick([0, 50, 300]), lumpSum: pick([0, 5_000]), lumpYear: pick([1, 2, 5]), feePct: pick([0, 1.4]), feeYears: 3, freePctPerYear: pick([0, 10]) };
    const q = prepay(pre);
    if (q.months > q.baseMonths || q.totalInterest > q.baseTotalInterest + EPS || q.fees < 0) fail('중도상환', pre);

    const s = { age: int(19, 70), married: rnd() < 0.5, marriedYears: int(0, 40), dependents: int(0, 8), accountYears: rnd() * 30, spouseAccountYears: rnd() * 20 };
    const score = subscriptionScore(s).total;
    if (score < 0 || score > 84 || subscriptionScoreIn(s, 1).total < score) fail('가점', s);
  });
  for (const rate of [0, 1, 2, 3, 4]) {
    const { safeMax } = familyLoan(1, rate);
    expect([familyLoan(safeMax, rate).deemedGiftPerYear, familyLoan(safeMax + 100, rate).deemedGiftPerYear > 0]).toEqual([0, true]);
  }
});

test('저축: 필요한 월 저축액이면 그 기간 안에 되고, 1만원 적으면 안 된다', () => {
  collect(40, (fail) => {
    const i = { ...input(), price: int(20_000, 250_000) };
    const plan = { annualReturnPct: pick([0, 3]), priceGrowthPct: pick([-2, 0, 4]), incomeGrowthPct: pick([0, 3]) };
    const months = pick([12, 36, 60]);
    const need = requiredMonthlySaving(i, plan, months, RULE_SETS[0]!);
    const ok = (monthlySaving: number) => savingsPlan(i, { ...plan, monthlySaving, maxMonths: months }, RULE_SETS[0]!).months !== null;
    if (Number.isFinite(need) && !(ok(need) && (need <= 1 || !ok(need - 1)))) fail('필요 저축액', { i, plan, months, need });
  });
});

test('살까 말까: 같아지는 값 양옆에서 유리한 쪽이 바뀌고, 돌려받는 세금은 낸 이자·월세를 넘지 않는다', () => {
  collect(80, (fail) => {
    const i = { ...input(), price: int(20_000, 250_000) };
    const r = calcPurchase(i, RULE_SETS[0]!);
    const yearEnd: YearEndProfile = { annualIncome: int(2_000, 16_000), dualIncome: rnd() < 0.4, assessed: i.price * 0.69, over85: i.over85, termYears: r.termYears, rateType: i.rateType, payroll: PAYROLL_2027 };
    const interest = int(0, 4_000);
    const refund = mortgageRefund(yearEnd, interest);
    if (refund < 0 || refund > interest * 0.5) fail('이자 공제', { yearEnd, interest });
    const rentRefund = tenantRefund(yearEnd, { yearRent: interest, yearLoanPayment: interest });
    if (rentRefund < 0 || rentRefund > interest) fail('월세 공제', { yearEnd, interest });
    const v = {
      years: pick([1, 3, 10, 20]), priceGrowthPct: pick([-3, 0, 5]), stockReturnPct: pick([-3, 0, 9]), account: pick(['domestic', 'overseas', 'isa'] as const), cash: Math.max(i.cash, r.cashNeeded), ratePct: i.ratePct,
      deposit: pick([0, 5_000, 90_000]), monthlyRent: pick([0, 100, 300]), jeonseLoanRatePct: 4, rentGrowthPct: pick([0, 5]), extraMonthlyCost: 0, adjustedAtPurchase: rnd() < 0.5, monthlyBudget: pick([0, 400]), budgetGrowthPct: 0, yearEnd: pick([undefined, yearEnd]),
    };
    const a = buyVsInvest(r, v);
    if (![a.buy.net, a.invest.net].every(Number.isFinite) || a.points[0]!.buy > v.cash + 1 || a.points[0]!.invest > v.cash + 1) fail('처음 순자산', { i, v });
    for (const key of ['priceGrowthPct', 'stockReturnPct'] as const) {
      const b = buyVsInvestBreakEven(r, v, key);
      if (!b) continue;
      const [lo, hi] = [-0.3, 0.3].map((d) => buyVsInvest(r, { ...v, [key]: b.at + d }).buyAdvantage) as [number, number];
      if (b.buyAbove ? lo > 1 || hi < -1 : lo < -1 || hi > 1) fail('같아지는 값', { i, v, key, b, lo, hi });
    }
    const w = { years: v.years, priceGrowthPct: 0, opportunityPct: 3, deposit: v.deposit, jeonseLoanRatePct: 4, cash: i.cash, annualHoldingTax: 200, extraMonthlyCost: 0, ratePct: i.ratePct, monthlyRent: v.monthlyRent, yearEnd: v.yearEnd };
    const g = rentVsBuy(r, w).breakEvenGrowthPct;
    if (g > -19 && g < 29 && Math.abs(rentVsBuy(r, { ...w, priceGrowthPct: g }).buyAdvantage) > 1) fail('전월세 비교', { i, w, g });
  });
});

import {
  PAYROLL_2026, TAX_2026, buyVsInvest, calcPurchase, capitalGainsOnSale, compareLoanOffers, getRuleSetById, holdingTax, refinance, rentVsBuy, requiredMonthlySaving, savingsPlan, type Region,
} from '../src';

/** 독립 검산 (비교 도구): 달마다 굴리는 엔진을, 낸 돈마다의 미래가치를 더하는 닫힌 식으로 따로 계산해 맞춰 본다 */
const R = getRuleSetById('2026H2');
let seed = 20261226;
const rand = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const real = (a: number, b: number) => a + rand() * (b - a);
const int = (a: number, b: number) => Math.floor(real(a, b + 1));
const pick = <T,>(x: readonly T[]): T => x[int(0, x.length - 1)]!;
const near = (what: string, got: number, want: number, ctx: object) => {
  if (!(Math.abs(got - want) <= 0.05 + Math.abs(want) * 1e-7)) throw new Error(`${what}: 엔진 ${got}, 검산 ${want}: ${JSON.stringify(ctx)}`);
};
const leaseFee = (deposit: number, rent: number) => {
  const v = deposit + rent * 100 < 5000 ? deposit + rent * 70 : deposit + rent * 100;
  return (v < 5000 ? Math.min(v * 0.005, 20) : v < 10000 ? Math.min(v * 0.004, 30) : v < 60000 ? v * 0.003 : v < 120000 ? v * 0.004 : v < 150000 ? v * 0.005 : v * 0.006) * 1.1;
};
const buyer = () => ({
  region: pick<Region>(['regulated', 'metro', 'local']), owner: pick(['firstTime', 'noHome'] as const), price: int(20000, 150000), cash: int(5000, 120000), annualIncome: int(3000, 20000), ratePct: real(2.5, 6.5),
  termYears: pick([10, 20, 30]), rateType: pick(['fixed', 'variable'] as const), lender: 'bank' as const, creditBalance: 0, creditRatePct: 5, otherAnnualDebt: 0, over85: rand() < 0.4, movingCost: pick([0, 300]),
});
/** 해마다 낸 이자와 원금 */
const byYear = (loan: number, ratePct: number, termYears: number) => {
  const i = ratePct / 1200;
  const pay = (loan * i) / (1 - (1 + i) ** (-termYears * 12));
  const interest: number[] = [];
  const principal: number[] = [];
  let left = loan;
  for (let y = 0; y < 30; y++) {
    let a = 0;
    for (let m = 0; m < 12 && y < termYears; m++) {
      a += left * i;
      left -= pay - left * i;
    }
    interest.push(a);
    principal.push(y < termYears ? pay * 12 - a : 0);
  }
  return { pay, interest, principal };
};
const sum = (x: number[]) => x.reduce((a, b) => a + b, 0);

test('전월세 vs 매수, 매수 vs 주식', () => {
  for (let k = 0; k < 400; k++) {
    const x = buyer();
    const r = calcPurchase(x, R);
    const years = int(1, 30);
    const once = r.costs.total - r.costs.moving;
    const { pay, interest, principal } = byYear(r.loan, x.ratePct, r.termYears);
    const g = real(-3, 6);
    const own = real(0, 8);
    const deposit = int(0, 90000);
    const rent = pick([0, int(20, 300)]);
    const jeonseRate = real(2, 6);
    const insurance = pick([0, 0.128]);
    const tax = int(0, 800);
    const extra = pick([0, int(1, 40)]);
    const ctx = { x, years, g, own, deposit, rent };

    const q = rentVsBuy(r, { years, priceGrowthPct: g, opportunityPct: own, deposit, jeonseLoanRatePct: jeonseRate, cash: x.cash, annualHoldingTax: tax, extraMonthlyCost: extra, ratePct: x.ratePct, monthlyRent: rent, depositInsurancePct: insurance });
    const f = (1 + own / 100) ** years - 1;
    const mine = Math.min(deposit, x.cash);
    // 매달 갚은 원금도 그날부터 집에 묶인 내 돈이다 (첫 달 원금 p, 매달 (1 + 금리/12)배씩 느는 등비수열)
    const mi = x.ratePct / 1200;
    const first = pay - r.loan * mi;
    let locked = 0;
    for (let m = 0; m < Math.min(years, r.termYears) * 12; m++) locked += first * (1 + mi) ** m * ((1 + own / 100) ** (years - (m + 1) / 12) - 1);
    const buyCost = sum(interest.slice(0, years)) + (tax + extra * 12) * years + once + Math.max(0, x.price - r.loan + once) * f + locked;
    const rentCost = mine * f + ((deposit - mine) * jeonseRate * years) / 100 + rent * 12 * years + (deposit * insurance * years) / 100 + leaseFee(deposit, rent) * Math.ceil(years / 4);
    near('매수 순비용', q.buy.net, buyCost - x.price * ((1 + g / 100) ** years - 1), ctx);
    near('전월세 순비용', q.rent.net, rentCost, ctx);
    const even = ((1 + (buyCost - rentCost) / x.price) ** (1 / years) - 1) * 100;
    if (even > -20 && even < 30) near('손익분기 상승률', q.breakEvenGrowthPct!, even, ctx);

    // 매수 vs 주식: 빚이 안 생기게 돈을 넉넉히
    const cash = Math.max(r.cashNeeded, deposit * 3) + int(20000, 60000);
    const budget = pay + rent * 3 + int(900, 1500);
    const s = real(0, 10);
    const rentUp = pick([0, real(0, 4)]);
    const account = pick(['domestic', 'overseas'] as const);
    const o = buyVsInvest(r, { years, priceGrowthPct: g, stockReturnPct: s, account, cash, ratePct: x.ratePct, deposit, monthlyRent: rent, jeonseLoanRatePct: jeonseRate, rentGrowthPct: rentUp, extraMonthlyCost: extra, adjustedAtPurchase: x.region === 'regulated', monthlyBudget: budget });
    const grow = (m: number) => (1 + s / 100) ** ((years * 12 - m) / 12);
    let buyStock = (cash - r.cashNeeded) * grow(0);
    let buyPaid = cash - r.cashNeeded;
    let d = deposit;
    let w = rent;
    let stock = (cash - leaseFee(deposit, rent) - r.costs.moving - deposit) * grow(0);
    for (let m = 0; m < years * 12; m++) {
      const y = Math.floor(m / 12);
      if (m && m % 24 === 0) {
        // 2년마다 보증금·월세를 올리고 4년마다 새 계약
        const z = (1 + rentUp / 100) ** 2;
        stock -= d * (z - 1) * grow(m);
        d *= z;
        w *= z;
        if (m % 48 === 0) stock -= leaseFee(d, w) * grow(m);
      }
      const home = holdingTax(x.price * (1 + g / 100) ** y, undefined, TAX_2026, { resident: true, holdYears: y }).total / 12;
      const left = budget - (interest[y]! + principal[y]!) / 12 - home - extra;
      buyStock += left * grow(m);
      buyPaid += left;
      stock += (budget - w) * grow(m);
    }
    near('산 쪽 주식', o.buy.stockValue, buyStock, ctx);
    near('산 쪽 주식 세금', o.buy.stockTax, account === 'domestic' ? 0 : Math.max(0, buyStock - buyPaid - 250) * 0.22, ctx);
    near('빌린 쪽 주식', o.invest.stockValue, stock, ctx);
    near('빌린 쪽 보증금', o.invest.depositBack, d, ctx);
    const sale = capitalGainsOnSale({ salePrice: x.price * (1 + g / 100) ** years, acquisitionCost: x.price + once - r.costs.interior, holdYears: years, resideYears: years, adjustedAtPurchase: x.region === 'regulated', loanBalance: 0 }, TAX_2026);
    near('산 쪽 순자산', o.buy.net, sale.netProceeds - Math.max(0, r.loan - sum(principal.slice(0, years))) + buyStock - o.buy.stockTax, ctx);
    near('빌린 쪽 순자산', o.invest.net, stock + d - o.invest.stockTax, ctx);
  }
});

test('은행 견적 비교와 갈아타기', () => {
  for (let k = 0; k < 500; k++) {
    const amount = int(5000, 60000);
    const ratePct = real(2.5, 6);
    const termYears = pick([10, 20, 30]);
    const years = int(0, termYears);
    const fee = real(0, 1.5);
    const upfront = int(0, 100);
    const { pay, interest, principal } = byYear(amount, ratePct, termYears);
    const left = amount - sum(principal.slice(0, years));
    const [o] = compareLoanOffers([{ name: '', amount, ratePct, termYears, prepayFeePct: fee, upfront }], years);
    const ctx = { amount, ratePct, termYears, years, fee };
    near('견적 비용', o!.cost, sum(interest.slice(0, years)) + upfront + (years < 3 ? (((left * fee) / 100) * (3 - years)) / 3 : 0), ctx);
    const newRate = real(1, 8);
    const saved = (pay - byYear(amount, newRate, termYears).pay) * termYears * 12 - (amount * fee) / 100 - upfront;
    const x = refinance({ balance: amount, remainingYears: termYears, oldRatePct: ratePct, newRatePct: newRate, prepayFeePct: fee, newCosts: upfront });
    near('갈아타기', x.netSaving, saved, { ...ctx, newRate });
    if (saved > 1) expect(x.monthlySaving * x.breakEvenMonths!).toBeGreaterThanOrEqual(x.upfront - 1e-6);
  }
});

test('저축 로드맵: 닫힌 식으로 모은 돈, 필요한 저축액은 1만 원만 덜 모아도 모자란다', () => {
  for (let k = 0; k < 25; k++) {
    const x = { ...buyer(), cash: int(1000, 20000), price: int(40000, 150000) };
    const ret = pick([0, 3, 7]);
    const plan = { annualReturnPct: ret, priceGrowthPct: pick([0, 2, 5]), incomeGrowthPct: pick([0, 3]) };
    const months = pick([6, 12, 36, 60]);
    const need = requiredMonthlySaving(x, plan, months, R);
    /** 달 끝마다 넣은 돈의 미래가치. 저축은 해마다 소득만큼 는다 */
    const savedAt = (m: number, monthly: number) => {
      let v = x.cash * (1 + ret / 100) ** (m / 12);
      for (let j = 0; j < m; j++) v += monthly * (1 + plan.incomeGrowthPct / 100) ** Math.floor(j / 12) * (1 + ret / 100) ** ((m - 1 - j) / 12);
      return v;
    };
    const enough = (monthly: number) => {
      for (let m = 0; m <= months; m++) {
        const then = { ...x, price: x.price * (1 + plan.priceGrowthPct / 100) ** (m / 12), annualIncome: x.annualIncome * (1 + plan.incomeGrowthPct / 100) ** Math.floor(m / 12) };
        // 만원이 안 되는 차이는 모자란 것으로 보지 않는다 (화면이 만원까지만 보인다)
        if (savedAt(m, monthly) > calcPurchase(then, R).cashNeeded - 0.5) return m;
      }
      return null;
    };
    expect(enough(need)).not.toBeNull();
    if (need > 0) expect(enough(need - 1)).toBeNull();
    expect(savingsPlan(x, { ...plan, monthlySaving: need, maxMonths: months }, R).months).toBe(enough(need));
  }
});

test('매수 vs 주식: 이자·수익률이 0이면 빚을 지든 갚든 순자산 = 들어온 돈 − 나간 돈', () => {
  let indebted = 0;
  for (let k = 0; k < 400; k++) {
    const x = { ...buyer(), ratePct: 0, rateType: 'fixed' as const };
    const r = calcPurchase(x, R);
    const years = int(1, 20);
    const cash = r.cashNeeded + pick([0, int(0, 3000)]);
    const monthlyBudget = int(20, 400);
    const yearEnd = rand() < 0.5 ? { annualIncome: 7_000, assessed: 40_000, over85: false, termYears: 30, rateType: 'fixed' as const, payroll: PAYROLL_2026 } : undefined;
    const i = { years, priceGrowthPct: real(-3, 4), stockReturnPct: 0, account: 'domestic' as const, cash, ratePct: 0, deposit: int(0, 120000), monthlyRent: pick([0, int(20, 500)]), jeonseLoanRatePct: 0, rentGrowthPct: real(-5, 6), extraMonthlyCost: pick([0, 20]), adjustedAtPurchase: false, monthlyBudget, budgetGrowthPct: 0, yearEnd };
    const o = buyVsInvest(r, i);
    const came = cash + monthlyBudget * 12 * years;
    near('빌린 쪽', o.invest.net, came - r.costs.moving - o.invest.brokerage - o.invest.rentPaid + o.invest.refund, i);
    const repaid = r.loan - o.buy.loanLeft;
    near('산 쪽', o.buy.net, o.buy.salePrice - o.buy.loanLeft - o.buy.saleCost + came - r.cashNeeded - repaid - o.buy.holdingTaxPaid - i.extraMonthlyCost * 12 * years + o.buy.refund, i);
    if (o.buy.net < o.buy.salePrice - o.buy.loanLeft - o.buy.saleCost) indebted++;
  }
  expect(indebted).toBeGreaterThan(50); // 빚이 생기는 경우를 충분히 봤는지
});

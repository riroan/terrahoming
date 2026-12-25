import {
  TAX_2026, TAX_2027_PROVISIONAL, TAX_2028_PROVISIONAL, TAX_2029_PROVISIONAL, amortize, basicAcquisitionRatePct, brokerageFee, buyVsInvest, calcLoanLimit, calcPurchase, capitalGainsOnSale, getRuleSetById, giftTax, holdingTax, leaseBrokerageFee,
  maxAffordablePrice, monthlyAfterRateChange, prepay, rateShock, subscriptionScore, takeHomePay, type OwnerStatus, type RateType, type Region,
} from '../src';

/**
 * 독립 검산: 법령의 산식(누진공제표, 달마다 굴리기, 전수 탐색)으로 따로 짠 계산과 엔진을 무작위 조건에서 맞춰 본다.
 * 엔진 코드나 규칙 표를 가져다 쓰지 않는다. 2027~2029년 세금은 의결안 보도를 따른 값이라 시행령이 나오면 같이 고친다
 */
const R = getRuleSetById('2026H2');
let seed = 20261225;
const rand = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const real = (a: number, b: number) => a + rand() * (b - a);
const int = (a: number, b: number) => Math.floor(real(a, b + 1));
const pick = <T,>(x: readonly T[]): T => x[int(0, x.length - 1)]!;
const near = (got: number, want: number, ctx: object, tol = 0.05) => {
  if (!(Math.abs(got - want) <= tol + Math.abs(want) * 1e-8)) throw new Error(`엔진 ${got}, 검산 ${want}: ${JSON.stringify(ctx)}`);
};
/** 소득세·양도세 기본세율 (누진공제) */
const income = (x: number) => (x <= 0 ? 0 : x <= 1400 ? x * 0.06 : x <= 5000 ? x * 0.15 - 126 : x <= 8800 ? x * 0.24 - 576 : x <= 15000 ? x * 0.35 - 1544 : x <= 30000 ? x * 0.38 - 1994 : x <= 50000 ? x * 0.4 - 2594 : x <= 100000 ? x * 0.42 - 3594 : x * 0.45 - 6594);
const saleFee = (p: number) => (p < 5000 ? Math.min(p * 0.006, 25) : p < 20000 ? Math.min(p * 0.005, 80) : p < 90000 ? p * 0.004 : p < 120000 ? p * 0.005 : p < 150000 ? p * 0.006 : p * 0.007);
const payment = (loan: number, pct: number, months: number) => (pct === 0 ? loan / months : (loan * pct) / 1200 / (1 - (1 + pct / 1200) ** -months));
const many = (n: number, f: () => void) => {
  for (let i = 0; i < n; i++) f();
};

test('취득세·중개보수', () => many(1500, () => {
  const price = pick([int(5000, 60000), int(60000, 90000), int(90000, 400000), 60000, 90000, 120000]);
  const owner = pick(['firstTime', 'noHome', 'oneHomeDispose'] as const);
  const over85 = rand() < 0.5;
  const pct = price <= 60000 ? 1 : price > 90000 ? 3 : Math.round((price * 2) / 300 - 300) / 100;
  const base = (price * pct) / 100;
  const t = calcPurchase({ region: 'regulated', owner, price, cash: 0, annualIncome: 9000, ratePct: 4, termYears: 30, rateType: 'mixed', lender: 'bank', creditBalance: 0, creditRatePct: 0, otherAnnualDebt: 0, over85 }, R).costs.acquisitionTax;
  near(t.total, base * 1.1 + (over85 ? price * 0.002 : 0) - (owner === 'firstTime' && price <= 120000 ? Math.min(base, 200) : 0), { price, owner, over85 });
  near(brokerageFee(price), saleFee(price) * 1.1, { price });
  const deposit = pick([int(0, 80000), int(80000, 250000)]);
  const rent = pick([0, int(10, 400)]);
  const v = deposit + rent * 100 < 5000 ? deposit + rent * 70 : deposit + rent * 100;
  near(leaseBrokerageFee(deposit, rent, false), v < 5000 ? Math.min(v * 0.005, 20) : v < 10000 ? Math.min(v * 0.004, 30) : v < 60000 ? v * 0.003 : v < 120000 ? v * 0.004 : v < 150000 ? v * 0.005 : v * 0.006, { deposit, rent });
}));

test('6억~9억 취득세율은 소수점 셋째 자리가 딱 5여도 올린다 (지방세법 11조)', () => {
  for (let price = 60_001; price < 90_000; price++) expect(basicAcquisitionRatePct(price)).toBe(Math.floor((price * 2 + 150) / 300 - 300) / 100);
  expect(basicAcquisitionRatePct(85_575)).toBe(2.71);
});

test('재산세·종부세', () => many(1500, () => {
  const price = pick([int(5000, 60000), int(10000, 1500000), int(1500000, 4000000)]);
  const A = price * 0.69;
  const fair = A <= 30000 ? 0.43 : A <= 60000 ? 0.44 : 0.45;
  const b = A * fair;
  const normal = b <= 6000 ? b * 0.001 : b <= 15000 ? b * 0.0015 - 3 : b <= 30000 ? b * 0.0025 - 18 : b * 0.004 - 63;
  const special = b <= 6000 ? b * 0.0005 : b <= 15000 ? b * 0.001 - 3 : b <= 30000 ? b * 0.002 - 18 : b * 0.0035 - 63;
  const property = A <= 90000 ? special : normal;
  const age = int(30, 85);
  const held = int(0, 25);
  const c = Math.max(0, A - 120000) * 0.6;
  const gross = c <= 30000 ? c * 0.005 : c <= 60000 ? c * 0.007 - 60 : c <= 120000 ? c * 0.01 - 240 : c <= 250000 ? c * 0.013 - 600 : c <= 500000 ? c * 0.015 - 1100 : c <= 940000 ? c * 0.02 - 3600 : c * 0.027 - 10180;
  const credit = Math.min(80, (age >= 70 ? 40 : age >= 65 ? 30 : age >= 60 ? 20 : 0) + (held >= 15 ? 50 : held >= 10 ? 40 : held >= 5 ? 20 : 0));
  const national = Math.max(0, gross - (property * c * fair * 0.004) / normal) * (1 - credit / 100);
  near(holdingTax(price, 69, TAX_2026, { age, holdYears: held, resident: true }).total, property * 1.2 + b * 0.0014 + national * 1.2, { price, age, held }, 0.5);
}));

test('양도세 (1세대 1주택, 2026년)', () => many(3000, () => {
  const salePrice = int(20000, 600000);
  const acquisitionCost = int(10000, 500000);
  const holdYears = real(0, 25);
  const resideYears = Math.min(holdYears, pick([0, real(0, 25)]));
  const adjustedAtPurchase = rand() < 0.5;
  const h = Math.floor(holdYears);
  const r = Math.floor(resideYears);
  const gain = Math.max(0, salePrice - acquisitionCost - saleFee(salePrice) * 1.1);
  const exempt = h >= 2 && (!adjustedAtPurchase || r >= 2);
  const taxable = exempt ? (salePrice > 120000 ? (gain * (salePrice - 120000)) / salePrice : 0) : gain;
  const pct = h < 3 ? 0 : r >= 2 ? Math.min(40, h * 4) + Math.min(40, r * 4) : Math.min(30, h * 2);
  const base = Math.max(0, taxable * (1 - pct / 100) - 250);
  const got = capitalGainsOnSale({ salePrice, acquisitionCost, holdYears, resideYears, adjustedAtPurchase, loanBalance: 0 }, TAX_2026);
  near(got.totalTax, (h < 1 ? base * 0.7 : h < 2 ? base * 0.6 : income(base)) * 1.1, { salePrice, acquisitionCost, holdYears, resideYears, adjustedAtPurchase });
}));

const LAWS = { 2027: TAX_2027_PROVISIONAL, 2028: TAX_2028_PROVISIONAL, 2029: TAX_2029_PROVISIONAL };

test('종부세 (2027~2029년 개정안)', () => many(4000, () => {
  const year = pick([2027, 2028, 2029] as const);
  const price = pick([int(170000, 260000), int(170000, 1500000), int(1500000, 4000000)]);
  const A = price * 0.69;
  const b = A * 0.45;
  const property = b * 0.004 - 63;
  const resident = rand() < 0.6;
  const age = int(50, 80);
  const held = int(0, 20);
  const lived = pick([0, int(0, held)]);
  // 공시 14억까지는 없고, 넘으면 실거주 14억·비거주 12억을 뺀 값의 70%
  const c = A <= 140000 ? 0 : (A - (resident ? 140000 : 120000)) * 0.7;
  const gross = c <= 30000 ? c * 0.005 : c <= 60000 ? c * 0.007 - 60 : c <= 120000 ? c * 0.013 - 420
    : year === 2027 ? (c <= 250000 ? c * 0.015 - 660 : c <= 500000 ? c * 0.02 - 1910 : c <= 940000 ? c * 0.027 - 5410 : c * 0.035 - 12930)
    : c <= 250000 ? c * 0.02 - 1260 : c <= 500000 ? c * 0.03 - 3760 : c <= 940000 ? c * 0.04 - 8760 : c * 0.05 - 18160;
  const byLived = lived >= 15 ? 50 : lived >= 10 ? 40 : lived >= 5 ? 20 : 0;
  const byHeld = year > 2027 ? 0 : held >= 15 ? 25 : held >= 10 ? 20 : held >= 5 ? 10 : 0;
  const credit = Math.min(80, (age >= 70 ? 40 : age >= 65 ? 30 : age >= 60 ? 20 : 0) + Math.max(byLived, byHeld));
  const net = Math.max(0, gross - c * 0.45 * 0.004);
  const national = net - Math.min((net * credit) / 100, year === 2027 ? 800 : 600);
  near(holdingTax(price, 69, LAWS[year], { age, holdYears: held, resideYears: lived, resident }).total, property * 1.2 + b * 0.0014 + national * 1.2, { year, price, age, held, lived, resident }, 0.5);
}));

test('양도세 (1세대 1주택, 2027~2029년 개정안)', () => many(5000, () => {
  const year = pick([2027, 2028, 2029] as const);
  const salePrice = pick([int(20000, 600000), int(280000, 320000), int(600000, 1500000)]);
  const acquisitionCost = int(5000, Math.min(500000, salePrice));
  const holdYears = real(0, 25);
  const resideYears = Math.min(holdYears, pick([0, real(0, 3), real(0, 25)]));
  const adjustedAtPurchase = rand() < 0.5;
  const h = Math.floor(holdYears);
  const r = Math.floor(resideYears);
  const gain = Math.max(0, salePrice - acquisitionCost - saleFee(salePrice) * 1.1);
  const exempt = h >= 2 && (!adjustedAtPurchase || r >= 2);
  const taxable = exempt ? (salePrice > 120000 ? (gain * (salePrice - 120000)) / salePrice : 0) : gain;
  const pct = h < 3 ? 0
    : year === 2027 ? (r >= 2 ? Math.min(40, h * 4) + Math.min(40, r * 4) : Math.min(30, h * 2))
    : year === 2028 ? (r >= 2 ? Math.min(20, h * 2) + Math.min(60, r * 6) : Math.max(Math.min(15, h), r * 2))
    : r >= 2 ? Math.min(80, r * 8) : r * 2;
  const special = Math.min((taxable * pct) / 100, year === 2027 ? Infinity : year === 2028 ? 200000 : 100000);
  const basic = exempt && r >= 10 && salePrice <= 300000 ? 2500 : 250;
  const base = Math.max(0, taxable - special - basic);
  const got = capitalGainsOnSale({ salePrice, acquisitionCost, holdYears, resideYears, adjustedAtPurchase, loanBalance: 0 }, LAWS[year]);
  near(got.totalTax, (h < 1 ? base * 0.7 : h < 2 ? base * 0.6 : income(base)) * 1.1, { year, salePrice, acquisitionCost, holdYears, resideYears, adjustedAtPurchase });
}));

test('증여세·청약 가점·실수령액', () => many(1500, () => {
  const gift = (x: number) => (x <= 0 ? 0 : x <= 10000 ? x * 0.1 : x <= 50000 ? x * 0.2 - 1000 : x <= 100000 ? x * 0.3 - 6000 : x <= 300000 ? x * 0.4 - 16000 : x * 0.5 - 46000);
  const amount = int(0, 400000);
  const prior10y = pick([0, int(0, 60000)]);
  const marriageBirth = rand() < 0.4;
  const free = marriageBirth ? 15000 : 5000;
  near(giftTax({ amount, prior10y, marriageBirth, priorUsedMarriage: true }).total, (gift(prior10y + amount - free) - gift(prior10y - free)) * 0.97, { amount, prior10y, marriageBirth });
  // 예전 증여가 혼인 전이라 그때는 5천만만 공제받았으면, 혼인 공제 1억은 이번에 받은 돈에서만 뺀다
  const now = marriageBirth ? Math.min(10000, amount) : 0;
  near(giftTax({ amount, prior10y, marriageBirth }).total, (gift(prior10y + amount - 5000 - now) - gift(prior10y - 5000)) * 0.97, { amount, prior10y, marriageBirth });
  near(giftTax({ amount, minor: true }).total, gift(amount - 2000) * 0.97, { amount });

  const age = int(30, 70);
  const dependents = int(0, 8);
  const accountYears = int(1, 25);
  near(subscriptionScore({ age, married: false, dependents, accountYears }).total, Math.min(32, 2 + (age - 30) * 2) + Math.min(35, 5 + dependents * 5) + Math.min(17, accountYears + 2), { age, dependents, accountYears });

  const y = pick([int(1200, 30000), int(1200, 6000), int(30000, 200000)]);
  const pension = Math.min(y / 12, 659) * 0.0475 * 12;
  const others = y * 0.03595 * 1.1314 + y * 0.009;
  const deduct = Math.min(2000, y <= 1500 ? 350 + (y - 500) * 0.4 : y <= 4500 ? 750 + (y - 1500) * 0.15 : y <= 10000 ? 1200 + (y - 4500) * 0.05 : 1475 + (y - 10000) * 0.02);
  const cap = y <= 3300 ? 74 : y <= 7000 ? Math.max(66, 74 - (y - 3300) * 0.008) : y <= 12000 ? Math.max(50, 66 - (y - 7000) / 2) : Math.max(20, 50 - (y - 12000) / 2);
  // 표준세액공제와 건강·고용보험 특별공제 중 유리한 쪽
  const tax = ([[0, 13], [others, 0]] as const).map(([special, standard]) => {
    const t = income(Math.max(0, y - deduct - 150 - pension - special));
    return Math.max(0, t - Math.min(cap, t <= 130 ? t * 0.55 : 71.5 + (t - 130) * 0.3) - standard) * 1.1;
  });
  near(takeHomePay(y).net, (y - pension - others - Math.min(...tax)) / 12, { y });
}));

test('대출 한도: LTV·총액·스트레스 DSR', () => many(3000, () => {
  const region = pick<Region>(['regulated', 'metro', 'local']);
  const owner = pick<OwnerStatus>(['firstTime', 'noHome', 'oneHomeDispose']);
  const rateType = pick<RateType>(['variable', 'mixed', 'periodic', 'fixed']);
  const lender = pick(['bank', 'nonBank'] as const);
  const x = { region, owner, rateType, lender, price: pick([int(10000, 300000), 150000, 250000]), annualIncome: int(1500, 30000), ratePct: real(2, 7), termYears: pick([10, 20, 30, 40]), creditBalance: pick([0, int(100, 30000)]), creditRatePct: real(3, 9), otherAnnualDebt: pick([0, int(0, 2000)]) };
  const stress = region === 'local' ? { variable: 0.75, mixed: 0.45, periodic: 0.225, fixed: 0 }[rateType] : { variable: 3, mixed: 2.4, periodic: 1.2, fixed: 0 }[rateType];
  // 신용대출: 원금은 5년에 나눠, 이자는 잔액 전체에 (1억 넘으면 스트레스 1.5%p)
  const credit = x.creditBalance / 5 + (x.creditBalance * (x.creditRatePct + (x.creditBalance > 10000 ? 1.5 : 0))) / 100;
  const room = Math.max(0, x.annualIncome * (lender === 'bank' ? 0.4 : 0.5) - x.otherAnnualDebt - credit) / 12;
  const dsr = room / payment(1, x.ratePct + stress, Math.min(x.termYears, region === 'local' ? 40 : 30) * 12);
  const ltv = (x.price * { regulated: owner === 'firstTime' ? 70 : 40, metro: 70, local: owner === 'firstTime' ? 80 : 70 }[region]) / 100;
  const cap = region === 'local' ? Infinity : x.price <= 150000 ? 60000 : x.price <= 250000 ? 40000 : 20000;
  near(calcLoanLimit(x, R).loan, Math.floor(Math.min(ltv, cap, dsr) / 100 + 1e-9) * 100, x);
}));

test('최대 매매가는 100만 원씩 전부 넣어 본 것과 같다 (대출 내림 때문에 한 칸까지 차이)', () => many(120, () => {
  const x = { region: pick<Region>(['regulated', 'metro', 'local']), owner: pick<OwnerStatus>(['firstTime', 'noHome']), cash: int(1000, 100000), annualIncome: pick([0, int(1000, 30000)]), ratePct: real(2, 7), termYears: 30, rateType: 'mixed' as const, lender: 'bank' as const, creditBalance: 0, creditRatePct: 0, otherAnnualDebt: 0, over85: rand() < 0.5 };
  const best = maxAffordablePrice(x, R);
  let p = Math.floor((best.price * 1.6 + 20000) / 100) * 100;
  while (p > 0 && calcPurchase({ ...x, price: p }, R).cashGap < 0) p -= 100;
  expect(best.cashGap).toBeGreaterThanOrEqual(0);
  near(best.price, p, x, 100);
}));

test('상환: 원금균등 이자 공식, 중도상환은 한 달씩 굴린 것과 같다', () => many(300, () => {
  const loan = int(3000, 80000);
  const ratePct = real(1, 9);
  const termYears = int(5, 40);
  const n = termYears * 12;
  near(amortize(loan, ratePct, termYears, 'equalPrincipal').totalInterest, (loan * ratePct * (n + 1)) / 2400, { loan, ratePct, termYears }, 0.5);
  const extraMonthly = pick([0, int(1, 300)]);
  const lumpSum = pick([0, int(100, loan)]);
  const lumpYear = int(1, 5);
  const monthly = payment(loan, ratePct, n);
  let left = loan;
  let interest = 0;
  let months = 0;
  let fees = 0;
  let free = 0;
  const feePct = pick([0, real(0.3, 1.4)]);
  const freePct = pick([0, 10]);
  while (left > 1e-6 && months < n) {
    // 해마다 원금의 freePct%까지는 수수료가 없다 (못 쓴 몫은 넘어가지 않는다)
    if (months % 12 === 0) free = (loan * freePct) / 100;
    months++;
    const i = (left * ratePct) / 1200;
    interest += i;
    left -= Math.min(left, monthly - i);
    const more = Math.min(left, extraMonthly + (months === lumpYear * 12 ? lumpSum : 0));
    left -= more;
    if (months < 36) fees += (((Math.max(0, more - free) * feePct) / 100) * (36 - months)) / 36;
    free = Math.max(0, free - more);
  }
  const got = prepay({ loan, ratePct, termYears, extraMonthly, lumpSum, lumpYear, feePct, feeYears: 3, freePctPerYear: freePct });
  expect(got.months).toBe(months);
  near(got.fees, fees, { loan, extraMonthly, lumpSum, lumpYear, feePct, freePct });
  near(got.totalInterest, interest, { loan, ratePct, termYears, extraMonthly, lumpSum, lumpYear }, 0.5);
}));

test("금리 +2%p: 첫 화면·준비 점검·한 달 살림(calcPurchase)과 '금리가 바뀌면' 표가 같은 값이다", () => many(300, () => {
  const rateType = pick<RateType>(['variable', 'mixed', 'periodic', 'fixed']);
  const x = { region: 'metro' as const, owner: 'noHome' as const, price: int(20000, 120000), cash: 30000, annualIncome: int(3000, 20000), ratePct: real(0, 7), termYears: pick([10, 20, 30, 40]), rateType, lender: 'bank' as const, creditBalance: 0, creditRatePct: 0, otherAnnualDebt: 0, over85: false };
  const r = calcPurchase(x, R);
  near(r.monthlyPaymentPlus2, rateShock(r.loan, x.ratePct, r.termYears, rateType, x.annualIncome).rows.find((k) => k.deltaPct === 2)!.monthly, x);
  // 한 달씩 갚아 5년 뒤 남은 원금에 새 금리를 매긴 값
  let left = r.loan;
  const months = r.termYears * 12;
  const wait = rateType === 'variable' ? 0 : 60;
  const pay = payment(r.loan, x.ratePct, months);
  for (let m = 0; m < wait; m++) left -= pay - (left * x.ratePct) / 1200;
  near(r.monthlyPaymentPlus2, rateType === 'fixed' ? pay : payment(left, x.ratePct + 2, months - wait), x);
  near(monthlyAfterRateChange(r.loan, x.ratePct, r.termYears, rateType, 0), pay, x);
  // '금리가 n%까지 오르면 월소득의 40%': 그 금리를 넣으면 딱 40%다
  const shock = rateShock(r.loan, x.ratePct, r.termYears, rateType, x.annualIncome);
  expect(shock.rows.map((k) => k.ratePct)).toEqual(shock.rows.map((k) => Math.max(0, x.ratePct + k.deltaPct)));
  const at = (pct: number) => (payment(left, pct, months - wait) * 1200) / x.annualIncome;
  if (rateType !== 'fixed' && r.loan > 0 && months > wait) {
    if (shock.maxRatePct === null) expect(at(29.9)).toBeLessThan(40);
    else if (shock.maxRatePct > 0) near(at(shock.maxRatePct), 40, x);
  }
}));

test('매수 vs 주식: 닫힌 식(넣은 돈마다의 미래가치 합)과 계좌별 세금', () => many(400, () => {
  const x = { region: 'metro' as const, owner: 'noHome' as const, price: int(20000, 110000), cash: 0, annualIncome: int(3000, 20000), ratePct: real(2.5, 6.5), termYears: 30, rateType: 'fixed' as const, lender: 'bank' as const, creditBalance: 0, creditRatePct: 0, otherAnnualDebt: 0, over85: false };
  const r = calcPurchase(x, R);
  const years = int(1, 12);
  const s = real(0, 12);
  const deposit = int(0, 60000);
  const account = pick(['domestic', 'overseas', 'isa'] as const);
  const spare = pick([0, int(1, 3000), int(3000, 30000)]);
  const cash = r.cashNeeded + spare + deposit;
  const got = buyVsInvest(r, { years, priceGrowthPct: 0, stockReturnPct: s, account, cash, ratePct: x.ratePct, deposit, monthlyRent: 0, jeonseLoanRatePct: 4, rentGrowthPct: 0, extraMonthlyCost: 0, adjustedAtPurchase: false, monthlyBudget: 0 });
  // 전세로 살며 매달 (원리금 + 보유세)만큼 넣는다. 전세금은 내 돈이라 이자가 없다
  const lease = deposit < 5000 ? Math.min(deposit * 0.005, 20) : deposit < 10000 ? Math.min(deposit * 0.004, 30) : deposit < 60000 ? deposit * 0.003 : deposit * 0.004;
  const pay = payment(r.loan, x.ratePct, 360);
  const months = years * 12;
  const grow = (m: number) => (1 + s / 100) ** ((months - m) / 12);
  const flows: Array<[number, number]> = [[0, cash - lease * 1.1 - deposit]];
  for (let m = 0; m < months; m++) flows.push([m, pay + holdingTax(x.price, undefined, TAX_2026, { resident: true, holdYears: Math.floor(m / 12) }).total / 12]);
  // ISA는 해마다 2,000만씩 쌓이는 한도(총 1억)까지, 넘는 돈은 해외주식 계좌로
  let isaPaid = 0;
  const box = { isa: [0, 0], other: [0, 0] };
  for (const [m, won] of flows) {
    const room = account === 'isa' ? Math.max(0, Math.min(10000, 2000 * (Math.floor(m / 12) + 1)) - isaPaid) : 0;
    const a = Math.min(won, room);
    isaPaid += a;
    box.isa[0]! += a * grow(m); box.isa[1]! += a;
    box.other[0]! += (won - a) * grow(m); box.other[1]! += won - a;
  }
  // 4년마다 새 계약의 중개보수를 주식에서 꺼내면 원금도 줄어, 그 전까지만 세금을 맞춰 본다
  const tax = Math.max(0, box.isa[0]! - box.isa[1]! - 200) * 0.099 + (account === 'domestic' ? 0 : Math.max(0, box.other[0]! - box.other[1]! - 250) * 0.22);
  const ctx = { x, years, s, deposit, account, spare };
  if (years <= 4) {
    near(got.invest.stockValue, box.isa[0]! + box.other[0]!, ctx, 0.5);
    near(got.invest.stockTax, tax, ctx, 0.5);
  }
  // 산 쪽은 남은 현금만 굴린다
  const isa = account === 'isa' ? Math.min(2000, spare + deposit) : 0;
  const rest = spare + deposit - isa;
  const gain = grow(0) - 1;
  near(got.buy.stockTax, Math.max(0, isa * gain - 200) * 0.099 + (account === 'domestic' ? 0 : Math.max(0, rest * gain - 250) * 0.22), ctx, 0.5);
}));

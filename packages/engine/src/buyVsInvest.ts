import { amortize } from './amortization';
import { leaseBrokerageFee } from './costs';
import { INVEST_TAX, type InvestAccount } from './rules/invest';
import { TAX_2026, type TaxRules } from './rules/tax';
import { capitalGainsOnSale, holdingTax } from './tax';
import type { PurchaseResult } from './types';
import { mortgageRefund, tenantRefund, type YearEndProfile } from './yearEnd';

export interface BuyVsInvestInput {
  /** 비교 기간 (년) */
  years: number;
  /** 집값 연 상승률 (%) — 사용자가 정한다 */
  priceGrowthPct: number;
  /** 주식 연 수익률 (%, 배당 재투자 포함) — 사용자가 정한다 */
  stockReturnPct: number;
  /** 주식 계좌 (세금이 다르다) */
  account: InvestAccount;
  /** 보유 현금 */
  cash: number;
  /** 매수 대출 금리 (%) */
  ratePct: number;
  /** 집을 안 사면 사는 곳: 보증금 (전세면 전세금) */
  deposit: number;
  /** 월세 (전세면 0) */
  monthlyRent: number;
  /** 보증금 중 내 돈으로 못 내는 만큼 빌리는 전세대출 금리 (%) */
  jeonseLoanRatePct: number;
  /** 보증금·월세 연 상승률 (%). 2년마다 재계약한다고 본다 */
  rentGrowthPct: number;
  /** 매수 쪽 월 관리비·수선비 증가분 (전월세보다 더 드는 만큼) */
  extraMonthlyCost: number;
  /** 취득 당시 조정대상지역 (양도세 비과세 요건) */
  adjustedAtPurchase: boolean;
  /**
   * 매달 주거비와 저축에 쓸 수 있는 돈 (두 쪽 같다). 주거비(원리금·보유세·관리비 / 월세·전세대출 이자)를 내고 남는 돈을 주식에 넣는다.
   * 주거비가 더 크면 주식에서 꺼내 낸다. 없거나 0이면 두 쪽 주거비 중 큰 쪽에 맞춘다 (덜 내는 쪽만 차이를 넣는다).
   */
  monthlyBudget?: number;
  /** 매달 쓸 수 있는 돈의 연 증가율 (%, 해마다 한 번) */
  budgetGrowthPct?: number;
  /** 공시가격 ÷ 시세 (%). 없으면 세금 규칙의 기본값 */
  assessedRatioPct?: number;
  /** 연말정산 공제를 반영할 때의 가구·집 조건 (없으면 반영 안 함). 해마다 돌려받은 돈은 주식에 넣는다 */
  yearEnd?: YearEndProfile;
}

export interface BuyVsInvestPoint {
  year: number;
  /** 그 해 말에 집을 팔았다고 볼 때 매수 쪽 순자산 (세후) */
  buy: number;
  /** 주식 쪽 순자산 (세후, 보증금 돌려받고 전세대출 갚은 뒤) */
  invest: number;
}

export interface BuyVsInvestSide {
  /** N년 뒤 순자산 (세후) */
  net: number;
  /** 주식에 넣은 원금 합계 */
  stockIn: number;
  /** 주식 평가액 (세전) */
  stockValue: number;
  stockTax: number;
  /** ISA 한도를 넘어 일반 계좌로 넣은 돈 (ISA가 아니면 0) */
  overflowIn: number;
}

export interface BuyVsInvestResult {
  /** 집을 사기에 현금이 모자라면 그 금액 (0이면 살 수 있음) */
  shortfall: number;
  buy: BuyVsInvestSide & {
    salePrice: number;
    loanLeft: number;
    interestPaid: number;
    holdingTaxPaid: number;
    /** 주담대 이자 소득공제로 돌려받은 세금 합계 */
    refund: number;
    /** 팔 때 양도세 + 매도 중개보수 */
    saleCost: number;
    /** 취득세·중개보수 등 처음 비용 */
    oneTime: number;
  };
  invest: BuyVsInvestSide & {
    rentPaid: number;
    loanInterest: number;
    /** 전세대출 소득공제·월세 세액공제로 돌려받은 세금 합계 */
    refund: number;
    /** 임대차 중개보수 합계 */
    brokerage: number;
    depositBack: number;
    jeonseLoan: number;
  };
  /** 매수 순자산 − 주식 순자산 (양수면 매수가 유리) */
  buyAdvantage: number;
  points: BuyVsInvestPoint[];
  /** 매수가 처음으로 앞서는 해 (없으면 null, 처음부터면 0) */
  crossYear: number | null;
  /** 첫 달 주거비 (매수: 원리금·보유세·관리비, 주식: 월세·전세대출 이자) */
  firstMonth: { buy: number; invest: number };
}

function stockTax(account: InvestAccount, value: number, invested: number, t = INVEST_TAX): number {
  const gain = Math.max(0, value - invested);
  if (account === 'domestic') return (gain * t.domestic.ratePct) / 100;
  if (account === 'isa') return (Math.max(0, gain - t.isa.exempt) * t.isa.ratePct) / 100;
  return (Math.max(0, gain - t.overseas.deduction) * t.overseas.ratePct) / 100;
}

type Snap = { buy: BuyVsInvestResult['buy']; invest: BuyVsInvestResult['invest'] };

/**
 * 주식 계좌. ISA면 납입 한도(연 2,000만, 못 채운 한도 이월, 총 1억) 안은 ISA로, 넘는 돈은 일반 계좌로 넣는다.
 * 꺼낼 때는 일반 계좌부터, 원금은 꺼낸 비율만큼 줄인다.
 */
class Portfolio {
  /** realized: 중간에 꺼낸 돈 중 이익 부분 (마지막에 남은 이익과 합쳐 세금을 매긴다) */
  isa = { value: 0, in: 0, realized: 0 };
  over = { value: 0, in: 0, realized: 0 };
  /** ISA에 넣은 돈 합계 (꺼내도 한도는 돌아오지 않는다) */
  private isaPaid = 0;
  constructor(private account: InvestAccount, private t = INVEST_TAX) {}
  get value() {
    return this.isa.value + this.over.value;
  }
  get in() {
    return this.isa.in + this.over.in;
  }
  /** month: 0부터 센 달 (그 해까지 쌓인 연 한도를 쓴다) */
  add(amount: number, month: number) {
    if (amount <= 0) return;
    let toIsa = 0;
    if (this.account === 'isa') {
      const allowed = Math.min(this.t.isa.totalLimit, this.t.isa.annualLimit * (Math.floor(month / 12) + 1));
      toIsa = Math.max(0, Math.min(amount, allowed - this.isaPaid));
      this.isaPaid += toIsa;
    }
    this.isa.value += toIsa;
    this.isa.in += toIsa;
    this.over.value += amount - toIsa;
    this.over.in += amount - toIsa;
  }
  /** 꺼낸 금액을 돌려준다 (모자라면 있는 만큼) */
  take(amount: number): number {
    let left = Math.max(0, amount);
    for (const b of [this.over, this.isa]) {
      if (left <= 0 || b.value <= 0) continue;
      const x = Math.min(left, b.value);
      // 꺼낸 돈 중 이익 부분은 실현 이익으로 남긴다 (꺼냈다고 세금을 피하지 않게)
      b.realized += Math.max(0, x * (1 - b.in / b.value));
      b.in *= 1 - x / b.value;
      b.value -= x;
      left -= x;
    }
    return amount - left;
  }
  grow(rate: number) {
    this.isa.value *= 1 + rate;
    this.over.value *= 1 + rate;
  }
  /** 마지막에 판다고 볼 때 세금 */
  tax(): number {
    // 남은 평가 이익 + 중간에 꺼낸 이익 (원금을 그만큼 줄여 넘긴다)
    const t = (acc: InvestAccount, b: { value: number; in: number; realized: number }) => stockTax(acc, b.value + b.realized, b.in, this.t);
    if (this.account === 'isa') return t('isa', this.isa) + t('overseas', this.over);
    return t(this.account, this.over);
  }
  /** ISA 한도를 넘어 일반 계좌로 간 돈 */
  get overflowIn() {
    return this.account === 'isa' ? this.over.in : 0;
  }
}

/** 세금 규칙: 하나로 고정하거나, 산 지 m개월 뒤에 팔 때와 k번째(0부터) 보유세의 규칙을 따로 준다 (해마다 바뀌는 법을 따라간다) */
export type TaxRulesAt = TaxRules | { sale: (monthsAfter: number) => TaxRules; holding: (year: number) => TaxRules };

/** years년 동안 매달 시뮬레이션하고, 해마다 말에 두 쪽의 세후 순자산(그때 판다고 볼 때)을 남긴다 */
function simulate(r: PurchaseResult, i: BuyVsInvestInput, years: number, taxRules: TaxRulesAt): Snap[] & { firstMonth: { buy: number; invest: number } } {
  const months = Math.max(0, Math.round(years * 12));
  // −100% 아래는 계산이 안 되니 막는다
  const mr = Math.pow(1 + Math.max(-99, i.stockReturnPct) / 100, 1 / 12) - 1;
  const a = amortize(r.loan, i.ratePct, r.termYears, 'equalPayment');
  const oneTime = r.costs.total - r.costs.moving + r.middleInterest; // 이사 비용은 양쪽 다 든다

  // 처음: 매수 쪽은 남는 현금을, 주식 쪽은 보증금·중개보수·이사 비용을 내고 남는 현금을 주식에 넣는다
  const buyP = new Portfolio(i.account);
  buyP.add(Math.max(0, i.cash - r.cashNeeded), 0);
  let deposit = Math.max(0, i.deposit);
  let rent = Math.max(0, i.monthlyRent);
  let brokerage = leaseBrokerageFee(deposit, rent);
  // 중개보수·이사 비용을 먼저 내고, 남는 현금으로 보증금을 낸 뒤 나머지를 주식에 (보증금이 모자라면 전세대출)
  const available = i.cash - brokerage - r.costs.moving;
  const ownDeposit = Math.min(deposit, Math.max(0, available));
  let jeonseLoan = Math.max(0, deposit - ownDeposit) + Math.max(0, -available);
  const invP = new Portfolio(i.account);
  invP.add(Math.max(0, available - ownDeposit), 0);
  let interestPaid = 0;
  let holdingTaxPaid = 0;
  let rentPaid = 0;
  let loanInterest = 0;
  let principalPaid = 0;
  const budget = Math.max(0, i.monthlyBudget ?? 0);
  /** 주거비가 쓸 수 있는 돈보다 커서 주식으로도 못 메운 돈 (순자산에서 뺀다) */
  let buyDebt = 0;
  let invDebt = 0;
  let buyRefund = 0;
  let invRefund = 0;
  /** 이번 해에 낸 월세·전세대출 이자 (연말정산용) */
  let yearRent = 0;
  let yearLoanInterest = 0;
  let firstMonth = { buy: 0, invest: 0 };
  const priceAt = (m: number) => r.price * Math.pow(1 + Math.max(-99, i.priceGrowthPct) / 100, m / 12);
  // 빚(주거비를 주식으로도 못 메운 돈)은 대출 금리 중 높은 쪽으로 이자가 붙고, 남는 돈이 생기면 먼저 갚는다
  const debtRate = Math.max(i.ratePct, i.jeonseLoanRatePct) / 100 / 12;
  // 보유세는 해마다 그 해 집값으로 한 번 계산한다 (들어가 사는 집이라 실거주 공제, 5년째부터 장기보유 공제. 나이는 모르니 고령자 공제는 뺀다)
  let ht = 0;
  const { sale: saleRules, holding: holdingRules } = 'sale' in taxRules ? taxRules : { sale: () => taxRules, holding: () => taxRules };

  const snap = (m: number): Snap => {
    const n = m / 12;
    const loanLeft = Math.max(0, r.loan - principalPaid);
    const salePrice = priceAt(m);
    // 인테리어비는 샷시·확장 같은 공사만 취득가에 들어가는데 나눌 수 없어 빼고 본다 (도배·장판은 안 된다)
    const sale = capitalGainsOnSale(
      { salePrice, acquisitionCost: r.price + oneTime - r.costs.interior - r.middleInterest, holdYears: n, resideYears: n, adjustedAtPurchase: i.adjustedAtPurchase, loanBalance: loanLeft },
      saleRules(m),
    );
    const buyTax = buyP.tax();
    const invTax = invP.tax();
    return {
      buy: { net: sale.netProceeds + buyP.value - buyTax - buyDebt, stockIn: buyP.in, stockValue: buyP.value, stockTax: buyTax, overflowIn: buyP.overflowIn, salePrice, loanLeft, interestPaid, holdingTaxPaid, refund: buyRefund, saleCost: sale.totalTax + sale.sellBrokerage, oneTime },
      invest: { net: invP.value - invTax + deposit - jeonseLoan - invDebt, stockIn: invP.in, stockValue: invP.value, stockTax: invTax, overflowIn: invP.overflowIn, rentPaid, loanInterest, refund: invRefund, brokerage, depositBack: deposit, jeonseLoan },
    };
  };
  const out: Snap[] = [snap(0)];

  for (let m = 0; m < months; m++) {
    const yi = Math.floor(m / 12);
    if (m % 12 === 0) ht = holdingTax(priceAt(m), i.assessedRatioPct, holdingRules(yi), { resident: true, holdYears: yi }).total / 12;
    // 2년마다 재계약: 보증금·월세를 올리고, 늘어난 보증금은 주식에서 꺼내 낸다 (모자라면 전세대출)
    if (m > 0 && m % 24 === 0) {
      const g = Math.pow(1 + Math.max(-99, i.rentGrowthPct) / 100, 2);
      const change = deposit * (g - 1);
      deposit += change;
      rent *= g;
      if (change >= 0) {
        const fromStock = invP.take(change);
        jeonseLoan += change - fromStock;
      } else {
        // 보증금이 내리면 돌려받은 돈으로 전세대출부터 갚고 남으면 주식에
        const back = -change;
        const repay = Math.min(jeonseLoan, back);
        jeonseLoan -= repay;
        invP.add(back - repay, m);
      }
      // 4년마다 새로 계약해 중개보수 (2년 + 계약갱신 2년). 주식으로 못 내면 빚
      if (m % 48 === 0) {
        const fee = leaseBrokerageFee(deposit, rent);
        brokerage += fee;
        invDebt += fee - invP.take(fee);
      }
    }
    const y = a.years[yi];
    const pay = y ? (y.principal + y.interest) / 12 : 0;
    if (y) {
      interestPaid += y.interest / 12;
      principalPaid += y.principal / 12;
    }
    holdingTaxPaid += ht;
    const buyOut = pay + ht + i.extraMonthlyCost;
    const li = (jeonseLoan * i.jeonseLoanRatePct) / 100 / 12;
    loanInterest += li;
    rentPaid += rent;
    yearRent += rent;
    yearLoanInterest += li;
    const invOut = rent + li;
    if (m === 0) firstMonth = { buy: buyOut, invest: invOut };
    if (budget > 0) {
      // 두 쪽 다 같은 돈에서 주거비를 내고 남는 돈을 주식에 넣는다 (모자라면 주식에서 꺼내고, 그래도 모자라면 빚)
      const b = budget * Math.pow(1 + (i.budgetGrowthPct ?? 0) / 100, yi);
      for (const [p, out, side] of [[buyP, buyOut, 'buy'], [invP, invOut, 'invest']] as const) {
        let left = b - out;
        let debt = side === 'buy' ? buyDebt : invDebt;
        if (left >= 0) {
          const repay = Math.min(debt, left);
          debt -= repay;
          left -= repay;
          p.add(left, m);
        } else debt += -left - p.take(-left);
        if (side === 'buy') buyDebt = debt;
        else invDebt = debt;
      }
    } else {
      // 매달 같은 돈을 쓴다: 덜 내는 쪽이 그 차이를 주식에 넣는다
      const diff = buyOut - invOut;
      if (diff > 0) {
        invP.add(diff, m);
      } else {
        buyP.add(-diff, m);
      }
    }
    buyP.grow(mr);
    invP.grow(mr);
    buyDebt *= 1 + debtRate;
    invDebt *= 1 + debtRate;
    if ((m + 1) % 12 === 0) {
      if (i.yearEnd) {
        // 돌려받은 세금은 밀린 빚부터 갚고 남으면 주식에 넣는다
        const b = mortgageRefund(i.yearEnd, y?.interest ?? 0);
        const t = tenantRefund(i.yearEnd, { yearRent, yearLoanPayment: yearLoanInterest });
        buyRefund += b;
        invRefund += t;
        buyP.add(Math.max(0, b - buyDebt), m);
        buyDebt = Math.max(0, buyDebt - b);
        invP.add(Math.max(0, t - invDebt), m);
        invDebt = Math.max(0, invDebt - t);
      }
      yearRent = 0;
      yearLoanInterest = 0;
      out.push(snap(m + 1));
    }
  }
  return Object.assign(out, { firstMonth });
}

/**
 * 같은 현금으로 ① 집을 사거나 ② 전월세로 살며 주식에 넣을 때 N년 뒤 세후 순자산.
 * 매달 쓰는 돈을 같게 맞춘다: 대출 원리금·보유세·관리비(매수)와 월세·전세대출 이자(주식) 중 덜 내는 쪽이 차이를 주식에 넣는다.
 * 매수 쪽은 N년 뒤 판다고 보고 양도세·매도 중개보수를 뺀다 (1주택 비과세 요건은 거주 기간 = 비교 기간으로 본다).
 */
export function buyVsInvest(r: PurchaseResult, i: BuyVsInvestInput, taxRules: TaxRulesAt = TAX_2026): BuyVsInvestResult {
  const years = Number.isFinite(i.years) ? Math.max(1, Math.min(40, Math.round(i.years))) : 10;
  const snaps = simulate(r, i, years, taxRules);
  const end = snaps[years]!;
  const points = snaps.map((s, y) => ({ year: y, buy: s.buy.net, invest: s.invest.net }));
  // 매수가 앞선 뒤 끝까지 앞서는 첫 해 (중간에 잠깐 앞섰다 다시 뒤지면 세지 않는다). 0년은 취득 비용만큼 늘 뒤지니 1년째부터
  let crossIdx = -1;
  for (let k = points.length - 1; k >= 1 && points[k]!.buy >= points[k]!.invest; k--) crossIdx = k;
  return {
    shortfall: r.cashNeeded - i.cash < 0.5 ? 0 : r.cashNeeded - i.cash,
    buy: end.buy,
    invest: end.invest,
    buyAdvantage: end.buy.net - end.invest.net,
    points,
    crossYear: crossIdx === -1 ? null : crossIdx,
    firstMonth: snaps.firstMonth,
  };
}

/**
 * 두 쪽이 같아지는 값 (이분 탐색). key 수익률을 lo~hi에서 찾고, 범위 안에 없으면 null.
 * buyAbove: 그 값보다 높을 때 매수가 유리한지 (매수 쪽도 주식을 가지므로 주식 수익률이 높을수록 매수가 유리할 수도 있다)
 */
export function buyVsInvestBreakEven(r: PurchaseResult, i: BuyVsInvestInput, key: 'priceGrowthPct' | 'stockReturnPct', taxRules: TaxRulesAt = TAX_2026, lo = -10, hi = 30): { at: number; buyAbove: boolean } | null {
  const adv = (v: number) => buyVsInvest(r, { ...i, [key]: v }, taxRules).buyAdvantage;
  let a = lo;
  let b = hi;
  const fa = adv(a);
  const fb = adv(b);
  if (fa === 0 || Math.sign(fa) === Math.sign(fb)) return null;
  for (let k = 0; k < 40; k++) {
    const m = (a + b) / 2;
    if (Math.sign(adv(m)) === Math.sign(fa)) a = m;
    else b = m;
  }
  return { at: Math.round(((a + b) / 2) * 10) / 10, buyAbove: fb > fa };
}

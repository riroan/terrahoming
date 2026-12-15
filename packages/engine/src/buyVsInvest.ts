import { amortize } from './amortization';
import { leaseBrokerageFee } from './costs';
import { INVEST_TAX, type InvestAccount } from './rules/invest';
import { TAX_2026, type TaxRules } from './rules/tax';
import { capitalGainsOnSale, holdingTax } from './tax';
import type { PurchaseResult } from './types';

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
    /** 팔 때 양도세 + 매도 중개보수 */
    saleCost: number;
    /** 취득세·중개보수 등 처음 비용 */
    oneTime: number;
  };
  invest: BuyVsInvestSide & {
    rentPaid: number;
    loanInterest: number;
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
  isa = { value: 0, in: 0 };
  over = { value: 0, in: 0 };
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
    if (this.account === 'isa') return stockTax('isa', this.isa.value, this.isa.in, this.t) + stockTax('overseas', this.over.value, this.over.in, this.t);
    return stockTax(this.account, this.over.value, this.over.in, this.t);
  }
  /** ISA 한도를 넘어 일반 계좌로 간 돈 */
  get overflowIn() {
    return this.account === 'isa' ? this.over.in : 0;
  }
}

/** years년 동안 매달 시뮬레이션하고, 해마다 말에 두 쪽의 세후 순자산(그때 판다고 볼 때)을 남긴다 */
function simulate(r: PurchaseResult, i: BuyVsInvestInput, years: number, taxRules: TaxRules): Snap[] {
  const months = Math.max(0, Math.round(years * 12));
  const mr = Math.pow(1 + i.stockReturnPct / 100, 1 / 12) - 1;
  const a = amortize(r.loan, i.ratePct, r.termYears, 'equalPayment');
  const oneTime = r.costs.total - r.costs.moving; // 이사 비용은 양쪽 다 든다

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
  const priceAt = (m: number) => r.price * Math.pow(1 + i.priceGrowthPct / 100, m / 12);
  // 보유세는 해마다 그 해 집값으로 한 번 계산한다
  let ht = 0;

  const snap = (m: number): Snap => {
    const n = m / 12;
    const loanLeft = Math.max(0, r.loan - principalPaid);
    const salePrice = priceAt(m);
    const sale = capitalGainsOnSale(
      { salePrice, acquisitionCost: r.price + oneTime, holdYears: n, resideYears: n, adjustedAtPurchase: i.adjustedAtPurchase, loanBalance: loanLeft },
      taxRules,
    );
    const buyTax = buyP.tax();
    const invTax = invP.tax();
    return {
      buy: { net: sale.netProceeds + buyP.value - buyTax, stockIn: buyP.in, stockValue: buyP.value, stockTax: buyTax, overflowIn: buyP.overflowIn, salePrice, loanLeft, interestPaid, holdingTaxPaid, saleCost: sale.totalTax + sale.sellBrokerage, oneTime },
      invest: { net: invP.value - invTax + deposit - jeonseLoan, stockIn: invP.in, stockValue: invP.value, stockTax: invTax, overflowIn: invP.overflowIn, rentPaid, loanInterest, brokerage, depositBack: deposit, jeonseLoan },
    };
  };
  const out: Snap[] = [snap(0)];

  for (let m = 0; m < months; m++) {
    const yi = Math.floor(m / 12);
    if (m % 12 === 0) ht = holdingTax(priceAt(m), undefined, taxRules).total / 12;
    // 2년마다 재계약: 보증금·월세를 올리고, 늘어난 보증금은 주식에서 꺼내 낸다 (모자라면 전세대출)
    if (m > 0 && m % 24 === 0) {
      const g = Math.pow(1 + i.rentGrowthPct / 100, 2);
      const more = Math.max(0, deposit * (g - 1));
      deposit += more;
      rent *= g;
      const fromStock = invP.take(more);
      jeonseLoan += more - fromStock;
      // 4년마다 새로 계약해 중개보수 (2년 + 계약갱신 2년)
      if (m % 48 === 0) {
        brokerage += invP.take(leaseBrokerageFee(deposit, rent));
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
    const invOut = rent + li;
    // 매달 같은 돈을 쓴다: 덜 내는 쪽이 그 차이를 주식에 넣는다
    const diff = buyOut - invOut;
    if (diff > 0) {
      invP.add(diff, m);
    } else {
      buyP.add(-diff, m);
    }
    buyP.grow(mr);
    invP.grow(mr);
    if ((m + 1) % 12 === 0) out.push(snap(m + 1));
  }
  return out;
}

/**
 * 같은 현금으로 ① 집을 사거나 ② 전월세로 살며 주식에 넣을 때 N년 뒤 세후 순자산.
 * 매달 쓰는 돈을 같게 맞춘다: 대출 원리금·보유세·관리비(매수)와 월세·전세대출 이자(주식) 중 덜 내는 쪽이 차이를 주식에 넣는다.
 * 매수 쪽은 N년 뒤 판다고 보고 양도세·매도 중개보수를 뺀다 (1주택 비과세 요건은 거주 기간 = 비교 기간으로 본다).
 */
export function buyVsInvest(r: PurchaseResult, i: BuyVsInvestInput, taxRules: TaxRules = TAX_2026): BuyVsInvestResult {
  const years = Math.max(1, Math.min(40, Math.round(i.years)));
  const snaps = simulate(r, i, years, taxRules);
  const end = snaps[years]!;
  const points = snaps.map((s, y) => ({ year: y, buy: s.buy.net, invest: s.invest.net }));
  // 0년(사자마자 판다)은 취득 비용만큼 늘 뒤지니 1년째부터 본다
  const crossIdx = points.findIndex((p) => p.year > 0 && p.buy >= p.invest);
  return {
    shortfall: Math.max(0, r.cashNeeded - i.cash),
    buy: end.buy,
    invest: end.invest,
    buyAdvantage: end.buy.net - end.invest.net,
    points,
    crossYear: crossIdx === -1 ? null : crossIdx,
  };
}

/** 두 쪽이 같아지는 값 (이분 탐색). key 수익률을 lo~hi에서 찾고, 범위 안에 없으면 null */
export function buyVsInvestBreakEven(r: PurchaseResult, i: BuyVsInvestInput, key: 'priceGrowthPct' | 'stockReturnPct', taxRules: TaxRules = TAX_2026, lo = -10, hi = 30): number | null {
  const adv = (v: number) => buyVsInvest(r, { ...i, [key]: v }, taxRules).buyAdvantage;
  let a = lo;
  let b = hi;
  const fa = adv(a);
  const fb = adv(b);
  if (fa === 0) return a;
  if (Math.sign(fa) === Math.sign(fb)) return null;
  for (let k = 0; k < 40; k++) {
    const m = (a + b) / 2;
    if (Math.sign(adv(m)) === Math.sign(fa)) a = m;
    else b = m;
  }
  return Math.round(((a + b) / 2) * 10) / 10;
}

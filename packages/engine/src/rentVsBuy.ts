import { amortize } from './amortization';
import { leaseBrokerageFee } from './costs';
import { annualPayment } from './loan';
import type { PurchaseResult } from './types';
import { mortgageRefund, tenantRefund, type YearEndProfile } from './yearEnd';

export interface RentVsBuyInput {
  /** 비교 기간 (년) */
  years: number;
  /** 집값 연 상승률 (%) */
  priceGrowthPct: number;
  /** 내 돈을 다른 곳에 굴렸을 때 연 수익률, 즉 기회비용 (%) */
  opportunityPct: number;
  /** 전세 보증금 */
  deposit: number;
  /** 전세대출 금리 (%) */
  jeonseLoanRatePct: number;
  /** 보유 현금 (전세 보증금 중 내 돈으로 낼 수 있는 한도) */
  cash: number;
  /** 새로 구하지 않고 지금 사는 집에 계속 산다: 그 보증금에 든 내 돈. 첫 4년은 중개보수가 없다 */
  stayingWith?: number;
  /** 매수 시 연 보유세. 함수면 k번째 해(0부터)의 그때 집값으로 구한다 (해마다 규칙과 집값이 달라서) */
  annualHoldingTax: number | ((year: number, price: number) => number);
  /** 매수 시 월 관리비 (전세도 관리비는 내므로 차이만 넣는다. 기본 0) */
  extraMonthlyCost: number;
  /** 매수 대출 금리 (%) */
  ratePct: number;
  /** 월세 (만원/월). 0이나 없으면 전세 */
  monthlyRent?: number;
  /** 전세보증보험 연 보증료율 (% / 보증금). 0이나 없으면 가입 안 함. HUG는 연 0.097~0.211% (2025.3.31 개편) */
  depositInsurancePct?: number;
  /** 연말정산 공제를 반영할 때의 가구·집 조건 (없으면 반영 안 함) */
  yearEnd?: YearEndProfile;
}

export interface RentVsBuyResult {
  buy: {
    interest: number;
    holdingTax: number;
    extra: number;
    /** 취득세·중개보수·법무비 (한 번) */
    oneTime: number;
    /** 집에 묶인 내 돈(처음 넣은 돈 + 매달 갚은 원금)의 기회비용 */
    opportunity: number;
    /** 집값 상승분 (비용에서 뺀다) */
    appreciation: number;
    /** 주담대 이자 소득공제로 돌려받는 세금 합계 (비용에서 뺀다) */
    refund: number;
    /** 순비용 = 위 비용 합 − 상승분 − 돌려받는 세금 */
    net: number;
  };
  rent: {
    /** 보증금 중 내 돈 */
    ownDeposit: number;
    jeonseLoan: number;
    opportunity: number;
    loanInterest: number;
    /** 낸 월세 합계 */
    rentPaid: number;
    /** 전세보증보험 보증료 합계 */
    insurance: number;
    /** 임대차 중개보수 (4년마다 새로 계약한다고 본다: 2년 + 계약갱신 2년) */
    brokerage: number;
    /** 전세대출 소득공제·월세 세액공제로 돌려받는 세금 합계 (비용에서 뺀다) */
    refund: number;
    net: number;
  };
  /** 사는 쪽이 아끼는 돈 (음수면 전세가 유리) */
  buyAdvantage: number;
  /** 두 쪽 비용이 같아지는 집값 연 상승률 (%) */
  breakEvenGrowthPct: number;
}

/** 매달 갚은 원금은 갚은 날부터 집에 묶인다: 그 돈을 n년 끝까지 굴렸다면 벌었을 돈 */
function principalOpportunity(loan: number, ratePct: number, termYears: number, n: number, opportunityPct: number): number {
  const m = ratePct / 1200;
  const pay = annualPayment(loan, ratePct, termYears) / 12;
  let left = loan;
  let sum = 0;
  for (let k = 1; k <= Math.min(n, termYears) * 12; k++) {
    const principal = pay - left * m;
    left -= principal;
    sum += principal * (Math.pow(1 + opportunityPct / 100, n - k / 12) - 1);
  }
  return sum;
}

function buyNet(r: PurchaseResult, i: RentVsBuyInput, growthPct: number, lockedPrincipal: number) {
  const a = amortize(r.loan, i.ratePct, r.termYears, 'equalPayment');
  const n = Math.max(1, Math.round(i.years));
  const interest = a.years.slice(0, n).reduce((s, y) => s + y.interest, 0);
  const { yearEnd } = i;
  const refund = yearEnd ? a.years.slice(0, n).reduce((s, y) => s + mortgageRefund(yearEnd, y.interest), 0) : 0;
  const perYear = i.annualHoldingTax;
  const holdingTax = typeof perYear === 'number' ? perYear * n : Array.from({ length: n }, (_, k) => perYear(k, r.price * Math.pow(1 + growthPct / 100, k))).reduce((s, t) => s + t, 0);
  const extra = i.extraMonthlyCost * 12 * n;
  // 이사 비용은 전세로 옮겨도 드니 양쪽에서 뺀다
  // 분양이면 중도금 대출 이자도 집을 사느라 드는 돈이다
  const oneTime = r.costs.total - r.costs.moving + r.middleInterest;
  // 처음에 집에 들어간 내 돈 = 매매가 − 대출 + 부대비용
  const ownMoney = Math.max(0, r.price - r.loan + oneTime);
  const opportunity = ownMoney * (Math.pow(1 + i.opportunityPct / 100, n) - 1) + lockedPrincipal;
  const appreciation = r.price * (Math.pow(1 + growthPct / 100, n) - 1);
  return { interest, holdingTax, extra, oneTime, opportunity, appreciation, refund, net: interest + holdingTax + extra + oneTime + opportunity - appreciation - refund };
}

/** 전월세 전환율로 보증금을 줄였을 때의 월세 (만원/월) */
export function rentFromConversion(jeonse: number, deposit: number, conversionPct: number): number {
  return Math.max(0, ((jeonse - deposit) * conversionPct) / 100 / 12);
}

/** 같은 집에 전세(또는 월세)로 살 때와 사서 살 때의 n년 총비용 비교 (간이) */
export function rentVsBuy(r: PurchaseResult, i: RentVsBuyInput): RentVsBuyResult {
  const n = Math.max(1, Math.round(i.years));
  const lockedPrincipal = principalOpportunity(r.loan, i.ratePct, r.termYears, n, i.opportunityPct);
  const buy = buyNet(r, i, i.priceGrowthPct, lockedPrincipal);

  const ownDeposit = Math.min(i.deposit, Math.max(0, i.stayingWith ?? i.cash));
  const jeonseLoan = Math.max(0, i.deposit - ownDeposit);
  const opportunity = ownDeposit * (Math.pow(1 + i.opportunityPct / 100, n) - 1);
  const loanInterest = (jeonseLoan * i.jeonseLoanRatePct * n) / 100;
  const rentPaid = Math.max(0, i.monthlyRent ?? 0) * 12 * n;
  const insurance = (i.deposit * Math.max(0, i.depositInsurancePct ?? 0) * n) / 100;
  // 매수 쪽에 매매 중개보수가 들어가니, 전월세도 계약할 때 내는 중개보수를 넣는다
  const brokerage = leaseBrokerageFee(i.deposit, Math.max(0, i.monthlyRent ?? 0)) * (Math.ceil(n / 4) - (i.stayingWith === undefined ? 0 : 1));
  const refund = i.yearEnd ? tenantRefund(i.yearEnd, { yearRent: rentPaid / n, yearLoanPayment: loanInterest / n }) * n : 0;
  const rent = { ownDeposit, jeonseLoan, opportunity, loanInterest, rentPaid, insurance, brokerage, refund, net: opportunity + loanInterest + rentPaid + insurance + brokerage - refund };

  // 손익분기 상승률: buyNet(g) = rent.net 이 되는 g를 이분 탐색 (buyNet은 g에 대해 감소)
  let lo = -20;
  let hi = 30;
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    if (buyNet(r, i, mid, lockedPrincipal).net > rent.net) lo = mid;
    else hi = mid;
  }

  return { buy, rent, buyAdvantage: rent.net - buy.net, breakEvenGrowthPct: (lo + hi) / 2 };
}

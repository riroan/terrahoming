import { addMonths, daysBetween } from './lease';
import { annualPayment, calcLoanLimit } from './loan';
import { calcPurchase } from './purchase';
import { DEAL_RULES } from './rules/deal';
import type { PurchaseInput, RuleSet } from './types';

export interface TenantPurchaseOptions {
  /** 세입자 보증금 (만원): 잔금에서 빼고, 세입자가 나갈 때 내가 돌려준다 */
  deposit: number;
  /** 잔금(등기)일과 세입자가 나가는 날 'YYYY-MM-DD' */
  balance: string;
  moveOut: string;
  /** 그동안 매달 모으는 돈 (만원) */
  monthlySaving: number;
  /** 내가 입주할 때에야 들어오는 돈: 지금 사는 집 보증금 (만원, cash에 들어 있지 않은 돈) */
  lateCash?: number;
}

export interface TenantPurchase {
  /** 세입자가 잔금 전에 나간다: 보통 매매와 같아 아래 값 대신 vacant를 본다 */
  leavesFirst: boolean;
  deposit: number;
  /** 잔금까지 내 돈: 매매가 − 보증금 + 취득세·중개보수·법무비. 세입자가 있으면 주담대를 쓰지 않는다고 본다 */
  cashAtClosing: number;
  /** 잔금 때 모자란 돈 */
  shortAtClosing: number;
  /** 세입자가 나갈 때까지 개월 수 */
  months: number;
  /** 그때까지 모으는 돈 */
  saved: number;
  /** 등기 후 정해진 기간 안에 돌려줘 구입 대출 한도로 보는지 */
  asPurchaseLoan: boolean;
  /** 보증금을 돌려줄 때 받을 수 있는 대출 (보증금까지) */
  loan: number;
  /** 대출이 보증금 반환 대출 상한(수도권·규제지역)에 걸렸는지 */
  returnCapped: boolean;
  /** 이사·수리비: 들어갈 때 낸다 */
  moveCosts: number;
  /** 세입자가 나갈 때 내 돈: 보증금 + 이사·수리비 − 대출 */
  cashAtMove: number;
  /** 그때 모자란 돈 (잔금 때 모자란 돈까지 합쳐서) */
  shortAtMove: number;
  /** 모자라지 않으려면 매달 모아야 하는 돈. 잔금부터 모자라거나 한 달이 안 남았으면 null */
  monthlyToSave: number | null;
  monthlyPayment: number;
  /** 두 번에 걸쳐 드는 내 돈 합계 */
  totalOwn: number;
  /** 같은 집을 비워서 바로 들어갈 때: 내 돈과 주담대 */
  vacant: { own: number; loan: number };
}

const MONTH_DAYS = 365.25 / 12;

/**
 * 세 낀 집 사기: 보증금을 안고 사서 적은 돈으로 잔금을 내고, 세입자가 나갈 때 보증금을 돌려주고 들어가 산다.
 * 보증금을 돌려줄 대출은 등기 후 정해진 기간(3개월) 안이면 구입 대출 한도, 그 뒤면 수도권·규제지역은 1억까지로 본다.
 */
export function tenantPurchase(input: PurchaseInput, rules: RuleSet, o: TenantPurchaseOptions): TenantPurchase {
  const r = calcPurchase(input, rules);
  const deposit = Math.min(Math.max(0, o.deposit), input.price);
  const moveCosts = r.costs.moving + r.costs.interior;
  const cashAtClosing = input.price - deposit + r.costs.total - moveCosts;

  const days = Math.max(0, daysBetween(o.balance, o.moveOut));
  const months = Math.floor(days / MONTH_DAYS + 0.05);
  const saved = Math.max(0, o.monthlySaving) * months;

  const { purchaseWithinMonths, cap } = DEAL_RULES.tenantReturnLoan;
  // 화면이 '이날부터 잔금을 치르면'이라고 알리는 날과 어긋나지 않게 만기에서 거꾸로 센다
  const asPurchaseLoan = o.balance >= addMonths(o.moveOut, -purchaseWithinMonths);
  // 산 지 오래된 뒤의 대출은 '생애최초 구입' LTV를 쓰지 못한다
  const limit = asPurchaseLoan ? r.loan : calcLoanLimit({ ...input, owner: input.owner === 'firstTime' ? 'noHome' : input.owner }, rules).loan;
  const capped = !asPurchaseLoan && rules.capRegions.includes(input.region);
  const loan = Math.min(limit, capped ? cap : Infinity, Math.floor(deposit / 100) * 100);

  // 화면이 만원까지만 보이니 만원이 안 되는 차이는 모자란 것으로 보지 않는다
  const lack = (v: number) => (v < 0.5 ? 0 : v);
  const cashAtMove = deposit + moveCosts - loan;
  const left = input.cash - cashAtClosing;
  const late = Math.max(0, o.lateCash ?? 0);
  const gap = cashAtMove - left - late;
  return {
    leavesFirst: o.moveOut < o.balance,
    deposit,
    cashAtClosing,
    shortAtClosing: lack(-left),
    months,
    saved,
    asPurchaseLoan,
    loan,
    returnCapped: capped && loan === cap && Math.min(limit, deposit) > cap,
    moveCosts,
    cashAtMove,
    shortAtMove: lack(gap - saved),
    monthlyToSave: lack(-left) > 0 || months < 1 ? null : Math.ceil(lack(gap) / months),
    monthlyPayment: annualPayment(loan, input.ratePct, r.termYears) / 12,
    totalOwn: cashAtClosing + cashAtMove,
    vacant: { own: r.cashNeeded, loan: r.loan },
  };
}

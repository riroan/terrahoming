import { lowMidOk, withBankLoan } from './loan';
import { checkPolicyLoans, policyPlan, type HouseholdInput, type PolicyPlan } from './policy';
import { calcPurchase, maxAffordablePrice } from './purchase';
import { annualPayment } from './annuity';
import { capitalGainsOnSale, type SaleInput } from './tax';
import type { TaxRules } from './rules/tax';
import type { PurchaseInput, PurchaseResult, RuleSet } from './types';

export interface OldHome {
  /** 지금 팔 때의 값. 여기서 나온 순수령액이 현금에 들어 있다 */
  sale: SaleInput;
  /** 취득가를 아직 몰라 양도차익이 없다고 보는지 */
  gainUnknown?: boolean;
  /** 남은 대출의 금리(%)와 남은 기간(년): 기다리는 사이 갚아 나간다 */
  ratePct: number;
  termYears: number;
  /** m개월 뒤 양도세 규칙 */
  taxAt?: (month: number) => TaxRules;
  /** 지금 그 집에 살고 있는지. 아니면 기다려도 거주 기간이 늘지 않는다 */
  livingThere: boolean;
}

/** m개월 뒤에 팔면 손에 남는 돈: 집값이 오르고 대출은 원리금균등으로 줄고 보유·거주 기간이 는다 */
export function oldHomeNet(h: OldHome, growthPct: number, m: number): number {
  const salePrice = h.sale.salePrice * Math.pow(1 + growthPct / 100, m / 12);
  const i = h.ratePct / 1200;
  const pay = annualPayment(h.sale.loanBalance, h.ratePct, h.termYears) / 12;
  const left = i === 0 ? h.sale.loanBalance - pay * m : h.sale.loanBalance * Math.pow(1 + i, m) - (pay * (Math.pow(1 + i, m) - 1)) / i;
  const y = m / 12;
  return capitalGainsOnSale(
    { ...h.sale, salePrice, acquisitionCost: h.gainUnknown ? salePrice : h.sale.acquisitionCost, holdYears: h.sale.holdYears + y, resideYears: h.sale.resideYears + (h.livingThere ? y : 0), loanBalance: m >= h.termYears * 12 ? 0 : Math.max(0, left) },
    h.taxAt?.(m),
  ).netProceeds;
}

export interface SavingsPlanInput {
  /** 매달 모으는 금액 (만원) */
  monthlySaving: number;
  /** 모은 돈의 연 수익률 (%) */
  annualReturnPct: number;
  /** 목표 집값의 연 상승률 (%) */
  priceGrowthPct: number;
  /** 연소득 상승률 (%). 월 저축액도 같은 비율로 늘어난다고 본다 */
  incomeGrowthPct: number;
  /** 현금 중 수익이 붙지 않는 돈 (사는 집에 묶인 보증금) */
  idleCash?: number;
  /** m개월 뒤에 적용될 규칙. 없으면 지금 규칙이 이어진다고 본다 */
  rulesAt?: (month: number) => RuleSet;
  /** 아직 팔지 않은 기존 집. 넣으면 현금에 든 판 돈을 이자가 붙는 돈이 아니라 집값을 따라 오르는 집으로 본다 */
  oldHome?: OldHome;
  /** 최대 탐색 기간 (개월) */
  maxMonths?: number;
}

export interface SavingsPoint {
  month: number;
  cash: number;
  cashNeeded: number;
  price: number;
}

export interface SavingsPlan {
  /** 목표 달성까지 걸리는 개월 수. 기간 안에 안 되면 null */
  months: number | null;
  /** 달성 시점의 계산 결과 */
  atGoal: PurchaseResult | null;
  /** 연 단위 추이 (0개월 포함) */
  points: SavingsPoint[];
  /** 모으는 사이 소득이나 집값이 올라 서민·실수요자 LTV를 못 받게 되는 달 (목표 달성 전에 그럴 때만) */
  lowMidEnds?: number;
  /** 고른 정책대출을 받을 수 없게 되는 첫 달과 까닭 (목표 달성 전에 그럴 때만, 그달은 은행 주담대로 계산) */
  policyEnds?: { month: number; reasons: string[] };
}

/** 매달 저축하며 집값·소득·현금이 바뀐 조건을 한 달씩 낸다 */
function* monthly(input: PurchaseInput, plan: SavingsPlanInput): Generator<{ m: number; x: PurchaseInput; /** 처음보다 몇 배의 소득인지 */ growth: number }> {
  const mr = Math.pow(1 + plan.annualReturnPct / 100, 1 / 12) - 1;
  const net = (m: number) => (plan.oldHome ? oldHomeNet(plan.oldHome, plan.priceGrowthPct, m) : 0);
  /** 팔 집을 뺀 내 돈 */
  let own = input.cash - net(0);
  const idle = Math.min(input.cash, Math.max(0, plan.idleCash ?? 0));
  // 분양가는 계약할 때 정해져 오르지 않는다
  const priceGrowth = input.presale ? 0 : plan.priceGrowthPct;
  for (let m = 0; m <= (plan.maxMonths ?? 360); m++) {
    const cash = plan.oldHome ? own + net(m) : own;
    const t = m / 12;
    const price = input.price * Math.pow(1 + priceGrowth / 100, t);
    const y = Math.floor(t);
    const incomeAt = (k: number) => input.annualIncome * Math.pow(1 + plan.incomeGrowthPct / 100, k);
    const growth = Math.pow(1 + plan.incomeGrowthPct / 100, y);
    // 해가 지나면 지난 소득도 한 해씩 밀린다 (올해 오른 소득이 내년에는 작년 소득)
    const past = [y >= 1 ? incomeAt(y - 1) : input.incomeBefore, y >= 2 ? incomeAt(y - 2) : y === 1 ? input.incomeBefore : input.incomeBefore2];
    // 정책대출은 그사이 는 순자산과 맞벌이 한 사람 소득도 따라간다
    const p = input.policyLoan;
    const policyLoan = p && { ...p, household: { ...p.household, netAssets: p.household.netAssets + cash - input.cash, ...(p.household.lowerIncome === undefined ? {} : { lowerIncome: p.household.lowerIncome * growth }) } };
    yield { m, x: { ...input, policyLoan, price, cash, annualIncome: incomeAt(y), incomeBefore: past[0], incomeBefore2: past[1] }, growth };
    own = own + Math.max(0, own - idle) * mr + plan.monthlySaving * growth;
  }
}

/**
 * 지금 현금에서 매달 저축하면 언제 목표 집을 살 수 있는지.
 * 매달 집값·소득을 올리고 대출 한도와 필요 현금을 다시 계산한다.
 */
export function savingsPlan(input: PurchaseInput, plan: SavingsPlanInput, rules: RuleSet): SavingsPlan {
  const points: SavingsPoint[] = [];
  const lowMid = (x: PurchaseInput) => lowMidOk(x, rules) && x.price <= rules.lowMidLtv.maxPrice;
  const ends: Pick<SavingsPlan, 'lowMidEnds' | 'policyEnds'> = {};
  for (const { m, x } of monthly(input, plan)) {
    const at = plan.rulesAt?.(m) ?? rules;
    let r = calcPurchase(x, at);
    if (r.policy && !r.policy.eligible) {
      ends.policyEnds ??= { month: m, reasons: r.policy.reasons };
      r = calcPurchase(withBankLoan(x), at);
    }
    if (ends.lowMidEnds === undefined && lowMid(input) && !lowMid(x)) ends.lowMidEnds = m;
    if (m % 12 === 0 || r.cashGap >= 0) points.push({ month: m, cash: x.cash, cashNeeded: r.cashNeeded, price: x.price });
    if (r.cashGap >= 0) return { months: m, atGoal: r, points, ...ends };
  }
  return { months: null, atGoal: null, points, ...ends };
}

export interface WaitPoint {
  year: number;
  /** 그때 살 수 있는 최대 매매가 */
  price: number;
  /** 그 집의 지금 값 (집값 상승률로 되돌린 값). 지금보다 크면 기다린 만큼 더 좋은 집을 산다 */
  todayPrice: number;
  loan: number;
  cash: number;
  /** 정책대출을 골랐지만 그해에는 은행 주담대로 더 비싼 집을 살 수 있어 은행으로 계산했는지 */
  byBank: boolean;
}

/** 지금 사지 않고 몇 년 더 모으면 얼마짜리까지 살 수 있는지. 소득·집값·현금·규제는 savingsPlan과 같은 가정 */
export function waitAndBuy(input: Omit<PurchaseInput, 'price'>, plan: SavingsPlanInput, years: number[], rules: RuleSet): WaitPoint[] {
  const out: WaitPoint[] = [];
  for (const { m, x } of monthly({ ...input, price: 1 }, { ...plan, maxMonths: Math.max(0, ...years) * 12 })) {
    if (m % 12 !== 0 || !years.includes(m / 12)) continue;
    const { price: index, ...rest } = x;
    const at = plan.rulesAt?.(m) ?? rules;
    let r = maxAffordablePrice(rest, at);
    // 정책대출은 집값·소득 기준에 막힌다. 은행 주담대로 더 비싼 집을 살 수 있으면 그쪽 (savingsPlan도 기준을 넘으면 은행으로 본다)
    const bank = rest.policyLoan ? maxAffordablePrice(withBankLoan(rest), at) : undefined;
    const byBank = bank !== undefined && (bank.price > r.price || r.loan <= 0);
    if (byBank) r = bank;
    out.push({ year: m / 12, price: r.price, todayPrice: r.price / index, loan: r.loan, cash: x.cash, byBank });
  }
  return out;
}

/**
 * 정책대출을 쓰면 언제 목표 집을 살 수 있는지. 가장 빠른 상품 하나, 기간 안에 안 되면 null.
 * 그사이 집값·소득·순자산이 올라 자격을 잃는 것도 그달 조건으로 본다 (기준은 지금 것으로 고정)
 */
export function policySavings(input: PurchaseInput, plan: SavingsPlanInput, h: Omit<HouseholdInput, 'price' | 'householdIncome'>, rules: RuleSet, on: Date = new Date()): { months: number; plan: PolicyPlan } | null {
  for (const { m, x, growth } of monthly(input, plan)) {
    const best = checkPolicyLoans({ ...h, price: x.price, householdIncome: x.annualIncome, lowerIncome: h.lowerIncome === undefined ? undefined : h.lowerIncome * growth, netAssets: h.netAssets + x.cash - input.cash }, on)
      .filter((c) => c.eligible)
      .map((c) => policyPlan(c, x, plan.rulesAt?.(m) ?? rules))
      .filter((p) => p.loan > 0 && p.cashNeeded <= x.cash)
      .sort((a, b) => a.monthly - b.monthly)[0];
    if (best) return { months: m, plan: best };
  }
  return null;
}

/**
 * 목표 집을 months개월 안에 사려면 매달 얼마를 모아야 하는지 (만원, 1만 단위 올림).
 * 지금 바로 살 수 있으면 0, 어떤 금액으로도 안 되면(기간이 1개월 미만 등) Infinity. 저축은 소득 상승률만큼 해마다 늘어난다고 본다 (savingsPlan과 같은 가정).
 */
export function requiredMonthlySaving(input: PurchaseInput, plan: Omit<SavingsPlanInput, 'monthlySaving' | 'maxMonths'>, months: number, rules: RuleSet): number {
  const within = (monthlySaving: number) => {
    const m = savingsPlan(input, { ...plan, monthlySaving, maxMonths: months }, rules).months;
    return m !== null && m <= months;
  };
  if (within(0)) return 0;
  // 위 끝: 모자라면 두 배씩 늘린다 (필요 현금이 무한히 커지지는 않으니 금방 닿는다)
  let hi = Math.max(10, Math.ceil(input.price / Math.max(1, months)));
  for (let i = 0; i < 40 && !within(hi); i++) hi *= 2;
  if (!within(hi)) return Infinity;
  let lo = 0;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (within(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

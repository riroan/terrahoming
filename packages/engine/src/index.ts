export * from './types';
export { RULE_SETS, getRuleSet, getRuleSetById, INCOME_AVERAGING_GRACE, rulesByMonth, LOCAL_DEFERRAL_END_ID } from './rules';
export { regionTerm, isVilla,
  annualPayment,
  principalFromAnnual,
  priceCap,
  mortgageStressAdd,
  existingAnnualDebt,
  calcLoanLimit,
  dsrIncome,
  lowMidOk,
  maxTermOf,
  withBankLoan,
  withCash,
} from './loan';
export {
  homesAfterPurchase,
  basicAcquisitionRatePct,
  acquisitionTax,
  brokerageFee,
  leaseBrokerageFee,
  miscCosts,
  stampDuty,
  purchaseCosts,
  interiorCost,
} from './costs';
export { calcPurchase, rulesAtClosing, maxAffordablePrice, priceWall, type PriceWall } from './purchase';
export { presaleSchedule, maxPresalePrice, type MiddleWay, type PresaleSchedule, type PresaleStep } from './presaleSchedule';
export { moveUpCompare, type HomeOutcome, type HomePath, type MoveUpResult } from './moveUp';
export { tenantPurchase, type TenantPurchase, type TenantPurchaseOptions } from './tenantPurchase';
export { priceCliffs, type PriceCliff } from './cliffs';
export { comma, comma2, formatManwon, parseManwon, pctBeside } from './format';
export { REGULATED_AREAS, PROVINCES, GYEONGGI_OTHER, LOCAL_AREAS, regionOf, districtsOf, placeOf, type Province } from './areas';
export { findLevers, type Lever } from './levers';
export { addMonths, leaseTiming, type LeaseTiming } from './lease';
export { LEASE_RULES, type LeaseRules } from './rules/lease';
export { DEAL_RULES } from './rules/deal';
export { COST_RULES, type FeeTier } from './rules/costs';
export { purchaseSchedule, DEFAULT_SCHEDULE, type ScheduleOptions, type ScheduleStep, type PurchaseSchedule } from './schedule';
export { amortize, type RepaymentMethod, type Amortization, type AmortizationYear } from './amortization';
export { savingsPlan, policySavings, requiredMonthlySaving, waitAndBuy, oldHomeNet, type OldHome, type WaitPoint, type SavingsPlanInput, type SavingsPlan, type SavingsPoint } from './savings';
export { TAX_2026, TAX_2027_PROVISIONAL, TAX_2028_PROVISIONAL, TAX_2029_PROVISIONAL, taxRulesOn, holdingRulesOn, type TaxRules, type Bracket } from './rules/tax';
export { POLICY_DTI_PCT, POLICY_PRODUCTS, POLICY_VERIFY, type PolicyProduct } from './rules/policy';
export { checkPolicyLoans, householdOf, maxPolicyPrices, policyIncomeCap, policyPlan, type HouseholdInput, type PolicyCheck, type PolicyPlan } from './policy';
export { progressive, capitalGainsOnSale, saleGain, holdingTax, assessedRatioOf, type SaleInput, type SaleResult, type HoldingTaxResult, type HoldingTaxOptions } from './tax';
export { rentVsBuy, rentFromConversion, type RentVsBuyInput, type RentVsBuyResult } from './rentVsBuy';
export { readiness, READINESS_STAGES, type Readiness, type ReadinessCheck, type ReadinessStage, type ReadinessOptions } from './readiness';
export { rateShock, monthlyAfterRateChange, RATE_RESET_YEARS, type RateShock, type RateShockRow } from './rateShock';
export { prepay, type PrepayInput, type PrepayResult } from './prepay';
export { affordableByRegion, affordableByCash, cashLevels, equityPath, type RegionAffordability, type CashAffordability, type EquityPoint } from './regionCompare';
export { GIFT_2026, type GiftRules } from './rules/gift';
export { SUBSCRIPTION_SCORE } from './rules/subscription';
export { PAYROLL_2026, PAYROLL_2027, payrollRulesOn, type PayrollRules } from './rules/payroll';
export { compareLoanOffers, type LoanOffer, type OfferResult } from './offers';
export { MARKET_JEONSE_RATE, MARKET_MORTGAGE_RATE } from './rules';
export { takeHomePay, householdTakeHome, grossFromNet, annualIncomeTax, postPurchaseBudget, type TakeHome, type BudgetInput, type Budget } from './payroll';
export { ownershipCompare, jointHoldingTax, jointSaleTax, type OwnershipInput, type OwnershipCost, type OwnershipCompare } from './ownership';
export { giftTax, familyLoan, subscriptionScore, subscriptionScoreIn, type GiftInput, type GiftResult, type FamilyLoanResult, type SubscriptionInput, type SubscriptionScore } from './family';
export { refinance, type RefinanceInput, type RefinanceResult } from './refinance';
export {
  LAWD_CODES, parseTradesXml, summarizeTrades, recentDealMonths, median, bandOf, AREA_BANDS, PYEONG_M2,
  quantiles, shareAtOrBelow, districtOverview, groupByComplex, complexAreas, basePrice, BASE_PRICE_WINDOW, matchComplex, searchWords,
  parseRentsXml, summarizeJeonse, jeonseKey, complexAreaStats, type ComplexAreaStat, affordableUnits, vsComplexMedian, isPeriodHigh, isPeriodLow, marketSignals, SIGNAL_RULES, type MarketSignals, jeonseBenchmark, holdingVsDeposit, DEPOSIT_BENCHMARK_PCT, withLotInName, priceHistogram, type PriceHistogram, pairedChange, highJeonseUnits, type JeonseRiskUnit, searchComplexes, type ComplexHit, type AffordableUnit,
  type DistrictOverview, type Complex, type ComplexTrade, type Rent, type JeonseSummary,
  type Trade, type ParsedTrades, type MarketSummary, type AreaBand,
} from './market';

export { buyVsInvest, buyVsInvestBreakEven, type TaxRulesAt, type BuyVsInvestInput, type BuyVsInvestResult, type BuyVsInvestPoint, type BuyVsInvestSide } from './buyVsInvest';
export { INVEST_TAX, type InvestAccount } from './rules/invest';
export { YEAR_END_RULES, type YearEndRules } from './rules/yearEnd';
export { mortgageDeductionCap, mortgageRefund, tenantRefund, type YearEndProfile } from './yearEnd';

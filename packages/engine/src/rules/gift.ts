import type { Bracket } from './tax';

/**
 * 증여세 규칙 (2026년 기준). 금액 단위 만원.
 * - 증여재산공제는 10년 합산
 * - 혼인·출산 증여재산공제 1억 (2024.1.1 시행, 직계존속 → 자녀, 혼인 신고 전후 2년 / 출생 2년 이내, 둘 합쳐 1억)
 * - 가족 간 차용: 적정이자율 4.6%와 실제 이자의 차이가 연 1천만 원 미만이면 증여로 보지 않음
 */
export interface GiftRules {
  /** spouse: 배우자 (10년 합산) */
  deduction: { adultChild: number; minorChild: number; marriageBirth: number; spouse: number };
  brackets: Bracket[];
  filingCreditPct: number;
  loan: { appropriateRatePct: number; exemptGapPerYear: number };
  verify: string[];
}

export const GIFT_2026: GiftRules = {
  deduction: { adultChild: 5_000, minorChild: 2_000, marriageBirth: 10_000, spouse: 60_000 },
  brackets: [
    { upTo: 10_000, ratePct: 10 },
    { upTo: 50_000, ratePct: 20 },
    { upTo: 100_000, ratePct: 30 },
    { upTo: 300_000, ratePct: 40 },
    { upTo: null, ratePct: 50 },
  ],
  filingCreditPct: 3,
  loan: { appropriateRatePct: 4.6, exemptGapPerYear: 1_000 },
  verify: [],
};

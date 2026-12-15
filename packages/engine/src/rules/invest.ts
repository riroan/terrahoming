/**
 * 주식 투자 수익의 세금 ('매수 vs 주식' 비교용, 2026년 기준 개인 투자자).
 * - 해외주식(일반 계좌): 양도소득세 22%(지방세 포함), 연 250만 원 기본공제. 비교에서는 마지막에 한 번 판다고 보고 공제도 한 번만 뺀다.
 * - ISA(일반형): 만기 때 이익 200만 원까지 비과세, 넘는 부분 9.9% 분리과세. 납입 한도는 연 2,000만(못 채운 한도는 다음 해로 이월)·총 1억.
 *   한도를 넘는 돈은 일반 계좌(해외주식과 같은 세금)에 넣는다고 본다. 만기 뒤 재가입은 따로 보지 않는다.
 * - 국내주식(대주주 아님): 양도세 없음. 증권거래세·배당소득세는 빼고 본다.
 */
export const INVEST_TAX = {
  overseas: { ratePct: 22, deduction: 250 },
  isa: { exempt: 200, ratePct: 9.9, annualLimit: 2_000, totalLimit: 10_000 },
  domestic: { ratePct: 0 },
  verify: ['isa.exempt (서민형 400만)', 'overseas.deduction 연 단위'],
} as const;

export type InvestAccount = 'overseas' | 'isa' | 'domestic';

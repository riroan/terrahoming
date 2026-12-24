/**
 * 민영주택 청약 가점제 (84점 만점).
 * - 무주택기간 32점: 만 30세(그 전에 혼인했으면 혼인신고일)부터, 1년 미만 2점, 1년마다 2점, 15년 이상 32점
 * - 부양가족 35점: 0명 5점, 1명마다 5점, 6명 이상 35점
 * - 청약통장 가입기간 17점: 6개월 미만 1점, 6개월~1년 2점, 이후 1년마다 1점, 15년 이상 17점
 * - 배우자 통장: 가입기간의 50%가 1년 미만 1점, 2년 미만 2점, 2년 이상 3점 (2024.3.25 시행. 국토부 예: 본인 5년 7점 + 배우자 4년의 절반 2년 3점 = 10점)
 */
export const SUBSCRIPTION_SCORE = {
  /** 청약통장으로 청약할 수 있는 나이 (만) */
  minAge: 19,
  homeless: { max: 32, startAge: 30 },
  dependents: { base: 5, per: 5, max: 35 },
  account: { max: 17 },
  /** [가입기간의 절반이 몇 년 이상, 점수] */
  spouseAccount: [[0, 1], [1, 2], [2, 3]] as ReadonlyArray<readonly [number, number]>,
  verify: ['spouseAccount 구간 (별표1 원문 대조)'],
} as const;

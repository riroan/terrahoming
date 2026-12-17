/** '살까 말까'(/decide)로 넘기는 것 (sessionStorage, 한 번 읽으면 지운다) */
export const DECIDE_HANDOFF_KEY = 'homeready.decide.handoff.v1';

/** 시세 지도 구 시세의 전월세 거래로 '매수와 비교'를 눌렀을 때 */
export interface RentHandoff {
  aptName: string;
  deposit: number;
  monthlyRent: number;
  areaM2: number;
  type: 'apt' | 'villa';
  /** 같은 단지·면적 매매 중앙값, 또는 구 전세가율로 어림한 매매가. 없으면 지금 매매가로 비교 */
  salePrice: number | null;
  /** salePrice를 구 전세가율로 어림했으면 그 비율 */
  estimatedFromRatio?: number;
  /** 시군구 전체 이름 ('서울특별시 강남구'): 계산기 지역을 맞춘다 */
  place?: string;
}

export interface DecideHandoff {
  /** 지도에서 계산기로 넘어갈 때 같은 면적 전세 중앙값 (전월세 vs 매수 보증금) */
  prefill?: { deposit: number; monthlyRent: number; label: string; type?: 'apt' | 'villa' };
  rent?: RentHandoff;
  /** 알림에 '시세 지도로' (보던 구 시세로 돌아가기) */
  back?: 'map';
}

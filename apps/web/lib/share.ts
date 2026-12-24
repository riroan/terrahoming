import type { Metadata } from 'next';

export const DESCRIPTION = 'LTV, 시가별 주담대 한도, 스트레스 DSR로 실제 대출 한도와 필요한 현금을 계산하고, 서울·경기 실거래가로 살 수 있는 동네를 찾아요.';

/** 링크를 보냈을 때 미리보기 (레이아웃과 로그인 화면이 같이 쓴다) */
export const OPEN_GRAPH: Metadata['openGraph'] = { title: '테라호밍 · 이 집, 내가 살 수 있을까', description: DESCRIPTION, type: 'website', locale: 'ko_KR', siteName: '테라호밍' };

import { comma } from '@terrahoming/engine';
/** 공동주택관리정보(K-apt) 요약 한 줄. 서버 화면(/complex)과 지도(클라이언트)가 같이 쓰므로 'use client' 파일 밖에 둔다 */
export interface KaptSummary {
  households: number;
  buildings: number | null;
  hall: string | null;
  heat: string | null;
  parking: number | null;
  subway: string | null;
  subwayMin: number | null;
  builder: string | null;
}

export function kaptLine(k: KaptSummary): string {
  return [
    `${comma(k.households)}세대`,
    k.buildings ? `${k.buildings}개 동` : '',
    k.subway || k.subwayMin ? `${k.subway ?? '지하철'}${k.subwayMin ? (k.subwayMin >= 99 ? ' 걸어서 20분 넘게' : ` 걸어서 ${k.subwayMin}분 이내`) : ''}` : '',
    k.parking ? `세대당 주차 ${(k.parking / k.households).toFixed(1)}대` : '',
    k.hall && k.hall !== '기타' ? k.hall : '',
    k.heat ?? '',
    k.builder ? `시공 ${k.builder}` : '',
  ].filter(Boolean).join(' · ');
}

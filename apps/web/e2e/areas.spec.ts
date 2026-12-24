import { LAWD_CODES, REGULATED_AREAS } from '@terrahoming/engine';
import { expect, test } from '@playwright/test';
import { GYEONGGI_DISTRICTS } from '../lib/capitalMap';
import { GU_CENTERS } from '../lib/guCenters';
import { SEOUL_DISTRICTS } from '../lib/seoulMap';

test('지역 목록 네 개(규제지역, 시군구 코드, 색칠 지도, 구 중심 좌표)가 서로 맞는다', ({}, info) => {
  test.skip(info.project.name !== 'desktop');
  const drawn = [...SEOUL_DISTRICTS, ...GYEONGGI_DISTRICTS];
  // 한 곳만 빠져도 그 구가 지도·순위·검색·새벽 배치에서 통째로 사라진다 (화성시 동탄구가 그랬다)
  expect(Object.fromEntries(drawn.map((d) => [d.name, d.code]))).toEqual(LAWD_CODES);
  expect([...REGULATED_AREAS.seoul, ...REGULATED_AREAS.gyeonggi].sort()).toEqual(Object.keys(LAWD_CODES).sort());
  expect(Object.keys(GU_CENTERS).sort()).toEqual(Object.values(LAWD_CODES).sort());
});

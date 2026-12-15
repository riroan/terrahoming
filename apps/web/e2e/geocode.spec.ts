import { expect, test } from '@playwright/test';
import { addressForGeocode, areaForGeocode, parseDetail } from '../lib/applyhome';

// 청약홈 주소 → 카카오 주소 검색어 (화면 없이 함수만)
test('분양 주소: 정확한 주소를 못 찾을 때 도로명·동·시군구까지 줄인다', ({}, info) => {
  test.skip(info.project.name !== 'desktop');
  expect(addressForGeocode('서울특별시 동대문구 청량리동 199번지 일원')).toBe('서울특별시 동대문구 청량리동 199');
  expect(areaForGeocode('경기도 광명시 소하동 광명 구름산지구 도시개발사업지구 A6BL')).toBe('경기도 광명시 소하동');
  expect(areaForGeocode('경기도 파주시 물향기1로 45(동패동) 운정중앙역 우미 린 더 센텀')).toBe('경기도 파주시 물향기1로 45');
  expect(areaForGeocode('경기도 용인시 처인구 양지읍 양지리 산105-8번지 일원')).toBe('경기도 용인시 처인구 양지읍');
  expect(areaForGeocode('경기도 과천시 과천지식정보타운 공공주택지구 S4BL (과천대로8길 15, 과천푸르지오라비엔오)')).toBe('경기도 과천시');
  expect(areaForGeocode('세종특별자치시 나성동 835')).toBe('세종특별자치시 나성동');
});

// API 응답: 압축은 Next에 맡긴다 (Next 16.4부터 라우트 핸들러도 압축해, 여기서 또 gzip하면 두 번 압축돼 지도 자료가 깨졌다)
test('API JSON: 직접 압축하지 않고 헤더만 붙인다', async ({}, info) => {
  test.skip(info.project.name !== 'desktop');
  const { json } = await import('../lib/json');
  const big = { items: Array.from({ length: 200 }, (_, i) => ({ id: i, name: `단지${i}` })) };
  const r = json(new Request('http://x', { headers: { 'accept-encoding': 'gzip, br' } }), big, { headers: { 'cache-control': 'public, max-age=600' } });
  expect(r.headers.get('content-encoding')).toBeNull();
  expect(r.headers.get('content-type')).toBe('application/json');
  expect(r.headers.get('cache-control')).toBe('public, max-age=600');
  expect(await r.json()).toEqual(big);
});

test('청약홈 공고: 분양가상한제·투기과열·조정대상(Y만)을 규제로 읽는다', ({}, info) => {
  test.skip(info.project.name !== 'desktop');
  const base = { HOUSE_MANAGE_NO: '2026000001', HOUSE_NM: '새단지', HSSPLY_ADRES: '서울특별시 서초구 서초동 1' };
  expect(parseDetail({ ...base, PARCPRC_ULS_AT: 'Y', SPECLT_RDN_EARTH_AT: 'Y', MDAT_TRGET_AREA_SECD: 'Y' }, 'apt')?.rules).toBe('상한제,투기과열,조정');
  // 위축지역(D)·N·빈 값은 규제가 아니다
  expect(parseDetail({ ...base, PARCPRC_ULS_AT: 'N', SPECLT_RDN_EARTH_AT: '', MDAT_TRGET_AREA_SECD: 'D' }, 'apt')?.rules).toBeNull();
  expect(parseDetail(base, 'remndr')?.rules).toBeNull();
});

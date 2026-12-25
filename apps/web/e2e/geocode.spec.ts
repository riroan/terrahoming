import { expect, test } from '@playwright/test';
import { addressForGeocode, areaForGeocode, parseDetail } from '../lib/applyhome';

// 청약홈 주소 → 카카오 주소 검색어 (화면 없이 함수만)
test('분양 주소: 정확한 주소를 못 찾을 때 도로명·동·시군구까지 줄인다', ({}, info) => {
  test.skip(info.project.name !== 'desktop');
  expect(addressForGeocode('서울특별시 동대문구 청량리동 199번지 일원')).toBe('서울특별시 동대문구 청량리동 199');
  // '일원'이 동·길 이름이면 떼지 않는다
  expect(addressForGeocode('서울특별시 강남구 일원동 612-1')).toBe('서울특별시 강남구 일원동 612-1');
  expect(addressForGeocode('서울특별시 강남구 일원동 619-1번지 일원')).toBe('서울특별시 강남구 일원동 619-1');
  expect(areaForGeocode('서울특별시 강남구 일원로 127')).toBe('서울특별시 강남구 일원로 127');
  expect(addressForGeocode('경기도 광주시 역동 28-3 일대')).toBe('경기도 광주시 역동 28-3');
  expect(addressForGeocode('경기도 광주시 역동 28-3일원 (역동지구)')).toBe('경기도 광주시 역동 28-3');
  // 동 이름에 바로 붙여 쓴 것은 뗀다
  expect(addressForGeocode('서울특별시 강남구 개포동일원')).toBe('서울특별시 강남구 개포동');
  expect(addressForGeocode('서울특별시 강남구 일원동일원')).toBe('서울특별시 강남구 일원동');
  expect(addressForGeocode('부산광역시 남구 대연동 1 외 3필지')).toBe('부산광역시 남구 대연동 1');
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

test('당첨 결과: 100줄이 넘는 큰 단지는 다음 쪽까지 받는다', async ({}, info) => {
  test.skip(info.project.name !== 'desktop');
  const { fetchResults } = await import('../lib/applyhome');
  const rows = Array.from({ length: 20 }, (_, t) => ['해당지역', '기타경기', '기타지역'].flatMap((area) => ['1', '2'].map((rank) => ({ HOUSE_TY: `0${50 + t}.0000A`, SUBSCRPT_RANK_CODE: rank, RESIDE_SENM: area, CMPET_RATE: '3.5', REQ_CNT: '10' })))).flat();
  const real = globalThis.fetch;
  const key = process.env.MOLIT_SERVICE_KEY;
  process.env.MOLIT_SERVICE_KEY = 'x';
  globalThis.fetch = (async (u: string) => {
    const page = Number(new URL(u).searchParams.get('page'));
    const all = u.includes('Cmpet') ? rows : [];
    return Response.json({ data: all.slice((page - 1) * 100, page * 100), matchCount: all.length });
  }) as typeof fetch;
  try {
    expect(await fetchResults('1', '1')).toHaveLength(20);
  } finally {
    globalThis.fetch = real;
    if (key === undefined) delete process.env.MOLIT_SERVICE_KEY;
    else process.env.MOLIT_SERVICE_KEY = key;
  }
});

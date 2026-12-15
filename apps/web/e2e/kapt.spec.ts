import { expect, test } from '@playwright/test';
import { kaptBody, parseKaptAddr, subwayMinutes, toKaptRow } from '../lib/kapt';

// 순수 함수라 브라우저 하나에서만
test.beforeEach(({}, info) => test.skip(info.project.name !== 'desktop'));

test('K-apt 주소: 지번 바로 앞 낱말을 동·리로, 지번을 실거래와 같은 꼴로', () => {
  expect(parseKaptAddr('서울특별시 강남구 역삼동 761-10 대림역삼아파트')).toEqual({ dong: '역삼동', jibun: '761-10' });
  expect(parseKaptAddr('경기도 성남시 분당구 정자동 1 느티마을')).toEqual({ dong: '정자동', jibun: '1' });
  expect(parseKaptAddr('경기도 화성시 봉담읍 동화리 123-4 봉담자이')).toEqual({ dong: '동화리', jibun: '123-4' });
  expect(parseKaptAddr('경기도 남양주시 화도읍 산12 단지')).toEqual({ dong: '화도읍', jibun: '12' });
  expect(parseKaptAddr('서울특별시 강남구')).toEqual({ dong: null, jibun: null });
});

test('K-apt 지하철역 거리: 구간의 끝 분으로', () => {
  expect(subwayMinutes('5분이내')).toBe(5);
  expect(subwayMinutes('5~10분이내')).toBe(10);
  expect(subwayMinutes('10~15분이내')).toBe(15);
  expect(subwayMinutes('20분초과')).toBe(99);
  expect(subwayMinutes('')).toBeNull();
  expect(subwayMinutes(null)).toBeNull();
});

test('K-apt 기본·상세 응답을 한 줄로 (실제 응답 모양)', () => {
  const b = { kaptName: '방배우성', kaptAddr: '서울특별시 서초구 방배동 2525 방배우성', codeHeatNm: '개별난방', kaptDongCnt: '9', kaptdaCnt: 468.0, kaptBcompany: '우성건설', codeHallNm: '혼합식' };
  const d = { kaptdPcnt: '306', kaptdPcntu: '26', subwayLine: '2호선, 4호선', subwayStation: '사당', kaptdWtimesub: '5분이내' };
  expect(toKaptRow('A13785302', '11650', b, d)).toEqual({
    code: 'A13785302', lawd: '11650', dong: '방배동', jibun: '2525', name: '방배우성', households: 468, buildings: 9,
    hall: '혼합식', heat: '개별난방', parking: 332, subway: '2호선, 4호선 사당역', subwayMin: 5, builder: '우성건설',
  });
  // 역 이름이 없으면 노선만, 주차가 0이면 null, 빈 시공사는 null
  const r = toKaptRow('X', '11650', { ...b, kaptBcompany: ' ' }, { kaptdPcnt: '0', kaptdPcntu: '0', subwayLine: '3호선, 7호선', subwayStation: null, kaptdWtimesub: '5~10분이내' });
  expect([r.subway, r.subwayMin, r.parking, r.builder]).toEqual(['3호선, 7호선', 10, null, null]);
  // 역 이름이 이미 '역'으로 끝나면 그대로
  expect(toKaptRow('X', '1', b, { ...d, subwayStation: '고속터미널역' }).subway).toBe('2호선, 4호선 고속터미널역');
});

test('K-apt 응답: 게이트웨이 오류(HTTP 200)·실패 코드·빈 응답은 거절로 멈추고, 정상은 본문', () => {
  // 실제로 받은 오류 (K-apt 서버가 막히면 모든 호출이 이렇게 온다. 예전엔 빈 단지로 저장돼 180일 동안 다시 안 받았다)
  expect(() => kaptBody({ OpenAPI_ServiceResponse: { cmmMsgHeader: { errMsg: 'HTTP_ERROR', returnAuthMsg: 'HTTP 에러', returnReasonCode: '04' } } })).toThrow('K-apt 거절: HTTP_ERROR(04)');
  expect(() => kaptBody({ response: { header: { resultCode: '22', resultMsg: 'LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR' }, body: {} } })).toThrow(/^K-apt 거절: LIMITED/);
  expect(() => kaptBody({})).toThrow('K-apt 거절: 응답 형식');
  expect(kaptBody({ response: { header: { resultCode: '00', resultMsg: 'NORMAL SERVICE' }, body: { item: { kaptName: '가' } } } })).toEqual({ item: { kaptName: '가' } });
  expect(kaptBody({ response: { body: { items: [], totalCount: 0 } } })).toEqual({ items: [], totalCount: 0 });
});

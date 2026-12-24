import { expect, test } from '@playwright/test';
import { presaleStage } from '../components/presaleStage';

test('분양 진행 단계: 접수 전부터 마감까지 날짜마다', () => {
  const p = { receiptBegin: '2026-12-10', receiptEnd: '2026-12-12', winnerDate: '2026-12-20', contractBegin: '2027-01-04', contractEnd: '2027-01-06' };
  const at = (d: string) => presaleStage(p, d).label;
  expect(at('2026-12-05')).toBe('접수 D-5');
  expect(at('2026-12-10')).toBe('접수 중');
  expect(at('2026-12-12')).toBe('접수 중');
  expect(at('2026-12-13')).toBe('발표 대기');
  expect(at('2026-12-20')).toBe('발표 대기');
  // 발표 다음 날부터 계약 시작 전까지는 아직 계약 중이 아니다
  expect(at('2026-12-21')).toBe('계약 D-14');
  expect(at('2027-01-04')).toBe('계약 중');
  expect(at('2027-01-06')).toBe('계약 중');
  expect(presaleStage(p, '2027-01-07')).toEqual({ label: '마감', done: true });
  // 계약 시작일을 모르면 끝나는 날까지 계약 중으로 본다
  expect(presaleStage({ ...p, contractBegin: null }, '2026-12-25').label).toBe('계약 중');
});

/**
 * 사용 집계: 어떤 화면·도구를 열었는지와 화면 오류를 날짜별 합계로만 센다.
 * 쿠키·IP·기기 식별자·입력값은 보내지도 저장하지도 않는다. 브라우저의 추적 거부(DNT·GPC)면 보내지 않는다.
 */
export type UsageKind = 'view' | 'error';
export const USAGE_PAGES = ['/', '/map', '/decide', '/complex'] as const;
export type UsagePage = (typeof USAGE_PAGES)[number] | 'other';
/** 하루에 새로 받는 이름(도구·오류)의 수 상한: 아무 이름이나 보내 표를 채우지 못하게 */
export const USAGE_DAILY_LABELS = 300;

export const usagePage = (path: string): UsagePage => ((USAGE_PAGES as readonly string[]).includes(path) ? (path as UsagePage) : 'other');

/** 도구·화면 이름: 영문 소문자·숫자와 : . _ - 만, 40자까지 */
export function viewLabel(v: unknown): string | null {
  return typeof v === 'string' && /^[a-z0-9:._-]{1,40}$/.test(v) ? v : null;
}

/** 오류 메시지: 숫자는 #으로 바꿔(금액 같은 값이 섞여도 남지 않게) 200자까지 */
export function errorLabel(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/https?:\/\/\S+/g, '<url>').replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().slice(0, 200);
  return s || null;
}

/** 오늘 날짜 (한국 시간) */
export const usageDay = (now = Date.now()) => new Date(now + 9 * 3_600_000).toISOString().slice(0, 10);

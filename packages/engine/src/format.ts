// Intl(toLocaleString)은 표시기를 만들 때 무거워, 금액이 많은 화면에서 첫 로딩과 입력이 느려진다. 쉼표만 찍으면 되므로 직접 한다
const group = (v: number, digits: number): string => {
  const [int, frac] = String(Math.round(v * 10 ** digits) / 10 ** digits).split('.');
  return int!.replace(/\B(?=(\d{3})+$)/g, ',') + (frac ? `.${frac}` : '');
};
/** 1234567 → '1,234,567' */
export const comma = (v: number): string => group(v, 0);
/** 소수 둘째 자리까지 */
export const comma2 = (v: number): string => group(v, 2);

/** 만원 단위 금액을 "3억 7,700만" 형식으로 */
export function formatManwon(manwon: number): string {
  if (!Number.isFinite(manwon)) return '없음';
  const v = Math.round(Math.abs(manwon));
  // 반올림해 0이면 부호를 붙이지 않는다 ('−0만' 방지). 부호는 화면 글자에 맞춰 하이픈이 아닌 빼기표(−)
  const sign = manwon < 0 && v > 0 ? '−' : '';
  const eok = Math.floor(v / 10_000);
  const rest = v % 10_000;
  if (eok && rest) return `${sign}${eok}억 ${comma(rest)}만`;
  if (eok) return `${sign}${eok}억`;
  return `${sign}${comma(rest)}만`;
}

const KO_UNITS: Record<string, number> = { 억: 10_000, 천만: 1_000, 백만: 100, 십만: 10, 만: 1, 천: 1_000, 백: 100 };
/**
 * 입력 글자를 만원으로: '2억' → 20000, '2억 5천' → 25000, '2억5000' → 25000, '3천만' → 3000, '1,500' → 1500.
 * 숫자만 쓰고 끝에 '원'을 붙이면 원 단위로 보고 만원으로 바꾼다('200000000원' → 20000).
 * 집값 말투에서 '천'·'백'만 쓰면 천만·백만으로 본다('2억 5천' = 2억 5천만). 읽을 수 없으면 null
 */
export function parseManwon(text: string): number | null {
  const s = text.replace(/[\s,]/g, '');
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  if (/^\d+(\.\d+)?원$/.test(s)) return Number(s.slice(0, -1)) / 10_000;
  const body = s.replace(/원$/, '');
  const parts = [...body.matchAll(/(\d+(?:\.\d+)?)(억|천만|백만|십만|만|천|백)?/g)];
  if (!parts.length || parts.map((m) => m[0]).join('') !== body) return null;
  // 단위 없는 숫자는 맨 끝에만 (예: '2억5000')
  if (parts.slice(0, -1).some((m) => !m[2])) return null;
  // 큰 단위부터 ('5천2억' 같은 순서는 받지 않는다)
  const mult = parts.map((m) => (m[2] ? KO_UNITS[m[2]]! : 0));
  if (mult.some((u, i) => i > 0 && u >= mult[i - 1]!)) return null;
  // '5천원'·'3백원'처럼 만 이상 단위 없이 원으로 끝나면 천·백은 원 단위다 (5,000원 = 0.5만)
  if (s.endsWith('원') && parts.every((m) => !m[2] || m[2] === '천' || m[2] === '백'))
    return parts.reduce((sum, m) => sum + Number(m[1]) * (m[2] === '천' ? 1000 : m[2] === '백' ? 100 : 1), 0) / 10_000;
  return parts.reduce((sum, m) => sum + Number(m[1]) * (m[2] ? KO_UNITS[m[2]]! : 1), 0);
}

/** 정수 %로 반올림하되, 기준과 같아 보이면 소수 한 자리로 어느 쪽인지 드러낸다 (35.4%가 '35%, 기준 초과'로, 99.6%가 '100%, 부족'으로 보이지 않게) */
export function pctBeside(pct: number, limit: number): string {
  const tenths = Number((pct * 10).toFixed(6));
  if (Math.round(pct) !== limit || tenths === limit * 10) return `${Math.round(pct)}%`;
  return `${((pct > limit ? Math.ceil(tenths) : Math.floor(tenths)) / 10).toFixed(1)}%`;
}

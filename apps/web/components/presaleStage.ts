// 첫 화면(관심 공고)도 쓰므로 지도 코드와 따로 둔다
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
/** 오늘(YYYY-MM-DD) 기준 진행 단계 */
export function presaleStage(p: Record<'receiptBegin' | 'receiptEnd' | 'winnerDate' | 'contractBegin' | 'contractEnd', string | null>, today: string): { label: string; done: boolean } {
  if (p.receiptBegin && today < p.receiptBegin) {
    const d = daysBetween(today, p.receiptBegin);
    return { label: `접수 D-${d}`, done: false };
  }
  if (p.receiptEnd && today <= p.receiptEnd) return { label: '접수 중', done: false };
  if (p.winnerDate && today <= p.winnerDate) return { label: '발표 대기', done: false };
  // 발표가 끝나고 계약이 시작되기 전 (보통 1~2주: 서류를 내고 계약금을 마련하는 때)
  if (p.contractBegin && today < p.contractBegin) return { label: `계약 D-${daysBetween(today, p.contractBegin)}`, done: false };
  if (p.contractEnd && today <= p.contractEnd) return { label: '계약 중', done: false };
  return { label: '마감', done: true };
}

/** 주택형 '084.9800A' → '84A' */
export const typeLabel = (t: string) => {
  const n = parseFloat(t);
  return Number.isFinite(n) ? `${Math.floor(n)}${t.replace(/^[\d.]+/, '')}` : t;
};

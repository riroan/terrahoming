import { POLICY_PRODUCTS, type LimitKind, type PolicyProduct, type PurchaseInput } from '@terrahoming/engine';

export const policyProduct = (id: unknown): PolicyProduct | undefined => POLICY_PRODUCTS.find((p) => p.id === id);

/** 저장된 '고른 정책대출'을 계산에 쓸 수 있게 고친다. 모르는 상품이거나 깨졌으면 없는 것으로 (은행 주담대로 계산) */
export function cleanPolicyLoan(v: unknown): PurchaseInput['policyLoan'] {
  if (!v || typeof v !== 'object') return undefined;
  const { id, household } = v as { id?: unknown; household?: unknown };
  const product = policyProduct(id);
  if (!product || !household || typeof household !== 'object') return undefined;
  const h = household as Record<string, unknown>;
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : undefined);
  return {
    id: product.id,
    household: {
      newlywed: h.newlywed === true,
      newborn: h.newborn === true,
      dualIncome: h.dualIncome === true,
      lowerIncome: num(h.lowerIncome),
      children: num(h.children),
      seoul: typeof h.seoul === 'boolean' ? h.seoul : undefined,
      netAssets: num(h.netAssets) ?? 0,
      singleAge: num(h.singleAge),
    },
  };
}

const LIMIT_NAME: Record<LimitKind, string> = { ltv: 'LTV', cap: '총액 한도', dsr: 'DSR', budget: '내 월 상환 상한' };
/** 한도를 정한 것의 이름. 정책대출은 DSR 대신 DTI, 시가별 총액 한도 대신 상품 한도를 본다 */
export const limitName = (k: LimitKind, policy: unknown): string => (policy && k === 'dsr' ? 'DTI' : policy && k === 'cap' ? '상품 한도' : LIMIT_NAME[k]);
/** 엘티브이가, 한도가, 디에스알이·디티아이가 */
export const limitJosa = (k: LimitKind, policy: unknown): string => (k === 'budget' || (k === 'dsr' && !policy) ? '이' : '가');

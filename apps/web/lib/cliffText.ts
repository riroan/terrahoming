import { formatManwon as won, type PriceCliff } from '@terrahoming/engine';

/**
 * '~ 낮춰 8억 9,999만 (경계 바로 아래)로 맞추면 …' 뒤에 붙는 효과.
 * 대출은 100만 단위로 내려가서 비용이 준 만큼 대출도 줄면 필요한 현금은 그대로다: '0만 줄어요'라고 하지 않는다
 */
export function cliffText(c: PriceCliff): string {
  const loan = c.loanJump > 1 ? `대출 한도가 ${won(c.loanJump)}` : '';
  const cost = c.costJump > 1 ? `취득세·중개보수 등이 ${won(c.costSaved)}` : '';
  const target = `${won(c.price)}${c.price % 10_000 === 9_999 ? ' (경계 바로 아래)' : ' 이하'}로 맞추면`;
  if (c.cashSaved >= 10) return `${target} ${[loan && `${loan} 늘고`, cost && `${cost} 줄어`].filter(Boolean).join(' ')} 필요한 현금이 ${won(c.cashSaved)} 줄어요.`;
  return `${target} ${loan && cost ? `${loan} 늘고 ${cost} 줄어요.` : loan ? `${loan} 늘어요.` : `${cost} 줄어요.`}`;
}

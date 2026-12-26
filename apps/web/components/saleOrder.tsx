'use client';

import { useMemo } from 'react';
import { calcPurchase, DEAL_RULES, formatManwon as won, maxAffordablePrice, rulesAtClosing, type PurchaseInput, type RuleSet } from '@terrahoming/engine';
import { Help } from './ui';

/** 갈아타기: 먼저 팔 때와 먼저 살 때 살 수 있는 집값·대출·잔금일 현금·매달 갚는 돈 */
export function SaleOrder({ input, rules: today, closing, saleCash, lateLease, oldYearly, oldEntered }: {
  /** 기존 집 대출 원리금을 뺀 조건 (현금에는 판 돈이 들어 있다) */
  input: PurchaseInput;
  rules: RuleSet;
  /** 잔금 무렵 규칙 (오늘과 같으면 null) */
  closing: RuleSet | null;
  saleCash: number;
  /** 잔금일 뒤에 돌려받는 보증금 */
  lateLease: number;
  /** 기존 집 대출의 1년 원리금 */
  oldYearly: number;
  /** 그 원리금을 '기타 대출'에 이미 넣어 따로 더하지 않는지 */
  oldEntered: boolean;
}) {
  const [sell, buy] = useMemo(() => {
    const at = (cash: number, debt: number) => {
      const x = { ...input, cash: Math.max(0, cash - lateLease), otherAnnualDebt: input.otherAnnualDebt + debt };
      const r = calcPurchase(x, rulesAtClosing(today, closing, (y) => calcPurchase(x, y).loan).rules);
      const { price: _price, ...rest } = x;
      const maxAt = (y: RuleSet) => maxAffordablePrice(rest, y).price;
      return { max: maxAt(rulesAtClosing(today, closing, maxAt).rules), loan: r.loan, left: cash - lateLease - r.cashNeeded, monthly: r.monthlyPayment };
    };
    return [at(input.cash, 0), at(input.cash - saleCash, oldEntered ? 0 : oldYearly)] as const;
  }, [input, today, closing, saleCash, lateLease, oldYearly, oldEntered]);
  const left = (v: number) => (Math.round(v) < 0 ? <><b className="inline-block text-brick">{won(Math.round(-v))}</b> <b className="inline-block text-brick">부족</b></> : <><span className="inline-block">{won(Math.round(v))}</span> 남음</>);
  const rows: Array<[string, React.ReactNode, React.ReactNode]> = [
    ['살 수 있는 집값', <b key="s">{won(sell.max)}</b>, <b key="b">{won(buy.max)}</b>],
    [`${won(input.price)} 집 대출`, <span key="s">{won(sell.loan)}</span>, <span key="b">{won(buy.loan)}</span>],
    ['잔금일 현금', left(sell.left), left(buy.left)],
    ['매달 갚는 돈', won(Math.round(sell.monthly)), won(Math.round(buy.monthly + oldYearly / 12))],
    ['기존 집 팔 기한', '새 집 잔금 전', input.region === 'regulated' ? `${DEAL_RULES.tempTwoHomes.bothAdjustedYears}~${DEAL_RULES.tempTwoHomes.years}년` : `${DEAL_RULES.tempTwoHomes.years}년`],
  ];
  return (
    <div className="mb-5">
      <h3 className="flex items-center gap-0.5 font-bold">
        먼저 팔기와 먼저 사기
        <Help term="먼저 팔기와 먼저 사기">먼저 사면 판 돈 없이 잔금을 내고, 팔 때까지 두 집 대출을 같이 갚아요. 팔 기한은 양도세 비과세(일시적 2주택) 기준이에요. 처분 조건으로 대출받았다면 은행과 약정한 기한이 더 짧을 수 있어요.</Help>
      </h3>
      <table className="mt-1 w-full text-sm sm:text-[15px]">
        <thead>
          <tr className="border-b border-line text-left text-sm text-mute">
            <th className="py-1.5 font-normal"><span className="sr-only">항목</span></th>
            <th scope="col" className="px-1 py-1.5 text-right font-normal">먼저 팔기</th>
            <th scope="col" className="py-1.5 pl-1 text-right font-normal">먼저 사기</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([k, a, b]) => (
            <tr key={k} className="border-b border-line">
              <th scope="row" className="py-2 pr-1 text-left text-sm font-normal text-mute [word-break:keep-all]">{k}</th>
              <td className="px-1 py-2 text-right tabular-nums [&>*]:whitespace-nowrap">{a}</td>
              <td className="py-2 pl-1 text-right tabular-nums [&>*]:whitespace-nowrap">{b}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

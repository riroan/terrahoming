'use client';

import { useEffect, useMemo, useState } from 'react';
import { addMonths, DEAL_RULES, formatManwon as won, LEASE_RULES, leaseTiming, tenantPurchase, type PurchaseInput, type RuleSet } from '@terrahoming/engine';
import { addDays, DEAL_DATES_EVENT, loadDealDates, needsPermit } from '@/lib/dealDates';
import { useDecideShared } from '@/lib/decideShared';
import { useKept } from '@/lib/kept';
import { pctMonthlySaving } from '@/lib/monthlySaving';
import type { SaleTimingValue } from './SaleTiming';
import { Help, MoneyInput } from './ui';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const ko = (s: string) => { const [y, m, d] = s.split('-').map(Number); return `${y}. ${m}. ${d}.`; };

/** 세입자가 있는 집을 사서, 세입자가 나갈 때 보증금을 돌려주고 들어가 살 때: 두 번에 나눠 드는 돈 */
export function TenantPurchasePanel({ input: all, rules, leaseDeposit = 0, saleCash = 0, onSchedule }: {
  /** 현금에 지금 집 보증금이 더해져 있다 */
  input: PurchaseInput;
  rules: RuleSet;
  leaseDeposit?: number;
  /** 현금에 더해진 기존 집 판 돈 */
  saleCash?: number;
  onSchedule: () => void;
}) {
  const [saleTiming] = useKept<SaleTimingValue>('schedule.saleTiming', 'sellFirst', ['sellFirst', 'sold', 'buyFirst']);
  const saleOut = saleTiming === 'buyFirst' ? saleCash : 0;
  // 지금 집 보증금은 들어가 살 때에야 돌려받으니 잔금에는 쓰지 못한다. 팔고도 빚이 남아 음수면 그대로 두어 모자란 돈에 다 잡히게 한다
  const input = useMemo(() => ({ ...all, cash: all.cash - leaseDeposit - saleOut }), [all, leaseDeposit, saleOut]);
  const shared = useDecideShared();
  const [deposit, setDeposit] = useKept('tenant.deposit', shared.deposit !== null && shared.monthlyRent === 0 && shared.deposit < input.price ? shared.deposit : Math.round((input.price * 0.55) / 1000) * 1000);
  // 여기서 고치기 전까지는 저축 로드맵의 값을 따른다 (금액으로 넣었으면 그 금액, 소득의 %면 그만큼)
  const [roadmap] = useKept('savings.monthly', Math.max(50, Math.round((input.annualIncome / 12) * 0.3 / 10) * 10));
  const [byPct, setByPct] = useState<number | null>(null);
  useEffect(() => setByPct(pctMonthlySaving(input.annualIncome)), [input.annualIncome]);
  const [saving, setSaving] = useKept('tenant.saving', byPct ?? roadmap);
  const [kept, setExpiry] = useKept<string>('tenant.expiry', '');
  const [balance, setBalance] = useState('');
  const [today, setToday] = useState('');
  useEffect(() => {
    const read = () => {
      const d = loadDealDates(all);
      setBalance(iso(addDays(d.contract, d.balanceDays)));
      setToday(iso(new Date()));
    };
    read();
    window.addEventListener(DEAL_DATES_EVENT, read);
    return () => window.removeEventListener(DEAL_DATES_EVENT, read);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsPermit(all)]);
  // 넣지 않으면 잔금 1년 뒤로 본다
  const typed = /^\d{4}-\d{2}-\d{2}$/.test(kept);
  const expiry = typed ? kept : balance ? addMonths(balance, 12) : '';
  const t = useMemo(
    () => (balance && expiry ? tenantPurchase(input, rules, { deposit, balance, moveOut: expiry, monthlySaving: saving, lateCash: leaseDeposit }) : null),
    [input, rules, deposit, balance, expiry, saving, leaseDeposit],
  );
  if (!t) return null;

  const { tenantReturnLoan: back, permitDeferral, permit, jeonseLoanRecall } = DEAL_RULES;
  /** 등기 후 3개월 안에 돌려줄 때 받을 수 있는 대출 (구입 대출 한도, 보증금까지) */
  const soonLoan = Math.min(t.vacant.loan, Math.floor(t.deposit / 100) * 100);
  const timing = leaseTiming(expiry, balance, today);
  const capArea = rules.capRegions.includes(input.region);
  const switching = input.owner !== 'firstTime' && input.owner !== 'noHome';
  /** 집이 있으면 허가구역에서 세입자를 두고 살 수 없다 */
  const barred = switching && input.region === 'regulated';
  const notes: Array<{ bad?: boolean; title: string; body: string }> = [
    ...(barred ? [] : [balance > timing.noticeBy
      ? { bad: true, title: '세입자가 2년 더 살 수도 있어요', body: `잔금일이 만기 ${LEASE_RULES.noticeByMonths}개월 전(${ko(timing.noticeBy)})보다 늦어요. 그 전에 세입자가 갱신을 요구하면 막기 어려우니, 나간다는 확인서를 계약 전에 받으세요.` }
      : { title: `등기는 ${ko(timing.noticeBy)}까지`, body: `세입자는 ${ko(timing.renewalFrom)}부터 ${ko(timing.noticeBy)}까지 2년 갱신을 요구할 수 있어요. 그 안에 등기를 마치고 직접 살겠다고 알려야 거절할 수 있어요. 이미 한 번 갱신한 세입자는 다시 요구할 수 없어요.` }]),
    ...(input.region === 'regulated'
      ? [barred
          ? { bad: true, title: '허가구역이 아닌 집만 이렇게 살 수 있어요', body: '규제지역 아파트는 대부분 토지거래허가구역이에요. 계약 전에 그 집이 허가구역인지 구청에 확인하세요.' }
          : { title: '토지거래허가구역이면 무주택자만', body: `${ko(permitDeferral.noHomeSince)}부터 계속 무주택이어야 하고 ${ko(permitDeferral.applyUntil)}까지 신청해야 입주를 미뤄 줘요. 들어간 뒤에는 2년 살아야 해요.` }]
      : []),
    ...(switching
      ? []
      : input.region === 'regulated' && input.price > jeonseLoanRecall.regulatedAptOver
        ? [{ title: '내가 전세대출로 살고 있다면', body: '아파트를 사면 전세대출은 내 대출 만기와 이 세입자 만기 중 먼저 오는 날까지만 쓸 수 있고, 연장이 안 돼요. 그 뒤에 살 곳을 미리 정하세요.' }]
        : input.region === 'metro'
          ? [{ title: '내가 전세대출로 살고 있다면', body: '2027년부터 수도권 아파트를 세놓고 들어가 산 적이 없으면 전세대출을 새로 받거나 연장하기 어려워요. 세입자를 이어받은 집은 예외가 될 수 있으니 은행에 먼저 물어보세요.' }]
          : []),
    { title: '계약서에 보증금 승계를 적으세요', body: '임대차계약서로 보증금·만기·갱신 여부를 확인하고, 세입자가 받은 전세대출이 있는지도 물어보세요.' },
    ...(input.owner === 'firstTime' ? [{ title: '생애최초 취득세 감면은 구청에 먼저', body: '들어가 살 집이어야 깎아 줘요. 세입자가 남아 있어도 되는지 확인하세요.' }] : []),
  ];

  const Step = ({ when, title, total, rows, short, bad = short > 0 }: { when: string; title: string; total: number; rows: Array<[string, number]>; short: number; bad?: boolean }) => (
    <li className="relative pb-5 last:pb-0">
      <span className={`absolute -left-[27px] top-1 h-3 w-3 rounded-full ${bad ? 'bg-brick' : 'bg-ink'}`} />
      <p className="text-sm text-mute tabular-nums">{when}</p>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <b className="min-w-0 text-lg">{title}</b>
        <span className="num ml-auto text-lg font-bold">{won(total)}</span>
      </div>
      <dl className="mt-1 grid gap-0.5 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="flex flex-wrap justify-between gap-x-3">
            <dt className="text-mute">{k}</dt>
            <dd className="num ml-auto">{v < 0 ? `−${won(-v)}` : won(v)}</dd>
          </div>
        ))}
      </dl>
      {short > 0 && <p className="mt-1 border-l-[3px] border-brick bg-brick-soft px-3 py-1 text-sm">여기까지 현금이 {won(short)} 모자라요.</p>}
    </li>
  );

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="grid content-start gap-3">
        <MoneyInput id="tn-deposit" label="세입자 보증금" value={deposit} onChange={setDeposit} steps={[1000, 5000]} />
        {deposit > input.price && <p role="alert" className="text-[13px] font-bold text-brick">보증금이 매매가보다 커요. 매매가까지만 계산해요.</p>}
        <div>
          <label htmlFor="tn-expiry" className="mb-1 block text-sm text-mute">세입자 계약 만기일</label>
          <input id="tn-expiry" type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} className="min-h-11 w-full rounded-lg border border-line bg-stone px-3 text-[16px]" />
          <p className="mt-1 text-[13px] text-mute">
            잔금일은 {ko(balance)}로 봐요.{' '}
            <button type="button" onClick={onSchedule} className="min-h-9 font-bold underline underline-offset-2">잔금일 바꾸기</button>
          </p>
        </div>
        <MoneyInput id="tn-saving" label="그동안 매달 모을 돈" value={saving} onChange={setSaving} steps={[10, 50]} />
      </div>
      {t.leavesFirst ? (
        <p role="alert" className="self-start border-l-[3px] border-line px-3 py-1.5 text-sm">
          <b>만기가 잔금일보다 빨라요.</b> 세입자가 먼저 나가면 빈집을 사는 것과 같아, 내 돈 {won(t.vacant.own)}과 주담대 {won(t.vacant.loan)}으로 사요.
        </p>
      ) : (
      <div>
        {saleOut > 0 && <p className="mb-3 text-[13px] text-mute">기존 집 판 돈 {won(saleOut)}은 뺐어요 (돈 내는 일정에서 &lsquo;먼저 사고 나중에 팔기&rsquo;를 골랐어요).</p>}
        <ol className="relative grid gap-0 border-l-2 border-ink pl-5">
          <Step
            when={ko(balance)}
            title="잔금 때 내 돈"
            total={t.cashAtClosing}
            rows={[['매매가', input.price], ['세입자 보증금', -t.deposit], ['취득세·중개보수 등', t.cashAtClosing - input.price + t.deposit]]}
            short={t.shortAtClosing}
          />
          <Step
            when={ko(expiry)}
            title="세입자가 나갈 때 내 돈"
            total={t.cashAtMove}
            rows={[
              ['돌려줄 보증금', t.deposit],
              ...(t.moveCosts > 0 ? [['이사·수리비', t.moveCosts] as [string, number]] : []),
              ['보증금 돌려줄 대출', -t.loan],
            ]}
            // 잔금은 되고 이때만 모자라면 아래 결론 줄이 말한다
            short={t.shortAtClosing > 0 ? t.shortAtMove : 0}
            bad={t.shortAtMove > 0}
          />
        </ol>
        {barred && (
          <p className="mt-4 border-l-[3px] border-brick bg-brick-soft px-3 py-1.5 text-sm" role="note">
            <b>허가구역이면 이렇게 살 수 없어요.</b> 집이 있으면 입주를 미룰 수 없어서, 허가받고 {permit.closeWithinMonths}개월 안에 세입자가 나가고 잔금까지 마쳐야 해요.
          </p>
        )}
        {t.shortAtClosing > 0 ? (
          <p className="mt-4 border-l-[3px] border-brick bg-brick-soft px-3 py-1.5 text-sm" role="note">
            <b>잔금부터 {won(t.shortAtClosing)} 모자라요.</b> 세입자가 있으면 은행이 보증금을 먼저 빼서 살 때 주담대를 받기 어려워요.
          </p>
        ) : t.shortAtMove > 0 ? (
          <p className="mt-4 border-l-[3px] border-brick bg-brick-soft px-3 py-1.5 text-sm" role="note">
            <b>{barred ? '허가구역이 아니어도 들어갈 때' : '살 수는 있지만 들어갈 때'} {won(t.shortAtMove)} 모자라요.</b>{' '}
            {t.monthlyToSave === null
              ? '세입자가 나가기 전에 마련해야 해요.'
              : t.monthlyToSave > input.annualIncome / 12
                ? `${t.months}개월 저축만으로는 채우기 어려워요.`
                : `잔금 뒤 ${t.months}개월 동안 매달 ${won(t.monthlyToSave)}씩 모아야 해요.`}
          </p>
        ) : (
          <p className="mt-4 border-l-[3px] border-ok bg-ok/10 px-3 py-1.5 text-sm" role="note">
            <b>{barred && '허가구역이 아니면 '}잔금도 보증금도 낼 수 있어요.</b> {t.loan > 0 && `들어간 뒤 매달 ${won(t.monthlyPayment)}씩 갚아요.`}
          </p>
        )}
        {(t.saved > 0 || leaseDeposit > 0) && (
          <p className="mt-1.5 text-[13px] text-mute">
            세입자가 나갈 때까지 {[t.saved > 0 && `모을 돈 ${won(t.saved)}`, leaseDeposit > 0 && `돌려받을 내 보증금 ${won(leaseDeposit)}`].filter(Boolean).join('과 ')}을 보탰어요.
          </p>
        )}
        {t.returnCapped && soonLoan > t.loan && (
          <p className="mt-3 rounded-xl border border-line px-3 py-2.5 text-sm" role="note">
            <b>보증금 돌려줄 대출은 {won(back.cap)}까지예요.</b>{' '}
            수도권·규제지역은 등기하고 {back.purchaseWithinMonths}개월이 지나면 이만큼만 나와요. {typed ? `잔금일을 ${ko(addMonths(expiry, -back.purchaseWithinMonths))}~${ko(timing.noticeBy)} 사이로 잡으면` : `만기가 ${back.purchaseWithinMonths}개월 안에 오는 집이면`} {won(soonLoan)}까지 나올 수 있으니 은행에 먼저 물어보세요.
          </p>
        )}
        <table className="mt-4 w-full border-collapse text-sm">
          <caption className="mb-1 text-left font-bold">
            <span className="inline-flex items-center gap-0.5">바로 들어가는 집과 비교<Help term="세 낀 집과 바로 들어가는 집">같은 값의 비어 있는 집은 살 때 주담대를 쓰고 바로 들어가요. 세 낀 집은 처음에는 적은 돈으로 사지만, 들어갈 때 대출이 적게 나오면 내 돈이 모두 더 들 수 있어요.</Help></span>
          </caption>
          <thead>
            <tr className="border-b-2 border-ink text-right text-[13px] text-mute">
              <th className="py-1.5 text-left font-normal"><span className="sr-only">항목</span></th>
              <th scope="col" className="py-1.5">세 낀 집</th>
              <th scope="col" className="py-1.5">바로 입주</th>
            </tr>
          </thead>
          <tbody>
            {([['잔금 때 내 돈', t.cashAtClosing, t.vacant.own], ['내 돈 모두', t.totalOwn, t.vacant.own], ['대출', t.loan, t.vacant.loan]] as const).map(([k, a, b]) => (
              <tr key={k} className="border-b border-line">
                <th scope="row" className="py-1.5 text-left font-normal">{k}</th>
                <td className="num py-1.5 pl-2 text-right font-bold">{won(a)}</td>
                <td className="num py-1.5 pl-3 text-right">{won(b)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <ul className="mt-4 grid gap-2 text-sm" aria-label="세 낀 집을 살 때 확인할 것">
          {notes.map((n) => (
            <li key={n.title} className={`border-l-[3px] px-3 py-1 ${n.bad ? 'border-brick bg-brick-soft' : 'border-line'}`}>
              <b className="block">{n.title}</b>
              {n.body}
            </li>
          ))}
          {!capArea && t.loan < t.deposit && <li className="border-l-[3px] border-line px-3 py-1"><b className="block">대출은 은행마다 달라요</b>보증금 돌려줄 대출을 얼마까지 해 주는지 사기 전에 물어보세요.</li>}
        </ul>
      </div>
      )}
    </div>
  );
}

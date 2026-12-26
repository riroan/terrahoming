'use client';

import { useState } from 'react';
import { districtsOf, PROVINCES, type OwnerStatus, type Province } from '@terrahoming/engine';
import { MoneyInput, Select, districtOptions } from './ui';

export interface QuickStartValues {
  province: Province;
  district: string;
  owner: OwnerStatus;
  cash: number;
  annualIncome: number;
  /** 잔금일에 돌려받을 전세 보증금 */
  leaseDeposit: number;
  /** 신용대출 잔액 (안 넣으면 0) */
  credit: number;
  /** 자동차 할부·학자금처럼 해마다 갚는 돈 (안 넣으면 0) */
  otherDebt: number;
  /** 갈아타기: 기존 집 시세·남은 대출 */
  sale?: { salePrice: number; loanBalance: number };
}

const OWNER_CHOICES: Array<[OwnerStatus, string]> = [
  ['firstTime', '집을 가진 적 없음'],
  ['noHome', '지금은 없음 (전에 있었음)'],
  ['oneHomeDispose', '1채 있음, 팔고 갈아타기'],
];

/** 첫 방문: 몇 가지만 물어보고 "얼마짜리까지 되나"로 바로 보여 준다 */
export function QuickStart({ onDone, onSkip }: { onDone: (v: QuickStartValues) => void; onSkip: () => void }) {
  const [province, setProvince] = useState<Province>('seoul');
  const [district, setDistrict] = useState('');
  const [owner, setOwner] = useState<OwnerStatus>('firstTime');
  // 금액은 예시로 채우지 않고 비워 두고 꼭 넣게 한다
  const [cash, setCash] = useState<number | null>(null);
  const [income, setIncome] = useState<number | null>(null);
  const [renting, setRenting] = useState(false);
  const [lease, setLease] = useState<number | null>(null);
  const [salePrice, setSalePrice] = useState<number | null>(null);
  const [saleLoan, setSaleLoan] = useState<number | null>(null);
  const [credit, setCredit] = useState<number | null>(null);
  const [otherMonthly, setOtherMonthly] = useState<number | null>(null);
  const [tried, setTried] = useState(false);
  const dispose = owner === 'oneHomeDispose';
  // 비어 있는 필수 칸 (화면 순서)
  const missing = [
    cash === null && 'qs-cash',
    dispose && salePrice === null && 'qs-sale',
    dispose && saleLoan === null && 'qs-saleLoan',
    !dispose && renting && lease === null && 'qs-lease',
    income === null && 'qs-income',
  ].filter((x): x is string => Boolean(x));
  const districts = districtsOf(province);
  return (
    <section aria-labelledby="qs-h" className="rounded-2xl border-2 border-ink bg-panel p-5">
      <h2 id="qs-h" className="text-xl font-extrabold">처음이면 몇 가지만 알려 주세요</h2>
      <p className="mt-1 text-[15px] text-mute">얼마짜리 집까지 살 수 있는지 바로 계산해요.</p>
      <form
        // 금액이 증감 단위(500만 등)에 안 맞아도 제출되게
        noValidate
        className="mt-4 grid gap-3.5 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (missing.length) {
            setTried(true);
            document.getElementById(missing[0]!)?.focus();
            return;
          }
          onDone({
            province,
            district,
            owner,
            cash: cash ?? 0,
            annualIncome: income ?? 0,
            credit: Math.max(0, credit ?? 0),
            otherDebt: Math.max(0, otherMonthly ?? 0) * 12,
            leaseDeposit: renting && !dispose ? Math.max(0, lease ?? 0) : 0,
            sale: dispose ? { salePrice: Math.max(0, salePrice ?? 0), loanBalance: Math.max(0, saleLoan ?? 0) } : undefined,
          });
        }}
      >
        <Select
          id="qs-prov"
          label="① 어디에 살고 싶나요"
          value={province}
          options={PROVINCES}
          onChange={(p) => {
            setProvince(p);
            setDistrict('');
          }}
        />
        {districts.length > 0 ? (
          <Select id="qs-dist" label={province === 'other' ? '지역' : '시·군·구'} value={district} options={districtOptions(province)} onChange={setDistrict} />
        ) : (
          <div className="hidden sm:block" />
        )}
        <fieldset className="sm:col-span-2">
          <legend className="mb-1 text-sm text-mute">② 지금 집이 있나요</legend>
          <div className="grid gap-1.5 sm:grid-cols-3">
            {OWNER_CHOICES.map(([o, t]) => (
              <button
                key={o}
                type="button"
                aria-pressed={owner === o}
                onClick={() => setOwner(o)}
                className={`min-h-11 rounded-lg border px-3 text-[15px] ${owner === o ? 'border-ink bg-ink text-stone' : 'border-line bg-stone'}`}
              >
                {t}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="grid content-start gap-2">
          <div>
            <MoneyInput id="qs-cash" label="③ 쓸 수 있는 현금" value={cash} onChange={setCash} onClear={() => setCash(null)} required showMissing={tried} placeholder="예: 20,000 (2억)" />
            <p className="mt-1 text-[13px] text-mute">예금·적금·주식처럼 바로 쓸 돈만 넣으세요. {owner === 'oneHomeDispose' ? '기존 집 판 돈' : '돌려받을 보증금'}은 아래에서 따로 넣어요.</p>
          </div>
          {owner === 'oneHomeDispose' ? (
            <div className="grid gap-2 min-[400px]:grid-cols-2">
              <MoneyInput id="qs-sale" label="기존 집 시세" value={salePrice} onChange={setSalePrice} onClear={() => setSalePrice(null)} required showMissing={tried} steps={[5_000]} />
              <MoneyInput id="qs-saleLoan" label="기존 집 남은 대출" value={saleLoan} onChange={setSaleLoan} onClear={() => setSaleLoan(null)} required showMissing={tried} placeholder="없으면 0" steps={[1_000]} />
            </div>
          ) : (
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[15px]">
            <input type="checkbox" checked={renting} onChange={(e) => setRenting(e.target.checked)} className="h-5 w-5 shrink-0 accent-ink" />
            <span className="min-w-0">지금 전세·월세로 살고 있어요 (보증금은 잔금에 보태요)</span>
          </label>
          )}
          {renting && owner !== 'oneHomeDispose' && (
            <div>
              {/* 넣기 전에 읽도록 안내를 칸 위에 둔다 */}
              <p id="qs-lease-hint" className="mb-1 text-[13px] text-mute">전세대출이 있으면 갚을 몫을 뺀 금액을 넣으세요.</p>
              <MoneyInput id="qs-lease" label="돌려받을 보증금" value={lease} onChange={setLease} onClear={() => setLease(null)} required showMissing={tried} />
            </div>
          )}
        </div>
        <MoneyInput id="qs-income" label="④ 연소득 (세전, 부부 합산 가능)" value={income} onChange={setIncome} onClear={() => setIncome(null)} required showMissing={tried} placeholder="예: 6,000 (6천만)" steps={[500, 1_000]} />
        <MoneyInput id="qs-credit" label="⑤ 신용대출 잔액 (있으면)" value={credit} onChange={setCredit} onClear={() => setCredit(null)} placeholder="없으면 비워 두세요" steps={[500, 1_000]} />
        <MoneyInput id="qs-other" label="⑥ 자동차 할부·학자금 등 매달 갚는 돈 (있으면)" value={otherMonthly} onChange={setOtherMonthly} onClear={() => setOtherMonthly(null)} placeholder="없으면 비워 두세요" steps={[10, 50]} />
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          {/* 휴대폰에서는 주 버튼을 칸 가득 (엄지로 누르기 쉽게), 넓은 화면은 글 폭 */}
          <button type="submit" className="min-h-12 w-full rounded-lg bg-brick px-6 text-[16px] font-bold text-stone sm:w-auto">
            얼마까지 되는지 보기
          </button>
          {tried && missing.length > 0 && (
            <p role="alert" className="w-full text-[14px] font-bold text-brick sm:order-last">
              * 표시한 칸을 채워 주세요 ({missing.length}칸 남았어요).
            </p>
          )}
          <button type="button" onClick={onSkip} className="mx-auto min-h-12 px-2 text-[15px] text-mute underline sm:mx-0">
            예시로 둘러보기
          </button>
        </div>
      </form>
    </section>
  );
}

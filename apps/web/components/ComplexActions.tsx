'use client';

import { withSeoul } from '@/lib/policyLoan';
import { calcPurchase, formatManwon as won, placeOf, regionOf } from '@terrahoming/engine';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { readMapBasis } from '@/lib/mapBasis';
import { LineChart } from './ui';
import { FOCUS_KEY, VIEW_KEY, WATCH_MAX, useStored, isWatched, type Item, type Watched } from './KakaoMarketMap';

/** 계산기에 넣어 둔 조건이 있으면 이 가격으로 샀을 때 현금이 남는지 바로 보여 준다 (지역 규제는 이 집 기준) */
export function MyFit({ price, areaM2, place }: { price: number; areaM2: number; place: string }) {
  const [r, setR] = useState<{ gap: number; monthly: number; not?: string } | null>(null);
  useEffect(() => {
    const b = readMapBasis();
    if (!b) return;
    const { province, district } = placeOf(place);
    const x = calcPurchase({ ...withSeoul(b.basis.input, province === 'seoul'), price, region: regionOf(province, district), over85: areaM2 > 85, presale: undefined }, b.rules);
    setR({ gap: x.cashGap, monthly: x.monthlyPayment, not: x.policy && x.loan <= 0 ? x.policy.product.name : undefined });
  }, [price, areaM2, place]);
  return (
    // 저장된 조건이 있으면 늦게 채워져도 아래 버튼이 밀리지 않게 자리를 둔다 (처음 온 사람에게는 빈 줄을 남기지 않는다)
    <p className="num mt-1 whitespace-normal text-[15px] empty:mt-0 [.hr-returning_&]:min-h-6">
      {r && (
        <>
          내 조건이면 <b className={r.gap < 0 ? 'text-brick' : 'text-ok'}>{r.gap < 0 ? `현금 ${won(-r.gap)} 부족` : `현금 ${won(r.gap)} 남음`}</b>
          <span className="text-mute"> · {r.not ? `${r.not} 대상이 아닌 집` : `월 ${won(r.monthly)}`}</span>
        </>
      )}
    </p>
  );
}

/** 단지 페이지: 관심 단지 담기와 지도에서 보기 */
export function ComplexActions({ item }: { item: Item }) {
  const router = useRouter();
  const [watch, setWatch] = useStored<Watched[]>('homeready.apt.watch.v1', [], isWatched);
  const watching = watch.some((w) => w.id === item.id);
  const [copied, setCopied] = useState(false);
  const share = () => {
    const url = window.location.href;
    if (navigator.share) void navigator.share({ title: `${item.name} 실거래가`, url }).catch(() => {});
    else
      void navigator.clipboard?.writeText(url).then(
        () => setCopied(true),
        () => {},
      );
  };
  return (
    // 휴대폰에서는 보조 버튼 셋을 한 줄 세 칸으로 (2+1로 꺾이지 않게)
    <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
      <button
        type="button"
        aria-pressed={watching}
        disabled={!watching && watch.length >= WATCH_MAX}
        onClick={() => setWatch(watching ? watch.filter((w) => w.id !== item.id) : [...watch, { ...item, seen: item.lastDate ?? undefined }])}
        className="min-h-11 rounded-lg border border-line px-2 text-[13px] font-bold leading-tight disabled:opacity-40 sm:px-3 sm:text-sm"
      >
        {watching ? '★ 관심 단지' : <>☆ 관심 단지<span className="max-sm:hidden">에 담기</span></>}
      </button>
      <button
        type="button"
        onClick={() => {
          // 시세 지도를 이 단지 자리에서 카드를 연 채로 연다
          try {
            sessionStorage.setItem(VIEW_KEY, JSON.stringify({ lat: item.lat, lng: item.lng, level: 4 }));
            sessionStorage.setItem(FOCUS_KEY, JSON.stringify(item));
            localStorage.setItem('homeready.map.type.v1', JSON.stringify('apt'));
            localStorage.setItem('homeready.map.mode.v1', JSON.stringify('kakao'));
          } catch {
            /* 무시 */
          }
          router.push('/map');
        }}
        className="min-h-11 rounded-lg border border-line px-2 text-[13px] leading-tight sm:px-3 sm:text-sm"
      >
        <span className="max-sm:hidden">시세 </span>지도에서 보기
      </button>
      <button type="button" onClick={share} className="min-h-11 rounded-lg border border-line px-2 text-[13px] leading-tight sm:px-3 sm:text-sm">
        {copied ? '링크를 복사했어요' : '링크 공유'}
      </button>
    </div>
  );
}

/** 가장 거래가 많은 면적의 월별 매매 중앙값 */
export function ComplexChart({ areaM2, months }: { areaM2: number; months: Array<{ month: string; median: number; count: number }> }) {
  // 거래가 없던 달도 자리를 비워 둔다 (건너뛰면 석 달 사이 변화가 한 달 변화처럼 보인다)
  const all: Array<{ month: string; median: number }> = [];
  const by = new Map(months.map((m) => [m.month, m.median]));
  let [y, m] = months[0]!.month.split('-').map(Number) as [number, number];
  for (const end = months.at(-1)!.month; ; ) {
    const month = `${y}-${String(m).padStart(2, '0')}`;
    all.push({ month, median: by.get(month) ?? NaN });
    if (month >= end) break;
    if (++m > 12) [y, m] = [y + 1, 1];
  }
  return (
    <LineChart
      height={180}
      fit
      dots
      hideLegend
      xLabels={all.map((m) => `${Number(m.month.slice(5))}월`)}
      format={won}
      series={[{ label: `전용 ${areaM2}㎡ 매매 중앙값`, values: all.map((m) => m.median), color: 'var(--color-brick)', area: true }]}
    />
  );
}

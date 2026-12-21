'use client';

import { formatManwon as won } from '@terrahoming/engine';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { LineChart } from './ui';
import { VIEW_KEY, WATCH_MAX, useStored, type Item, type Watched } from './KakaoMarketMap';

/** 단지 페이지: 관심 단지 담기와 지도에서 보기 */
export function ComplexActions({ item }: { item: Item }) {
  const router = useRouter();
  const [watch, setWatch] = useStored<Watched[]>('homeready.apt.watch.v1', []);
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
          // 시세 지도를 이 단지 자리, 단지가 보이는 확대로 연다
          try {
            sessionStorage.setItem(VIEW_KEY, JSON.stringify({ lat: item.lat, lng: item.lng, level: 4 }));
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
  return (
    <LineChart
      height={180}
      fit
      dots
      hideLegend
      xLabels={months.map((m) => `${Number(m.month.slice(5))}월`)}
      format={won}
      series={[{ label: `전용 ${areaM2}㎡ 매매 중앙값`, values: months.map((m) => m.median), color: 'var(--color-brick)', area: true }]}
    />
  );
}

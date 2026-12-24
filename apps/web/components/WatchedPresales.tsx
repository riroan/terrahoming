'use client';

import { useToday } from '@/lib/useToday';
import { useEffect, useState } from 'react';
import type { PresaleItem } from './KakaoPresaleMap';
import { presaleStage } from './presaleStage';

/** 분양 지도에서 담은 관심 공고 중 아직 안 끝난 것을 첫 화면에 한 줄로 (담은 게 없으면 요청도 안 한다) */
export function WatchedPresales() {
  const [rows, setRows] = useState<{ id: string; name: string; label: string }[]>([]);
  const today = useToday();
  useEffect(() => {
    let ids: unknown;
    try {
      ids = JSON.parse(localStorage.getItem('homeready.presale.watch.v1') ?? '[]');
    } catch {
      return;
    }
    if (!Array.isArray(ids) || ids.length === 0) return;
    fetch('/api/market/presales')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { items?: PresaleItem[] } | null) => {
        const rows = (d?.items ?? []).flatMap((p) => {
          const s = presaleStage(p, today);
          return ids.includes(p.id) && !s.done ? [{ id: p.id, name: p.name, label: s.label }] : [];
        });
        setRows(rows);
      })
      .catch(() => {});
  }, [today]);
  if (rows.length === 0) return null;
  return (
    <a
      href="/map"
      onClick={() => {
        try {
          localStorage.setItem('homeready.map.type.v1', JSON.stringify('presale'));
        } catch {
          /* 저장이 안 되면 지도 기본(아파트)으로 */
        }
      }}
      className="mb-4 block break-words rounded-xl border border-line bg-panel px-4 py-3 text-sm hover:border-ink"
    >
      <b>관심 공고</b>{' '}
      {rows.slice(0, 3).map((r, i) => (
        <span key={r.id}>
          {i > 0 && ' · '}
          {r.name} <b className="text-brick">{r.label}</b>
        </span>
      ))}
      {rows.length > 3 && ` 외 ${rows.length - 3}곳`} <span aria-hidden>→</span>
    </a>
  );
}

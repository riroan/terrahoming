import { complexAreaStats, recentDealMonths, type ComplexAreaStat, type Rent, type Trade } from '@terrahoming/engine';
import type { RowDataPacket } from 'mysql2';
import { query } from '@/lib/db';
import { MAP_AREAS } from '@/lib/ingest';
import { readMonthFromDb } from '@/lib/molit';

export interface ComplexKey {
  lawd: string;
  dong: string;
  jibun: string;
  name: string;
}

export interface ComplexInfo extends ComplexKey {
  /** 시군구 전체 이름 ('서울특별시 강남구') */
  place: string;
  lat: number | null;
  lng: number | null;
  buildYear: number | null;
  deals12m: number;
  kapt?: { households: number; buildings: number | null; hall: string | null; heat: string | null; parking: number | null; subway: string | null; subwayMin: number | null; builder: string | null };
}

export const validComplexKey = (k: Partial<ComplexKey>): k is ComplexKey =>
  Boolean(k.lawd && MAP_AREAS.some((a) => a.code === k.lawd) && k.dong && k.jibun && k.name && k.name.length <= 100 && k.dong.length <= 40 && k.jibun.length <= 20);

/** 배치가 모은 단지 (없으면 null): 아무 이름으로나 불러 구 전체 달 자료를 읽게 하지 못하게 먼저 본다 */
export async function complexInfo(k: ComplexKey): Promise<ComplexInfo | null> {
  const [r] = await query<RowDataPacket>(
    `SELECT lawd, dong, jibun, name, lat, lng, build_year, deals_12m, households, buildings, hall, heat, parking, subway, subway_min, builder
     FROM complexes WHERE lawd = ? AND dong = ? AND jibun = ? AND name = ? LIMIT 1`,
    [k.lawd, k.dong, k.jibun, k.name],
  );
  if (!r) return null;
  return {
    lawd: r.lawd, dong: r.dong, jibun: r.jibun, name: r.name,
    place: MAP_AREAS.find((a) => a.code === r.lawd)?.name ?? '',
    lat: r.lat === null ? null : Number(r.lat),
    lng: r.lng === null ? null : Number(r.lng),
    buildYear: r.build_year ?? null,
    deals12m: Number(r.deals_12m ?? 0),
    ...(r.households ? { kapt: { households: r.households, buildings: r.buildings, hall: r.hall, heat: r.heat, parking: r.parking, subway: r.subway, subwayMin: r.subway_min, builder: r.builder } } : {}),
  };
}

const isMine = (k: ComplexKey) => (t: Trade) => t.dong === k.dong && t.jibun === k.jibun && t.aptName.slice(0, 100) === k.name;

/** 그 단지의 최근 12개월 매매(최근 순)와 면적별 매매·전세 중앙값 (DB에 쌓인 달 자료만 읽는다) */
export async function complexTrades(k: ComplexKey): Promise<{ trades: Trade[]; areas: ComplexAreaStat[] }> {
  const ymds = recentDealMonths(12);
  const [months, rentMonths] = await Promise.all([
    Promise.all(ymds.map((ymd) => readMonthFromDb('trade', k.lawd, ymd))),
    Promise.all(ymds.map((ymd) => readMonthFromDb('rent', k.lawd, ymd))),
  ]);
  const trades = months.flatMap((m) => (m?.rows ?? []) as Trade[]).filter(isMine(k)).sort((a, b) => b.date.localeCompare(a.date));
  // 전월세는 지번이 빠진 행도 있어 지번이 있을 때만 맞춰 본다
  const rents = rentMonths.flatMap((m) => (m?.rows ?? []) as Rent[]).filter((r) => r.dong === k.dong && r.aptName.slice(0, 100) === k.name && (!r.jibun || r.jibun === k.jibun));
  return { trades, areas: complexAreaStats(trades, rents) };
}

/** 마지막 거래 하나: 최근 달부터 읽다가 찾으면 멈춘다 (관심 단지 목록용) */
export async function complexLatest(k: ComplexKey): Promise<Trade | null> {
  for (const ymd of [...recentDealMonths(12)].reverse()) {
    const m = await readMonthFromDb('trade', k.lawd, ymd);
    const hit = ((m?.rows ?? []) as Trade[]).filter(isMine(k)).sort((a, b) => b.date.localeCompare(a.date))[0];
    if (hit) return hit;
  }
  return null;
}

/** 가장 거래가 많은 면적의 월별 매매 중앙값 (흐름 그래프용) */
export function monthlyMedians(trades: Trade[]): { areaM2: number; months: Array<{ month: string; median: number; count: number }> } | null {
  const byArea = new Map<number, Trade[]>();
  for (const t of trades) {
    const a = Math.floor(t.areaM2);
    byArea.set(a, [...(byArea.get(a) ?? []), t]);
  }
  const top = [...byArea.entries()].sort((a, b) => b[1].length - a[1].length || a[0] - b[0])[0];
  if (!top || top[1].length < 2) return null;
  const byMonth = new Map<string, number[]>();
  for (const t of top[1]) byMonth.set(t.date.slice(0, 7), [...(byMonth.get(t.date.slice(0, 7)) ?? []), t.price]);
  const median = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2);
  };
  const months = [...byMonth.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([month, xs]) => ({ month, median: median(xs), count: xs.length }));
  return months.length >= 2 ? { areaM2: top[0], months } : null;
}

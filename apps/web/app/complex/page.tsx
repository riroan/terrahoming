import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { formatManwon as won } from '@terrahoming/engine';
import { ComplexActions, ComplexChart, MyFit } from '@/components/ComplexActions';
import { kaptLine } from '@/lib/kaptLine';
import { TopNav } from '@/components/TopNav';
import { dbEnabled } from '@/lib/db';
import { complexInfo, complexTrades, monthlyMedians, validComplexKey, type ComplexKey } from '@/lib/complex';

export const dynamic = 'force-dynamic';

type Search = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
const keyOf = (q: Record<string, string | string[] | undefined>): Partial<ComplexKey> => ({ lawd: one(q.lawd), dong: one(q.dong), jibun: one(q.jibun), name: one(q.name).slice(0, 100) });

export async function generateMetadata({ searchParams }: { searchParams: Search }): Promise<Metadata> {
  const k = keyOf(await searchParams);
  return { title: k.name ? `${k.name} 실거래가 | 테라호밍` : '단지 | 테라호밍', description: k.name ? `${k.name}(${k.dong}) 최근 12개월 매매·전세 실거래가와 면적별 중앙값` : undefined };
}

const main = 'mx-auto max-w-[880px] pt-8 pb-[calc(2rem+env(safe-area-inset-bottom))] pl-[max(16px,env(safe-area-inset-left))] pr-[max(16px,env(safe-area-inset-right))] sm:pt-12 [@media(max-height:500px)]:pt-4! sm:pl-[max(2rem,env(safe-area-inset-left))] sm:pr-[max(2rem,env(safe-area-inset-right))]';

/** 단지 페이지: 지도 카드를 주소가 있는 화면으로 (공유·북마크). 새벽 배치가 모은 자료만 읽는다 */
export default async function ComplexPage({ searchParams }: { searchParams: Search }) {
  const k = keyOf(await searchParams);
  if (!dbEnabled() || !validComplexKey(k)) notFound();
  const info = await complexInfo(k);
  if (!info) notFound();
  const { trades, areas } = await complexTrades(k);
  const last = trades[0];
  const flow = monthlyMedians(trades);
  const sameArea = last ? areas.find((a) => a.areaM2 === Math.floor(last.areaM2)) : undefined;
  const gu = info.place.replace(/^(서울특별시|경기도) /, '');
  const calc = last
    ? `/#price=${last.price}&area=${last.areaM2}&name=${encodeURIComponent(info.name)}&place=${encodeURIComponent(info.place)}${sameArea?.jeonse ? `&jeonse=${sameArea.jeonse}` : ''}`
    : null;
  return (
    <main className={main}>
      <TopNav />
      <header className="mb-5">
        <p className="text-sm text-mute">
          {gu} {info.dong}
          {info.buildYear ? ` · ${info.buildYear}년 준공` : ''} · 최근 12개월 {trades.length}건
        </p>
        <h1 className="mt-1 text-[clamp(26px,4vw,40px)] font-extrabold leading-[1.1] tracking-tight">{info.name}</h1>
        {info.kapt && <p className="mt-1 text-sm text-mute">{kaptLine(info.kapt)}</p>}
      </header>

      <section aria-label="최근 거래" className="rounded-2xl border border-line bg-panel p-5">
        {last ? (
          <>
            <p className="text-sm text-mute">최근 거래</p>
            <p className="num text-[clamp(26px,3.6vw,36px)] font-extrabold leading-tight">{won(last.price)}</p>
            <p className="num text-sm text-mute">
              {last.date} · 전용 {last.areaM2}㎡ · {last.floor}층
            </p>
            <MyFit price={last.price} areaM2={last.areaM2} place={info.place} />
          </>
        ) : (
          <p className="text-mute">최근 12개월 매매가 없어요.</p>
        )}
        <div className="mt-3 grid gap-2 sm:flex sm:flex-wrap">
          {calc && (
            <Link href={calc} className="inline-flex min-h-11 items-center justify-center rounded-lg bg-ink px-4 text-sm font-bold text-stone">
              이 값으로 살 수 있나 보기
            </Link>
          )}
          {info.lat !== null && info.lng !== null && (
            <ComplexActions
              item={{ id: `${info.lawd}-${info.dong}-${info.jibun}-${info.name}`, lawd: info.lawd, dong: info.dong, jibun: info.jibun, name: info.name, lat: info.lat, lng: info.lng, deals: info.deals12m, lastPrice: last?.price ?? null, lastArea: last?.areaM2 ?? null, lastDate: last?.date ?? null, buildYear: info.buildYear, place: info.place }}
            />
          )}
        </div>
      </section>

      {areas.length > 0 && (
        <section aria-labelledby="areas-h" className="mt-5 rounded-2xl border border-line bg-panel p-5">
          <h2 id="areas-h" className="text-base font-bold">면적별 최근 12개월 중앙값</h2>
          <table className="num mt-2 w-full text-sm">
            <thead className="text-left text-[13px] text-mute">
              <tr>
                <th scope="col" className="py-1 font-normal">전용</th>
                <th scope="col" className="py-1 text-right font-normal">매매 (건)</th>
                <th scope="col" className="py-1 text-right font-normal">전세 (건)</th>
                <th scope="col" className="py-1 text-right font-normal">전세가율</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {areas.map((a) => (
                <tr key={a.areaM2}>
                  <th scope="row" className="py-2 text-left font-normal">{a.areaM2}㎡</th>
                  <td className="py-2 text-right">{a.sale != null ? `${won(a.sale)} (${a.saleCount})` : '–'}</td>
                  <td className="py-2 text-right">{a.jeonse != null ? `${won(a.jeonse)} (${a.jeonseCount})` : '–'}</td>
                  <td className={`py-2 text-right ${a.sale && a.jeonse && a.jeonse / a.sale >= 0.8 ? 'font-bold text-brick' : ''}`}>{a.sale && a.jeonse ? `${Math.round((a.jeonse / a.sale) * 100)}%` : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-[13px] text-mute">전세는 신규 계약만. 전세가율 80% 이상은 빨간색 (깡통전세 주의)</p>
        </section>
      )}

      {flow && (
        <section aria-labelledby="flow-h" className="mt-5 rounded-2xl border border-line bg-panel p-5">
          <h2 id="flow-h" className="text-base font-bold">전용 {flow.areaM2}㎡ 월별 매매 중앙값</h2>
          <ComplexChart areaM2={flow.areaM2} months={flow.months} />
        </section>
      )}

      {trades.length > 0 && (
        <section aria-labelledby="trades-h" className="mt-5 rounded-2xl border border-line bg-panel p-5">
          <h2 id="trades-h" className="text-base font-bold">최근 거래 {Math.min(trades.length, 30)}건</h2>
          <ul className="num mt-2 divide-y divide-line text-sm" aria-label="최근 매매 거래">
            {trades.slice(0, 10).map((t, i) => (
              <TradeRow key={`${t.date}-${i}`} t={t} />
            ))}
          </ul>
          {/* 처음엔 10건만, 나머지는 접어 둔다 (자바스크립트 없이) */}
          {trades.length > 10 && (
            <details className="text-sm">
              <summary className="flex min-h-11 cursor-pointer items-center text-mute">{Math.min(trades.length, 30) - 10}건 더 보기</summary>
              <ul className="num divide-y divide-line border-t border-line" aria-label="최근 매매 거래 더 보기">
                {trades.slice(10, 30).map((t, i) => (
                  <TradeRow key={`${t.date}-${i}`} t={t} />
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      <p className="mt-5 text-[13px] text-mute">
        국토교통부 실거래가 신고 자료 (최근 12개월).{' '}
        {info.lat !== null && info.lng !== null && (
          <a href={`https://map.kakao.com/link/map/${encodeURIComponent(info.name)},${info.lat},${info.lng}`} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
            카카오맵에서 주변 보기
          </a>
        )}
      </p>
    </main>
  );
}

function TradeRow({ t }: { t: { date: string; areaM2: number; floor: number; price: number } }) {
  return (
    <li className="flex justify-between gap-3 py-2">
      <span className="text-mute">
        {t.date} · 전용 {t.areaM2}㎡ · {t.floor}층
      </span>
      <b>{won(t.price)}</b>
    </li>
  );
}

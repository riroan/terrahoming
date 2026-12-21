import type { MetadataRoute } from 'next';
import type { RowDataPacket } from 'mysql2';
import { dbEnabled, query } from '@/lib/db';
import { loginRequired } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/** 거래가 많은 단지부터 이만큼만 (sitemap 한 파일 상한 5만보다 넉넉히 작게) */
const MAX_COMPLEXES = 5_000;

/** 화면과 단지 페이지 목록. 서비스 주소(SITE_URL)를 모르거나 로그인해야 쓰는 곳이면 빈 목록 (로그인 화면으로 넘어갈 주소를 알리지 않는다) */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = process.env.SITE_URL?.replace(/\/+$/, '');
  if (!base || loginRequired()) return [];
  const pages: MetadataRoute.Sitemap = ['/', '/map', '/decide'].map((p) => ({ url: `${base}${p}`, changeFrequency: 'daily' }));
  if (!dbEnabled()) return pages;
  try {
    const rows = await query<RowDataPacket>(
      'SELECT lawd, dong, jibun, name, last_date FROM complexes WHERE lat IS NOT NULL AND deals_12m > 0 ORDER BY deals_12m DESC LIMIT ?',
      [MAX_COMPLEXES],
    );
    return [
      ...pages,
      ...rows.map((r) => ({
        // Next는 <loc> 안의 &를 바꾸지 않아 XML이 깨진다: 직접 &amp;로
        url: `${base}/complex?${new URLSearchParams({ lawd: r.lawd, dong: r.dong, jibun: r.jibun, name: r.name })}`.replace(/&/g, '&amp;'),
        ...(r.last_date ? { lastModified: r.last_date instanceof Date ? r.last_date.toISOString().slice(0, 10) : String(r.last_date) } : {}),
        changeFrequency: 'weekly' as const,
      })),
    ];
  } catch {
    return pages;
  }
}

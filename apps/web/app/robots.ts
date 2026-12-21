import type { MetadataRoute } from 'next';
import { loginRequired } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/** 검색엔진: 화면은 모두 열고 API는 막는다. 서비스 주소(SITE_URL)가 있으면 sitemap도 알린다 (로그인해야 쓰는 곳이면 빈 sitemap이라 알리지 않는다) */
export default function robots(): MetadataRoute.Robots {
  const base = loginRequired() ? undefined : process.env.SITE_URL?.replace(/\/+$/, '');
  return { rules: [{ userAgent: '*', allow: '/', disallow: '/api/' }], ...(base ? { sitemap: `${base}/sitemap.xml` } : {}) };
}

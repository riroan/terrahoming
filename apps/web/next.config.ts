import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // 컨테이너 이미지용: .next/standalone 에 서버와 필요한 node_modules만 모은다
  output: 'standalone',
  outputFileTracingRoot: path.join(__dirname, '../../'),
  transpilePackages: ['@terrahoming/engine'],
  poweredByHeader: false,
  // next/image를 쓰지 않는다: 이미지 최적화 경로(/_next/image)를 끄면 그쪽 취약점·부하 경로가 없어진다
  images: { unoptimized: true },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self), payment=()' },
          // 스크립트 출처까지 막는 CSP는 카카오 지도 SDK 도메인을 실제로 확인한 뒤에 넣는다. 지금은 깨질 일이 없는 것만
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" },
          // HTTPS로만 접속하게 (ingress가 TLS를 맡는다. http로 열면 브라우저가 무시한다)
          { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
        ],
      },
      // 서비스 워커는 늘 새로 확인한다
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }, { key: 'Service-Worker-Allowed', value: '/' }] },
      // 글꼴 조각은 바뀌면 폴더 이름을 바꾼다
      { source: '/fonts/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
    ];
  },
};

export default nextConfig;

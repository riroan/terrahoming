import path from 'node:path';
import type { NextConfig } from 'next';

// 카카오 지도 리소스는 daumcdn.net에서 kakaocdn.net으로 옮기는 중이라 둘 다 둔다 (devtalk.kakao.com 공지 150541)
const KAKAO = 'https://*.kakao.com https://*.daumcdn.net https://*.kakaocdn.net';
const CSP_NEXT = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' ${KAKAO}`, // 미리 만든 화면이라 nonce를 못 쓴다: 바깥 스크립트를 막는 용도
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${KAKAO}`,
  `connect-src 'self' ${KAKAO}`,
  "font-src 'self' data:",
  "frame-src 'none'",
].join('; ');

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
          // 깨질 일이 없는 것만 막는다
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; worker-src 'self'; manifest-src 'self'" },
          // 스크립트·연결 출처까지 막는 규칙은 먼저 '알리기만' 한다: 실제 카카오 지도에서 걸리는 것이 있으면 사용 집계에 'csp:'로 남는다 (Usage.tsx).
          // 며칠 동안 우리 것이 안 걸리면 위로 옮겨 실제로 막는다
          { key: 'Content-Security-Policy-Report-Only', value: CSP_NEXT },
          // 다른 사이트가 이 창을 붙잡고 있지 못하게
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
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

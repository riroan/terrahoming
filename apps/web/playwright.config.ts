import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT ?? 3210);

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  // 테스트끼리 공유하는 상태가 없다. 파일 안에서도 나눠 돌려 긴 파일 하나를 기다리지 않는다
  fullyParallel: true,
  workers: process.env.CI ? 4 : undefined, // CI 기본값은 코어의 절반(2)
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  // 서비스 워커가 요청을 가로채면 page.route 가짜 응답이 안 먹으므로 막는다 (오프라인 테스트만 따로 허용)
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: 'off', serviceWorkers: 'block' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
  // `next build`의 standalone 결과물을 운영 이미지와 같은 방식으로 띄운다 (CI에서는 빌드 단계 뒤에 실행)
  webServer: {
    command: `rm -rf .next/standalone/apps/web/.next/static .next/standalone/apps/web/public && cp -r .next/static .next/standalone/apps/web/.next/ && cp -r public .next/standalone/apps/web/ && PORT=${PORT} HOSTNAME=127.0.0.1 node .next/standalone/apps/web/server.js`,
    url: `http://127.0.0.1:${PORT}/healthz`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});

# 빌드 단계는 러너 아키텍처(amd64)에서 그대로 돌리고, 실행 이미지만 대상 아키텍처(arm64)로 만든다.
# Next.js standalone 결과물은 순수 JS라 아키텍처와 무관하다 (네이티브 모듈 없음).
FROM --platform=$BUILDPLATFORM node:24-alpine AS builder
RUN corepack enable pnpm
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
COPY apps/web/package.json ./apps/web/
COPY packages/engine/package.json ./packages/engine/
RUN pnpm install --frozen-lockfile

COPY packages ./packages
COPY apps/web ./apps/web
ENV NEXT_TELEMETRY_DISABLED=1
# 공유 미리보기(og:image)의 절대 주소. 비우면 localhost로 나간다
ARG SITE_URL=
ENV SITE_URL=$SITE_URL
RUN pnpm --filter web build
# 새벽 배치 (CronJob이 cron 노드에서 node ingest.cjs 로 돌린다)
RUN pnpm --filter web build:ingest

FROM node:24-alpine AS runner
WORKDIR /app
# sitemap·robots가 실행 중에도 서비스 주소를 알게 (빌드 단계와 같은 값)
ARG SITE_URL=
ENV SITE_URL=$SITE_URL
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    TZ=Asia/Seoul

RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 nextjs

COPY --from=builder /app/apps/web/.next/standalone ./
COPY --from=builder /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder /app/apps/web/public ./apps/web/public
COPY --from=builder /app/apps/web/dist/ingest.cjs ./ingest.cjs

# 앱 코드는 root 소유라 앱 사용자(nextjs)는 고칠 수 없다. 쓰는 곳은 캐시 폴더뿐
RUN mkdir -p apps/web/.next/cache && chown nextjs:nodejs apps/web/.next/cache

USER nextjs
EXPOSE 3000
# 힙 상한: 파드 메모리 한도(512Mi, deploy/k8s/deployment.yaml)보다 넉넉히 작게. 없으면 Node가 노드 전체 메모리를 보고 청소를 미루다
# 한도에 닿아 파드가 죽을 수 있다 (같은 부하에서 최대 471MB → 211MB)
CMD ["node", "--max-old-space-size=320", "apps/web/server.js"]

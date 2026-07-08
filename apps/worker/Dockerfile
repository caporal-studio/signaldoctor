FROM node:22-slim AS base
RUN corepack enable
WORKDIR /app
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/schema/package.json packages/schema/
COPY packages/tracking-plan/package.json packages/tracking-plan/
COPY apps/worker/package.json apps/worker/
RUN pnpm install --frozen-lockfile
COPY packages/schema packages/schema
COPY packages/tracking-plan packages/tracking-plan
COPY apps/worker apps/worker
RUN pnpm --filter @signaldoctor/schema build \
  && pnpm --filter @signaldoctor/tracking-plan build \
  && pnpm --filter @signaldoctor/worker build
CMD ["node", "apps/worker/dist/index.js"]

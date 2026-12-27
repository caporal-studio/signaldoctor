FROM node:22-slim AS base
RUN corepack enable
WORKDIR /app
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/schema/package.json packages/schema/
COPY packages/tracking-plan/package.json packages/tracking-plan/
COPY packages/sdk-browser/package.json packages/sdk-browser/
COPY apps/collector/package.json apps/collector/
RUN pnpm install --frozen-lockfile
COPY packages/schema packages/schema
COPY packages/tracking-plan packages/tracking-plan
COPY packages/sdk-browser packages/sdk-browser
COPY apps/collector apps/collector
RUN pnpm --filter @signaldoctor/schema build \
  && pnpm --filter @signaldoctor/tracking-plan build \
  && pnpm --filter @signaldoctor/browser build \
  && pnpm --filter @signaldoctor/collector build
CMD ["node", "apps/collector/dist/server.js"]

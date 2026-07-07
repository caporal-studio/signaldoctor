FROM node:22-slim AS base
RUN corepack enable
WORKDIR /app
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/schema/package.json packages/schema/
COPY apps/dashboard/package.json apps/dashboard/
RUN pnpm install --frozen-lockfile
COPY packages/schema packages/schema
COPY apps/dashboard apps/dashboard
RUN pnpm --filter @signaldoctor/schema build && pnpm --filter @signaldoctor/dashboard build
CMD ["pnpm", "--filter", "@signaldoctor/dashboard", "start"]

# KeiMai API image. Built from the monorepo root:
#   docker build -f apps/api/Dockerfile -t keimai/api:2.1.0 .
FROM node:22-alpine AS base
ENV TZ=Asia/Shanghai
RUN apk add --no-cache tzdata && cp /usr/share/zoneinfo/Asia/Shanghai /etc/localtime
WORKDIR /app
RUN corepack enable

FROM base AS deps
COPY pnpm-workspace.yaml package.json turbo.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY apps/api/package.json apps/api/package.json
COPY apps/admin/package.json apps/admin/package.json
RUN pnpm install --frozen-lockfile || pnpm install

FROM base AS build
# 先铺源码，再从 deps 阶段覆盖 node_modules（pnpm 为每个 workspace 包创建的
# node_modules 符号链接如 packages/shared/node_modules/typescript 只存在于镜像内，
# 宿主机构建上下文里没有；若先 COPY deps 再 COPY . .，源码覆盖会破坏这些链接）。
COPY . .
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=deps /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=deps /app/apps/admin/node_modules ./apps/admin/node_modules
RUN pnpm --filter @keimai/shared build && pnpm --filter @keimai/api build

FROM base AS runtime
ENV NODE_ENV=production TZ=Asia/Shanghai
# 运行时同样需要 workspace 链接（api import @keimai/shared）。
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=build /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /app/packages/shared/dist ./packages/shared/dist
COPY --from=build /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
EXPOSE 3000
CMD ["node", "apps/api/dist/main.js"]

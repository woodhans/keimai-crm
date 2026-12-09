# KeiMai admin static image. Built from the monorepo root:
#   docker build -f apps/admin/Dockerfile -t keimai/admin:2.1.0 .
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

FROM deps AS build
COPY . .
RUN pnpm --filter @keimai/shared build && pnpm --filter @keimai/admin build

FROM nginx:1.27-alpine AS runtime
ENV TZ=Asia/Shanghai
RUN apk add --no-cache tzdata && cp /usr/share/zoneinfo/Asia/Shanghai /etc/localtime
COPY --from=build /app/apps/admin/dist /usr/share/nginx/html
# The edge nginx.conf (TLS, rate limiting, WS upgrade) is mounted on the DMZ
# nginx service in docker-compose.yml, not into the static image.
EXPOSE 443

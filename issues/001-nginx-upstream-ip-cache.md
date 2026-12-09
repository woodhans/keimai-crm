# ISSUE-001 nginx 缓存上游 IP，重建 api 后 502

- **级别**：中
- **状态**：OPEN
- **发现时间**：2026-12-09（本地容器验证）
- **位置**：`deploy/nginx/nginx.single.conf`

## 现象

`docker compose up -d --force-recreate api-1` 之后，访问 `http://127.0.0.1:8443/api/v1/health` 返回 502。

nginx 错误日志：

```
connect() failed (111: Connection refused) while connecting to upstream,
upstream: "http://172.19.0.3:3000/api/v1/health"
```

`172.19.0.3` 是 api-1 旧容器的 IP，新容器已换 IP。

## 根因

`upstream keimai_api { server api-1:3000; }` 在 nginx 启动时解析一次域名并缓存到 worker，
之后不会自动跟随 Docker DNS 变化。普通 `docker compose restart api-1` 也会触发同样问题。

## 影响

每次重建/滚动更新 api 或 ws 容器，必须额外重启 nginx，否则整站 502。
若接入编排滚动发布，会出现发布期间全量不可用。

## 修复建议

方案 A（推荐，彻底）：把 upstream 改为运行时解析。

```nginx
resolver 127.0.0.11 valid=10s ipv6=off;
set $api_upstream http://api-1:3000;
proxy_pass $api_upstream$request_uri;   # 变量形式必须显式带 URI
```

注意：

- 变量形式的 `proxy_pass` 不再自动透传原始 URI，`/api/` 与 WebSocket 的 `location /socket.io/`
  都要改成 `$upstream$request_uri`，并保留 `proxy_set_header Upgrade/Connection`。
- `Upgrade` 头在变量模式下同样需要显式转发，改完必须回归 WebSocket。

方案 B（最小改动）：保留静态 upstream，在发布脚本里追加

```bash
docker compose up -d api-1 && docker compose exec nginx nginx -s reload
```

## 验证方式

1. 记录 `docker inspect -f '{{.NetworkSettings.Networks.*.IPAddress}}' keimai-api-1`。
2. `docker compose up -d --force-recreate api-1`。
3. 不做任何 nginx 操作，直接 `curl http://127.0.0.1:8443/api/v1/health`，应返回 200 且 code=0。
4. 再执行 `node tests/ws_smoke.js <token> <jobId>`，确认 WebSocket 仍可连接。

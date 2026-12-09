# ISSUE-002 三个进程各自执行定时任务

- **级别**：中
- **状态**：OPEN
- **发现时间**：2026-12-09（代码核对 + 容器拓扑）
- **位置**：`apps/api/src/app.module.ts`、`apps/api/src/modules/scheduler/scheduler.module.ts`

## 现象

`docker-compose.yml` 里 `api-1`、`ws-1`、`scheduler` 使用同一镜像、仅是端口与容器名不同；
`AppModule` 无条件 `imports: [SchedulerModule]`，`SchedulerModule` 内 `ScheduleModule.forRoot()`。

因此三个进程都会注册并触发：

- `daily-snapshot.job.ts`：`@Cron('0 30 0 * * *')` 每日 00:30
- `monthly-draft.job.ts`：`@Cron('0 30 0 1 * *')` 每月 1 日 00:30

代码里没有任何 `RedisLockService` 调用（grep `Cron\(` 只有两处，`RedisLockService` 0 处）。
`ROLE_TAG` 只在 compose 中设置，源码从未读取。

## 影响

- 每日快照任务并发执行 3 次，依赖 `INSERT ... ON DUPLICATE` 或唯一键兜底；一旦逻辑里出现
  "先查后写" 或计数累加，会产生重复数据/重复事件。
- 月度草稿生成并发 3 次，可能同时创建同月同人的 DRAFT 或重复写 `performance_recalc_log`。
- `km:events` 上会出现同一业务事件的 3 条副本，前端按事件刷新时放大无效请求。

## 修复建议

方案 A（推荐）：按进程角色收口，只有 scheduler 进程注册定时模块。

```ts
// app.module.ts
imports: [
  ...(process.env.SCHEDULER_ENABLED === 'true' ? [SchedulerModule] : []),
]

// docker-compose.yml
scheduler:
  environment:
    SCHEDULER_ENABLED: "true"
```

api-1 / ws-1 不设置该变量（默认 false）。

方案 B：每个 job 执行前抢 `RedisLockService` 的 `km:lock:scheduler:{jobName}:{fireDate}`
（仓库已有该前缀配置），抢不到直接 return，锁 TTL 覆盖任务时长。

两种方案都建议保留数据库唯一键作为最后兜底。

## 验证方式

1. 三容器分别 `docker logs` 检查启动日志中是否出现 `SchedulerModule` 注册与 cron 注册。
2. 临时把 cron 改到 1 分钟后，三进程同时启动，统计 `dashboard_daily_snapshot`
   与 `performance_result` 的新增行数，应各只有 1 份。
3. 若选方案 B，可用 `redis-cli keys 'km:lock:scheduler:*'` 观察锁键。

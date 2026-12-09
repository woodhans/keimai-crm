# 操作指南页内容源静态契约验证报告

- 生成时间：2026-12-09 11:40:33
- 验证器：`tests/verify_guide_content.py` v1.4
- 契约来源：PRD KM-PRD-2026-003 / CH-14 V2.3 §12.13 附录 C（C1~C8 定稿表） + C9（文档 / PRD 附录C / 内容源 三方一致性） + C10（内容源 ↔ 上游 PRD 附录 E 逐字一致，单向）
- 结论：**PASS**（PASS=10 FAIL=0 SKIP=0）

## 逐项结果

| # | 检查项 | 结果 | 说明 |
|---|---|:-:|---|
| C1 | 章节 id 唯一连续 + 渲染顺序 + 小节 id + roles 取值合法 | PASS |  |
| C2 | 可见章节数 14/13/10 + 嵌套 SALES⊆SUPERVISOR⊆ADMIN | PASS |  |
| C3 | 每章三段齐备：what/how/caution 各非空，how 每条为单句可执行动作 | PASS |  |
| C4 | relatedPages 存在性 + 对本章 roles 均可达 | PASS |  |
| C5 | relatedApis 均能在后端 controller 装饰器中找到 | PASS |  |
| C6 | 正文不含未开放能力（第一道：前端无页面；第二道：关键词黑名单） | PASS |  |
| C7 | 正文无疑似真实手机号（允许既有脱敏格式 138****2337） | PASS |  |
| C8 | 指南接入形态（无 requiredRole + 末位 + 零请求）+ 内容自洽 + 错误码可查 | PASS |  |
| C9 | 文档-内容源-契约三方一致性（设计文档/PRD 附录C ↔ 内容源） | PASS |  |
| C10 | 内容源 ↔ 上游 PRD 附录 E 逐字一致（单向：内容源必须同步上游） | PASS |  |

## SKIP 明细

无

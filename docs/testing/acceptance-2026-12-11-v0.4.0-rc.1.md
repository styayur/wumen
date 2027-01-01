# 验收记录 v0.4.0-rc.1 — 2026-12-11

目标版本：`v0.4.0-rc.1`；manifest 版本 `0.4.0`；发布提交 `74714c4`。

## 验收状态模型

沿用 [v0.3.0 验收记录](acceptance-2026-12-11-v0.3.0.md)：`implementation` / `automated` / `live` / `manual`。fixture 与下载资产校验只计入 `automated`，不代表真实公网人工验收。

## 平台状态

| 平台     | implementation | automated（v0.4.0）        | live                      | manual       |
| -------- | -------------- | -------------------------- | ------------------------- | ------------ |
| 知乎     | 已实现         | 单元/集成/E2E              | v0.3.0 restricted；未重跑 | not_executed |
| 小红书   | 已实现         | 单元/集成/E2E              | v0.3.0 restricted；未重跑 | not_executed |
| RedNote  | 已实现         | 单元/集成/E2E/下载资产校验 | 未观测                    | not_executed |
| 抖音     | 已实现         | 单元/集成/E2E              | v0.3.0 restricted；未重跑 | not_executed |
| Bilibili | 已实现         | 单元/集成/E2E              | v0.3.0 running；未重跑    | not_executed |
| 微博     | 已实现         | 单元/集成/E2E              | v0.3.0 restricted；未重跑 | not_executed |

Gate 类型与测试层级明细见 [Gate 测试矩阵](GATE_TEST_MATRIX.md)。

## 本轮验证

### 自动化

- 单元 + 集成：13 个文件、158 项通过（`pnpm test`）。
- Playwright E2E：24 项通过（`pnpm test:e2e`），含 RedNote 笔记/验证码/风控/信息流、抖音、微博、Bilibili、真实剪贴板、受限状态上报与 20 次暂停恢复。
- 类型检查、lint、格式检查、正式构建、`audit:manifest` 与依赖审计通过；正式 manifest 声明 13 条主机匹配规则（11 条匹配 HTTP 和 HTTPS，RedNote 的两条仅匹配 HTTPS）与 `storage/activeTab/scripting`。
- CI：五个 job 全部通过；CodeQL 通过（提交 `74714c4`）。

### 下载资产

`scripts/release-verify.mjs` 使用 GitHub Release 下载的两个归档，独立重算 SHA-256 后执行两个场景，37/37 通过：

- 全新安装：manifest `0.4.0`、13 条主机匹配规则、无 `<all_urls>` 与 E2E 消息；自动增强与广告隐藏；RedNote 登录遮罩隐藏、正文复制恢复、站点复制标记不被覆盖；验证码说明层单句文案、`position: fixed`、浅色背景、原页面保留；暂停隐藏、恢复重现。
- v0.2.0-rc.1 升级：v1 设置迁移为 v2，暂停站点保持暂停，自定义开关保留，遗留动态脚本清理，升级测试逐一核对了 11 条既有主机匹配规则（不含新增的两条 RedNote 规则），暂停页面不注入，启用页面正常增强。

原始数据：`docs/testing/release-verify-v0.4.0-rc.1.json`。

### 性能与长期运行

- 压力测试：`docs/testing/perf-v0.4.0-rc.1.json`，六场景耗时 330 / 1401 / 2886 / 2098 / 3211 / 415 ms，长任务 0，规则 p50 0.6ms / p95 1.0ms / max 1.5ms。
- 15 分钟 soak：`docs/testing/soak-v0.4.0-rc.1.json`，449 轮、31 次采样，长任务 133 个（最大 116ms），堆增长 669,980 字节，无运行时错误。

## 未执行

- 六个平台的匿名真实公网 smoke 与人工验收均为 `not_executed`；v0.3.0 的 live 结果只作历史对照。
- `paywall` / `geo-restriction` 没有 fixture E2E 与真实页面观测。
- 跨域 iframe（`all_frames: false`）与长期选择器漂移未覆盖。
- 原生首次授权弹窗、真实发行更新审批页与真实公网升级后行为仍需人工执行。

在完成上述人工验收前，本版本保持 `v0.4.0-rc.1`，不发布 Stable。

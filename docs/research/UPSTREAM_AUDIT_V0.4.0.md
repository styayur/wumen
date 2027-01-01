# 上游审计（v0.4.0 增量）

审计日期：2026-12-11。本文只记录 v0.4.0 相对 [v0.3.0 上游审计](UPSTREAM_AUDIT.md) 的增量。既有五个平台的规则来源、固定提交、许可证与逐条测试仍以 v0.3.0 审计为准；本次没有引入上游代码。本文的范围限于最初八个快照。后来新增的 WaterEast 脚本和页面观测见 [rc.2 增量审计](UPSTREAM_AUDIT_V0.4.0-RC.2.md)。

## 范围

v0.4.0 新增两类内容：

1. **RedNote 适配器**：新站点 ID、独立规则、独立 GateProfile。
2. **Gate Intelligence**：证据收集、内容探针、分类器、策略、软登录恢复与 Restricted View。

本文检查这两类内容是否引入了未审查的上游代码、选择器或规则文本。

## 结论摘要

| 项目                   | 结论                                                 |
| ---------------------- | ---------------------------------------------------- |
| 新增运行时依赖         | 无                                                   |
| 复制的上游源代码       | 无                                                   |
| 新增许可证义务         | 无                                                   |
| RedNote 上游实现       | 固定快照中未找到可用的 RedNote 专属桌面实现          |
| 新增选择器来源         | 对公开页面行为的独立观察（`wumen:observed:2026-12`） |
| 既有规则               | 未在 v0.4.0 重新转换或改写来源                       |
| Gate Intelligence 代码 | 独立实现；仅参考设计思路，未复制代码                 |

## RedNote

### 固定快照检查

v0.3.0 审计的八个固定快照中：

- 本轮只核对了 XIU2/UserScript 中的知乎脚本；
- 在当时核对的 WhiteSevs 文件中未找到可转换的 RedNote 规则。后来[补读的小红书模块](MODERN_EXTENSION_TECHNOLOGY_REVIEW.md)没有覆盖 RedNote 域名；
- Bilibili-Evolved 仅针对 Bilibili；
- yawf 仅针对微博；
- AdGuard、EasyList China 提供通用中文站点广告选择器，但没有 RedNote 登录、验证码或风控规则；
- uBlock Origin / uAssets 未提供可安全转换的 RedNote 规则。

在上述范围内，没有找到可直接转换给 RedNote 适配器的实现，全部规则来自对公开页面结构的独立观察。这与小红书规则的处理方式一致，但 RedNote 的站点 ID、路由、登录容器、关闭控件与推广选择器均独立维护，不复用小红书适配器的常量。

### 规则来源

所有 RedNote 规则的 `source` 为 `wumen:observed:2026-12`，`version` 为 `0.4.0`：

| 规则                  | 选择器                                                            | 来源                     | 许可证义务 |
| --------------------- | ----------------------------------------------------------------- | ------------------------ | ---------- |
| `rednote-login-modal` | `.login-container, .login-modal`                                  | 独立观察                 | 无         |
| `rednote-login-mask`  | `.reds-mask, .login-mask`                                         | 独立观察                 | 无         |
| `rednote-app-promo`   | `.open-app-btn, .download-app, [class*="open-app"]`               | 独立观察                 | 无         |
| `rednote-ads`         | `[class*="sponsored"], [class*="commercial"], [class*="note-ad"]` | 独立观察（通用商业标识） | 无         |
| `rednote-copy`        | `.note-content, .note-text, .note-detail .desc`                   | 独立观察                 | 无         |
| `rednote-recommend`   | `[class*="recommend"] [class*="ad"]`                              | 独立观察                 | 无         |

验证面（`#redcaptcha`、`.access-modal`）只用于识别与说明，不会被隐藏或绕过。

### 站点权限

RedNote 只声明以下 match patterns：

```text
https://rednote.com/*
https://www.rednote.com/*
```

不使用 `*://*.rednote.com/*`，不申请 API、CDN、登录跳转或 Cookie 域名。该范围与 `src/shared/sites.ts`、`scripts/audit-manifest.mjs` 和 E2E 构建一致。

## Gate Intelligence

### 未复制的部分

- 分类器、策略引擎、内容探针、状态机、恢复逻辑与 Restricted View 均为独立实现。
- 没有引入上游的规则解释器、网络过滤、脚本注入或云端判定。
- 没有复制 uBlock Origin、AdGuard、EasyList、XIU2、WhiteSevs、Bilibili-Evolved 或 yawf 的源代码。
- 没有复制任何上游的登录墙关闭脚本；`attemptSoftClose` 只点击平台自己的关闭控件。

### 参考的设计思路

| 上游                     | 参考点                             | 使用方式                 | 未采用                           |
| ------------------------ | ---------------------------------- | ------------------------ | -------------------------------- |
| gorhill/uBlock           | 元素隐藏应低成本、可撤销           | 设计参考                 | 网络过滤、脚本注入、规则解释器   |
| XIU2/UserScript          | 仅在登录语义明确时处理知乎登录弹窗 | 行为参考                 | 直接删除节点、不可撤销的关闭方式 |
| Bilibili-Evolved         | 播放器、弹幕、评论是受保护区域     | 选择器转换 + 行为参考    | 组件代码、内部播放器 API 调用    |
| tiansh/yawf              | 按结构化字段识别广告               | 行为参考                 | API 响应修改（Wumen 不修改网络） |
| AdGuard / EasyList China | 明确广告选择器                     | 既有选择器转换（v0.3.0） | `:contains` 文案规则、脚本注入   |

### Gate 选择器来源

登录、验证码、风控、付费与地区限制的选择器来自：

- 平台公开页面的 DOM 观察；
- 平台已有规则中的容器命名；
- 通用命名模式（如 `[class*="captcha"]`、`[class*="risk-control"]`）。

它们**不是**从广告过滤列表转换而来，也不依赖无许可证项目的规则文本。通用命名模式只作为中等或低置信度信号，最终归因还需要内容探针与路由证据。

### 内容探针

探针选择器（正文、图片、视频、卡片）来自平台页面观察，与规则引擎中的正文/播放器保护列表保持一致。探针只读取 DOM，不请求接口、不解析 API 响应。

## 许可证结论

- Wumen 仍为 AGPL-3.0-only。
- v0.4.0 未新增运行时依赖；Preact 仍为唯一打包依赖（MIT）。
- 既有 GPL-3.0 / CC BY-SA 3.0 规则来源的声明不变，见 [第三方许可证](../THIRD_PARTY_LICENSES.md)。
- RedNote 规则为独立观察，不附加第三方许可证义务。
- 上游名称与商标归各自权利人所有；Wumen 与 RedNote 无官方关联。

## 未完成与限制

1. 本轮没有重新审计八个上游仓库的最新提交；固定快照与 v0.3.0 审计一致。
2. 没有找到 RedNote 专属上游实现，因此无法做「上游行为对照」；只有本地 fixture 与 E2E 证据。
3. 本次初查未做 RedNote 公网冒烟测试或人工验收。[rc.2 后续记录](../testing/acceptance-2026-12-11-v0.4.0-rc.2.md)另有匿名页面观察，笔记详情跳转登录页，人工验收仍未执行。
4. Gate Intelligence 的真实平台误报/漏报率没有跨用户统计，也不应上传。
5. 选择器会随平台改版失效；低置信度规则默认不执行，零命中不视为失败。

## 证据索引

- RedNote 规则：`src/adapters/rednote/index.ts`
- Gate 配置：`src/adapters/gates.ts`
- Gate 实现：`src/core/gate-intelligence/*`
- 站点与权限：`src/shared/sites.ts`、`scripts/audit-manifest.mjs`
- 单元/集成：`tests/unit/gate-*.test.ts`、`tests/integration/adapters.test.ts`
- E2E：`tests/e2e/extension.spec.ts`
- 既有审计：`docs/research/UPSTREAM_AUDIT.md`
- 研究记录：`docs/research/GATE_INTELLIGENCE_RESEARCH.md`
- 测试矩阵：`docs/testing/GATE_TEST_MATRIX.md`

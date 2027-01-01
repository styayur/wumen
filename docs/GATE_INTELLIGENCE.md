# Gate Intelligence 访问判定

Gate Intelligence 回答三个问题：

1. **站点在阻止什么？** —— 登录、验证码、风控、付费、地区限制，还是可关闭的软性登录层？
2. **内容真的可用吗？** —— 通过平台专属探针判断 `ready`、`partial`、`empty` 或 `unknown`，而不是看见一个浮层就下结论。
3. **如果不可用，如何如实说明？** —— 可安全移除的干扰自动处理；合法限制用一句话解释；证据不足时保持沉默，不伪造成功。

实现位置：`src/core/gate-intelligence/`、`src/adapters/gates.ts`、各平台适配器。设计背景见 [Gate Intelligence 研究](research/GATE_INTELLIGENCE_RESEARCH.md)。

## v0.4.0 的历史验收结果

下表记录原六站的检查范围。v0.9.0-alpha.1 增加了独立的[区域诊断](CONTINUITY.md)，不会把内部探针返回的 `empty` 直接解释为用户看到的空列表。当前发行条件见[验收说明](ACCEPTANCE.md)。

| 层级               | 状态                                                                                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| implementation     | 已完成：分类器、策略、内容探针、恢复、Restricted View、六个平台配置                                                                               |
| automated          | 已通过：`gate-classifier`、`gate-policy`、`content-verifier`、`restricted-view`、`gate-controller` 单元测试，适配器集成测试，24 项 Playwright E2E |
| live（真实公网）   | v0.4.0 本轮未执行新的公网 smoke；此前的 v0.3.0 观测不能作为 v0.4.0 的真实平台通过证据                                                             |
| manual（人工验收） | `not_executed`                                                                                                                                    |

自动化通过只代表 fixture 与无头 Chromium 中行为正确，不代表真实平台已完成人工验收。

## 处理管线

```text
DOM 变化 / SPA 路由
      │
      ▼
GateController（debounce 320ms，初次 settle 700ms，路由 settle 500ms）
      │
      ├─ 1. ContentProbe.detectPageType(doc, url)
      ├─ 2. ContentProbe.inspect(doc, url, pageType)        → ready | partial | empty | unknown
      ├─ 3. collectGateEvidence(doc, url, profile)          → selector / text / route 证据
      ├─ 4. classifyGate(...)                               → GateObservation
      ├─ 5. decidePolicy(...)                               → GatePolicyDecision
      └─ 6. applyDecision(...)                              → 恢复 / 隐藏 / Restricted View / 无动作
```

状态机：`idle → observing → deciding → recovering → restricted / recovered`。诊断暴露 `phase`、`lastTransition` 与转移次数。

### 时间参数

| 参数                    | 值    | 作用                                               |
| ----------------------- | ----- | -------------------------------------------------- |
| `INITIAL_SETTLE_MS`     | 700ms | 首次注入后等待页面稳定，避免把加载中的空白当成限制 |
| `ROUTE_SETTLE_MS`       | 500ms | SPA 路由切换后的稳定窗口                           |
| `EVALUATE_DEBOUNCE_MS`  | 320ms | DOM 变化合并求值                                   |
| `RECHECK_DELAY_MS`      | 450ms | 关闭软登录后重新检查内容                           |
| `CACHE_WINDOW_MS`       | 250ms | 非强制求值的最小间隔                               |
| `MAX_RECOVERY_ATTEMPTS` | 2     | 每个访问片段最多主动关闭两次                       |
| `MAX_EVIDENCE`          | 12    | 诊断中最多保留的证据条数                           |

Debounce 采用「最早截止时间」合并：持续变异的页面不能无限推迟求值。该行为有专门的回归测试（`gate-controller.test.ts` 的 starvation 用例）。

## 分类

分类器优先级固定，避免多个信号同时出现时得出互相矛盾的结论：

1. 只有低置信度选择器命中且无限制路由 → `unknown`（不归因）。
2. `captcha` → `risk-control` → `paywall` → `geo-restriction` 依次优先。
3. 强制登录面板归为 `auth-required`。普通登录信号与限制路由同时出现时也归为 `auth-required`，其余登录提示归为 `soft-login`。
4. 仅限制路由 → `auth-required`。
5. 仅 App 推广信号 → `app-promo`。
6. 否则 → `none`。

提升规则：中等置信度信号若同时存在两种不同来源的证据（例如选择器 + 路由/文案），提升为高置信度。

`none` 只表示「未发现站点限制」，不表示「内容一定完整」；内容完整性由探针单独表达。

## 证据

证据全部为脱敏 token，不包含页面正文、完整 URL、Cookie 或 Token：

| 来源              | 示例                        | 说明                               |
| ----------------- | --------------------------- | ---------------------------------- |
| `selector`        | `login:sign-flow-modal:1`   | 平台声明容器 + 组 + 命中数         |
| `text`            | `text:captcha-label`        | 仅在已命中平台容器内做文案佐证     |
| `route`           | `route:restricted`          | 只比较 pathname，不含 query/hash   |
| `content`         | `content:xhs-note:text>=20` | 探针结果                           |
| `interaction`     | `interaction:user-login`    | 用户主动登录意图                   |
| `platform-signal` | 保留来源类型                | 预留给后续平台信号，当前未产生证据 |

通用文案不会单独触发分类；它只用于佐证已声明的选择器组。这条规则防止页面里出现「验证码」三个字就被误判为验证码页。

## 策略

| Gate 类型                                                  | 内容状态            | 动作                                        |
| ---------------------------------------------------------- | ------------------- | ------------------------------------------- |
| `soft-login` / `auth-required`（用户主动登录）             | 任意                | 不动作，`user-initiated-login`              |
| `app-promo`                                                | 任意                | 功能开启时可逆隐藏；关闭时无动作            |
| `soft-login`                                               | `ready` / `partial` | 原生关闭并恢复，`soft-login:content-usable` |
| `soft-login`                                               | `empty`             | 关闭后重查，`soft-login:close-then-recheck` |
| `soft-login`                                               | `unknown`           | 等待，不提示                                |
| `auth-required`                                            | 非空                | 不动作，`content-available`                 |
| `auth-required`                                            | 空且高置信度        | 显示 Restricted View                        |
| `auth-required`                                            | 空但置信度不足      | 不动作                                      |
| `captcha` / `risk-control` / `paywall` / `geo-restriction` | 空且高置信度        | 显示 Restricted View                        |
| 上述硬限制                                                 | 非空或置信度不足    | 不动作，`not-actionable`                    |
| `none`                                                     | 任意                | 无动作，`no-gate`                           |
| `unknown`                                                  | 任意                | 无动作，`insufficient-evidence`             |

这是策略层的初步判断。强制登录面板和可用的原生登录表单优先保留。即使内容为空且置信度高，控制器发现用户主动登录、局部限制或仍可操作的验证控件时，也会让网站继续处理。

## 内容可用性

`ready` / `partial` / `empty` / `unknown` 的定义、探针实现与各平台阈值见 [内容可用性](CONTENT_AVAILABILITY.md)。要点：

- 不依据单个 DOM 节点下结论；文本、图片、视频、卡片探针按最强信号合并。
- 图片必须完成解码（`naturalWidth/naturalHeight > 0`）才算可用。
- 视频探针检查当前帧、时长或视频宽度。这些元数据无法证明有播放权限。
- 仅存在卡片外壳、没有有效文本或媒体的信息流判为 `empty`。
- 登录/验证路由直接判为 `empty` 且高置信度，但仍需硬限制证据才显示说明。

## 软登录恢复

`attemptSoftClose` 只做一件事：在平台声明的登录容器内，点击该容器自己的关闭控件。

- 容器与控件必须实际渲染（`display`、`visibility`、`opacity` 检查）。
- 链接型关闭控件若带非 `#` 的 `href` 则拒绝点击，避免导航离开页面。
- 不删除容器，不触碰验证码、风控、付费 UI，不点击登录按钮。
- 同一访问片段内，每个容器最多尝试一次原生关闭。没有可用控件时，控制器还会检查是否可逆地隐藏可选提示。两类处理合计最多两次，随后按 `RECHECK_DELAY_MS` 重查。
- 用户主动登录时策略提前返回，不执行关闭。
- 功能开关关闭时策略不执行恢复。

## Restricted View

显示条件、精确文案、Shadow DOM 结构与生命周期见 [Restricted View](RESTRICTED_VIEW.md)。原则：

- 全屏、浅底、深灰文字、一句话。
- 无边框、卡片、阴影、渐变、图标、按钮、链接、错误码、菜单或标语。
- 原页面 DOM 保留，仅视觉覆盖；暂停、路由变化或内容恢复时移除。
- 每个控制器持有唯一实例，多实例样式互不影响。

## 诊断

`getDiagnostics().gate` 包含：

- `phase`、`gateType`、`content`、`confidence`、`pageType`
- `evidence`（最多 12 条，已脱敏）
- `policyAction`、`policyReason`
- `restrictedViewShown`、`userInitiated`
- `lastTransition`、`transitions`、`recoveryAttempts`

适配器状态与 `statusReason` 使用 gate 结果：发现强制登录面板或已显示受限说明时报告 `restricted`。强制登录面板仍可见。原因形如 `gate:auth-required:empty`，不会因为样式表存在或隐藏数量而报告成功。

## 原六站的配置摘录

| 平台     | 页面类型                                 | 主要探针锚点                                 | 登录路由示例                     |
| -------- | ---------------------------------------- | -------------------------------------------- | -------------------------------- |
| 知乎     | article / feed / login                   | `.RichText` 文本 ≥ 80；信息流卡片 ≥ 2        | `/signin`、`/login`              |
| 小红书   | note / feed / profile / login            | 笔记文本 ≥ 20 或图片 ≥ 1；卡片 ≥ 2           | `/login`、`/website-login`       |
| RedNote  | note / feed / profile / login            | 独立容器：笔记文本 ≥ 20 或图片 ≥ 1；卡片 ≥ 2 | `/login`、`/website-login`       |
| 抖音     | video / feed / profile / login           | 视频数据或描述文本 ≥ 10，作者和作品分开判断  | `/login`、`/passport`            |
| Bilibili | video / article / feed / profile / login | 视频数据或标题 ≥ 4；专栏文本 ≥ 60；卡片 ≥ 3  | `/login`                         |
| 微博     | post / feed / profile / login            | 正文 ≥ 20 或图片 ≥ 1；卡片 ≥ 2               | `/login`、`/newlogin`、`/signup` |

RedNote 的站点 ID、路由、容器与推广选择器独立维护；它与小红书共享探针实现，但不共享适配器规则或登录选择器。

## 安全与非目标

- 不绕过登录、验证码、风控、付费墙、DRM 或地区限制。
- 不修改服务端请求或响应，不伪造 Cookie、Token 或验证结果。
- 不发起额外网络请求，不使用云端 AI 或远程模型。
- 不读取表单输入、密码或剪贴板内容。
- 不因验证码消失、空白页或 `unknown` 而宣称成功。
- 不把 `partial` 内容覆盖为限制页；`partial` 视为可用。
- 不使用 `<all_urls>`，不处理未授权站点。

## 已知限制

1. 选择器会随平台改版失效；低置信度规则默认不执行，可能漏判。
2. 懒加载图片尚未解码时，图片笔记可能被判为 `partial`，而不是 `ready`。
3. SPA 首次渲染延迟超过 settle 窗口时，可能先得到 `unknown`，随后由后续变异重新求值纠正。
4. `all_frames: false`，只判定顶层文档；跨域 iframe 内的限制不参与判定。
5. 地区限制与部分付费墙缺少稳定 DOM 证据，可能只能得到 `unknown`，此时不显示说明。
6. v0.4.0 未执行 RedNote 真实公网观察。后续记录应按各自的浏览器、版本和日期解读。
7. 扩展只会点击提示自己的原生关闭控件。若无法确认可安全移除的提示范围，就保留原样。
8. 自动化证据不能替代人工验收；所有平台 `manual: not_executed`。

## 测试索引

- `tests/unit/gate-classifier.test.ts`：九种 Gate 类型、误报、低置信度、证据提升。
- `tests/unit/gate-policy.test.ts`：策略矩阵、用户意图、硬限制门禁。
- `tests/unit/content-verifier.test.ts`：文本/图片/视频/卡片、合并与渲染检查。
- `tests/unit/restricted-view.test.ts`：单实例、更新、隐藏、隔离、样式边界。
- `tests/unit/gate-controller.test.ts`：显示、恢复、用户意图、App 推广、动态更新、debounce 饥饿。
- `tests/integration/adapters.test.ts`：RedNote 软登录与 App 推广端到端状态。
- `tests/e2e/extension.spec.ts`：RedNote 四个 fixture、抖音、微博、真实复制、computedStyle 与暂停恢复。
- 完整矩阵见 [Gate 测试矩阵](testing/GATE_TEST_MATRIX.md)。

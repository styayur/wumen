# 上游审计（v0.4.0-rc.2 增量）

审计日期：2026-12-11。基线：v0.4.0-rc.1（`main@dfa2bd1`）。本文记录 v0.4.0-rc.2 的上游研究与许可证增量；既有八个快照的审计结论仍以 [v0.3.0 上游审计](UPSTREAM_AUDIT.md) 和 [v0.4.0 增量审计](UPSTREAM_AUDIT_V0.4.0.md) 为准。本轮**没有复制任何上游源代码**，只研究行为与架构，并固定实际版本与源码摘要。

## 范围

本次核对三个站点的行为和一项架构设计：

1. **RedNote 本地化路由与可逆登录弹窗**（P0）——研究 WaterEast 的 RedNote 专属脚本。
2. **抖音精选播放器偏好**（P0）——研究 WhiteSevs 抖音优化。
3. **Bilibili 首页直播推荐与广告过滤**（P0）——研究 Bilibili-Evolved 的 removePromotions、直播过滤组件与播放器保护。
4. **Gate Intelligence 架构**（P0/P1）——研究 Consent-O-Matic 的 Detector / Matcher / Action 分离。

## 结论摘要

| 项目               | 结论                                                 |
| ------------------ | ---------------------------------------------------- |
| 新增运行时依赖     | 无                                                   |
| 复制的上游源代码   | 无                                                   |
| 新增许可证义务     | 无（全部为行为/架构参考，未复制代码或规则文本）      |
| 新增选择器来源     | 真实页面 DOM 观察（`wumen:observed:2026-12`）        |
| 未获取到的上游资料 | WhiteSevs 两个脚本的完整源码快照（见“未完成与限制”） |

## 固定快照与摘要

原始文件在研究期间保存于 `docs/research/raw/v0.4.0-rc.2/`（本地快照，不随仓库分发），复核时请按下表查找对应版本，并用 SHA-256 核对取得的文件。只有版本号时，无法保证仍能下载相同字节。

| 上游                         | 版本 / 提交                                                            | 许可证     | 文件                                                                         | SHA-256                                                            |
| ---------------------------- | ---------------------------------------------------------------------- | ---------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| cavi-au/Consent-O-Matic      | 1.1.5（`package.json`）                                                | MIT        | `Extension/Detector.js`                                                      | `96bff7a2b371d60323031687c7b1a5e5fb6b42960a8c0198a333a0ccf4e72f62` |
|                              |                                                                        |            | `Extension/Matcher.js`                                                       | `fe8bf7cae962bfa1ab5c0538a1545edff918633e723c3d24aa8b333a33cd6e39` |
|                              |                                                                        |            | `Extension/Action.js`                                                        | `e379e7b9c79948698049dd3a0f66f6e2d9a4138c31eb96fc9ef76b5c4231749d` |
|                              |                                                                        |            | `Extension/ConsentEngine.js`                                                 | `b15c29bc8e945959d27e04a8c316c9604a165416367ced4138fc41896bf35817` |
| WaterEast RedNote remover    | 2.4.1（Greasy Fork 592542 元数据）                                     | MIT        | `rednote-login-remover.user.js`（Greasy Fork 下载）                          | `2ff284a6dc62a9cc1bed5284e19c64c6795ab25a16ea4aea3770a9b22418bf90` |
| the1812/Bilibili-Evolved     | `5015359f58a994d83083f80c6e5c9dab9c17bbfd`                             | MIT + 附加 | `registry/lib/components/utils/remove-promotions/index.ts`                   | `7cabd45c60caf2dcf0cf6c2484ded9190e3d15641cbace8ddc047f7107a9b95d` |
|                              |                                                                        |            | `registry/lib/components/feeds/extend-live/index.ts`                         | `8337078424ae0960a961ca7ec7674246f3a20a014ccbb3d31d0483499680a06e` |
|                              |                                                                        |            | `registry/lib/components/style/hide-video/recommended-live/index.ts`         | `32035bf773087fe647dd801f56ee152550f1d42ba457a7322b358bbc87805763` |
| WhiteSevs/TamperMonkeyScript | `d72ea4b6ad763137d5983f121de4301cd15e280a`（仓库 HEAD，packages 见下） | GPL-3.0    | `scripts-vite/抖音优化/package.json`、`scripts-vite/小红书优化/package.json` | 仅版本元数据，源码未落盘（blocked）                                |

WhiteSevs 脚本页面：

- 小红书优化：Greasy Fork 483960，版本 **2026.11.24**，许可证 **GPL-3.0-only**，作者 WhiteSevs。功能列表：复制、登录弹窗、广告、App 唤起拦截。
- 抖音优化：Greasy Fork 页面多次请求失败（SSL/超时），**页面版本未记录（blocked）**。仓库内 `package.json` 记录名 `douyin`、版本 `0.0.1`，描述为“过滤广告、过滤直播、可自定义过滤视频的屏蔽关键字、伪装登录、直播屏蔽弹幕、礼物特效等”。

## Consent-O-Matic 1.1.5（架构参考）

研究了 `Extension/Detector.js`、`Matcher.js`、`Action.js` 与 `ConsentEngine.js` 的职责划分：Detector 只描述目标，Matcher 负责匹配，Action 负责可撤消的执行，引擎按顺序编排并在失败时回退。

采用方式（未复制代码）：

- Gate Intelligence 分离**证据收集**（`evidence-collector.ts`）、**分类**（`gate-classifier.ts`）、**策略**（`policy-engine.ts`）与**执行/恢复**（`gate-controller.ts`），与本轮“证据先于规则采集”的修复对应。
- 动作可撤消：登录弹窗回退隐藏带 `data-wumen-gate-login` 标记，监听器清理时移除标记、样式与滚动锁还原。

未采用：

- Consent-O-Matic 的规则 DSL、CMP 数据库与自动点击同意流程（与 Wumen 场景无关）。
- 其动作实现与浏览器 API 封装。

对应测试：`tests/unit/gate-classifier.test.ts`、`tests/unit/gate-policy.test.ts`、`tests/unit/gate-controller.test.ts`（含闭包式弹窗回退与 dispose 还原）。

## WaterEast RedNote 去登录弹窗 2.4.1（行为参考）

研究了脚本对小红书/RedNote 登录弹窗的识别、正文/图片/评论保护、App 推广隐藏与“让行”策略：用户点击侧边栏登录后短时间不干预。

采用方式（未复制代码）：

- 识别整页 `xhs-login-modal` / `.login-container` 与遮罩、滚动锁，优先点击站点原生关闭控件，否则使用可撤消隐藏。
- 保留正文、图片、已加载评论与原生导航；`/zh`、`/zh/discovery/item/*` 等本地化路由归一化。
- 登录入口照常可用；仅在明确的硬限制（验证码、服务端鉴权失败）且正文不可用时显示 Restricted View。

未采用（安全边界）：

- **不拦截 `/login` 跳转、不修改 `history`、不伪造登录态**；不绕过验证码或服务端身份认证。
- 不 hook `fetch`、不针对风控状态码（如 461）做接口层改写。
- 不复制其选择器常量或代码；Wumen 选择器来自本轮真实页面观察。

对应测试：`tests/fixtures/rednote-zh-feed.html`、`rednote-zh-detail.html`；`tests/unit/gate-controller.test.ts`；`tests/e2e/extension.spec.ts` 的 RedNote `/zh` 首页与详情用例。

## Bilibili-Evolved（行为 + 选择器参考）

研究固定提交：

- `removePromotions`：首页 `.gg-pic`、轮播 `.gg-icon/.bypb-icon` 的隐藏与占位文本，以及“保留活动横幅/动态商品”选项。
- `hideRecommendedLive`：仅 `videoUrls` 生效的样式组件，用来隐藏视频页右侧直播推荐。
- `feeds/extend-live`：向动态页侧栏注入直播区块（反向说明直播推荐容器位置）。

采用方式：

- 首页/推荐信息流中仅处理明确直播卡片与 `.bili-live-card`/`live.bilibili.com` 链接；侧栏 `#live_recommend_report` 等容器独立过滤。
- 广告仅作用于明确商业链接（`cm.bilibili.com`），`.is-rcmd` 视为普通推荐不隐藏。
- 播放器区域（`#bilibili-player`、`.bpx-player-*`）与直播页（`live.bilibili.com`）完全不处理；使用 `data-wumen-live-hidden` 标记与 `display:none` 样式，避免空白卡与网格错位。

未采用：

- Vue 组件、`spin-query`、设置存储与占位符注入（会改变布局）。
- 其附加分发限制涉及的任何代码或资源；未复制。

对应测试：`tests/fixtures/bilibili-feed.html`、`tests/unit/bilibili-feed-filter.test.ts`、`tests/e2e/extension.spec.ts` 的 Bilibili 首页用例。

## WhiteSevs 抖音优化（行为参考，源码 blocked）

仓库固定提交 `d72ea4b`。`src` 结构含 `account/`、`api/`、`hook/`、`main/`、`m-main/`、`router/`、`setting/`、`utils/`，说明其按功能域拆分，并区分移动端（`m-main`）。

采用方式（未复制代码）：

- 功能拆分：广告/直播过滤与播放器偏好是两个独立模块，互不耦合；Wumen 对应 `feed-filter`（Bilibili）与 `player-preferences`（抖音），并由独立开关 `live`、`player` 控制。
- 先读原生控件状态（`aria-checked` / `data-state`），仅在状态不符时点击一次；记录用户操作窗口，避免与用户“打架”。
- 未登录时隐藏弹幕输入与发送控件，但**不伪造登录态、不伪装登录**。

未采用：

- “伪装登录”、接口挂钩、关键字屏蔽列表、礼物特效处理、直播弹幕屏蔽。
- 其任何源码（完整脚本未下载成功，仅有元数据）。

对应测试：`tests/fixtures/douyin-player.html`、`tests/unit/douyin-player-preferences.test.ts`、`tests/e2e/extension.spec.ts` 的 `/jingxuan?modal_id=` 用例。

## WhiteSevs 小红书优化（行为参考，源码 blocked）

Greasy Fork 483960，版本 2026.11.24，GPL-3.0-only。功能清单与本轮修复方向一致（登录弹窗、广告、App 唤起）。因 SSL/超时未能下载完整脚本，**未做逐行研究**；RedNote 行为结论以 WaterEast 脚本与真实页面观察交叉验证。未复制任何代码、选择器或规则文本。

## 许可证结论

- Wumen 仍为 AGPL-3.0-only；Preact 仍是唯一打包运行时依赖（MIT）。
- 本次没有引入 Consent-O-Matic、WaterEast、WhiteSevs 或 Bilibili-Evolved 的源代码。许可范围按上表分别记录。
- Bilibili-Evolved 另有附加分发条件，后续复用前应核对具体文件及分发方式。
- 新增条目已同步到 [REFERENCES.md](../REFERENCES.md) 与 [THIRD_PARTY_LICENSES.md](../THIRD_PARTY_LICENSES.md)。

## 未完成与限制

以下限制记录 rc.2 当时的取证情况。后来的[技术评审](MODERN_EXTENSION_TECHNOLOGY_REVIEW.md)补读了同一提交中的部分模块，仍需与完整脚本及真实页面验证分开。

1. **WhiteSevs 完整源码未下载成功**（Greasy Fork / raw.githubusercontent SSL 错误、GitHub API 限流）。只固定了仓库提交与 `package.json` 版本；抖音脚本的 Greasy Fork 页面版本号未记录。标记为 `blocked`，不以 fixture 冒充。
2. 小红书脚本未逐行研究，仅参考功能清单与公开描述。
3. 上游行为随版本变化；Wumen 不跟随自动更新，固定快照之外的改动未审计。
4. 真实平台验收见 `docs/testing/acceptance-2026-12-11-v0.4.0-rc.2.md`，其中会区分 fixture、自动公开观察与人工验收，并记录不可达项。

## 证据索引

- 快照：`docs/research/raw/v0.4.0-rc.2/`
- RedNote：`src/adapters/rednote/index.ts`、`src/adapters/gates.ts`
- 抖音播放器：`src/adapters/douyin/player-preferences.ts`
- Bilibili 过滤：`src/adapters/bilibili/feed-filter.ts`
- Gate：`src/core/gate-intelligence/*`
- 测试：`tests/unit/{douyin-player-preferences,bilibili-feed-filter,gate-*}.test.ts`、`tests/e2e/extension.spec.ts`
- 既有审计：[UPSTREAM_AUDIT.md](UPSTREAM_AUDIT.md)、[UPSTREAM_AUDIT_V0.4.0.md](UPSTREAM_AUDIT_V0.4.0.md)

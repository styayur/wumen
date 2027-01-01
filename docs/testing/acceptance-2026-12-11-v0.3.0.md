# 验收记录 v0.3.0 — 2026-12-11

基线：`8a5fdc5`；目标版本：`v0.3.0-rc.1`；manifest 版本 `0.3.0`。

## 验收状态模型

| 状态             | 含义                                              |
| ---------------- | ------------------------------------------------- |
| `implementation` | 代码与规则已实现                                  |
| `automated`      | 单元、集成或 fixture E2E 通过，不代表真实平台通过 |
| `live`           | 全新未登录配置自然访问真实公网得到的观测          |
| `manual`         | 人工在真实平台完成功能验收                        |

`live` 结果进一步区分 `running`、`restricted`、`unreachable` 与 `failed`；`restricted` 表示平台主动阻断（登录、验证码、网络风险或限制路由），不能写作通过。人工结果只有 `passed`、`failed`、`not_executed` 三种。

fixture 通过只计入 `automated`，不计入 `live` 或 `manual`。

## 平台状态

| 平台     | implementation | automated                     | live（2026-12-11）         | manual       |
| -------- | -------------- | ----------------------------- | -------------------------- | ------------ |
| 知乎     | 已实现         | fixture E2E + 集成            | restricted（验证码）       | not_executed |
| 小红书   | 已实现         | fixture E2E + 集成            | restricted（网络存在风险） | not_executed |
| 抖音     | 已实现         | 规则目录 + 适配器集成         | restricted（验证码）       | not_executed |
| Bilibili | 已实现         | 适配器集成 + 真实目标自动观测 | running（4 个广告标记）    | not_executed |
| 微博     | 已实现         | 规则目录 + 适配器集成         | restricted（/newlogin）    | not_executed |

Bilibili 的 `running` 只表示未登录公网视频页可访问、Wumen 已注入并执行规则；不等于人工验收通过。

## 真实公网观测

原始数据：`docs/testing/live-smoke-2026-12-11-v0.3.0.json`；截图：`docs/testing/screenshots/live-*.png`。

环境：Playwright Chromium 159，全新临时配置，未登录，真实公网；正式构建（非 E2E 消息）。观测时间 `2026-12-10T16:11:09Z`（本地 2026-12-11）。

| 平台     | 入口                      | 最终 URL                   | HTTP | Wumen 注入 | 隐藏标记 | 状态         | 原因              |
| -------- | ------------------------- | -------------------------- | ---- | ---------- | -------- | ------------ | ----------------- |
| 知乎     | `https://www.zhihu.com/`  | `/signin?next=%2F`         | 200  | 是         | 0        | `restricted` | `验证码`          |
| 小红书   | `/explore`                | `/website-login/error?…`   | 200  | 是         | 0        | `restricted` | `网络存在风险`    |
| 抖音     | `https://www.douyin.com/` | 同入口                     | 200  | 是         | 0        | `restricted` | `验证码`          |
| Bilibili | `/video/BV1xx411c7mD`     | 同入口（补尾斜杠）         | 200  | 是         | 4        | `running`    | —                 |
| 微博     | `https://weibo.com/`      | `/newlogin?tabtype=weibo…` | 200  | 是         | 0        | `restricted` | `restricted-path` |

- 五个平台均正常返回 HTTP 200 且内容脚本完成注入；未被注入的情况没有发生。
- 四个被阻断平台的页面没有检测到正文，扩展如实报告 `restricted`，没有把样式表存在或零命中当成运行成功。
- Bilibili 检测到正文、运行观察器并隐藏 4 个 `ad-report` 广告标记；播放器与视频信息未受影响。
- 小红书 `网络存在风险` 由页面文案与 `/website-login/error` 路由共同确认；集成测试覆盖该路由。
- 本轮没有执行登录后页面、付费内容、验证码绕过或任何身份伪造。

## 自动化测试

| 层级               | 结果                                                               |
| ------------------ | ------------------------------------------------------------------ |
| Typecheck          | passed（strict）                                                   |
| Lint               | passed                                                             |
| Format             | passed                                                             |
| Unit + Integration | 88 passed（8 个文件，其中集成 17 项）                              |
| E2E                | 13 passed                                                          |
| Production build   | passed                                                             |
| Manifest 权限检查  | passed（脚本和主机权限共用五条子域通配规则，无 all_urls/E2E 消息） |
| Dependency audit   | passed（`pnpm audit --audit-level high` 无 high/critical）         |

E2E 覆盖的关键场景：

- 全新安装后五个站点默认启用，允许权限即自动增强，无欢迎页与逐站点击。
- v1 设置迁移到 v2，保留暂停状态与自定义功能开关。
- DOM 所有权：只恢复自己写入且未被站点改写的节点；隐藏节点复用、删除后重插、SPA 导航均可重新评估。
- 撤销单个平台的权限后，该平台的所有已打开标签页恢复原状，其他平台不受影响。重新授权后，该平台仍保持停用。
- 双标签页隔离与 20 次暂停/恢复后仅一份运行时与一份样式。
- Bilibili 播放器、弹幕、字幕与视频信息保留。
- 受限页面、不支持站点与 Popup 九种状态显示正确；Popup 无页脚标语。

## 性能对比（v0.2.0-rc.1 → v0.3.0-rc.1）

原始数据：`docs/testing/perf-v0.3.0-rc.1.json`、`docs/testing/perf-v0.2.0-rc.1.json`。同一台机器、同一 Chromium 159、同一脚本与场景。

| 场景                 | v0.2.0-rc.1          | v0.3.0-rc.1       | 说明                 |
| -------------------- | -------------------- | ----------------- | -------------------- |
| continuous-insert    | 468.0 ms             | 460.4 ms          | 603 节点，均收敛     |
| virtual-list-reuse   | 11287.3 ms（未收敛） | 1506.8 ms（收敛） | 中间状态恢复，行复用 |
| attribute-change     | 8029.4 ms（未收敛）  | 2939.8 ms（收敛） | 20 轮属性变化        |
| spa-navigation       | 2056.7 ms            | 2143.4 ms         | 30 次导航            |
| dynamic-modals       | 3294.6 ms            | 3299.1 ms         | 10 轮动态遮罩        |
| video-preservation   | 409.8 ms             | 406.0 ms          | 播放器未被触碰       |
| Long tasks（>50 ms） | 0                    | 0                 | 两版均无长任务       |
| ScriptDuration 增量  | +0.117 s             | +0.206 s          | CDP 全场景累计       |
| TaskDuration 增量    | +0.323 s             | +0.484 s          | CDP 全场景累计       |
| JSHeapUsedSize 增量  | +477,480 B           | +771,104 B        | 场景结束后           |

v0.3 的虚拟列表复用与属性变化场景由「未收敛」变为「收敛」，代价是脚本与内存增量略高。所有场景结束后规则运行收敛，无持续扫描；未观测到长任务。

规则运行时诊断（压力场景结束时）：235 次执行、2585 次选择器扫描、p50 0.7 ms、p95 1.2 ms、max 1.7 ms。

## UI 回归

- Popup 仅保留 Logo、Wumen 名称、右上角 i、当前站点、状态与一个启用/暂停开关；无大号暂停按钮、无页脚「本地运行 · 无浏览记录上传」。
- i 信息中心包含隐私说明、诊断、版本与许可证等分组，诊断只显示脱敏信息。
- 状态覆盖运行、暂停、缺权限、平台限制、不支持与适配器错误，不只依赖样式或隐藏数量。
- [本轮截图](https://github.com/styayur/wumen/tree/7e8270ae5d7190d57de70de2a3b117ee862bd572/docs/testing/screenshots)包括 `automated-popup-main.png`、`automated-popup-info.png`、`automated-popup-restricted.png`。

## CI 与 CodeQL

- CI：run [48708990941](https://github.com/styayur/wumen/actions/runs/48708990941)，`success`。
- CodeQL：run [48708990766](https://github.com/styayur/wumen/actions/runs/48708990766)，`success`。

## 发行验证

- 标签：`v0.3.0-rc.1`（提交 `7e8270a`），GitHub Release：<https://github.com/styayur/wumen/releases/tag/v0.3.0-rc.1>，标记为 Pre-release。
- 资产：`wumen-0.3.0-rc.1-chrome-mv3.zip`、`wumen-0.3.0-rc.1-source.zip`、`SHA256SUMS`。
- 从 Release 重新下载三个资产后执行 `sha256sum -c SHA256SUMS`：两项均为 `OK`。
- 重新解压下载的 ZIP：manifest 版本 `0.3.0`，权限为 `storage`、`activeTab`、`scripting`，`host_permissions` 仅包含五个受支持站点，`content_scripts` 仅包含 `content-scripts/wumen.js`，`all_frames: false`，`run_at: document_start`，无 E2E 专用消息。
- 在全新 Playwright Chromium 配置中加载解压目录：Service Worker `background.js` 启动，`chrome.permissions.getAll()` 返回五条子域通配规则与三项扩展权限；存储初始为空；加载知乎 fixture 后 10 个 `data-wumen-hidden` 标记、1 个自有样式节点；Popup 正常渲染且无页脚。
- `v0.1.0-rc.1` 与 `v0.2.0-rc.1` 的标签、Release 与资产保持不变，未被覆盖。

SHA-256：

| 资产                              | SHA-256                                                            |
| --------------------------------- | ------------------------------------------------------------------ |
| `wumen-0.3.0-rc.1-chrome-mv3.zip` | `cd17b51e9339144e6857a4be4bc6b10fdcfd1cfdade83d1980b1b2c9ca3f82b6` |
| `wumen-0.3.0-rc.1-source.zip`     | `a66ac0fa46ceab7deb5b0604eb927ff13397fb5c2733e06aea23b633f7b040b0` |

## 未覆盖项

- P0 人工验收未执行：知乎、小红书、抖音、微博在全新未登录状态下被平台阻断，无法完成真实功能验收。
- Bilibili 只完成未登录自动观测，未做人工功能验收。
- 登录后页面、付费内容、验证码与地区限制不在验收范围。
- E2E 的权限撤销使用测试构建消息模拟；真实 Chrome 扩展管理页撤销未自动化。
- 未执行 Chrome Web Store 安装验收；Firefox 未支持。

因此 `v0.3.0-rc.1` 保持 Release Candidate，不标记 Stable。

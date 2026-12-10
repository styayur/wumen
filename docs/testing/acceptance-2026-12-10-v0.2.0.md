# 验收记录 v0.2.0 — 2026-12-10

基线：`57602ac`；目标版本：`v0.2.0-rc.1`；manifest 版本 `0.2.0`。

## 验收状态模型

平台状态分为四层，四层不能互相替代：

| 状态             | 含义                                              |
| ---------------- | ------------------------------------------------- |
| `implementation` | 代码与规则已实现                                  |
| `automated`      | 单元、集成或 fixture E2E 通过，不代表真实平台通过 |
| `live`           | 全新未登录配置自然访问真实公网得到的观测          |
| `manual`         | 人工在真实平台完成功能验收                        |

`live` 与人工结果进一步区分：

- `observed`：页面自然加载，Wumen 已注入并运行。
- `blocked`：平台返回登录、验证码、安全限制或访问拒绝（HTTP 403 等），本次验收被平台阻断。
- `unreachable`：网络或页面加载失败，未进入验收。
- `failed`：页面自然加载，但扩展未按预期运行。
- `not_executed`：尚未执行，不能与 `blocked` 混用。

fixture E2E 通过只计入 `automated`，不计入 `live` 或 `manual`。

## 平台状态

| 平台     | implementation | automated                     | live     | manual       |
| -------- | -------------- | ----------------------------- | -------- | ------------ |
| 知乎     | 已实现         | fixture E2E + 集成            | blocked  | not_executed |
| 小红书   | 已实现         | fixture E2E + 集成            | blocked  | not_executed |
| 抖音     | 已实现         | 规则目录 + 适配器集成         | blocked  | not_executed |
| Bilibili | 已实现         | 适配器集成 + 真实目标自动观测 | observed | not_executed |
| 微博     | 已实现         | 规则目录 + 适配器集成         | blocked  | not_executed |

Bilibili 的 `live` 为 `observed` 仅表示视频详情页、搜索页与评论区在未登录状态可访问且 Wumen 已注入；不等同于人工 `manual` 通过。

## 真实目标观测

原始数据：`docs/testing/real-platform-results.json`；截图：`docs/testing/screenshots/real-<target>.png`。

环境：Playwright Chromium，全新临时配置，未登录，真实公网；`WUMEN_E2E=1` 测试构建（预授予站点权限）。本轮观测时间 `2026-12-10T13:55:27.595Z`。

| 目标                | 平台     | 页面       | HTTP | live     | Wumen 信号                   | 内容检测                             |
| ------------------- | -------- | ---------- | ---- | -------- | ---------------------------- | ------------------------------------ |
| zhihu-question      | 知乎     | 公开问题页 | 403  | blocked  | style=true, hidden=0         | 无                                   |
| xiaohongshu-explore | 小红书   | 公开笔记流 | 200  | blocked  | 重定向到「安全限制」页       | 无；匿名状态未取得可打开的笔记 URL   |
| douyin-home         | 抖音     | 首页       | 200  | blocked  | 「验证码中间页」             | 无                                   |
| bilibili-video      | Bilibili | 视频详情页 | 200  | observed | style=true, hidden=2, copy=1 | player=3, title=3                    |
| bilibili-search     | Bilibili | 搜索页     | 200  | observed | style=true, hidden=1         | results=50                           |
| bilibili-comments   | Bilibili | 视频评论区 | 200  | observed | style=true, hidden=0, copy=1 | comments=1；播放器与评论区内容仍存在 |
| weibo-home          | 微博     | 首页       | 200  | blocked  | 重定向到 `/newlogin`         | 无                                   |

小红书未使用猜测的笔记 ID：匿名状态下探索页直接被安全限制拦截，无法取得可自然打开的公开笔记 URL，因此如实记为 `blocked`，不伪造笔记页验收。

## 生命周期验证

### 权限撤销

- 撤销单个平台权限会写入 `enabled: false`，即使原来没有设置条目也会创建显式停用记录，重新授权不会自动启用。
- 后台 `permissions.onRemoved` 只处理被移除的 origins；仍持有部分权限或权限 API 异常时不会误停用。
- 所有已打开标签页收到 `wumen:site-disabled`，只由匹配站点运行时处理，其他平台忽略。
- 后台重启时会把「已启用但权限缺失」的站点修复为停用。
- E2E 构建预授予 `host_permissions`，无法真实移除站点权限；E2E 通过仅在测试构建存在的消息触发同一条停用路径（事件本身为模拟，单元测试覆盖 origins 过滤与权限检查）。该消息不存在于正式构建。

自动化覆盖：

- 单平台撤销、跨平台隔离、显式停用持久化、部分权限保留、权限 API 失败保护、启动修复、未配置站点不写入。
- E2E：两个知乎标签页 + 一个小红书标签页，撤销知乎后两个知乎标签页全部恢复，小红书继续运行；重新加载知乎不再自动增强，手动启用后恢复。
- E2E：经 Popup 相同的后台消息暂停后运行时被 dispose，重新启用时后台重新注入且只保留一个运行时与一份样式，动态遮罩继续被处理。

### 监听器生命周期

- `ContentRuntime` 的 storage、runtime message、`wxt:locationchange`、`popstate`、Navigation API 监听器均保存引用并在 `dispose` 中移除。
- `ctx.onInvalidated` 注册与注销成对，WXT 上下文失效时主动释放。
- 定时器集中清理；重复 `start()` 不会创建第二个实例；暂停/恢复只重建适配器，不新增运行时监听器。
- 单元测试连续 25 次暂停/恢复后，storage 与 message 订阅数保持 1，dispose 后归零；E2E 连续 20 次暂停/恢复后仅有一个 `#wumen-style`，暂停完全恢复、恢复再次生效。
- SPA 从站点导航离开时卸载适配器，回到站点后重新启用。

## 自动化测试

| 层级               | 结果                                                                                   |
| ------------------ | -------------------------------------------------------------------------------------- |
| Typecheck          | passed（strict）                                                                       |
| Lint               | passed（4 条既有 console warning）                                                     |
| Format             | passed                                                                                 |
| Unit + Integration | 63 passed                                                                              |
| E2E                | 6 passed                                                                               |
| Production build   | passed                                                                                 |
| Manifest 权限检查  | 无 host_permissions、无静态 content_scripts、无 E2E 消息                               |
| Dependency audit   | passed（本地 `pnpm audit --audit-level high` 无已知漏洞）                              |
| CI                 | passed（run 48562468745：lint/format/typecheck、unit、build、E2E、audit 全部 success） |
| CodeQL             | passed（run 48562468575：javascript-typescript analyze success）                       |

## UI 回归

- Popup 仍为 340px 极简浅色布局，主界面、i 信息中心七个分组、版本与许可证断言通过。
- 撤销权限后 Popup 立即显示「已暂停」与撤销提示，设置持久化为停用。
- 未增加侧栏、悬浮按钮或常驻注入。

## 未覆盖项

- P0 人工验收未执行；知乎、小红书均被平台阻断。
- 小红书未取得匿名可访问的公开笔记 URL。
- E2E 的外部权限撤销事件为测试构建模拟，真实 Chrome 扩展管理页撤销未自动化。
- 未执行 Chrome Web Store 安装验收；Firefox 未支持。

## 发行验证

- 标签：`v0.2.0-rc.1`（提交 `fedeadc`），GitHub Release：<https://github.com/styayur/wumen/releases/tag/v0.2.0-rc.1>，标记为 Pre-release。
- 资产：`wumen-0.2.0-rc.1-chrome-mv3.zip`、`wumen-0.2.0-rc.1-source.zip`、`SHA256SUMS`。
- 从 Release 重新下载三个资产后执行 `sha256sum -c SHA256SUMS`：全部 `OK`。
- 重新解压下载的 ZIP：manifest 版本 `0.2.0`，权限仅为 `storage`、`scripting`、`activeTab`，无 `host_permissions`、无静态 `content_scripts`、无 E2E 专用消息。
- 在全新 Playwright Chromium 配置中加载解压目录：Service Worker 启动，`chrome.permissions.getAll()` 返回 `origins: []`，Popup 正常渲染。
- `v0.1.0-rc.1` 的标签与三项资产保持不变，未被覆盖。

SHA-256：

| 资产                              | SHA-256                                                            |
| --------------------------------- | ------------------------------------------------------------------ |
| `wumen-0.2.0-rc.1-chrome-mv3.zip` | `83f20a3157c85da2907dad5d82aad7ddad927862b4ccb1b11eec2707bf9614f1` |
| `wumen-0.2.0-rc.1-source.zip`     | `ec0ec337b128cd398b64cb1c187ef6da7dad1df7a6c96adf111f7fe64c976b39` |

## 发布决定

P0 人工验收未完成，发布 `v0.2.0-rc.1`，不发布 Stable。

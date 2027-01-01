# 验收记录 v0.4.0-rc.2 — 2026-12-11

目标版本：`v0.4.0-rc.2`（Practical Integrity）；manifest 版本 `0.4.0`；发布提交以 GitHub tag `v0.4.0-rc.2` 为准。

## 验收状态模型

沿用 [v0.4.0-rc.1 验收记录](acceptance-2026-12-11-v0.4.0-rc.1.md)：

- `implementation`：代码与单元/集成测试。
- `automated`：fixture E2E、构建与清单审计；**不代表真实网页通过**。
- `live`：匿名公网自动观察，只记录实际看到的 DOM/路由。
- `manual`：人工浏览器验收（登录态、滚动、交互）。fixture 与下载资产校验一律不计入 `manual`。

## 关键限制：原始截图不可用

用户提供的三张真实浏览器截图**未出现在本会话工作目录**，无法做逐像素复核。本轮按任务文字描述的每个标注项施工与验证，并在最终报告中逐项标注 `fixed / not fixed / observed / unverified`。任何“截图已修复”的结论都必须理解为“对应行为已修复”，不是“与原截图逐像素一致”。

## 平台状态

| 平台     | implementation | automated（rc.2）    | live（本轮）                                                                  | manual       |
| -------- | -------------- | -------------------- | ----------------------------------------------------------------------------- | ------------ |
| RedNote  | 已实现         | 单元/集成/E2E + 截图 | 匿名会话笔记详情跳转 `/login`；登录弹窗 DOM 已观察（无原生关闭控件）          | not_executed |
| 抖音     | 已实现         | 单元/集成/E2E + 截图 | `/jingxuan?modal_id=` 播放器与开关节点已观察；直接 `/video/<id>` 超时 blocked | not_executed |
| Bilibili | 已实现         | 单元/集成/E2E + 截图 | 首页匿名可达；未登录探测未见直播卡片；`.is-rcmd` 为普通推荐；广告为 cm 链接   | not_executed |
| 知乎     | 已实现         | 既有单元/集成/E2E    | 本轮未重跑                                                                    | not_executed |
| 小红书   | 已实现         | 既有单元/集成/E2E    | 本轮未重跑                                                                    | not_executed |
| 微博     | 已实现         | 既有单元/集成/E2E    | 本轮未重跑                                                                    | not_executed |

## 自动化结果（实际运行）

- `pnpm typecheck`：通过。
- `pnpm lint`：0 error；仅既有脚本 `console` 警告。
- `pnpm format:check`：通过（`docs/research/raw/**` 为第三方固定快照，不参与格式化与 lint）。
- `pnpm test`：15 个文件、**172 项通过**。
- `pnpm test:e2e`：**28 项通过**，含四个新增场景：
  - RedNote `/zh` 首页：无关闭控件登录弹窗被隐藏、遮罩与 App 推广隐藏、滚动锁释放、三条笔记可见、无受限层。
  - RedNote `/zh/discovery/item/*` 详情：正文全文、作者、评论、媒体与原生导航保留，滚动恢复。
  - 抖音 `/jingxuan`：清屏开、弹幕关、未登录输入隐藏、切换到下一视频后重新应用、用户手动改弹幕后 900ms 内不被回改。
  - Bilibili 首页：直播卡与侧栏直播推荐标记为 `data-wumen-live-hidden`，普通卡与 `.is-rcmd` 保留，商业广告由 `data-wumen-hidden` 独立隐藏，无横向溢出。
- `pnpm build`、`pnpm audit:manifest`、`pnpm audit`：通过；正式 manifest 仍声明 13 条主机匹配规则（11 条匹配 HTTP 和 HTTPS，RedNote 的两条仅匹配 HTTPS）与 `storage/activeTab/scripting`。
- 截图（fixture E2E，非真实站点）：`docs/testing/screenshots/automated-rednote-zh.png`、`automated-rednote-zh-detail.png`、`automated-douyin-player.png`、`automated-bilibili-feed.png`。

## 发布与下载资产复核

- GitHub Pre-release 标题 `v0.4.0-rc.2 — Practical Integrity`，tag `v0.4.0-rc.2`，目标提交 `a88143b`；既有 Release 未修改。
- CI 五个 job 与 CodeQL 通过：CI run 48815590415、CodeQL run 48815590629。
- 重新下载 `wumen-0.4.0-rc.2-chrome-mv3.zip`、`wumen-0.4.0-rc.2-source.zip` 与 `SHA256SUMS` 后独立重算 SHA-256：两个归档与校验文件及 GitHub 服务端 digest 一致。
- `scripts/release-verify.mjs` **44/44 通过**：全新配置安装、13 条主机匹配规则授权、RedNote 默认页与 `/zh` 首页/详情、抖音 `/jingxuan`、Bilibili 首页直播过滤、验证码说明层、暂停/恢复；从 v0.2.0-rc.1 原位升级后设置迁移与自定义开关保留。原始数据：`docs/testing/release-verify-v0.4.0-rc.2.json`。
- 该层属于 `automated` 发行验证，**不计入** `manual`；真实登录态与逐像素截图复核仍未完成。

## 公网观察记录（live）

1. **RedNote**：匿名访问笔记详情被服务端重定向到 `/login?redirectPath=...`，属于服务端鉴权，Wumen 不绕过，记录为 `blocked`。可访问页面上的登录弹窗为全屏 `div.reds-modal.xhs-login-modal`，含 `.xhs-login-card`、`.xhs-login-backdrop`、`.reds-mask` 与 `html.reds-lock-scroll`，**没有原生关闭控件**；Wumen 因此使用可撤消隐藏并释放滚动锁。
2. **抖音**：`/jingxuan?modal_id=<id>` 匿名可达，播放器为 `.basePlayerContainer` / `.xgplayer`，清屏开关为 `.xgplayer-immersive-switch-setting button.xg-switch`（`aria-checked`），未登录无弹幕节点；直接 `/video/<id>` 导航超时，记录为 `blocked`。
3. **Bilibili**：首页匿名可达；本轮未登录探测页面未出现直播推荐卡片，因此真实直播卡的过滤效果为 `unobserved`；`.bili-video-card.is-rcmd` 是普通推荐，不作为广告；商业广告以 `cm.bilibili.com` 链接识别。
4. **知乎 / 小红书 / 微博**：本轮未重跑公网 smoke，维持 v0.3.0 历史结果，不能写成 rc.2 live 通过。

## 人工验收（未执行）

以下项目需要登录账号或真实浏览器交互，本轮均为 `not_executed`：

- RedNote：登录后 `/zh` 首页与本地化笔记详情的弹窗、二维码、正文保留、滚动与交互恢复。
- 抖音：真实账号下清屏/弹幕实际状态、连续切换多个视频、用户手动修改后的持久性，以及登录态弹幕输入保留。
- Bilibili：登录前后首页直播卡与悬浮广告、布局恢复。
- 六平台暂停/恢复、用户修改播放器偏好、受限说明不遮挡有效正文。

在完成上述人工验收前，本版本保持 `v0.4.0-rc.2`，不发布 Stable。

## 逐项对照（按任务标注）

| 标注项                                | 结论                                          | 证据类型                     |
| ------------------------------------- | --------------------------------------------- | ---------------------------- |
| RedNote `/zh` 与本地化路由            | fixed                                         | automated + live DOM 观察    |
| 登录弹窗与遮罩去除                    | fixed（可逆；优先原生关闭，无关闭时回退隐藏） | automated + live DOM 观察    |
| 页面滚动锁恢复                        | fixed                                         | automated（含 dispose 还原） |
| 左侧 App 推广二维码去除               | fixed                                         | automated                    |
| 正文/图片/作者/评论/原生导航保留      | fixed                                         | automated                    |
| 登录弹窗先于规则采集，避免误判受限    | fixed                                         | automated                    |
| 受限说明只用于明确硬限制              | fixed                                         | automated                    |
| 不绕过验证码/服务端鉴权               | 遵守；RedNote 详情跳转记录 blocked            | live                         |
| 抖音精选默认清屏开、弹幕关            | fixed                                         | automated                    |
| 未登录隐藏弹幕输入/发送               | fixed                                         | automated                    |
| 保留音量/进度/字幕/倍速/全屏          | implementation（未逐一自动化断言）            | code + automated 部分        |
| 支持 `/jingxuan?modal_id=` 与连续切换 | fixed                                         | automated                    |
| 尊重用户修改、不反复点击              | fixed                                         | automated                    |
| Bilibili 首页直播推荐与广告过滤       | fixed                                         | automated                    |
| 普通视频/番剧/关注/原生导航保留       | implementation + automated（普通卡与播放器）  | automated                    |
| 直播页不处理、布局不错位              | fixed                                         | automated                    |
| 域名/路由/manifest 一致               | fixed（未新增权限）                           | automated（manifest 审计）   |
| 上游研究、版本与摘要                  | 完成（WhiteSevs 完整脚本 blocked）            | 文档 + SHA-256               |
| Popup 极简与 “i” 信息中心             | fixed（八项功能开关）                         | automated（Popup E2E）       |
| 真实登录态人工验收                    | not_executed / blocked                        | 无                           |

## 已知未验证

- 三个原始截图无法逐像素对照。
- 抖音 `/video/<id>` 导航超时，原因未确认。RedNote 匿名详情跳转到登录页。两者均未取得目标详情页的 DOM，固定 fixture 只用于自动化验证。
- Bilibili 未登录探测未见直播卡，真实过滤为 `unobserved`。
- WhiteSevs 完整源码未下载成功，仅固定仓库提交与元数据。

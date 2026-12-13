# Wumen v0.5.0-alpha.3 验收记录

2026-12-13，上海时间。仅建议独立预发布，保留人工验收门槛。**换片后的播放器偏好归属已在真实抖音精选页观测：候选包内容脚本 `feb47d`（播放器代码即提交 c879309 的五元表面身份 + 五种媒体事件有界复核）下，10 下/10 上、滚轮、快速三连与节点复用中，清屏/弹幕按活动根与新视频源重读并应用，用户手动选择取得 `user` 证据并跨连续切换与暂停恢复保留。发布构建内容脚本 `a719c50` 复用同一播放器行为，但本轮匿名复测在播放器挂载阶段被站点风控阻断、记为 `BLOCKED`；该发布构建的换片逻辑改由 12 例 `FIXTURE_VERIFIED` 夹具矩阵在当前代码上确定验证。** 另一专项在 Bilibili 两视口（1536×960 与 1440×900）核实未登录顶栏「下载客户端」「登录」推广入口被隐藏，页头持久导航七项保留，真实登录面板受登录意图窗口放行。两者只覆盖匿名可访问到的页面，不能证明所有站点或所有账号布局都已通过。

本记录用 PASS 表示指定断言通过，FAIL 表示已观察到失败，BLOCKED 表示缺少执行条件或证据，NOT_EXECUTED 表示未执行，ACCEPTED_LIMITATION 表示本轮明确保留的限制。平台矩阵另标识证据来源和自动化层级。

## 基线、仓库与问题

- **PASS** 远端 main 为 `dab310ff0b3d2943ae45ae28a33cd0e2dec8b5ee`（已合并的 PR #3），PR #1 保持 CLOSED 未改写，八个历史预发布标签与资产原样。原工作区 `E:/GitHub/wumen` 的 11 个跟踪修改与 7 个未跟踪文件全部留在原处。本轮在独立工作树 `D:/data/codex/worktrees/wumen-alpha3` 施工，分支 `codex/v0.5.0-alpha.3` 从 main 的 dab310f 开始，未强推、未 reset --hard、未 clean，未改动分支保护或仓库安全设置。详见[整改记录](../audit/REMEDIATION_LEDGER.md)。
- [问题总账](../audit/PROJECT_FINDINGS.md)以证据层级归并问题。alpha.2 的 W-26（整批候选查询共享）与 W-29/W-30（播放器归属与点击观察窗口）在本轮完成实现与回归；抖音弹幕用户选择由 BLOCKED 转为取得 `user` 证据。未知布局保持未确认，不盲点。

## 抖音换片生命周期

在隔离未登录 Chromium 159.0.8154.6 中加载构建，按 [真实页面记录](douyin-next-video-v0.5.0-alpha.3.md) 与 [候选 30 次采样](douyin-v0.5.0-alpha.3-candidate.json)（内容脚本 `feb47d`）执行 10 次下滑、10 次上滑、滚轮、键盘、原生下一集、节点复用、整根替换、控件复用、活动/预载切换、手动弹幕/清屏、暂停恢复与快速三连。同一夹具在发布构建 `a719c50` 上复跑两次，均在播放器挂载阶段被站点风控阻断（[发布复测](douyin-v0.5.0-alpha.3.json)，`BLOCKED`），未采到样本。

- **PASS** 播放器以活动根节点 + `video.currentSrc || src` 作为媒体身份，表面变化只重置一次性尝试，旧任务按表面序号失效。
- **PASS** 原生首次点击未生效时做 600 ms 有界复核，最多 3 次，每轮重读状态；无效点击不盲点。
- **PASS** 用户手动清屏/弹幕取得 `user` 证据，连续 3 次换片与暂停恢复均保留；Gate 允许→禁止时还原仍可归属的改动，恢复允许后重新读取。
- **BLOCKED** Gate 登录面板往返：点击登录入口未出现 `[id^="login-full-panel-"]`，门控保持 `none`，缺少证据不记为通过。**NOT_EXECUTED** PageDown 键盘切换。
- 候选构建 `feb47d` 结果 `PASS_PARTIAL`（上列断言取得真实页面证据）。发布构建 `a719c50` 的本轮匿名复测结果为 `BLOCKED`：HTTP 200 但 `[data-e2e="feed-active-video"]` 内清屏控件 55 s 未挂载，未采到换片样本，不记为通过。发布构建换片逻辑由 12 例 `FIXTURE_VERIFIED` 夹具矩阵在当前代码上覆盖（见下节），SHA-256 `a719c50f1de7febf607c4ef993046ef42f141214684a1aa91382a655119ed2aa`。

## 六站现场与视觉回归

[公开入口矩阵](PLATFORM_ACCEPTANCE_MATRIX.md) 记录 24 个入口的观察、交互与恢复条件，原始计数见 [live-v0.5.0-alpha.3.json](live-v0.5.0-alpha.3.json)。7 项达到可见内容与运行条件（RedNote 首页/信息流/详情，Bilibili 首页/信息流/搜索/详情），17 项 BLOCKED，全部为匿名访问风控（登录路由、HTTP 403、限制信号、来源/路由改变）。

| 站点     | 实测结果                                                                                             | 尚无证据的部分                                   |
| -------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| 知乎     | BLOCKED 首页/搜索跳登录，热榜与问题详情 403                                                          | 正文复制、评论、登录意图与滚动                   |
| 小红书   | BLOCKED 首页/探索/搜索有访问限制                                                                     | 笔记、图片、推荐及具体限制类型                   |
| 抖音     | 候选 `feb47d` 精选播放器 PASS_PARTIAL；发布 `a719c50` 匿名复跑播放器挂载 BLOCKED，四入口采集 BLOCKED | 发布构建实时换片、其他布局与各类原生控件完整操作 |
| Bilibili | PASS 首页/动态/搜索/详情样式观察，详情播放器交互 LIVE_OBSERVED                                       | 直播推荐未登录不渲染，弹幕交互未执行             |
| 微博     | BLOCKED 首页/热门转登录，搜索离开预期来源                                                            | 信息流、正文、广告和互动                         |
| RedNote  | PASS 首页与 /zh 内容可见；详情代次 1→2、5 目标/隐藏 3/20 节点可选择                                  | 本轮未复现自动播放，剪贴板与 App 推广未确认      |

[Bilibili 视觉回归](bilibili-visual-v0.5.0-alpha.3.md) 与 [1536×960](bilibili-visual-v0.5.0-alpha.3.json) / [1440×900](bilibili-visual-v0.5.0-alpha.3-1440x900.json) 覆盖首页和详情在增强/停用/恢复下的矩形、`display`、可见性与网格填充：主信息流 27/27 子项可见、行填充 1260/1320；停用态右侧栏 3 个可见「广告」标签在增强态归零（标签与创意一并移除）；详情被隐藏广告均在纵向堆叠容器中隐藏即塌陷；未登录顶栏「下载客户端」与「登录」推广入口在两个视口均被隐藏（`bilibili-app-download` / `bilibili-nav-login-promo`），页头 大会员/消息/动态/收藏/历史/创作中心/投稿 七项保留；未观测到右下角蓝色登录引导、浮动直播卡、大块空白网格（`recommended-swipe-shim` 为站点端懒渲染）、网格槽残留或滚动/悬停新浮层。

## 抖音同播放器换片身份扩展

真实页面观测之外，同播放器「根不变、只换源」在真实页面上难以稳定复现，为此补充 12 例 `FIXTURE_VERIFIED` 夹具矩阵：活动根替换、`video` 元素替换、同一 `video` 的 `src` 变化、清屏开关重建、弹幕开关重建、五种媒体事件（loadstart/emptied/loadedmetadata/durationchange/playing）各自触发重查、已销毁 `video` 事件忽略、稳定表面跨多次事件幂等。全 12 例通过，不插桩 `Element.prototype`、无全局钩子、无轮询。详见 [换片机制](douyin-next-video-v0.5.0-alpha.3.md)。

## Gate 真实状态矩阵

`gate-controller.test.ts` 固化 7 行状态矩阵：none、app-promo、soft-login（即时/空证据）、auth-required、captcha、user-login-intent。阻塞登录类 Gate（auth-required）由站点原生保护放行（policy-action `none`），永不被隐藏层替代；只有 app-promo 与 soft-login 类推广层才进入隐藏动作。该语义同时由集成回归 `adapters.test.ts`（allow→deny→allow 与 `policyRevision` 变化）覆盖。

## 核心与性能

- 保留按站点划分的适配器与共享观察器；`MutationTargets` 按变更根共享子树快照，候选、保护信号与重判复用同一读取，批次结束释放。
- 45 条目录规则中 33 条按受影响节点增量执行，12 条登录或跨元素规则保留兼容求值并记录原因；另有 Bilibili 直播推荐和抖音播放器两条过程式增强，合计 47 条。声明式部分只限已核实标记的 CSS。
- [配对数据](performance-v0.5.0-alpha.3.json) 来自同一台设备、两个正式构建的隔离配置，5 对配对：选择器扫描 5232→2400（-54.1%），规则 p50/p95 不变，两阶段页面长任务 0；5 对比对中 alpha 堆增长均低于 rc2（-329 ~ -368 KB），不作为泄漏结论。
- [30 分钟浸泡](soak-v0.5.0-alpha.3.json) 使用有界 DOM 夹具（feed 上限 240 行，超出即淘汰最旧行）：811 轮、59 个样本，节点数稳定在 92→2526 区间（先前无界夹具为 129072），长任务 0（最大 0 ms）；JS 堆 +1,567,504 B、21 个观测回收代际，诊断错误 0，观察器 1、扩展监听器 18。夹具含插入/移除/复用、属性变化、SPA 路由、弹窗创删、多标签与站点规则关闭/重启（`wumen.settings.v2` 站点 enabled 翻转）。测试无强制 GC，不做泄漏结论。

## 本地验证与发行条件

| 门禁       | 结果与边界                                                                                                                                                                                                                              |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 自动化基线 | PASS 单元 + 集成 341/341；Chromium E2E 固件回归 34/34                                                                                                                                                                                   |
| 静态检查   | PASS 类型、lint 与生产构建。lint 0 错误、6 个原有 console 警告（generate-icons / live-smoke / perf-stress / real-platform-check）。format:check 按 Git 中 LF 内容复核通过，仅两个历史 JSON 已在本次提交前按仓库配置格式化               |
| 环境       | Windows，Node 22.24.0（fnm），pnpm 12.28.0，按锁文件安装（lockfileVersion 9）                                                                                                                                                           |
| 权限和依赖 | PASS 生产 manifest 校验与 `pnpm audit --audit-level high`。13 条精确 host 模式，storage、activeTab、scripting，document_start，仅顶层隔离世界。无 cookies/history/`<all_urls>`/主世界钩子/远程脚本/DNR/跨帧注入                         |
| 内容脚本   | 发布构建 SHA-256 `a719c50f1de7febf607c4ef993046ef42f141214684a1aa91382a655119ed2aa`（抖音真实页候选观测另有 `feb47d6b77770bc980b5c1d284f20ff57857061099b1395f3cd24b5c82a4ce40`），manifest 数字版本 `0.5.0.3`，显示版本 `0.5.0-alpha.3` |
| 人工验收   | NOT_EXECUTED 六站完整人工签字、原生权限提示、商店分发。ACCEPTED_LIMITATION Firefox 与跨域子帧内增强不在本版范围，无长期选择器漂移监测                                                                                                   |

## 预发布和下载验收

发布以独立预发布进行，不合并 main、不发布 Stable。标签 `v0.5.0-alpha.3` 打在提交 `8f1158a`（源码 + 重采验收证据），Chrome MV3 ZIP 与源码 ZIP 均从该标签树生成：源码 `git archive --prefix` 的归档注释即源提交完整 SHA `8f1158a4338c4fd412deee953e0242f420fd0fbc`（非历史候选提交 `2f0fe0e`），Chrome 包内嵌内容脚本 SHA-256 `a719c50f1de7febf607c4ef993046ef42f141214684a1aa91382a655119ed2aa`。GitHub Pre-release：https://github.com/styayur/wumen/releases/tag/v0.5.0-alpha.3 。本节为打标签之后的核验回写，不移动标签、不重复归档（与 alpha.2 相同）。

**PASS** 候选包与从 GitHub Release「重新下载」两轮 `release-verify` 均为 44/44（发布构建 `a719c50f`）：新装 + v0.2.0-rc.1 原位升级，覆盖 13 条精确 host、storage/activeTab/scripting 三项权限、无 `all_urls`/E2E 消息、新装自动增强、RedNote 本地化与受限视图、抖音播放器默认偏好、Bilibili 直播过滤、v1→v2 迁移、暂停站点保持暂停、旧动态脚本移除与 Popup 渲染。下载三份附件经 `sha256sum -c SHA256SUMS` 逐字节复核，且下载 SHA256SUMS 与本地候选逐字节一致。原始输出见 [verification-local-candidate.json](../../.cache/release-0.5.0-alpha.3/verification-local-candidate.json) 与 [verification-downloaded.json](../../.cache/release-0.5.0-alpha.3/verification-downloaded.json)。

| 发行附件                               | SHA-256                                                            |
| -------------------------------------- | ------------------------------------------------------------------ |
| Chrome MV3                             | `8d565b90e3e67ae1966243241403f80c0b0e2bd57ca4e7da026c7d1179b2e8a2` |
| 源码 ZIP（git archive v0.5.0-alpha.3） | `142cc3b47eb480fc151c57d7a2234f8d6106b8d738e2eeda63d851b3bc25b417` |
| SHA256SUMS                             | `b6d5f4dffd00666e3154ba572b6032c726830cd321bdb45d748031b848316524` |

**PASS** [Draft PR #4](https://github.com/styayur/wumen/pull/4) 头 `8f1158a` 的 CI 与 CodeQL 全绿（lint-and-typecheck、analyze、unit-and-integration、build、e2e、audit、CodeQL 均 SUCCESS），发布前未强推、未改写历史。**待完成** 六站完整人工签字与登录态验收仍为保留门槛（见上表）。

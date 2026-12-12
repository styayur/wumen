# Wumen v0.5.0-alpha.3 验收记录

2026-12-13，上海时间。仅建议独立预发布，保留人工验收门槛。**本轮在真实抖音精选页验证了换片后的播放器偏好归属：10 下/10 上、滚轮、快速三连和节点复用下，清屏与弹幕状态按活动根节点与新视频源重新读取并应用，用户手动选择取得 `user` 证据且在连续切换与暂停恢复中保留。** 该结论只覆盖匿名可访问到的页面，不能证明所有站点或所有账号布局都已通过。

本记录用 PASS 表示指定断言通过，FAIL 表示已观察到失败，BLOCKED 表示缺少执行条件或证据，NOT_EXECUTED 表示未执行，ACCEPTED_LIMITATION 表示本轮明确保留的限制。平台矩阵另标识证据来源和自动化层级。

## 基线、仓库与问题

- **PASS** 远端 main 为 `dab310ff0b3d2943ae45ae28a33cd0e2dec8b5ee`（已合并的 PR #3），PR #1 保持 CLOSED 未改写，八个历史预发布标签与资产原样。原工作区 `E:/GitHub/wumen` 的 11 个跟踪修改与 7 个未跟踪文件全部留在原处。本轮在独立工作树 `D:/data/codex/worktrees/wumen-alpha3` 施工，分支 `codex/v0.5.0-alpha.3` 从 main 的 dab310f 开始，未强推、未 reset --hard、未 clean，未改动分支保护或仓库安全设置。详见[整改记录](../audit/REMEDIATION_LEDGER.md)。
- [问题总账](../audit/PROJECT_FINDINGS.md)以证据层级归并问题。alpha.2 的 W-26（整批候选查询共享）与 W-29/W-30（播放器归属与点击观察窗口）在本轮完成实现与回归；抖音弹幕用户选择由 BLOCKED 转为取得 `user` 证据。未知布局保持未确认，不盲点。

## 抖音换片生命周期

在隔离未登录 Chromium 159.0.8154.6 中加载生产构建，按 [真实页面记录](douyin-next-video-v0.5.0-alpha.3.md) 与 [30 次采样](douyin-v0.5.0-alpha.3.json) 执行 10 次下滑、10 次上滑、滚轮、键盘、原生下一集、节点复用、整根替换、控件复用、活动/预载切换、手动弹幕/清屏、暂停恢复与快速三连。

- **PASS** 播放器以活动根节点 + `video.currentSrc || src` 作为媒体身份，表面变化只重置一次性尝试，旧任务按表面序号失效。
- **PASS** 原生首次点击未生效时做 600 ms 有界复核，最多 3 次，每轮重读状态；无效点击不盲点。
- **PASS** 用户手动清屏/弹幕取得 `user` 证据，连续 3 次换片与暂停恢复均保留；Gate 允许→禁止时还原仍可归属的改动，恢复允许后重新读取。
- **BLOCKED** Gate 登录面板往返：点击登录入口未出现 `[id^="login-full-panel-"]`，门控保持 `none`，缺少证据不记为通过。**NOT_EXECUTED** PageDown 键盘切换。
- 结果 `PASS_PARTIAL`，内容脚本 SHA-256 `feb47d6b77770bc980b5c1d284f20ff57857061099b1395f3cd24b5c82a4ce40`。

## 六站现场与视觉回归

[公开入口矩阵](PLATFORM_ACCEPTANCE_MATRIX.md) 记录 24 个入口的观察、交互与恢复条件，原始计数见 [live-v0.5.0-alpha.3.json](live-v0.5.0-alpha.3.json)。7 项达到可见内容与运行条件（RedNote 首页/信息流/详情，Bilibili 首页/信息流/搜索/详情），17 项 BLOCKED，全部为匿名访问风控（登录路由、HTTP 403、限制信号、来源/路由改变）。

| 站点     | 实测结果                                                        | 尚无证据的部分                        |
| -------- | --------------------------------------------------------------- | ------------------------------------- |
| 知乎     | BLOCKED 首页/搜索跳登录，热榜与问题详情 403                     | 正文复制、评论、登录意图与滚动        |
| 小红书   | BLOCKED 首页/探索/搜索有访问限制                                | 笔记、图片、推荐及具体限制类型        |
| 抖音     | PASS 限独立精选视频实测，常规采集为 BLOCKED                     | 其他布局、各类原生控件完整操作        |
| Bilibili | PASS 首页/动态/搜索/详情样式观察，详情播放器交互 LIVE_OBSERVED  | 直播推荐未登录不渲染，弹幕交互未执行  |
| 微博     | BLOCKED 首页/热门转登录，搜索离开预期来源                       | 信息流、正文、广告和互动              |
| RedNote  | PASS 首页与 /zh 内容可见，详情代次 1→2、视频播放、22 节点可选择 | 搜索路由改变，剪贴板与 App 推广未确认 |

[Bilibili 视觉回归](bilibili-visual-v0.5.0-alpha.3.md) 与 [bilibili-visual-v0.5.0-alpha.3.json](bilibili-visual-v0.5.0-alpha.3.json) 覆盖首页和详情在增强/停用/恢复下的矩形、`display`、可见性与网格填充：主信息流网格 27/27 子项可见、行填充 1260/1320；停用态右侧栏 3 个可见「广告」标签在增强态归零（标签与创意一并移除）；隐藏的广告均在纵向堆叠容器中隐藏即塌陷；顶部「下载客户端」与「登录」入口保留；未观测到右下角蓝色登录引导、浮动直播卡、大块空白网格、网格槽残留或滚动/悬停新浮层。

## 核心与性能

- 保留按站点划分的适配器与共享观察器；`MutationTargets` 按变更根共享子树快照，候选、保护信号与重判复用同一读取，批次结束释放。
- 44 条目录规则中 33 条按受影响节点增量执行，11 条登录或跨元素规则保留兼容求值并记录原因；另有 Bilibili 直播推荐和抖音播放器两条过程式增强，合计 46 条。声明式部分只限已核实标记的 CSS。
- [配对数据](performance-v0.5.0-alpha.3.json) 来自同一台设备、两个正式构建的隔离配置，5 对配对：选择器扫描中位 5232→2352（-55.0%），规则 p50/p95 不变，两阶段页面长任务 0。
- [30 分钟浸泡](soak-v0.5.0-alpha.3.json) 使用生长型夹具 831 轮、59 个样本：长任务 1228 个（最大 321 ms），诊断错误 0；观察器、监听器与计时器计数稳定（18 监听器、1 观察器、2 计时器）。JS 堆 +4,204,480 B、27 个观测回收代际为原始观测，测试无强制 GC，不做泄漏结论。

## 本地验证与发行条件

| 门禁       | 结果与边界                                                                                                                                                                                                                                  |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 自动化基线 | PASS 单元 + 集成 323/323，Chromium E2E 34/34（含 RedNote `/zh`、抖音 `/jingxuan`、Bilibili 首页直播过滤、Gate 判定、真实复制、暂停恢复、弹窗信息中心）                                                                                      |
| 静态检查   | PASS 类型、格式、lint 与生产构建。lint 0 错误、6 个原有 console 警告（generate-icons / live-smoke / perf-stress / real-platform-check）。Windows 本地 `format:check` 因检出 CRLF 报告 172 个文件，按 Git 中 LF 内容复核通过，历史文件无变动 |
| 环境       | Windows，Node 26.14.0，pnpm 12.28.0，按锁文件安装（lockfileVersion 9）                                                                                                                                                                      |
| 权限和依赖 | PASS 生产 manifest 校验与 `pnpm audit --audit-level high`。13 条精确 host 模式，storage、activeTab、scripting，document_start，仅顶层隔离世界。无 cookies/history/`<all_urls>`/主世界钩子/远程脚本/DNR/跨帧注入                             |
| 内容脚本   | SHA-256 `feb47d6b77770bc980b5c1d284f20ff57857061099b1395f3cd24b5c82a4ce40`，manifest 数字版本 `0.5.0.3`，显示版本 `0.5.0-alpha.3`                                                                                                           |
| 人工验收   | NOT_EXECUTED 六站完整人工签字、原生权限提示、商店分发。ACCEPTED_LIMITATION Firefox 与跨域子帧内增强不在本版范围，无长期选择器漂移监测                                                                                                       |

## 预发布和下载验收

发行资产在本地生成，不发布 Stable、不合入 main。源码 ZIP 归档自提交 `2f0fe0e`（代码与验收证据），本节与下载核验结果随后的提交加入 PR（与 alpha.2 相同：不移动标签、不重复归档）。

**PASS** 候选包与「重新下载」两轮 `release-verify` 均为 44/44：新装 + v0.2.0-rc.1 升级，覆盖 13 条精确 host、storage/activeTab/scripting 三项权限、无 `all_urls`/E2E 消息、新装自动增强、RedNote 本地化与受限视图、抖音播放器默认偏好、Bilibili 直播过滤、v1→v2 迁移、暂停站点保持暂停、旧动态脚本移除与 Popup 渲染。原始输出见 [verification-local-candidate.json](../../.cache/release-0.5.0-alpha.3/verification-local-candidate.json) 与 [verification-downloaded.json](../../.cache/release-0.5.0-alpha.3/verification-downloaded.json)。

| 发行附件                        | SHA-256                                                            |
| ------------------------------- | ------------------------------------------------------------------ |
| Chrome MV3                      | `a9f51598df58d58a1614b9fbd5f66a82a4dffb31858e01fe0f44ed1ed08df523` |
| 源码 ZIP（git archive 2f0fe0e） | `b08381b3e03ba58d02e989ff734c2fcc72dbf2954ffb8561e416496e5f005394` |
| SHA256SUMS                      | `0de1fb2d573de5b2dc0bfb399a5f37e55f98a111f2947714ecda6ac43e5d5aa2` |

**待完成** [Draft PR #4](https://github.com/styayur/wumen/pull/4) 已创建，待核验 CI 与 CodeQL；从 GitHub Release 重新下载三份附件并与上面 SHA-256 比对属发布阶段的最后一步，本轮尚未发布 Tag，因此未执行。

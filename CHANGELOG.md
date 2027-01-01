# Changelog

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 的结构，版本号遵循 SemVer。

## [0.9.0-alpha.1] · Continuity · 2026-12-30

本次为预发行。浏览器内部版本 0.8.0.1，支持从 0.8.0 升级。仅本次 Alpha 免除人工及授权登录态验收。此前 0.9.0 构建的长测约 71 分钟后提前停止，未完成 8 小时和 24 小时验证。Stable 发行条件保持不变。

This prerelease uses numeric extension version 0.8.0.1. Manual and signed-in acceptance were waived for this Alpha only. The preceding build's endurance runs stopped early. The 8-hour and 24-hour checks remain incomplete and all Stable requirements still apply.

- 修复流式 HTML 尾部的首屏提示落入 120 ms 常规防抖队列的问题。播放和阅读恢复仍需按站点开启。
- 抖音搜索识别延迟出现的原生验证框，Bilibili 视频诊断支持开放影子根内的评论与相关作品。优化窄屏和缩放下的弹窗导航与焦点恢复。
- 增加本地[本人验收工作台](docs/WORKBENCH.md)和匿名三态实站观测。保留正式门禁和本人回执。

This update improves first-page handling on streamed documents, recognizes delayed Douyin verification frames, and detects Bilibili comments in open shadow roots. The local workbench separates human decisions from automated observations.

- 区分页面与局部的八种内容状态。抖音作者、作品列表、分页、搜索和弹层分别判断，已加载的公开内容可继续使用。
- 新增五站按需启用的播放与阅读恢复。用户操作、登录表单和真实限制优先。修复抖音播放器反复重建时的监听器累积。
- 双语诊断展示区域状态。修正 LinkedIn 隐藏空提示误判，保护 TikTok 登录选择，记录 Threads 首次访问超时和复测结果。
- 保持原有的 24 条主机匹配规则，其中 11 条同时匹配 HTTP 和 HTTPS，13 条只匹配 HTTPS。17 个站点的评级和扩展权限不变。新增[指南与验收边界](docs/CONTINUITY.md)。

Regional content detection now separates visible works from a restricted next page. Position recovery is opt-in and stops when you leave the page. Of the 24 host patterns, 11 cover both HTTP and HTTPS and 13 cover HTTPS only. Player replacement, sign-in controls and native focus have additional regression coverage. The 0.8.0 exception does not apply.

## [0.8.0] · Autonomy Stable (core)

- 保留原生登录表单、账号入口、焦点及访问限制。核对主线、跨平台产物与原始测量。仅本次核心版豁免独立评审、人工和授权登录态验收材料、Stable 站点数量下限。上述人工验收未执行，站点维持 4 个 Beta 和 13 个 Experimental。详见[验收边界](docs/ACCEPTANCE.md)。
- Preserve native login, keyboard focus and access controls. This unsigned core release retains all 17 site tiers. Independent approval, manual and signed-in evidence and the minimum Stable site count are waived once. No such checks are claimed. Automated gates remain mandatory.

- Bilibili 原生页头悬浮提示不再触发页面滚动解锁。加入页面滚动与复用节点回归检查。
- Keep native scrolling on Bilibili when the header contains a login hover card. Pin text asset line endings across Windows and Linux builds.

- 修复 Threads 侧栏文案变化时通用推广规则可能隐藏整个账号选择区的问题。未识别的链接或多个登录操作保留原样。
- Keep the native Threads account chooser when the title or layout changes. A generic invitation rule cannot claim the full rail on a partial match.

- 修复 Bilibili 顶部登录入口被当作推广隐藏的问题。独立检测该入口在启用和恢复后是否保留。此前三个开发构建的实站探针未识别这个非标准控件。
- Preserve the native Bilibili sign-in control. Public probes now check the header separately, including on pages without dialogs.

- 计划维护保留按功能划分的异常和结构变化。修复限于从历史恢复一条允许的 Threads 文案。支持暂停、独立复现和重复草稿检查。
- 轻量分类器仅在本地模拟数据离线评估。浏览器继续使用确定性证据和原有权限。
- Scheduled observations now record feature evidence and structural changes. Automated proposals can only restore one previously reviewed Threads title. See [maintenance and limits](docs/AUTONOMY.md).

## 0.7.0-dev.1 · Adaptation preview

- 用页面级意图区分登录、主动窗口、分享、导航和未知交互，后台标签页合并非首次变更。保留正常的原生交互。
- 构建期校验 LinkedIn 邀请和 Threads 侧栏能力。几何、语义指纹及模糊匹配只在离线实验运行。
- A fixed holdout and seeded browser mutations exercise restoration and protected controls. No new permissions. See [the experiment](docs/ADAPTATION.md).

## 0.6.0-dev.4 · Resilience preview

- 公开推广、社交弹窗和邀请共用事务验证。治理导致焦点错位、正文丢失或播放中断时撤销该功能。保留用户打开的登录窗口。
- Replay 以有限语义和量化几何重建公开结构。新增跨构建对照与分项覆盖报告。未新增权限。
- Shared transaction checks protect focus, public content and media. Offline structural replay and coverage reports remain development tools. All builds are unsigned previews.

### dev.3

- LinkedIn 组织页和公开帖子独立验证正文、登录入口和原生关闭控件。支持中英文及日语邀请，跳过展开的认证组件。通用规则保护未聚焦的输入框。
- 页面进入前进后退缓存时释放治理记录，恢复时读取当前开关。静态与弹窗分类器有独立预算和回滚。
- 支持等级在信息页可查。匿名探针补充停用恢复、媒体状态及内容交互检查，发行证据绑定完整解压目录。新增 Edge 单独归档与离线对照。

### dev.2 已有能力

- 增加独立的静态推广识别、Threads 侧栏收起及恢复、路由克隆标记清理。站点适配器与清单主机范围对齐。
- 增加 17 站静态推广审计、无弹窗对照、脚本哈希绑定的发行检查、内存压力测试和受限的定时回退草稿流程。
- 新增 11 个实验性站点适配。多语言识别先核实公开内容和操作控件，再处理关联遮罩。保留主动登录、验证、付费及受限页面。
- 增加全局暂停、Firefox MV3 构建与权限审计、独立浏览器安装和卸载检查、站点健康报告及回滚测试。
- 开发版新增 11 个精确 HTTPS 主机，原有 3 项 API 权限保持不变。尚无 0.4.0、0.5.0 或 0.6.0 稳定发行。

## [0.5.0-alpha.3]

- 抖音换片后按活动播放器根节点与视频源重置控件身份；原生首次点击未生效时，在每次重读状态的前提下最多重试 3 次，用户手动点击立即接管。
- Gate 从允许转为禁止时还原仍由扩展确认修改的清屏与弹幕状态，恢复允许后重新读取并应用；暂停、关闭站点和适配器重建不再复用旧控件身份。
- 同一观察批次共享一次变更子树快照，规则只合并候选并复用节点集合；新增换片、控件复用、Gate 往返和重试上限回归。
- 生成六站规则清单，保留 13 条站点匹配模式与 `storage`、`activeTab`、`scripting` 三项权限；不引入 cookies、history、`<all_urls>`、主世界钩子、远程脚本或 DNR。
- [验收](docs/testing/acceptance-v0.5.0-alpha.3.md) · [问题总账](docs/audit/PROJECT_FINDINGS.md) · [技术评审](docs/research/MODERN_EXTENSION_TECHNOLOGY_REVIEW.md)

## [0.5.0-alpha.2]

- 抖音精选使用活动播放器的实际清屏状态和弹幕开关。识别无效点击，保留用户选择，暂停时还原仍由扩展控制的状态。
- Popup 分开展示设置、脚本响应、页面识别、访问保护和生效情况。限制诊断中可输出的路径与错误。
- 44 条目录规则中 33 条支持局部更新，11 条登录和跨节点规则保留兼容路径。记录全页扫描、回退和 Gate 查询。
- 保护六站正文、原生播放器、登录、验证码、地区与付费提示。维持原有 13 条站点匹配模式和三项权限。
- [验收](docs/testing/acceptance-v0.5.0-alpha.2.md) · [问题总账](docs/audit/PROJECT_FINDINGS.md) · [技术评审](docs/research/MODERN_EXTENSION_TECHNOLOGY_REVIEW.md)

## [0.5.0-alpha.1]

Core Foundation：统一页面上下文、DOM 观察和资源生命周期。manifest 版本为 `0.5.0`；本版为预发布候选，不是 Stable。

- 新增可验证的 RuleSpec；旧规则无损转换后仍由原引擎执行，记录不兼容规则与全文档回退。
- 按已提交路由切换 PageContext，取消旧任务，释放 DOM 修改和监听资源；诊断公开活动资源、观察批次与调度数据。
- Bilibili 直播推荐通过声明式试点检查受影响卡片；抖音播放器仅处理受影响控件，并保留主动选择。Gate 保持先取证后修改，并把访问保护结果送入执行层。
- 不新增权限、CSS 编译后端或 DNR 后端。实际门禁与性能见 [alpha.1 验收](docs/testing/acceptance-v0.5.0-alpha.1.md)。

## [0.4.0-rc.2] - 2026-12-11

Practical Integrity：RedNote 本地化路由与可逆登录弹窗、Gate 证据先于规则采集、抖音精选播放器偏好、Bilibili 直播推荐过滤。`manifest.version` 仍为 `0.4.0`，GitHub Release 标记为 `v0.4.0-rc.2`。

### Added

- 抖音精选播放器偏好（`player`，默认开启）：默认开启清屏、关闭弹幕；先读 `aria-checked` / `data-state`，仅在状态不符时点击一次；记住用户操作，避免反复回点；未登录时隐藏弹幕输入与发送控件，但不伪造登录态；支持 `/jingxuan?modal_id=*` 与普通视频页，`/live` 不处理。
- Bilibili 直播推荐过滤（`live`，默认开启）：过滤首页/推荐信息流中的直播卡片与侧栏 `#live_recommend_report` 等容器；商业广告继续由 `ads` 独立处理；`live.bilibili.com` 与播放器区域不处理；使用 `data-wumen-live-hidden` 标记，避免空白卡和网格错位。
- RedNote 本地化路由：`/zh`、`/zh/discovery/item/*` 等语言前缀统一归一化后再分类。
- Gate 证据先于规则：`BaseAdapter` 在运行旧规则前同步采集一次基线，首次求值合并，避免登录容器先被规则隐藏导致误判。
- `loginFormUsable` 观察：带可用登录表单的专用登录页不会被 Restricted View 覆盖。
- 新增单元测试：抖音播放器偏好 6 项、Bilibili 信息流过滤 4 项、RedNote 闭包式登录弹窗与 dispose 还原、登录表单策略例外。
- 新增 E2E fixture 与用例：RedNote `/zh` 首页与本地化详情、抖音 `/jingxuan` 播放器、Bilibili 首页直播与广告独立过滤。
- 新增上游审计：Consent-O-Matic 1.1.5、WaterEast RedNote 2.4.1、Bilibili-Evolved 固定提交与 WhiteSevs 抖音/小红书脚本研究。

### Changed

- RedNote Gate 信号补充 `.xhs-login-modal`、`.xhs-login-backdrop`、`.reds-lock-scroll` 等真实容器；登录弹窗优先点击站点原生关闭控件，否则使用可撤消隐藏，并在 dispose 时还原滚动锁。
- 功能开关扩展为八项，`FEATURE_ORDER` 与 Popup 初始状态同步加入 `live`、`player`。
- 站点识别、manifest 匹配范围与路由分类完成一致性审查；host 权限仍为六个平台的十三条精确 origin，未新增权限。
- 上游参考表更新 WhiteSevs 描述并加入 Consent-O-Matic 与 WaterEast 条目。

### Fixed

- 真实 RedNote 未登录页面为无关闭控件的全屏登录弹窗：规则隐藏后 Gate 误判为受限；现由基线证据与策略修复，正文、图片、作者、评论与原生导航保留。
- RedNote 登录弹窗遮罩导致的页面滚动锁未释放；隐藏后移除 `reds-lock-scroll`，恢复时还原。
- 内容探针未考虑祖先 `display:none` 与 `aria-hidden`；现按祖先可见性判断。
- 抖音精选播放器不响应视频切换；路由键变化后重新应用偏好，且不覆盖用户手动修改。

### Testing

- 单元 + 集成：15 个文件、172 项通过。
- Playwright E2E：28 项通过（含 RedNote `/zh` 首页/详情、抖音 `/jingxuan`、Bilibili 首页）。
- 类型检查、lint、格式检查、正式构建、`audit:manifest` 与依赖审计通过。
- CI 五个 job 与 CodeQL 通过（提交 `a88143b`，CI run 48815590415、CodeQL run 48815590629）。
- 下载已发布资产复核：SHA-256 与 `SHA256SUMS` 及 GitHub 服务端 digest 一致；`scripts/release-verify.mjs` 44/44 通过（全新安装与 v0.2.0-rc.1 升级），见 `docs/testing/release-verify-v0.4.0-rc.2.json`。

## [0.4.0-rc.1] - 2026-12-11

Gate Intelligence：访问判定、内容可用性探测、受限说明、软登录恢复与 RedNote 独立适配。`manifest.version` 为 `0.4.0`，GitHub Release 标记为 `v0.4.0-rc.1`，因为六个平台的匿名人工验收仍未完成。

### Added

- Gate Intelligence 管线：证据收集 → 分类 → 内容探针 → 策略 → 状态机 → 恢复 / 说明。九种 Gate 类型：`none`、`app-promo`、`soft-login`、`auth-required`、`captcha`、`risk-control`、`paywall`、`geo-restriction`、`unknown`。
- 脱敏证据：`selector`、`text`、`route`、`content`、`interaction`、`platform-signal`，只保留 token，不含正文、完整 URL、Cookie 或 Token。
- 内容可用性探针：文本、图片、视频、卡片四类检查，按最强信号合并为 `ready` / `partial` / `empty` / `unknown`；不依据单个 DOM 节点判定。
- 策略门禁：只有「硬限制 + 内容为空 + 高置信度」才显示受限说明；`unknown` 不归因、不提示；`partial` 视为可用；用户主动登录让行。
- Restricted View：Shadow DOM、全屏浅底、深灰单句、无边框/卡片/阴影/图标/按钮/链接；实例唯一、多实例隔离、内容恢复或暂停时移除。
- 软登录恢复：只在平台登录容器内点击平台自己的关闭控件，关闭后延迟重查，最多两次；不删除容器、不触碰验证码/风控/付费 UI。
- RedNote 独立适配器：站点 ID、路由、登录容器、关闭控件、推广选择器与 GateProfile 独立维护；host 权限精确为 `https://rednote.com/*` 与 `https://www.rednote.com/*`。
- 诊断新增 `gate`：阶段、类型、内容状态、置信度、证据、策略动作与原因、说明层状态、用户意图、恢复次数。
- 新增单元与集成测试：分类器、策略、内容探针、Restricted View、Gate 控制器、debounce 饥饿回归、RedNote 集成。
- 新增 E2E：RedNote 笔记/验证码/风控/信息流、抖音、微博、真实剪贴板复制与站点复制拦截隔离、说明层 computedStyle 与暂停恢复。
- 新增文档：Gate Intelligence、内容可用性、Restricted View、v0.4.0 上游审计、设计研究、测试矩阵。

### Changed

- 支持平台从五个扩展为六个，host 权限从十一条精确 origin 扩展为十三条。
- `manifest.version`、适配器版本与规则版本更新为 `0.4.0`；RedNote 使用独立 `SiteId`。
- 页面状态与 `statusReason` 使用 Gate 判定：硬限制且内容为空时报告 `restricted`，不再仅凭样式或隐藏数量判断成功。
- 小红书适配器补上 GateProfile 接线，避免继续走旧的 `restricted-path` 推断。
- manifest 审计、发行验证脚本与测试同步到六站点、十三条 origin。

### Fixed

- 持续 DOM 变异导致 Gate 求值无法发生（debounce 被无限重置）：改为保留最早截止时间，后续请求合并到已安排的求值。
- RedNote 登录/验证面不会被规则隐藏或绕过；验证码与风控只用于识别与说明。

### Testing

- 单元 + 集成：158 项通过。
- Playwright E2E：24 项通过（无头 Chromium，fixture 路由）。
- 类型检查、lint、格式检查、正式构建与 `audit:manifest` 通过。
- 压力测试：`docs/testing/perf-v0.4.0-rc.1.json`；15 分钟 soak：15.02 分钟、449 轮，长任务 133 个（最大 116ms），堆增长 669,980 字节，见 `docs/testing/soak-v0.4.0-rc.1.json`。
- 下载已发布资产校验：SHA-256 匹配，`scripts/release-verify.mjs` 37/37 通过（全新安装与 v0.2.0-rc.1 升级），见 `docs/testing/release-verify-v0.4.0-rc.1.json`。
- v0.4.0 未重跑真实公网 smoke；RedNote `live` 未观测；所有平台 `manual: not_executed`。v0.3.0 的公网观测不能作为 v0.4.0 的真实平台通过证据。

## [0.3.0-rc.2] - 2026-12-11

完整性加固：CSS 所有权隔离、登录意图判断、host 权限收窄、真实升级测试与长期运行验证。`manifest.version` 为 `0.3.0`，GitHub Release 标记为 `v0.3.0-rc.2`，因为 P0 平台的匿名人工验收仍未完成。

### Added

- CSS 实例作用域：`data-wumen-*` 属性值内嵌运行时实例 ID，样式表只作用于本实例写入的值；站点自用的同名属性、样式与 `#wumen-style` 节点不再受全局选择器影响，支持多实例并存，暂停后完整恢复。
- 登录意图双模式：用户主动点击「登录」等触发词时保留页面级让行窗口（15 秒）；输入只在输入框属于登录界面（站点声明容器、登录表单或密码框所在容器）时才让行对应的登录界面。搜索框与评论框不再触发登录保护。
- host 权限收窄：五平台由通配子域改为十一条精确 origin；`patternCovers` 保持旧通配授权（v0.1.0-rc.1 至 v0.3.0-rc.1）的兼容映射，升级无需重新授权。
- 升级清理：后台启动时移除 pre-v0.3.0 动态注册的内容脚本（`wumen-` 前缀），其匹配模式宽于已审查的静态范围。
- 真实升级测试脚本：以 v0.2.0-rc.1 发行包建立新装与升级对照组，验证设置迁移、暂停保留、权限状态与重新授权不自动恢复。
- 长期运行脚本：30 分钟动态页面模拟（连续插入、虚拟列表复用、SPA 导航、动态模态、多标签页），采样 JS Heap、ScriptDuration、TaskDuration、Observer/Listener 数量与长任务。
- 新增 E2E：真实 Chromium computedStyle 回归（站点自有标记保持可见、暂停后完整恢复）与登录意图（搜索框、评论框、点击登录、登录表单输入）。

### Changed

- 诊断新增 `resourceCounters`（DOM ledger 记录数、事件监听器数量、Observer 数量）。
- manifest 审计改为精确校验十一条 origin，与 `src/shared/sites.ts` 同步。

### Testing

- 单元 + 集成、Playwright E2E、生产构建、`audit:manifest`、依赖审计、CI 与 CodeQL 结果见发行验证记录。
- 升级与长期运行数据见 `docs/testing/upgrade-v0.3.0-rc.2.json`、`docs/testing/soak-v0.3.0-rc.2.json` 与对照记录。
- 发行验证（`scripts/release-verify.mjs`）：从 Release 重新下载资产，SHA-256 复核、新装与 v0.2.0-rc.1 → rc.2 迁移 30/30 通过，见 `docs/testing/release-verify-v0.3.0-rc.2.json`。

## [0.3.0-rc.1] - 2026-12-11

安装即增强、规则精度与 DOM 所有权。`manifest.version` 为 `0.3.0`，GitHub Release 标记为 `v0.3.0-rc.1`，因为 P0 平台的匿名人工验收仍未完成。

### Added

- 安装并授权后五个受支持站点自动增强，无需逐站点击；无欢迎页、引导页或页面内浮层。
- 正式构建改为精确五个站点的静态 `content_scripts` 与 `host_permissions`，并在 CI 中通过 `pnpm audit:manifest` 拒绝 `<all_urls>`、无关权限、测试消息与远程代码。
- 设置 schema v2（`wumen.settings.v2`），自动迁移 v0.1/v0.2 的暂停状态与自定义功能开关。
- DOM mutation ledger：记录每条规则写入的属性与样式，只撤销自己仍拥有的修改；站点重新赋值时以站点为准。
- 规则守卫：`requireAny`、`requireLoginSignal`、`maxMatches`、`protect`、`textPatterns`、`exceptions`、`unlockScroll`。
- 页面状态诊断：正文检测、登录墙可见性、限制路径与强限制文案；区分运行、暂停、缺权限、平台限制、适配器错误与不支持。
- 性能诊断：执行次数、选择器扫描数、p50/p95/max 与逐规则耗时。
- 上游审计：固定 8 个仓库提交，记录实际源文件、方法、许可证、已知问题、采用方式与测试，见 [UPSTREAM_AUDIT.md](docs/research/UPSTREAM_AUDIT.md)。
- 压力测试脚本（连续插入、虚拟列表复用、属性变化、SPA、动态模态、长视频）与真实公网 smoke 脚本。
- 新增 E2E：安装即增强、v1→v2 迁移、站点所有权、隐藏节点恢复、双标签页撤销、20 次暂停/恢复、限制页面、Popup 九分组与状态区分。

### Changed

- Popup 主界面只保留 Logo、Wumen、右上角 i、当前站点、真实状态与一个开关；移除大暂停按钮与底部标语。
- 权限撤销、暂停与重新授权统一走显式停用路径；撤销后重新授权不会自动恢复。
- 知乎、小红书、Bilibili 的登录遮罩规则增加登录证据与正文/播放器保护，普通图片查看器、评论框与用户主动登录不再被误伤。
- 小红书复制规则只处理笔记容器内的 `.desc`。
- 页面级登录模态不再使无关模态被判定为登录遮罩。
- Bilibili 广告来源标注改为 EasyList China 与 Bilibili-Evolved 固定提交，不再错误归因给 AdGuard。
- 单元与集成测试改为顺序文件执行，避免 Windows 上并发 jsdom worker 启动超时。
- E2E `afterAll` 先关闭页面并延长超时，避免浏览器退出挂起导致假失败。

### Fixed

- 微博 `/newlogin` 被误报为 `running` 的假成功。
- 小红书 `/website-login/error` 网络风险页被误报为 `running`。
- 站点在增强期间修改类名或隐藏状态时，Wumen 覆盖站点修改的问题。
- 站点预先使用同 ID 样式节点或同名 `data-wumen-*` 属性时被覆盖或误删的问题。
- 已隐藏节点变为正常内容后未恢复的问题。
- 全文档高频扫描与重复样式节点问题；Observer 只关注必要的属性与子节点变化。

### Testing

- 单元 + 集成：88 项通过。
- Playwright E2E：13 项通过。
- 生产构建、`audit:manifest`、依赖审计、CodeQL 通过。
- 性能对比（同一 Windows 环境）：v0.3 连续插入 460ms、虚拟列表 1507ms、属性变化 2940ms、SPA 2143ms、动态模态 3299ms、长视频 406ms；v0.2 对应为 468ms、11287ms（未稳定）、8029ms（未稳定）、2057ms、3295ms、410ms。详细数据见 [性能记录](docs/testing/perf-v0.3.0-rc.1.json)。
- 真实公网：Bilibili `live: running` 并隐藏 4 个已审查广告标记；知乎、小红书、抖音、微博记录为 `restricted`。人工验收仍为 `not_executed`。

### Notes

- `host_permissions` 只覆盖五个受支持站点；安装时由 Chrome 展示访问提示，用户仍可按站点撤销。
- 本版的 E2E 构建和正式版都在清单中声明站点访问权限。正式发行包不包含模拟撤权消息。
- 未完成 P0 匿名人工验收，因此本版保持 Release Candidate。

## [0.2.0-rc.1] - 2026-12-10

可靠性与生命周期加固。`manifest.version` 为 `0.2.0`，GitHub Release 标记为 `v0.2.0-rc.1`，因为 P0 平台的匿名人工验收仍未完成。

### Added

- 平台验收四态模型：`implementation`、`automated`、`live`、`manual`；`blocked` 与 `not_executed` 严格区分。
- 双标签页、跨平台权限撤销测试；暂停后经后台重新注入的 E2E；20 次连续暂停/恢复 E2E；25 次暂停/恢复运行时单元测试。
- Navigation API `navigate` 事件使用目标 URL 判定路由，覆盖 `pushState` / `replaceState`。
- 真实平台观测扩展到知乎公开问题页、小红书笔记流、Bilibili 视频详情页、搜索页与评论区。

### Fixed

- 撤销单个平台权限时未关闭全局增强、未恢复其他已打开标签页的问题。
- 从 Chrome 扩展管理页外部撤销权限后状态未同步的问题。
- 重启后「已启用但权限缺失」的残留状态。
- `ContentRuntime` 的 storage、runtime message、popstate 与 Navigation API 监听器未在 dispose 时移除的问题。
- 监听了并不存在的字面量 `wxt:locationchange` 事件，以及 `navigate` 事件期间读取旧 `location.href` 导致的路由误判。
- SPA 从站点导航离开后返回时适配器未重新启用的问题。
- 重复启动可能产生重复实例与重复订阅的问题。

### Changed

- 权限停用会写入显式 `enabled: false`；重新授权后必须由用户主动开启增强。
- 正式构建继续排除 E2E 专用权限、静态 content script 与 E2E 模拟消息。

### Testing

- 单元 + 集成：63 项通过。
- E2E：6 项通过（含双标签页撤销、暂停后重注入、20 次暂停/恢复）。
- 真实平台：Bilibili 视频/搜索/评论区 `live: observed`；知乎、小红书、抖音、微博 `blocked`；全部平台人工验收 `not_executed`。

### Notes

- 外部撤销权限的 E2E 事件由仅存在于 `WUMEN_E2E=1` 构建的消息模拟；正式构建不含该消息。
- 稳定版 `v0.2.0` 需在 P0 平台完成匿名人工验收后评估。

## [0.1.0-rc.1] - 2026-12-10

首个发布候选版本。`manifest.version` 为 `0.1.0`，GitHub Release 标记为 `v0.1.0-rc.1`，因为 P0 平台的匿名人工验收尚未完成。

### Added

- Manifest V3 扩展骨架（WXT + TypeScript + Preact）。
- 按站点可选权限：安装时不申请站点访问，不使用 `<all_urls>`。
- 五个平台适配器：知乎、小红书、抖音、Bilibili、微博。
- 声明式规则引擎：可逆隐藏、滚动恢复、复制恢复与推广文本过滤。
- 动态页面支持：MutationObserver（120ms 防抖）与 SPA 路由重放（立即、300ms、1000ms）。
- 极简 Popup（340px）与 i 信息中心：当前网站、功能设置、权限、规则、隐私、诊断、项目信息。
- 本地设置 `wumen.settings.v1`，功能开关持久化，推荐内容过滤默认关闭。
- 脱敏诊断：仅保留 origin + pathname，错误截断，不包含 Cookie 或正文。
- 暂停/撤销后恢复原始页面，并注销动态内容脚本。
- 单元、集成与 Playwright E2E 测试。
- CI（lint、format、typecheck、test、build、E2E、audit）与 CodeQL。
- AGPL-3.0-only 许可证与第三方许可证清单。

### Fixed

- Bilibili 首页登录提示浮层 `.login-panel-popover` 未隐藏的问题。

### Testing

- 单元 + 集成：50 项通过。
- E2E：3 项通过（扩展加载、知乎/小红书规则与动态内容、Popup 信息中心）。
- 真实平台匿名自动观测：知乎、小红书、抖音、微博被登录或风控阻断；Bilibili 首页登录浮层被移除。人工验收未执行。

### Notes

- E2E 使用 `WUMEN_E2E=1` 构建，预授予站点权限并静态注册内容脚本；该模式不随发行包发布。
- 不伪造身份、不绕过会员、付费墙、DRM、验证码、年龄或地区限制。
- 稳定版 `v0.1.0` 需在 P0 平台完成匿名人工验收后发布。

[0.9.0-alpha.1]: https://github.com/styayur/wumen/releases/tag/v0.9.0-alpha.1
[0.8.0]: https://github.com/styayur/wumen/releases/tag/v0.8.0
[0.5.0-alpha.3]: https://github.com/styayur/wumen/releases/tag/v0.5.0-alpha.3
[0.5.0-alpha.2]: https://github.com/styayur/wumen/releases/tag/v0.5.0-alpha.2
[0.5.0-alpha.1]: https://github.com/styayur/wumen/releases/tag/v0.5.0-alpha.1
[0.4.0-rc.2]: https://github.com/styayur/wumen/releases/tag/v0.4.0-rc.2
[0.4.0-rc.1]: https://github.com/styayur/wumen/releases/tag/v0.4.0-rc.1
[0.3.0-rc.2]: https://github.com/styayur/wumen/releases/tag/v0.3.0-rc.2
[0.3.0-rc.1]: https://github.com/styayur/wumen/releases/tag/v0.3.0-rc.1
[0.2.0-rc.1]: https://github.com/styayur/wumen/releases/tag/v0.2.0-rc.1
[0.1.0-rc.1]: https://github.com/styayur/wumen/releases/tag/v0.1.0-rc.1

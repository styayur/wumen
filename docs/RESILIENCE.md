# Resilience development preview · 韧性开发预览

The published alpha.3 archive covers six sites. The development build adds 11 experimental profiles. A healthy sample covers one browser session and one route. It does not establish complete site support or approval for release.

已发布的 alpha.3 覆盖原有六站。开发版新增 11 个实验性配置。健康状态描述单次匿名浏览的指定路径。网站可能按网络、时段、语言或实验分组返回不同页面。

## dev.3 验收方式

本页记录开发线的样本边界。原六站的历史记录见[支持矩阵](SITE_SUPPORT.md)，本轮结果按构建单独保存。支持等级在扩展信息页和 [发行清单](../scripts/site-support.json) 中逐站核对。

- 单独记录 `siteGate` 和 `releaseGate`。所有入口须有对应的、七天内同一生产构建的记录。样本缺失和报告重复拦截验收，运行异常、登录入口丢失、回滚失败、预算或漂移暂停不受站点等级豁免。
- Stable 要求有效真实样本，Beta 的 DEGRADED 也会阻断。实验站和不可用站的外部阻断、未验证结果保留为观察项。Threads 的多语言静态、布局、原生登录和独立无弹窗对照仍属专门回归检查。零个已审查 Stable 站点无法通过正式门禁。
- `HEALTH_OUT/acceptance.json` 由审查者关联实际证据。字段包括构建的 `version`、`buildSha256`、`measuredAt`、`anonymous` 下原六站和稳定站点逐项链接，以及 `signedInSafety`、`upgradeRollback`、`browserInstall`、`performance`、`codeql`、`ci`、`review` 的 GitHub 记录。正式打包还要求 `commit` 等于默认分支 HEAD，`firefoxSha256` 对应 Firefox 解压目录。通过只读 GitHub API 核对 `review` 指向的合并 PR、最新提交的独立审批、主线推送的 CI 和 CodeQL 成功记录。维护者仍须核对验收链接内容。禁止用预填结果替代验收。
- 生产构建后用 `node scripts/release-bundle.mjs` 暂存四个未签名 ZIP 和校验文件，随后运行 `node scripts/release-verify.mjs --candidate --version=0.6.0-dev.3`。旧版迁移使用 `release/download-verify/` 的 v0.2.0-rc.1 Chrome 包。公开包应独立下载到 `.cache/release-VERSION/downloaded/`，复验时去掉 `--candidate`。带版本的公开包核对 GitHub 资产摘要，稳定版还校验 Latest。需要可访问仓库的 GitHub CLI。用 `EXTENSION` 与 `FIREFOX_EXTENSION` 指向解压包运行下方浏览器检查。
- `node scripts/login-probe.mjs` 在空白配置中检查主动登录入口，仅计数可见输入框。站点健康探针的 `PROBE_VIEWPORT=compact` 选择 820 × 900，默认 1280 × 850。`node scripts/soak-test.mjs --extension=DIR --label=BUILD --out=release/soak.json --minutes=60` 在独立进程中运行。将 DIR 换为 none 获取无扩展对照。原始堆与主动 GC 后堆分开记录。进程 CPU 采样可能漏掉短命进程。用 `node scripts/soak-summary.mjs control.json baseline.json candidate.json` 汇总等长三段中位数、剔除前十分钟及最后二十分钟的线性斜率和资源范围。脚本拒绝未跑满一小时或长时间缺失的观测。
- [上游源码核对与离线 Bench](research/RESILIENCE.md) 列出固定版本、文件与限制。

## 入口回归与跨浏览器检查

运行 `node scripts/bilibili-entry.mjs .cache/entries.json OLD_BUILD NEW_BUILD`。每个目录是独立的 Chromium 生产构建。脚本在临时匿名配置中核对首页停用、启用、暂停、恢复四个阶段的登录入口、搜索框和公开视频卡片。只在确认目标为原生页头登录控件时点击，检查登录框在意图窗口结束后是否仍可见。脚本不填表、不提交，也不保存网页、字段或账号。旧版将页头入口一并收起的行为已列为回归。

The offline `node scripts/browser-smoke.mjs chrome msedge firefox chromium` check uses temporary profiles and a local fixture. To collect public entry observations, explicitly set `PUBLIC_ENTRIES` to the health report directory, choose `PROBE_LOCALE` and `PROBE_VIEWPORT` (desktop or compact) and run the same command. It samples the public Threads, Bilibili and LinkedIn entries with the extension enabled. A positive observation means the content was hit-testable, the entry visible and governance markers present. The browser's requested locale can differ from the document language.

用 `node scripts/acceptance-matrix.mjs REPORT_DIR CHROMIUM_BUILD FIREFOX_BUILD` 汇总。按浏览器、包哈希和视口分别计数。入口观测不填充详情、开关对照或发行验收。受限页面、无推广、交互未确认和未采样各自保留。

## 规则执行与边界

原有站点适配器继续负责路径判断及复杂交互。LinkedIn 的组织页和帖子页各有两个受限规则，定义见 [本地规则](../src/core/rule-spec/invitations.ts)。构建测试检查 ID、页面、来源、操作、必备按钮、保护条件、预算、回退和夹具。只允许收起已验证的卡片或弹窗容器。规则不接受可执行表达式。语言文案、展开表单、交互意图、独立登录入口、验证控件、正文和布局由[执行器](../src/core/rule-engine/invitations.ts)复核。

静态推广与弹窗各自维护执行预算、变更记录和暂停状态。结构变化或验证失败时，相关规则撤销自己的变更。页面进入前进后退缓存时释放资源，恢复时重新读取当前设置。时间预算在单次执行结束后结算，无法抢占正在执行的选择器。尚未把全部站点迁移到新协议。

## 实测范围

| 平台                          | 适配状态     | 本轮公开页面观测与限制                                                                                                                                                             |
| ----------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Threads                       | Experimental | 在英文、简体中文、繁体中文和日文匿名样本中，首页欢迎弹窗和关联遮罩消失，可滚动及进入公开帖子。清理常驻推广并收起空列，保留原生账号登录和页脚链接。偏好设置不保证平台采用相同配色。 |
| Instagram                     | Experimental | 首页为登录页。公开资料页可清理推广并滚动。点击 Reel 出现要求登录的提示时保留。日文和繁体中文页面会复用资料页推广容器，需重新判断。直接打开已有公开链接曾返回视频。                 |
| Reddit                        | Experimental | 首页和社区入口返回 403，无真实治理证据。                                                                                                                                           |
| 知乎                          | Beta         | 首页进入登录页，问题页返回 403。                                                                                                                                                   |
| 小红书                        | Beta         | 网络安全限制阻断。                                                                                                                                                                 |
| RedNote                       | Beta         | 可观察首页和信息流滚动，详情要求登录。                                                                                                                                             |
| 抖音                          | Experimental | 返回验证码页面。                                                                                                                                                                   |
| Bilibili                      | Beta         | 新标签页可到达视频详情。采样时未播放，未观察到可对照的推广。                                                                                                                       |
| 微博                          | Experimental | 一次有 App 提示残留。两次复查均转至受保护的 `/newlogin`，不在登录路径治理。                                                                                                        |
| X                             | Experimental | 公开账号请求发生网络错误。                                                                                                                                                         |
| Facebook                      | Experimental | 公开资料页返回内容不一致，原生表单可能自动聚焦，优先保护输入。                                                                                                                     |
| Pinterest                     | Experimental | 首页未取得公开 Pin 与推广同时出现的证据。                                                                                                                                          |
| Quora                         | Experimental | 403 安全验证。                                                                                                                                                                     |
| TikTok                        | Experimental | 本机缺少稳定的推广对照。云端匿名样本留下登录选择框，视频仍播放。未找到明确的关闭或访客选项，保留原生界面。                                                                         |
| LinkedIn                      | Experimental | 英文公司页观察到两处推广，启用、停用和再启用后依次为 0、2、0。四种语言各有完成帖子导航的会话。窄屏及部分复测未能确认详情。                                                         |
| YouTube                       | Experimental | 首页仅有搜索引导，不能确认治理效果。                                                                                                                                               |
| Medium                        | Experimental | 403 网络拦截。                                                                                                                                                                     |
| Tumblr、Snapchat Web、Discord | 仅调查       | 分别观察到公开文章、浏览器不受支持、公开服务器目录。未加入权限清单。                                                                                                               |

## 复核

- `pnpm build && pnpm audit:manifest` 生成生产配置的未签名开发构建并校验 24 条站点匹配规则和 3 项 API 权限。开发序号 `0.5.0.6` 用于与 alpha.3 的 `0.5.0.3` 对照。正式发行前必须单独确认升级顺序。
- `pnpm build:firefox` 生成 Firefox MV3 构建，声明不传输数据。Firefox Gecko ID 用于临时安装测试，尚未签名。
- 安装对应浏览器后运行 `node scripts/browser-smoke.mjs chromium chrome msedge firefox`。每个浏览器只使用临时配置，安装后检查双层遮罩、辅助技术可见性与链接命中，再卸载并重载。此项使用本地页面。
- `pnpm test:e2e` 会生成含测试消息的独立测试配置。完成后先运行 `pnpm build` 恢复生产配置，再运行 `node scripts/site-health.mjs`。可用站点 ID 筛选，如 `node scripts/site-health.mjs threads,instagram,reddit`。
- `PROBE_LOCALE` 和 `PROBE_THEME` 指定语言和色彩偏好。默认值为 `en-US` 和 `light`。仅在隔离环境显式设置 `LOCAL_SCREENSHOTS=1` 才保存匿名页面截图。GitHub Actions 不上传截图。
- 健康检查在同一标签页停用、启用、停用恢复及再启用，输出 `.cache/health/health.json` 和 `matrix.md`。固定入口、浏览器版本、脚本和完整构建 SHA-256、可见控件数、命中计数和滚动证据可用于复查。为全部站点限定同源公开详情路径。缺少对照或没有可安全点击的链接时保留未验证状态。其他站点不会因加载成功就得到 HEALTHY。
- 维护计划已更新。英文全站检查后，对 Threads 和 Instagram 追加简体中文、繁体中文和日文检查。按语言和配色读取上次成功计划任务的历史。当前定时运行、人工暂停和审计记录见[维护边界](AUTONOMY.md)。

| 状态       | 判据                                                                         |
| ---------- | ---------------------------------------------------------------------------- |
| HEALTHY    | 初始推广可见，启用后有治理命中，公开内容可交互，可滚动且实际点击进入公开详情 |
| DEGRADED   | 存在残留推广或内容仍被遮挡，需复核平台差异                                   |
| BROKEN     | 已发现公开内容且运行时报告错误或未启动                                       |
| BLOCKED    | HTTP、网络、验证页或详情登录要求阻断                                         |
| UNVERIFIED | 其余证据不足的情况，包括聚焦输入框、没有弹窗、无有效对照或未测导航           |

## 性能与参考项目

使用同一台机器和单独的未打包扩展目录运行 `node scripts/startup.mjs BASELINE_DIR CANDIDATE_DIR`。每个版本打开 20 个本地知乎样本页，记录导航开始至首个样式与首次隐藏的延迟。耗时包括浏览器加载和调度。另见[上游审计与本地对照](research/RESILIENCE.md)。

## 稳定发行门禁

当前没有可确认的登录态真实账号验收。不得导入用户个人配置、Cookie 或凭据。仍需获授权的登录测试环境和允许访问的公开站点样本。浏览器临时安装、模拟登录控件、CI 成功均不能替代真实验收。受限页面保持原状。

## Static promotions · 静态推广 P0

The development build checks public content, a separate promotional message, action labels, context and protected controls. Native sign-in links and account forms remain accessible. A desktop Threads rail with unrelated content keeps its layout. The anonymous site probe records separate static and dialog evidence. A successful workflow can produce a blocked release report.

- 静态判定需要站点正文证据、独立推广文案、操作控件和容器结构。侧栏、内嵌卡、悬浮条、底部条、应用推广分别计数。保留导航、正文、表单、验证和主动登录。普通推广直接收起所属容器，只有经过验证的 Threads 布局可同步收起空列。
- 本机匿名实测中，Threads 桌面首页侧栏宽度由 337 px 变为 0，640 px 正文居中。停用后恢复原有宽度。其他站点有受控页面覆盖，未取得相同实站证据。受控测试用例见 `tests/integration/static-promotions.test.ts` 和 `tests/e2e/resilience.spec.ts`。
- `node scripts/domain-coverage.mjs` 核对 17 个入口与清单，记录十个别名在空白浏览器中的最终主机。COVERED 仅代表清单已授权目标主机。REVIEW 提示人工审查，脚本不扩充权限。
- `node scripts/promotion-stress.mjs` 在隔离浏览器中运行离线卡片变异和路由切换，采集固定空闲状态下的堆、DOM 和资源计数。对旧构建附加 `--baseline`。
- 运行 `.github/workflows/site-health.yml` 中的各组检查后执行 `pnpm release:gate`。中文独立样本设置 `STATIC_ONLY=1`、`PROBE_LOCALE=zh-CN`、`HEALTH_OUT=.cache/health/isolated` 并执行 `node scripts/site-health.mjs threads`。此时原生 Esc 关闭欢迎弹窗，验证没有弹窗和遮挡时仍能独立清除推广。
- 发行检查要求七天内的同一生产内容脚本、英文全站和三组本地化 Meta 样本、独立 Threads 样本、两种配色偏好、正文保留、布局、恢复和导航。0.6.0 发行包验证会用解压后的脚本再次核对。健康任务的报告模式只保存阻断原因，不能据此认定具备发行资格。登录态、安全、性能等其他验收仍需另行通过。
- 自治开发版将自动回退限定在单条已审核的 Threads 标题。需要独立复现、同一构建的完整证据、变异测试和四语言复测。缺少历史版本、候选失败、已有草稿或仓库未授权时不生成 PR。详见[维护边界](AUTONOMY.md)。

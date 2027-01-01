# 0.9.0 Continuity 验收与发行边界

当前版本是 v0.9.0-alpha.1。下文的[个人维护发行](#个人维护发行)流程和 `--version=0.9.0` 命令用于未来的正式版。只有当源码版本、构建和验收材料都对应正式候选时，才可执行正式发行步骤。Alpha 不能生成正式验收清单。0.8.0 的授权已经失效。

The [owner-maintained process](#个人维护发行) and `--version=0.9.0` commands below are for the future stable release. The current Alpha cannot produce a stable acceptance manifest or reuse the 0.8.0 exception.

## 仅限 0.8.0 的核心发行授权

维护者仅对 0.8.0 核心版豁免独立审批及其回执、人工和授权登录态验收材料，以及至少一个 Stable 站点的要求。上述人工检查未执行，没有独立批准。17 个站点维持 4 个 Beta 和 13 个 Experimental。0.6 和 0.7 仅保留开发历史。没有豁免任何自动化测试或授权生产自治修复。

This exception applies only to the 0.8.0 core release. It waives independent approval and its receipt, manual and authorized signed-in evidence, and the minimum Stable site count. No such approval or human acceptance is claimed. All site ratings and automated checks remain in force. The archives are unsigned.

[#12](https://github.com/styayur/wumen/pull/12) 的候选已被 [#13](https://github.com/styayur/wumen/pull/13) 的依赖和扫描更新取代。仅 [#14](https://github.com/styayur/wumen/pull/14) 从指定父提交 `206afe5` 合并到主线的签名提交和两个指定目录摘要可使用此授权。校验器核对仓库与所有者 ID、合并者、PR 提交和主线文件树、当前默认分支及其全部必需检查。清单使用 `policy` 值 `autonomy-core-only-0.8.0`、空站点范围及 [本次明确列出的四项例外](../scripts/core-0.8.0.mjs)，保留所有 28 份自动化原始输入和五个归档相关摘要。不得生成虚假的审核 ID、签字或登录态报告。

构建清单完成后，仓库所有者账号在该 PR 公开披露本次范围、主线 SHA 和清单 SHA-256。该记录是自动生成的发行信息，不是独立审批。将其评论 ID 存入 `core-record.txt`。校验器拒绝编辑过的记录、其他来源、错配摘要或过期输入。仅填写本地文件无法获得发行资格。合并提交一旦被取代，该授权自动失效。已发布的 0.8.0 核心版保留原始记录。

## 个人维护发行

[验收工作台](WORKBENCH.md)按当前提交和两个生产构建组织人工流程。它提供独立的公开页面观察、验收资料整理和只读回执核对。工作台不能批准自己的测试。仍须由本人实际验收，至少有一个经核实的 Stable 站点，并通过全部发行检查。

常规发行可由所有者验收。清单使用 `reviewWaiver` 值 `owner-maintained`，`review` 仍指向对应合并 PR。省略 `reviewId`、`reviewer`、`policy` 和 `waivers`。所有者亲自核实以下第 4 步的两份真实报告，其中 reviewer 填写实际验收账号。第 6 步由所有者在原 PR 留下未编辑的 `Wumen owner acceptance <主线SHA> sha256:<acceptance.json原始摘要>`，保留评论 ID 和时间约束。校验器核对固定仓库和所有者的数字 ID、合并树及未解决的变更请求。证据不齐时保持阻断。该授权只免除第二维护者审批，原有站点级别、人工和登录态实测、安全审计、构建及性能门禁均保留。选择独立审核时仍执行下述原流程。

For an owner-maintained release, set `reviewWaiver` to `owner-maintained` and keep the merged PR URL in `review`. Omit approval IDs and any core-only policy or waivers. The owner must verify the actual manual and signed-in reports and acknowledge the manifest digest on the PR using the owner receipt format above. All site, build, security and evidence checks still apply. The independent route remains available.

## 原生交互

不确定时保留页面。规则引擎和软登录恢复先检查表单、输入、焦点、导航、验证及媒体控件。通用注册推广必须留有独立登录入口。侧栏专用事务保留原有账号节点，监听器仍由站点持有。隐藏标记和滚动标记只按引擎及规则的所有权撤销。浏览器原生点击无法回滚，因此在触发前检查登录容器。用户主动打开的表单及原生页面锁定优先于推广治理。

运行 `node scripts/interaction-invariants.mjs chromium .output/chrome-mv3 native-chromium.json`。为 chrome、msedge、firefox 分别使用对应的浏览器及构建目录。测试拦截所有页面请求，运行实际扩展，记录滚轮位移、表单提交、键盘焦点、账号入口、前进后退、动态控件、视频帧推进、音量、倍速、换片、全屏、验证控件命中和卸载。Chromium 系列另测站点暂停和恢复。真实站点证据单独保存在 `health.json`、`coverage.json` 与 `feature-support.json`。请求语言不保证页面实际采用该语言。

升级、回滚使用新建配置目录，Chromium 系列通过 `node scripts/upgrade-v2.mjs --channel=浏览器 --previous=旧目录 --candidate=新目录 --out=文件` 核对同一 ID 和设置。Firefox 用 `node scripts/firefox-transition.mjs 旧目录 新目录 文件` 实测 BiDi 临时替换。使用空白配置、全程拦截的页面及同 ID 同站点权限的测试夹具，在切换前写入设置，回滚后读回。旧版、当前版和回滚版本均直接加载未经修改的扩展目录。逐次核对知乎原生控件、Bilibili 暂停及抖音播放器偏好。此测试只涵盖该配置内的临时替换，商店签名、跨会话保存与商店更新仍需另验。

## 先封存再核验

1. 干净主线执行 `pnpm install --frozen-lockfile`、`pnpm check`、`pnpm build:firefox`、`pnpm audit`。运行 E2E 后需重新构建生产版。保留旧迁移输入 `release/download-verify/wumen-0.2.0-rc.1-chrome-mv3.zip`。校验器核对其固定摘要。
2. `node scripts/release-bundle.mjs --prepare-evidence` 仅在 `.cache/release-0.9.0/quarantine` 封存一次未签名样本。`node scripts/release-verify.mjs --prepare-evidence --version=0.9.0` 执行解包、清单、全新安装和迁移。输出始终标为 BLOCKED。将 `verification-quarantine.json` 按原始字节纳入 HEALTH_OUT。预验收路径无法写入正式候选目录。
3. 用 `scripts/acceptance-evidence.mjs` 导出的 `files` 核对验收目录。包括英文全量、三种本地化和独立静态对照、四浏览器 `native-*.json` 与 `updates-*.json`、人工记录、原始性能文件和封存检查。每份原始文件用 SHA-256 绑定，不允许重写时间或替换构建。所有时间均使用 UTC ISO 8601 格式，每一层时间戳到发行复核时都必须在七天以内。人工验收、登录态记录和封存检查须在主线合并后生成。
4. `manual.json` 和 `signed-in.json` 由所有者或独立审核者按所选流程核实。顶层保留 commit、buildSha256、reviewer、measuredAt、cases。每站记录 site、host（与 public-targets 一致）、实际 browser、measuredAt、outcome，逐项填写 inspectCases 的检查结果。原六站和所有 Stable 站点都需覆盖。匿名实测登录、滚动、搜索、详情、键盘、页面恢复和限制保护，视频站另测播放、切换、全屏和偏好。已获授权的登录态需验证原生登录、会话保留、凭据边界和退出。未授权或无法观察的项目必须留空或记录阻断。禁止将账号、令牌、输入内容、截图或私人链接放入仓库或公开评论。
5. `acceptance.json` 以 commit、version、buildSha256、firefoxSha256、measuredAt、scope、review、reviewId、ci、codeql 标识当前主线、支持范围、已合并 PR、独立流程的实际审批 ID 和两个 push 运行。个人维护发行按上方说明省略审批 ID 并填写 reviewWaiver。scope 按原六站再加策略文件中的 Stable 站点去重排序，顺序与代码一致。files 映射相对文件名到原始 SHA-256，assets 映射四个 ZIP 及 SHA256SUMS 的文件名到 SHA-256。
6. 使用固定仓库的 GitHub API 复核人类审核者身份、最新审查决定、提交树、最新工作流尝试、关键步骤、上传资产摘要和 Linux 两个构建目录。需要 gh 和 Python 3.10+ 标准库。个人维护发行使用上方所有者回执。独立审核流程中，审查者核实合并后的报告后，在原 PR 另发一条未编辑的确认评论，正文格式为 `Wumen acceptance <主线SHA> sha256:<acceptance.json原始摘要>`。将评论的数字 ID 存为 `receipt.txt`。此步骤提供可撤回的 GitHub 身份确认，无法单靠报告内容获得。未经独立审核不得生成该评论。
7. `pnpm release:gate` 要求站点检查和发行证据均通过。`node scripts/release-bundle.mjs` 只会晋升已核准的原始字节。公开下载后将五个文件保存至 `.cache/release-0.9.0/downloaded`，运行 `node scripts/release-verify.mjs --version=0.9.0`，核对标签指向、Latest、GitHub 摘要、文件清单、解压目录及实际启动。任何阻断下均不发布。

## 性能与定时维护

每个负载环境保存 5 轮 `scripts/lab/paired.mjs`，每轮按正反顺序测无扩展、0.6 开发构建、0.7 开发构建、当前构建，每组两次独立浏览器启动，各 6 页。文件名为 `comparison-parallel/sample-1.json` 至 `sample-5.json`，低负载放在 `comparison-quiet`。配对长测用 `paired-none-480.json`、`paired-candidate-480.json` 和相同前缀的 1440 分钟文件。`node scripts/paired-analysis.mjs HEALTH_OUT 构建目录哈希` 输出最近秩分位数、每轮中位数差、相对优势方向及资源斜率。无扩展没有治理延迟。负载之间分开解释，尾部样本有限。零异常不足以排除资源泄漏，审核时需结合资源趋势和长任务。

定时观测的周期锚定在周日或周三 19:17 UTC。次日 04:43 的恢复任务共享该周期，超过 16 小时的事件失效。恢复前核对 GitHub 运行来源、尝试编号、资产摘要、完整报告、状态重算和维护记录。只有紧邻的上个周期可以用于漂移判断。保留期为 90 天，最近 16 次定时运行中的有效条目生成趋势。当前任务完成前显示 pending。观测可完整记录访问受限，站点健康与修复成效仍需独立证据。

`node scripts/lab/maintenance-drill.mjs release/validation/drill` 从干净源码在无远端仓库构造缺失词条，独立浏览器复现，验证白名单回退、恢复、拒绝和去重，留下本地草稿请求及补丁。该演练不能证明托管修复成功。生产仅允许历史上审核过的单条回退，独立复现、草稿 PR 和人工批准保留，禁止自动合并。

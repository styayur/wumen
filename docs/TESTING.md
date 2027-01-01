# 测试说明

## Continuity 回归

以下步骤针对 v0.9.0-alpha.1。请先完成[本地检查](#本地检查)，再进行需要访问公开站点的观察。历史记录中的用例总数和测量结果只对应当时的提交。

新增[匿名三态实测](testing/closure-continuity.md)、[首屏性能剖析及逐页原始指标](testing/startup-profile-v0.9.0.md)和[本人验收工作台](WORKBENCH.md)。工作台界面回归在 CI 中仅使用隔离预览。

按[验收规则](ACCEPTANCE.md)构建干净的两个生产目录。在已安装 Playwright 浏览器的环境中执行以下额外观测。公开站点可能返回验证、空列表、原生遮罩或超时。仅记录实际观察到的步骤，真实登录和人工全屏按键另验。

```sh
node scripts/live-regions.mjs .output/chrome-mv3 .cache/douyin.json
node scripts/live-regions.mjs .output/chrome-mv3 .cache/entries.json entries
node scripts/live-continuity.mjs --extension=.output/chrome-mv3 --out=.cache/continuity.json
node scripts/live-douyin-deep.mjs --extension=.output/chrome-mv3 --out=.cache/deep.json --switches=10
```

使用相同浏览器、相同场景和新配置对比已核对摘要的 0.8.0 解包目录与当前构建。直接对照的 `scripts/lab/paired.mjs` 输出单独保存。原有三版对照、8 小时和 24 小时门禁继续执行。合成回放和原生浏览器夹具只用于可重复的交互断言。

## 本地检查

在项目根目录使用 Node.js 22.12 或更高版本，以及 `package.json` 指定的 pnpm。

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
node --test tests/workbench.test.mjs
pnpm exec playwright install chromium
pnpm test:e2e
pnpm build
pnpm audit:manifest
pnpm build:firefox
```

端到端测试会重写 Chromium 构建目录。即使测试中断，继续做性能、站点或发行检查前也要重新运行 `pnpm build` 和 `pnpm audit:manifest`。Firefox 另用 `pnpm build:firefox` 生成并审计。

如果希望把浏览器缓存放在项目目录下，请在安装 Chromium 前设置路径，并在同一个终端中继续运行测试。

```sh
export PLAYWRIGHT_BROWSERS_PATH="$PWD/.cache/ms-playwright"
pnpm exec playwright install chromium
```

在仓库根目录打开 PowerShell。后续运行浏览器测试时，请在同一终端保留此变量。

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $PWD ".cache/ms-playwright"
pnpm exec playwright install chromium
```

以下两项可在生产构建上单独运行，结果只作短时对照。每次请为输出选择独立目录，保留已有的原始记录。

```sh
node scripts/perf-stress.mjs --extension=.output/chrome-mv3 --label=local --out=.cache/local/perf.json
node scripts/soak-test.mjs --extension=.output/chrome-mv3 --label=local --out=.cache/local/soak.json --minutes=15
```

## 测试层级

### 单元测试（Vitest）

- 站点识别：域名、子域名、伪域名、非 http(s) 协议。
- 设置：默认值、归一化、v1→v2 迁移、暂停状态保留、单站点与单功能更新。
- 权限：只请求目标站点 origins、API 异常回退、授权列表映射。
- 权限生命周期：外部撤销、跨平台隔离、显式停用、部分权限保留、API 异常保护、启动修复、未配置站点不写入。
- ContentRuntime：storage/message/window/Navigation 监听器成对注册与移除、重复 start、WXT 上下文失效、SPA 离开与返回、25 次暂停/恢复。
- 诊断：URL 脱敏、错误截断、错误上限、格式化。
- 规则引擎：隐藏、例外、置信度、功能开关、文本匹配、优先级、复制恢复、撤销。
- DOM 所有权：站点改写属性、站点同 ID 样式、预先存在的 `data-wumen-*`、节点断开与重新插入、隐藏节点恢复正常。
- 适配器基类：域名匹配、初始化、动态内容、重复初始化、销毁。
- Gate 分类：九种类型、低置信度不归因、文案佐证、证据提升、用户意图。
- Gate 策略：功能开关、软登录恢复/重查、硬限制门禁、`unknown` 静默。
- 内容探针：文本、图片、视频、卡片、渲染过滤、最强信号合并。
- Restricted View：单实例、文案更新、隐藏/销毁、实例隔离、样式边界。
- Gate 控制器：显示、恢复、用户意图、App 推广、类型变化、debounce 饥饿。

### 集成测试（Vitest + jsdom）

- 知乎：登录弹窗、遮罩、普通模态保护、页面级登录框隔离、App 引导、广告、推广卡片、正文复制、导航保留。
- 小红书：登录容器、遮罩、App 提示、笔记正文、限定 `.desc`、`website-login/error` 限制路由。
- RedNote：独立规则目录、登录容器与遮罩、App 推广、笔记正文保留、复制恢复、暂停清理。
- 抖音：侧栏广告 iframe、播放器与视频信息保留；精选播放器偏好（清屏开、弹幕关、状态优先、单次点击、用户选择记忆、未登录输入隐藏）。
- Bilibili：登录弹窗、App 引导、广告卡片、跟踪运营卡、播放器/弹幕/评论保留；首页直播卡与侧栏直播推荐独立过滤，直播页与播放器不处理。
- RedNote 本地化：`/zh` 路由归一化。带可用输入框的原生登录表单须保留，焦点和页面滚动锁另由 E2E 核对。
- 微博：结构化广告字段、正文保护、`/newlogin` 限制路由。
- 延迟渲染：初始化后插入的遮罩仍会被处理。
- 规则目录一致性：每个站点规则 ID 唯一、平台匹配、来源与版本完整。

[v0.4.0-rc.2](testing/acceptance-2026-12-11-v0.4.0-rc.2.md) 的单元与集成测试共 **172 项通过**。当前数量以 `pnpm test` 为准。Vitest 使用顺序文件执行（`fileParallelism: false`），避免 Windows 上并发 jsdom worker 启动超时；每个文件仍保持独立环境。

### E2E（Playwright）

E2E 使用 `WUMEN_E2E=1` 构建。构建仍包含与生产版相同的 17 站静态内容脚本和 24 条主机匹配规则，额外编译 `wumen:e2e-simulate-permission-removal` 消息；正式构建不包含该消息。原生权限弹窗无法被 Playwright 自动化，因此外部撤销用该测试消息触发与生产相同的停用路径。

当前场景见 [extension.spec.ts](../tests/e2e/extension.spec.ts) 及同目录下的访问边界、连续性和韧性测试。运行 `pnpm exec playwright test --list` 可以列出测试，不会启动浏览器。

以下 28 项记录 v0.4.0-rc.2 的 E2E 覆盖范围。第 25、26 项中的弹窗和滚动预期只适用于旧版。当前版本要求保留可交互的原生表单、输入焦点和站点自己的滚动锁。

1. 全新安装、无 Popup/欢迎页：知乎自动增强，登录遮罩、广告、App 提示被隐藏，普通推广内容保留，复制恢复，诊断为运行且 URL 脱敏。
2. 小红书默认自动增强，只隐藏自身登录遮罩。
3. computedStyle：引擎 CSS 只作用于实例自有属性值，暂停后完整恢复。
4. 登录意图：搜索框焦点不释放登录墙。
5. 登录意图：点击登录触发词才让行。
6. 登录意图：评论框不释放登录遮罩。
7. 暂停状态在重载后保持。
8. v1 设置迁移到 v2，保留暂停与自定义功能开关。
9. 站点预先存在的同名属性、同 ID 样式与后续属性改写不会被覆盖。
10. 已隐藏节点变为正常内容后恢复。
11. 双标签页撤销知乎：所有知乎标签页恢复，小红书继续运行；重载不自动增强，手动重新启用后恢复。
12. 连续 20 次暂停/恢复后仍只有一份自有样式，页面可完全恢复并再次生效。
13. Bilibili 保留播放器、弹幕与正文，隐藏已审查广告标记。
14. RedNote 笔记页：登录、遮罩、App 推广隐藏，笔记保留，复制恢复。
15. RedNote 验证码：说明层精确文案、Shadow DOM、computedStyle、单一 `<p>`、无交互元素、原页面保留、暂停隐藏、恢复重现。
16. RedNote 风控：说明层显示对应风控文案。
17. RedNote 信息流：App 推广隐藏，所有笔记保持可用。
18. 抖音：播放器与描述保留，登录、推广与侧栏广告隐藏。
19. 微博：广告与登录隐藏，正文可读。
20. 真实复制：站点 `copy` 拦截器不能拦截 Wumen 拥有的正文，也不能拦截站点自有的复制区域。
21. 登录/安全限制页报告 `restricted`，Popup 显示限制提示，而非虚假成功。
22. 不支持的 `example.com` 不注入内容脚本。
23. Popup 主界面最小化：无大暂停按钮、无底部标语；i 信息中心九个分组；功能开关与暂停/恢复。
24. Popup 区分缺权限、暂停、未运行、适配器错误与不支持状态。
25. RedNote `/zh` 首页：无关闭控件登录弹窗与遮罩隐藏、App 推广隐藏、滚动锁释放、笔记可用、无受限层。
26. RedNote `/zh/discovery/item/*`：正文全文、作者、评论、媒体与原生导航保留，滚动恢复。
27. 抖音 `/jingxuan?modal_id=`：清屏开、弹幕关、未登录输入隐藏；切换视频后重新应用；用户手动修改在 900ms 内不被回改。
28. Bilibili 首页：直播卡与侧栏直播推荐独立标记，普通卡与 `.is-rcmd` 保留，商业广告独立隐藏，无横向溢出。

E2E 使用 `context.route` 将真实域名映射到 `tests/fixtures` 中的静态页面。它验证扩展行为，不代表真实平台页面已被人工验收。

### 性能与压力

`scripts/perf-stress.mjs` 使用正式扩展与 CDP 指标，覆盖：

- 连续插入干扰节点。
- 虚拟列表复用。
- 属性/类名高频变化。
- SPA 路由切换。
- 动态模态反复出现。
- 长视频播放器周边节点变化。

记录：规则执行次数、选择器扫描数、p50/p95/max、长任务、脚本/任务耗时与堆内存趋势。v0.4.0 结果写入 `docs/testing/perf-v0.4.0-rc.1.json`；v0.3.0-rc.1 与 v0.2.0-rc.1 保留作对照。所有数字来自实际运行，不做事后估算。

v0.4.0 关键结果：六个场景耗时 330ms / 1401ms / 2886ms / 2098ms / 3211ms / 415ms，长任务 0 个；诊断 `gate` 正常求值（`deciding`，`pageType: article`，`content: partial`，`confidence: high`，`no-gate`）；规则耗时 p50 0.6ms、p95 1.0ms、max 1.5ms，优于 v0.3.0-rc.1 的 p50 0.7ms、p95 1.2ms、max 1.7ms。

#### 历史长测结果

15 分钟 soak 覆盖连续插入、虚拟列表复用、SPA 导航、动态模态与多标签页，采样堆内存、脚本/任务耗时、Observer/Listener 数量与长任务。v0.4.0 实际运行 15.02 分钟、449 轮、31 次采样：长任务 133 个（合计 7658ms，最大 116ms），堆增长 669,980 字节，Observer 1、Listener 11，无运行时错误。v0.3.0-rc.2 的 30 分钟对照为长任务 1674 个（合计 115,368ms，最大 173ms）、堆增长 1,048,148 字节；折算每分钟约 8.9 个 vs 55.8 个。时长不同，结论仅限原始观测对照。结果写入 `docs/testing/soak-v0.4.0-rc.1.json`。

### 发行资产校验

当前脚本区分封存样本、候选和公开下载，请按[验收说明](ACCEPTANCE.md)指定版本与目录。以下旧版结果来自 GitHub Release 下载的归档，独立重算 SHA-256，并在全新配置中安装、在 v0.2.0-rc.1 配置上原位升级。v0.4.0-rc.2 结果 **44/44 通过**：全新安装 13 个 origin 全部授权；RedNote 默认页与 `/zh` 首页/详情自动增强、可逆弹窗隐藏、滚动释放、正文复制；抖音 `/jingxuan` 清屏开/弹幕关、未登录输入隐藏；Bilibili 首页直播卡过滤且普通卡保留；验证码说明层、暂停隐藏与恢复重现通过；升级后 manifest 为 `0.4.0`，v1 设置迁移为 v2，暂停与自定义开关保留，遗留动态脚本被清理，旧授权覆盖 12 个既有 origin。原始数据见 `docs/testing/release-verify-v0.4.0-rc.2.json`。v0.4.0-rc.1 的历史结果 37/37 见 `docs/testing/release-verify-v0.4.0-rc.1.json`。

### 真实平台验收

`scripts/live-smoke.mjs` 使用全新持久化配置、未登录状态、正式构建，依次访问原五站（不含 RedNote），记录 HTTP 状态、最终 URL、是否注入、隐藏标记数、自有样式、限制信号、诊断与截图。

v0.4.0 本轮**没有**重跑该脚本。此前的 v0.3.0 结果为：Bilibili `live: running`；知乎、小红书、抖音、微博 `live: restricted`。RedNote 在 v0.4.0 为未观测。上述 v0.3.0 结果不能当作 v0.4.0 的真实平台通过证据。

以下是匿名人工检查的基本步骤。登录态另用获授权的独立临时配置，用[验收工作台](WORKBENCH.md)分别记录。

1. 先校验并解压发行 ZIP，再用全新的 Chromium 配置加载解压目录或 `.output/chrome-mv3`。
2. 不登录任何账号，访问平台首页与至少一篇内容页。
3. 确认安装授权后自动增强，无需逐站点点击。
4. 检查登录遮罩、广告、App 提示、正文可读性与复制。
5. 暂停增强，确认页面恢复。
6. 记录站点、检查步骤和结果。截图与完整网址仅限必要的本地排查。不要将私人链接、截图、页面内容或账号信息放入仓库、公开评论或验收报告。

验收状态模型：

- `implementation`：代码与规则已实现。
- `automated`：单元、集成或 fixture E2E 通过，不代表真实平台通过。
- `live`：全新未登录配置自然访问真实公网；细分为 `running`、`restricted`、`unreachable`、`failed`。
- `manual`：人工在真实平台完成验收；未执行时记为 `not_executed`。

`blocked`/`restricted` 表示平台返回登录、验证码、安全限制或访问拒绝，`not_executed` 表示尚未执行，`未观测` 表示本轮没有访问真实公网，三者不得合并。fixture E2E 通过只计入 `automated`。不得使用已登录的个人浏览器状态证明免登录有效。

2026-12-11 的 v0.3.0 结果：Bilibili 为 `live: running`；知乎、小红书、抖音、微博为 `live: restricted`；RedNote 当时未支持。全部平台 `manual: not_executed`。v0.4.0 没有重跑公网 smoke，RedNote `live` 为未观测。

## 证据

当前 `extension.spec.ts` 的指定截图写入 `.cache/alpha2-screenshots/`。以下列表中的截图与 JSON 为仓库保留的历史材料。公网脚本 `live-smoke.mjs` 需要指定截图目录和报告路径，请为两者选择新的本地目录，不要覆盖历史文件。

- 自动化 E2E 截图：`docs/testing/screenshots/automated-*.png`（含 `automated-rednote*.png`）
- 真实公网截图：`docs/testing/screenshots/live-*.png`（v0.3.0）
- 验收记录：`docs/testing/acceptance-*.md`
- 性能 JSON：`docs/testing/perf-*.json`
- 长期运行 JSON：`docs/testing/soak-*.json`
- 公网 smoke JSON：`docs/testing/live-smoke-*.json`
- Gate 测试矩阵：`docs/testing/GATE_TEST_MATRIX.md`
- 发行验证：`docs/testing/release-verify-*.json`
- CI 运行结果：GitHub Actions 的 `CI` 与 `CodeQL` 工作流

## CI

`.github/workflows/ci.yml` 包含 lint、format、typecheck、单元/集成、正式构建、`audit:manifest`、E2E 与依赖审计；`.github/workflows/codeql.yml` 运行 CodeQL。

E2E 在 Linux 无头 Chromium 中运行，使用 Playwright 的 Chromium 通道。[站点健康工作流](../.github/workflows/site-health.yml)另行收集匿名观察。两类自动化结果都不能替代人工验收。

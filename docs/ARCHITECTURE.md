# 架构说明

Wumen 是一个 Manifest V3 扩展，采用「本地优先 + 精确站点授权 + 可逆 DOM 修改 + 本地访问判定」的架构。它不代理网络请求，不注入远程代码，不上传页面内容。下文保留早期版本的实现背景，当前发布条件见[验收规则](ACCEPTANCE.md)。

## 0.9.0 的页面与区域

[页面计划](../src/core/page-context/capabilities.ts)组合站点能力、页面类型和功能开关。路由和可见表面决定适用范围。登录探测保留原有接口，按需运行的[区域判断](../src/core/content/index.ts)为正文、作者、作品、播放器、评论、推荐与分页提供独立证据。局部限制保留在发生限制的区域。状态含义和各站边界见[连续性指南](CONTINUITY.md)。

[连续性模块](../src/core/continuity/index.ts)只为当前路由保留临时快照。恢复前重新确认媒体或阅读位置，优先尊重最近一次用户输入。切换路由、暂停或禁用时释放监听。跨页历史恢复交给浏览器。

## 目标与非目标

目标：

- 安装并允许六个受支持站点的访问后，自动增强，无需逐站点击。
- 在用户授权范围内，移除登录遮罩、广告和 App 引导等干扰元素。
- 判断站点在阻止什么、内容是否真的可用，并在无法访问时如实说明，不伪造成功。
- 所有 DOM 修改可逆；暂停或撤销权限后恢复原始页面。
- 只申请六个受支持站点的访问，不使用 `<all_urls>`。
- 规则与判定可审查、可测试、可逐步扩展。

非目标：

- 不伪造登录状态、Cookie 或用户身份。
- 不绕过会员、付费墙、DRM、验证码、年龄或地区限制。
- 不修改服务端响应或网络请求。
- 不提供账号、同步、统计或任何服务端能力。
- 不使用云端 AI、远程模型或远程规则下发。

## 目录结构

```text
src/
├─ entrypoints/
│  ├─ background.ts          # 权限生命周期、按需补注入、诊断转发
│  ├─ wumen.content/         # 内容脚本入口与运行时
│  └─ popup/                 # Preact 弹窗 UI 与 API 封装
├─ core/
│  ├─ adapter-manager/       # 适配器基类、页面作用域与规则协调
│  ├─ page-context/          # 路由分类与页面 DOM 锚点
│  ├─ observation/           # 文档共享观察器与变更批次
│  ├─ runtime/               # 资源作用域、计数与任务调度
│  ├─ rule-spec/             # 可校验规则规格与旧规则适配
│  ├─ enhancement/           # 站点行为接口
│  ├─ gate-intelligence/     # 证据、分类、内容探针、策略、恢复、受限说明
│  ├─ diagnostics/           # 脱敏诊断
│  ├─ permission-manager/    # 站点权限读写与撤销协调
│  ├─ rule-engine/           # 规则执行、ledger、指标与页面状态
│  └─ settings/              # 设置归一化、v1→v2 迁移与持久化
├─ adapters/                 # 各平台规则、GateProfile 与适配器
├─ shared/                   # 类型、常量、i18n、站点注册表、消息协议、上游清单
├─ assets/                   # 图标源文件
└─ styles/                   # 预留的共享样式
```

## 权限模型

安装时申请：

- `storage`：保存本地设置。
- `scripting`：在已授权站点按需补注入。
- `activeTab`：用户点击扩展时访问当前标签页。
- 六个受支持站点的 host 访问。

站点访问通过 manifest 的 `host_permissions` 声明，沿用 rc.2 的 [十三条精确匹配](../src/shared/sites.ts)，不新增权限。alpha.1 不引入 CSS 规则后端或 DNR；既有基于 DOM 所有权标记的样式仍保留。

RedNote 不使用通配子域，也不申请 API、CDN、登录跳转或 Cookie 域名。**不包含** `<all_urls>`、`cookies`、`history`、`tabs` 或其他无关权限。内容脚本通过静态 `content_scripts` 在六个站点以 `document_start`、`all_frames: false` 运行，因此安装并授权后无需逐站点点击。

首次安装：

1. Chrome 在安装提示中展示六个站点的访问范围，由用户确认。
2. 设置默认所有站点 `enabled: true`，推荐内容过滤为 `false`。
3. 用户访问受支持站点时，静态内容脚本自动启动并应用规则。
4. 若权限缺失，内容脚本不运行；Popup 显示「需要权限」而不是成功。

撤销权限或暂停遵循单一职责链：

1. Popup 暂停时先写入该站点 `enabled: false`，再通知当前标签页 dispose；撤销权限时调用 `chrome.permissions.remove`。
2. 用户从 Chrome 扩展管理页撤销时，后台 `permissions.onRemoved` 把被移除的 origins 映射为站点，只有在 `permissions.contains` 确认已不再持有时才停用，避免部分移除或 API 异常造成误伤。
3. 停用会写入显式设置并广播 `wumen:site-disabled`；每个内容脚本只处理与自身站点匹配的消息，其他平台保持运行。
4. 浏览器启动与扩展安装时，`reconcileSettingsWithPermissions` 把「已启用但权限缺失」的残留状态修复为停用。
5. 重新授权只恢复权限，不自动开启增强；用户必须再次开启。静态脚本可能在重新授权后的下一次页面加载运行，但设置中的显式停用优先。

## 内容脚本生命周期

`wumen.content` 以 `document_start` 运行，入口只做三件事：

1. 通过 `matchSiteUrl(location.href)` 判断当前站点。
2. 用全局标记避免重复注入。
3. 创建 `ContentRuntime`。

`ContentRuntime` 负责：

- 读取设置，站点启用且权限存在时创建适配器。
- 监听 `chrome.storage.onChanged`：暂停即销毁适配器，功能开关变化即重建。
- 监听 `popstate` 与 Navigation API，在 SPA 路由变化后立即重放规则，并在 300ms、1000ms 再次重放，覆盖延迟渲染；导航离开站点时销毁适配器，返回站点后重新创建。
- 响应 `ping`、`get-diagnostics`、`refresh`、`dispose`、`site-disabled` 消息。

生命周期约束：

- 每次订阅都保存返回的取消函数，`dispose()` 统一调用；storage、runtime message、窗口事件与 Navigation API 监听器全部成对注册/移除。
- 通过 `ctx.onInvalidated` 接入 WXT 上下文失效，并在 dispose 时注销该回调。
- 定时器集中存放，dispose 时清空。
- 入口的全局标记避免重复实例；`start()` 自身也做幂等保护。
- 暂停/恢复只销毁并重建适配器，不会新增运行时监听器，因此反复切换不会累积资源。

## 适配器与规则引擎

每个平台实现一个 `SiteAdapter`（当前统一继承 `BaseAdapter`）：

- 持有 `SiteDefinition`、规则表、`GateProfile` 与环境（document、features、当前 URL）。
- `initialize()` 创建 `RuleEngine`，应用一次规则并启动 `MutationObserver`，随后创建 `GateController` 并启动首次判定。
- Observer 只关心 `childList` 与必要的 `class` / `id` / `hidden` / `aria-hidden` 变化，忽略自身写入的节点与样式，120ms 防抖后重放规则，并通过 `gate.requestEvaluation()` 请求判定。
- `dispose()` 断开 Observer、清理定时器、销毁 Gate 控制器并按 ledger 恢复自己仍拥有的修改。

规则是纯数据：

```ts
interface Rule {
  id: string;
  platform: SiteId;
  feature: FeatureId;
  selector: string;
  action: RuleAction;
  confidence: 'high' | 'medium' | 'low';
  priority: number;
  enabledByDefault: boolean;
  exceptions?: string[];
  textPatterns?: string[];
  unlockScroll?: boolean;
  guard?: {
    requireAny?: string[];
    requireLoginSignal?: boolean;
    maxMatches?: number;
    protect?: string[];
  };
  source: string;
  version: string;
  sideEffects?: string;
}
```

执行约束：

- 只有对应功能开关打开且 `confidence !== 'low'` 的规则才会执行。
- 隐藏类动作统一写入 `data-wumen-hidden="<rule-id>"`，样式由单一 `<style data-wumen-owner>` 提供。
- `removeOverlay` 可同时设置 `data-wumen-scroll` 恢复滚动。
- `restoreCopy` / `restoreSelection` 写入 `data-wumen-copy`，并在 `window` 捕获阶段拦截目标区域内的 `copy`、`cut`、`selectstart`、`dragstart` 事件。
- `filterSponsoredContent` 仅在元素文本命中 `textPatterns` 时隐藏，并保护正文/播放器容器。
- `requireAny` 要求页面同时存在登录锚点；`requireLoginSignal` 要求元素自身或内部具备登录语义；`maxMatches` 防止选择器异常扩大；`protect` 保证正文、播放器、评论与图片查看器不被隐藏。
- 页面级登录模态不会自动把无关模态认定为登录遮罩；遮罩必须自身包含登录证据，或与页面登录模态共同出现且没有正文/播放器。
- 零命中不是错误；规则命中异常扩大时整条规则降级为不执行。

## Gate Intelligence

Gate Intelligence 位于规则引擎之后，独立回答「站点在阻止什么」「内容是否可用」「如何如实说明」。详细设计见 [GATE_INTELLIGENCE.md](GATE_INTELLIGENCE.md)。

```text
GateController
  ├─ ContentProbe.detectPageType / inspect   → ready | partial | empty | unknown
  ├─ collectGateEvidence                     → selector / text / route 证据
  ├─ classifyGate                            → GateObservation
  ├─ decidePolicy                            → none / hide-app-promo / recover / recheck / show-restricted
  └─ applyDecision                           → 规则恢复、原生关闭或 Restricted View
```

- 判定不依据单个 DOM 节点，也不依赖通用文案；文案只佐证平台声明容器。
- 硬限制只有在内容为 `empty` 且置信度为 `high` 时才覆盖页面；`unknown` 不提示，`partial` 视为可用。
- 软登录恢复只点击平台登录容器内的原生关闭控件，关闭后延迟 450ms 重查，每个访问片段最多两次。
- 用户主动登录（适配器登录意图窗口）时策略提前返回，不关闭登录界面。
- 求值采用最早截止时间 debounce，持续 DOM 变异不会无限推迟判定；SPA 路由变化会重置访问片段并等待稳定窗口。
- Restricted View 使用 Shadow DOM，单句、全屏、浅底，不删除原页面 DOM；暂停、路由变化或内容恢复时移除。
- 诊断 `gate` 暴露阶段、类型、内容状态、置信度、脱敏证据、策略原因、说明层状态与恢复次数。

## DOM 所有权与恢复

`RuleEngine` 维护 mutation ledger：

- 每个被修改元素记录原始属性、写入值、所属规则和修改时间。
- 站点在增强期间重新赋值时，ledger 检测到值已变化，以站点为准，不再覆盖。
- `restore()` 只删除仍等于 Wumen 写入值的属性、事件监听器与自有样式节点；站点预先存在的同名属性或同 ID 样式节点不会被误删。
- 节点断开后从 ledger 中清理；节点重新插入且仍符合条件时重新应用。
- 已隐藏节点变为正常内容（类名/结构变化）时，下一次重放会撤销 Wumen 的隐藏标记。

## 页面状态与诊断

`inspectPage` 只在打开诊断或生成状态时读取页面一次，不进入每条规则的高频路径：

- 正文选择器是否命中。
- 登录选择器是否可见。
- 强限制文案（验证码、安全验证、网络风险等）。
- 限制路径（`signin`、`login`、`website-login/error`、`captcha` 等）。

Popup 状态严格区分：`running`、`paused`、`permission-missing`、`restricted`、`not-running`、`adapter-error`、`unsupported`。`restricted` 由 Gate 判定得出：硬限制、内容为空且置信度足够。状态不根据样式表存在或隐藏数量推断成功；必须同时满足适配器运行、无错误、页面未被限制。

诊断仅包含：站点 ID、适配器版本、是否运行、Observer 状态、执行次数、最近执行时间、规则命中数、降级数、错误与性能指标。Gate 诊断额外包含阶段、类型、内容可用性、置信度、脱敏证据 token、策略动作与原因、说明层状态、用户意图与恢复次数。URL 经 `sanitizeUrl` 处理，仅保留 origin 与 pathname；错误信息压缩空白并截断到 240 字符。不包含 Cookie、Token、账号或正文。

## 设置存储

键名固定为 `wumen.settings.v2`：

```json
{
  "schemaVersion": 2,
  "sites": {
    "zhihu": {
      "enabled": true,
      "features": {
        "login-wall": true,
        "ads": true,
        "app-prompt": true,
        "copy": true,
        "video": true,
        "recommend": false
      }
    }
  }
}
```

读取时逐字段归一化：类型不符回退默认值，未知站点被丢弃，新增功能自动补默认值。v1 数据在首次读取时复制到 v2，显式 `enabled: false` 保留；v1 键不删除，便于回滚。推荐内容过滤默认关闭。

## 构建模式

- `pnpm build`：正式构建。包含六个站点的静态 `content_scripts` 与精确 `host_permissions`；不包含 E2E 模拟消息。
- `WUMEN_E2E=1 pnpm build`（`pnpm build:e2e`）：测试构建。额外编译 `wumen:e2e-simulate-permission-removal` 消息，用于触发与生产相同的撤销路径。该消息在正式构建中不存在。
- `pnpm audit:manifest`：检查发行清单只包含六个站点、三个必需权限、单一内容脚本；拒绝 `<all_urls>`、无关域名、测试消息与远程代码。

## 版本与兼容

- `manifest.version`：`0.4.0`。
- 设置 schema：`2`，读取时兼容 schema 1。
- 适配器与规则独立版本号，当前均为 `0.4.0`。
- 最低 Chrome 版本：`116`（依赖 MV3、静态内容脚本与相关 API 行为）。

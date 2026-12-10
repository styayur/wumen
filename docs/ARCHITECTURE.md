# 架构说明

Wumen 是一个 Manifest V3 扩展，采用「本地优先 + 按站点授权 + 可逆 DOM 修改」的架构。它不代理网络请求，不注入远程代码，不读取或上传页面内容。

## 目标与非目标

目标：

- 在用户明确授权后，移除登录遮罩、广告和 App 引导等干扰元素。
- 所有 DOM 修改可逆；暂停或撤销权限后恢复原始页面。
- 首次安装不申请任何站点访问权限。
- 规则可审查、可测试、可逐步扩展。

非目标：

- 不伪造登录状态、Cookie 或用户身份。
- 不绕过会员、付费墙、DRM、验证码、年龄或地区限制。
- 不修改服务端响应或网络请求。
- 不提供账号、同步、统计或任何服务端能力。

## 目录结构

```text
src/
├─ entrypoints/
│  ├─ background.ts          # 权限监听、动态注册与按需注入
│  ├─ wumen.content/         # 内容脚本入口与运行时
│  └─ popup/                 # Preact 弹窗 UI 与 API 封装
├─ core/
│  ├─ adapter-manager/       # 适配器基类、MutationObserver 调度
│  ├─ diagnostics/           # 脱敏诊断
│  ├─ permission-manager/    # 站点权限读写
│  ├─ rule-engine/           # 声明式规则的执行与恢复
│  └─ settings/              # 设置归一化与持久化
├─ adapters/                 # 各平台规则与适配器
├─ shared/                   # 类型、常量、i18n、站点注册表、消息协议
├─ assets/                   # 图标源文件
└─ styles/                   # 预留的共享样式
```

## 权限模型

安装时仅申请：

- `storage`：保存本地设置。
- `scripting`：在已授权站点按需注入。
- `activeTab`：用户点击扩展时访问当前标签页。

站点访问通过 `optional_host_permissions` 声明，范围为五个受支持平台，**不包含 `<all_urls>`**：

```text
*://*.zhihu.com/*
*://*.xiaohongshu.com/*
*://*.douyin.com/*
*://*.bilibili.com/*
*://*.weibo.com/*
```

用户首次在某站点点击「开启增强」时：

1. Popup 调用 `chrome.permissions.request({ origins })`，只请求当前站点。
2. 授权成功后写入 `chrome.storage.local`，并通过消息通知后台。
3. 后台确认权限后调用 `chrome.scripting.registerContentScripts` 注册该站点的脚本（`persistAcrossSessions`），并向当前标签页补注入一次。
4. 内容脚本启动后应用规则。

撤销权限或暂停时，内容脚本执行 `restore()` 移除所有修改，后台注销对应动态脚本。

权限撤销遵循单一职责链：

1. Popup 撤销时先写入该站点 `enabled: false`，再调用 `chrome.permissions.remove`。
2. 用户从 Chrome 扩展管理页撤销时，后台 `permissions.onRemoved` 把被移除的 origins 映射为站点，只有在 `permissions.contains` 确认已不再持有时才停用，避免部分移除或 API 异常造成误伤。
3. 停用会写入显式设置并广播 `wumen:site-disabled`；每个内容脚本只处理与自身站点匹配的消息，其他平台保持运行。
4. 后台注销该站点的动态脚本；浏览器重启后还会把「已启用但权限缺失」的残留状态修复为停用。
5. 重新授权只恢复权限，不自动开启增强；用户必须再次点击「开启增强」。

## 内容脚本生命周期

`wumen.content` 以 `document_start` 运行，入口只做三件事：

1. 通过 `matchSiteUrl(location.href)` 判断当前站点。
2. 用全局标记避免重复注入。
3. 创建 `ContentRuntime`。

`ContentRuntime` 负责：

- 读取设置，站点启用时创建适配器。
- 监听 `chrome.storage.onChanged`：暂停即销毁适配器，功能开关变化即重建。
- 监听 `wxt:locationchange`、`popstate` 与 Navigation API，在 SPA 路由变化后立即重放规则，并在 300ms、1000ms 再次重放，覆盖延迟渲染；导航离开站点时销毁适配器，返回站点后重新创建。
- 响应 `ping`、`get-diagnostics`、`refresh`、`dispose`、`site-disabled` 消息。

生命周期约束：

- 每次订阅都保存返回的取消函数，`dispose()` 统一调用；storage、runtime message、窗口事件与 Navigation API 监听器全部成对注册/移除。
- 通过 `ctx.onInvalidated` 接入 WXT 上下文失效，并在 dispose 时注销该回调。
- 定时器集中存放，dispose 时清空。
- 入口的全局标记避免重复实例；`start()` 自身也做了幂等保护。
- 暂停/恢复只销毁并重建适配器，不会新增运行时监听器，因此反复切换不会累积资源。

## 适配器与规则引擎

每个平台实现一个 `SiteAdapter`（当前统一继承 `BaseAdapter`）：

- 持有 `SiteDefinition`、规则表与环境（document、features、当前 URL）。
- `initialize()` 创建 `RuleEngine`，应用一次规则并启动 `MutationObserver`。
- Observer 只关心 `childList` 且忽略自身的样式节点与已隐藏节点，120ms 防抖后重放。
- `dispose()` 断开 Observer、清理定时器并恢复 DOM。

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
  source: string;
  version: string;
  sideEffects?: string;
}
```

执行约束：

- 只有对应功能开关打开且 `confidence !== 'low'` 的规则才会执行。
- 隐藏类动作统一写入 `data-wumen-hidden="<rule-id>"`，样式由单一 `<style id="wumen-style">` 提供。
- `removeOverlay` 可同时设置 `data-wumen-scroll` 恢复滚动。
- `restoreCopy` / `restoreSelection` 写入 `data-wumen-copy`，并在 `window` 捕获阶段拦截目标区域内的 `copy`、`cut`、`selectstart`、`dragstart` 事件，阻止站点阻止复制的监听器。
- `filterSponsoredContent` 仅在元素文本命中 `textPatterns` 时隐藏，避免误伤普通内容。
- `restore()` 删除所有 `data-wumen-*` 属性、监听器和样式节点，保证可逆。

## 设置存储

键名固定为 `wumen.settings.v1`：

```json
{
  "schemaVersion": 1,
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

读取时逐字段归一化：类型不符回退默认值，未知站点被丢弃，新增功能自动补默认值。推荐内容过滤默认关闭。

## 诊断与隐私

诊断仅包含：站点 ID、适配器版本、是否运行、Observer 状态、执行次数、最近执行时间、规则命中数与错误数。URL 经 `sanitizeUrl` 处理，仅保留 origin 与 pathname，去掉 query、hash 与凭据；错误信息压缩空白并截断到 240 字符。不包含 Cookie、Token、账号或正文。

## 构建模式

- `pnpm build`：正式构建。不包含静态 `content_scripts`，不包含 `host_permissions`，仅保留 `optional_host_permissions`。
- `WUMEN_E2E=1 pnpm build`（`pnpm build:e2e`）：测试构建。预授予站点权限并静态注册内容脚本，因为原生权限弹窗无法被 Playwright 自动化。该模式**不随发行包发布**。

## 版本与兼容

- `manifest.version`：`0.1.0`。
- 设置 schema：`1`，读取时向前兼容。
- 适配器与规则独立版本号，当前均为 `0.1.0`。
- 最低 Chrome 版本：`116`（依赖 `scripting.registerContentScripts` 与 MV3 行为）。

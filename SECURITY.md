# 安全策略

## 支持版本

[0.8.0](https://github.com/styayur/wumen/releases/tag/v0.8.0) 的稳定性声明仅适用于扩展核心。各站点规则沿用各自的成熟度评级，均可报告安全问题。

| 版本  | 支持 |
| ----- | ---- |
| 0.8.x | 是   |
| 0.4.x | 是   |
| 0.3.x | 是   |
| 0.2.x | 否   |
| < 0.2 | 否   |

## 报告漏洞

请通过 GitHub Security Advisories 私下报告：

https://github.com/styayur/wumen/security/advisories/new

不要在公开 Issue 中披露可利用细节、用户数据或平台绕过方法。报告中请包含：

- 受影响版本与浏览器版本。
- 复现步骤与最小页面。
- 影响范围（例如权限提升、数据泄露、任意脚本执行）。
- 建议修复方向（如有）。

## 范围

本项目关注：

- 扩展权限越权或权限申请与说明不符。
- 内容脚本注入、消息传递或存储处理中的安全问题。
- 诊断信息泄露（URL query、Cookie、正文等）。
- 构建产物与源码不一致。
- 供应链风险（依赖、构建脚本、发布资产）。

## 非目标

以下不属于安全漏洞：

- 无法移除某个登录遮罩或广告（功能问题）。
- 平台改版导致规则失效。
- 需要绕过验证码、付费墙、DRM 或地区限制才能访问内容。
- 已登录状态下的账号相关问题。

Wumen 不伪造身份、不伪造 Cookie、不修改服务端请求，也不声称能绕过任何访问控制。

## 安全设计

- 0.8.0 和 0.9.0-alpha.1 覆盖 17 个站点，安装时声明 24 条主机匹配规则，其中 11 条同时匹配 HTTP 和 HTTPS。扩展还申请 `storage`、`activeTab` 和 `scripting`，不使用 `<all_urls>`。
- 不申请 `cookies`、`history`、`tabs`、`webRequestBlocking` 或无关权限。
- 不加载远程代码，不发起网络请求，不使用云端 AI 或远程规则下发。
- DOM 修改可逆，暂停后恢复。
- Gate Intelligence 只依据平台声明容器、限制路由与内容探针做本地判定；证据为脱敏 token。
- Restricted View 使用 Shadow DOM，不删除原页面 DOM；无交互控件、无登录/付费入口。
- 不绕过验证码、风控、付费墙、DRM 或地区限制；不伪造验证结果。
- 诊断仅保留 origin + pathname，并截断错误信息。
- 发行物提供 SHA256SUMS，可校验完整性。

## 依赖与发布

- 依赖审计：`pnpm audit --audit-level high`。
- CI 运行 lint、typecheck、测试、构建、E2E 与 CodeQL。
- 发布前重新下载资产并校验 SHA-256，在干净 Chromium 配置中安装验证。
- 不对已发布 tag 强制推送或覆盖资产。

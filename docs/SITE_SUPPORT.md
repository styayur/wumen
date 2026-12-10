# 站点支持

Wumen 只对经过验证的站点启用规则。状态说明：

- `stable`：规则稳定，已完成人工验收。
- `beta`：规则可用，仍可能因平台改版失效。
- `experimental`：规则覆盖有限，优先观察兼容性。

当前所有站点均为 `beta` 或 `experimental`，尚未完成 v0.1.0 的人工验收。

## 支持矩阵

| 平台     | 优先级 | 状态         | 免登录遮罩 | 广告/推广 | App 提示 | 复制恢复 | 视频增强 | 推荐过滤 |
| -------- | ------ | ------------ | ---------- | --------- | -------- | -------- | -------- | -------- |
| 知乎     | P0     | beta         | 是         | 是        | 是       | 是       | —        | 默认关闭 |
| 小红书   | P0     | beta         | 是         | 是        | 是       | 是       | —        | 默认关闭 |
| 抖音     | P1     | experimental | 是         | 是        | 是       | —        | 是       | 默认关闭 |
| Bilibili | P1     | beta         | 是         | 是        | 是       | 是       | 是       | 默认关闭 |
| 微博     | P2     | experimental | 是         | 是        | 是       | 是       | —        | 默认关闭 |

## 规则范围

### 知乎

- 登录弹窗与遮罩：`.signFlowModal`、`.Modal-wrapper`、`.Modal-backdrop`，并恢复页面滚动；`[class*="Viewer"]` 作为例外。
- 登录引导横幅：`.LoginGuide`、`.TopstoryContent .LoginBanner`。
- App 引导：`.AppDownloadButton`、`.MobileAppHeader`、`.OpenInAppButton` 及同类名。
- 广告：`[data-ad]`、`.Adblock` 及同类名。
- 推广卡片：类名含 `Advert` / `sponsored` / `Commercial` 且文本包含「广告」「推广」「赞助」「品牌合作」。
- 正文复制：`.RichText`、`.Post-RichText`、`.AnswerItem .RichText`。

### 小红书

- 登录容器与遮罩：`.login-container`、`.login-modal`、`.reds-mask`、`.login-mask` 及同类名。
- App 提示：`.download-app`、`.open-app`、`.download-btn` 及同类名。
- 推广笔记：类名含 `sponsored` / `commercial` / `note-ad` 且文本包含推广标识。
- 正文复制：`.note-content`、`.note-text`、`.desc`。

### 抖音

- 登录面板、App 提示、广告与播放器周边 App 浮层。
- 不修改视频流、登录状态或平台鉴权。

### Bilibili

- 迷你登录弹窗、登录提示浮层（`.login-panel-popover`）、App 下载入口、广告卡片。
- 播放器周边 App 引导浮层。
- 保留播放器、弹幕、字幕、音量与全屏；不触碰大会员与付费内容。
- 专栏与视频简介支持复制恢复。

### 微博

- 登录弹窗、App 提示、广告与正文复制。
- 推荐流过滤默认关闭。

## 已知限制

- 平台改版会导致选择器失效。规则带有置信度与副作用说明，低置信度规则不会执行。
- 部分广告由服务端直接返回且没有稳定标识，只能基于明确文案过滤，可能漏过。
- 登录遮罩移除仅影响前端展示，不能替代服务端鉴权，也不改变账号可访问的内容。
- 不处理验证码、付费墙、DRM、地区限制或年龄限制。

## 新增站点

新增站点需要：

1. 在 `src/shared/sites.ts` 注册域名与可选的 host 权限范围。
2. 在 `src/shared/types.ts` 增加 `SiteId`。
3. 在 `src/adapters/` 新建适配器与声明式规则。
4. 在 `src/adapters/index.ts` 注册。
5. 添加单元/集成测试与 fixture。
6. 记录规则来源、置信度与副作用。
7. 更新本文档与 `CHANGELOG.md`。

不得为新增站点扩大 `<all_urls>` 或追加与功能无关的权限。

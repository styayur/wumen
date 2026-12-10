# Changelog

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 的结构，版本号遵循 SemVer。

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

[0.2.0-rc.1]: https://github.com/styayur/wumen/releases/tag/v0.2.0-rc.1
[0.1.0-rc.1]: https://github.com/styayur/wumen/releases/tag/v0.1.0-rc.1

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

[0.1.0-rc.1]: https://github.com/styayur/wumen/releases/tag/v0.1.0-rc.1

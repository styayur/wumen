# Changelog

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 的结构，版本号遵循 SemVer。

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

[0.1.0-rc.1]: https://github.com/styayur/wumen/releases/tag/v0.1.0-rc.1

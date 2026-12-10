# 测试说明

## 命令

```sh
pnpm install
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test        # 单元 + 集成（Vitest + jsdom）
pnpm build       # 正式构建
pnpm test:e2e    # E2E（会先执行 E2E 构建，再运行 Playwright）
```

E2E 首次运行前需要安装浏览器：

```sh
pnpm exec playwright install chromium
```

本项目在本地可使用项目内缓存目录，避免污染系统盘：

```sh
PLAYWRIGHT_BROWSERS_PATH=.cache/ms-playwright pnpm exec playwright install chromium
```

Windows PowerShell：

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH = "E:\GitHub\wumen\.cache\ms-playwright"
pnpm exec playwright install chromium
```

## 测试层级

### 单元测试（Vitest）

- 站点识别：域名、子域名、伪域名、非 http(s) 协议。
- 设置：默认值、归一化、持久化、单站点与单功能更新。
- 权限：只请求目标站点 origins、API 异常回退、授权列表映射。
- 权限生命周期：外部撤销、跨平台隔离、显式停用、部分权限保留、API 异常保护、启动修复、未配置站点不写入。
- ContentRuntime：storage/message/window/Navigation 监听器成对注册与移除、重复 start、WXT 上下文失效、SPA 离开与返回、25 次暂停/恢复。
- 诊断：URL 脱敏、错误截断、错误上限、格式化。
- 规则引擎：隐藏、例外、置信度、功能开关、文本匹配、优先级、复制恢复、撤销。
- 适配器基类：域名匹配、初始化、动态内容、重复初始化、销毁。

### 集成测试（Vitest + jsdom）

- 知乎：登录弹窗、遮罩、App 引导、广告、推广卡片、正文复制与导航保留。
- 小红书：登录容器、遮罩、下载提示、笔记正文。
- Bilibili：登录弹窗、App 引导，播放器与弹幕不受影响。
- 延迟渲染：初始化后插入的遮罩仍会被处理。
- 规则目录一致性：每个站点规则 ID 唯一、平台匹配、来源与版本完整。

### E2E（Playwright）

E2E 使用 `WUMEN_E2E=1` 构建：

- 预授予五个站点的 `host_permissions`。
- 静态注册 `content-scripts/wumen.js`。

这是因为 Chromium 原生 `permissions.request` 弹窗无法被 Playwright 自动化。该构建**仅用于测试与验收**，正式构建不包含这些字段，测试文档与构建脚本均明确区分。

E2E 覆盖：

- 扩展加载与 Service Worker 启动。
- 知乎页面自动应用规则、动态插入遮罩、诊断消息与 URL 脱敏。
- 通过 `chrome.storage` 暂停站点后，页面实时恢复原状。
- 经 Popup 相同的后台消息路径暂停后，内容脚本被 dispose；重新启用时后台重新注入，只保留一个运行时与一份样式。
- 连续 20 次暂停/恢复后仍只有一份样式、暂停完全恢复、恢复再次生效。
- 双知乎标签页 + 一个小红书标签页：撤销知乎后两个知乎标签页全部恢复，小红书继续运行；重新加载不自动增强，手动启用后恢复。
- 小红书页面自动应用规则。
- Popup 宽度 340px、主界面与 i 信息中心七个分组、返回按钮、撤销权限后持久化停用。

E2E 使用 `context.route` 将真实域名映射到 `tests/fixtures` 中的静态页面。它验证的是扩展行为，不代表真实平台页面已被自动验收。

E2E 构建预授予站点权限，无法真实调用 `permissions.remove`。外部撤销的 E2E 用例通过仅存在于 `WUMEN_E2E=1` 构建的消息触发与生产相同的停用路径；该消息在正式构建中不存在（CI 检查打包结果不含该字符串）。权限 origins 过滤与错误保护由单元测试覆盖。

### 真实平台验收

必须在全新浏览器配置、未登录状态下人工执行，并单独记录。步骤：

1. 使用干净 Chromium 配置安装发行 ZIP 或加载 `.output/chrome-mv3`。
2. 不登录任何账号，访问平台首页与至少一篇内容页。
3. 在 Popup 中授权并开启增强。
4. 检查登录遮罩、广告、App 提示、正文可读性与复制。
5. 暂停增强，确认页面恢复。
6. 记录截图、页面 URL（去除敏感 query）与结果。

验收状态模型：

- `implementation`：代码与规则已实现。
- `automated`：单元、集成或 fixture E2E 通过，不代表真实平台通过。
- `live`：全新未登录配置自然访问真实公网；细分为 `observed`、`blocked`、`unreachable`、`failed`。
- `manual`：人工在真实平台完成验收；未执行时记为 `not_executed`。

`blocked` 表示平台返回登录、验证码、安全限制或访问拒绝（如 HTTP 403），`not_executed` 表示尚未执行，二者不得合并。fixture E2E 通过只计入 `automated`。不得使用已登录的个人浏览器状态证明免登录有效。

## 证据

- 自动化 E2E 截图：`docs/testing/screenshots/automated-*.png`
- 真实平台验收记录：`docs/testing/acceptance-*.md`
- CI 运行结果：GitHub Actions 的 `CI` 与 `CodeQL` 工作流

## CI

`.github/workflows/ci.yml` 包含 lint、format、typecheck、单元/集成、正式构建、E2E 与依赖审计；`.github/workflows/codeql.yml` 运行 CodeQL。

E2E 在 Linux 无头 Chromium 中运行，使用 Playwright 的 Chromium 通道。真实平台验收不进入 CI，也不能由 CI 结果替代。

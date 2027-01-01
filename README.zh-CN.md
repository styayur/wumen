# Wumen 无门

Wumen 清理公开内容周围的登录弹窗、注册卡片、底部横幅和 App 推广。在已验证的 Threads 桌面布局上，扩展会收起推广列，保留原生登录入口和页脚。全局暂停或暂停当前站点会撤销仍由扩展控制的页面改动。网站已处理的点击无法撤回。

**自由浏览，自愿登录。**

[试用 v0.9.0-alpha.1](https://github.com/styayur/wumen/releases/tag/v0.9.0-alpha.1) · [稳定版 v0.8.0](https://github.com/styayur/wumen/releases/tag/v0.8.0)。Alpha 的浏览器内部版本为 0.8.0.1，尚未完成人工、登录态和完整时长的稳定性验收。

[0.9.0 · Continuity 使用说明](docs/CONTINUITY.md)介绍分区域内容诊断和可选的播放、阅读进度恢复。在 Alpha 版中，打开知乎、抖音、Bilibili、TikTok 或 YouTube，点击 **i → 功能开关**，为当前站点开启「保持播放与阅读进度」。升级后这项功能默认关闭。现有 17 站中 4 个 Beta，13 个 Experimental，尚无 Stable 站点。0.8.0 的一次性例外已失效，0.9.0 仍须完成[常规验收](docs/ACCEPTANCE.md)。

在已测 LinkedIn 组织页和公开帖子上，扩展收起可选推广并保留原生登录。表单展开或布局不明确时保留原生页面。[离线回放](docs/REPLAY.md)、[适应性实验](docs/ADAPTATION.md)与[自治维护](docs/AUTONOMY.md)均在扩展外运行。真实托管修复尚未得到验证。

[安装扩展](#安装) · [English](README.md)

![Popup 主界面](docs/testing/screenshots/alpha2-popup-main.png)

截图来自 v0.5.0-alpha.2 的 Playwright 测试，与当前界面有差异。

它**不做**这些事：

- 不伪造身份、Cookie 或登录状态。
- 不绕过会员、付费墙、DRM、验证码、年龄或地区限制。
- 不修改服务端请求或响应，不代理流量。
- 不上传浏览记录、页面正文或任何统计。

## 功能与默认状态

| 功能                           | 默认 |
| ------------------------------ | ---- |
| 登录遮罩净化                   | 开启 |
| 广告及推广净化                 | 开启 |
| App 引导净化                   | 开启 |
| 文本选择与复制恢复             | 开启 |
| 安全的媒体增强                 | 开启 |
| 直播推荐卡片过滤               | 开启 |
| 播放器偏好（弹幕与清屏）       | 开启 |
| 非商业普通推荐内容过滤         | 关闭 |
| 保持播放与阅读进度（仅 Alpha） | 关闭 |

点击 **i → 功能开关** 可查看当前站点支持的功能。

授权后默认启用。全局暂停保留各站点的独立选择。撤销访问权限后，对应站点会保持停用，重新授权后需手动开启。

## 支持平台

| 平台     | 优先级 | 状态         | 说明                                           |
| -------- | ------ | ------------ | ---------------------------------------------- |
| 知乎     | P0     | beta         | 访问判定、遮罩、广告、App 提示、复制           |
| 小红书   | P0     | beta         | 访问判定、遮罩、广告、App 提示、复制           |
| RedNote  | P0     | beta         | 独立适配、访问判定、遮罩、广告、App 提示、复制 |
| 抖音     | P1     | experimental | 访问判定、遮罩、广告、App 提示、视频浮层       |
| Bilibili | P1     | beta         | 访问判定、遮罩、广告、App 提示、复制、视频浮层 |
| 微博     | P2     | experimental | 访问判定、遮罩、广告、App 提示、复制           |

两个版本还支持 Threads、Instagram、Reddit、X、Facebook、Pinterest、Quora、TikTok、LinkedIn、YouTube 和 Medium。这 11 个站点均处于实验阶段，扩展只在确认页面已有公开内容时处理登录和应用推广，保留账号、支付和验证界面。Alpha 版还可在 TikTok 和 YouTube 上尝试恢复播放进度。

规则范围、选择器、上游来源与已知限制见 [站点支持](docs/SITE_SUPPORT.md)、[v0.4.0 上游审计](docs/research/UPSTREAM_AUDIT_V0.4.0.md)、[rc.2 上游审计](docs/research/UPSTREAM_AUDIT_V0.4.0-RC.2.md) 与 [Gate Intelligence](docs/GATE_INTELLIGENCE.md)。

验收状态分为 `implementation`、`automated`、`live`、`manual` 四层。fixture 测试通过只计入 `automated`。v0.3.0 的未登录公网观测中，仅 Bilibili 达成 `live: running`；知乎、小红书、抖音、微博分别被登录页、网络风险页、验证码与登录路由阻断。rc.2 只做了 RedNote、抖音精选与 Bilibili 首页的局部匿名观察，RedNote 详情与抖音 `/video` 被服务端阻断；所有平台的 `manual` 均为 `not_executed`。

## 权限模型

安装时申请：

- `storage`：保存本地设置。
- `scripting`：在已授权站点按需补注入。
- `activeTab`：用户点击扩展时访问当前标签页。
- v0.8.0 和 v0.9.0-alpha.1 均申请访问 17 个站点，详见[完整的 24 条主机匹配规则](scripts/audit-manifest.mjs)。知乎、小红书、抖音、Bilibili 和微博共 11 条规则，匹配 HTTP 和 HTTPS。RedNote 和另外 11 个实验站点只匹配 HTTPS。

不申请 `<all_urls>`、`cookies`、`history`、`tabs` 或其他无关权限。RedNote 只声明 `https://rednote.com/*` 与 `https://www.rednote.com/*`，不使用通配子域。内容脚本通过静态 `content_scripts` 在这些站点以 `document_start` 运行，因此安装并允许访问后无需逐站点点击「开启增强」。升级后浏览器可能要求确认新增的站点权限。

用户仍可在 Chrome 扩展管理页按站点撤销访问，或使用 Popup 右上角开关暂停。撤销某个平台的权限会同时停用该平台的全局增强，并通知该平台已打开的标签页暂停。其他平台不受影响。重新授权后需要再次主动开启。

## 隐私

- 无服务器、无账号、无统计、无远程代码。
- 设置仅保存在 `chrome.storage.local`（键：`wumen.settings.v2`；自动迁移 v1）。
- 诊断信息只在本地生成，可能包含站点地址和部分路径，如问题编号。对外分享前请先检查复制的报告。
- 详见 [隐私说明](docs/PRIVACY.md)。

## 安装

### 从发行包安装

1. 日常使用可选[稳定版 v0.8.0](https://github.com/styayur/wumen/releases/tag/v0.8.0)。要试用进度恢复，请选 [v0.9.0-alpha.1](https://github.com/styayur/wumen/releases/tag/v0.9.0-alpha.1)。在同一发行页下载 `SHA256SUMS` 和对应浏览器的安装包，文件名以 `-chrome-mv3.zip`、`-msedge-mv3.zip` 或 `-firefox-mv3.zip` 结尾。这些安装包未签名，供手动加载。源码包需另行构建。
2. 在下载目录运行 `sha256sum wumen-0.8.0-chrome-mv3.zip`，或在 PowerShell 中运行 `Get-FileHash wumen-0.8.0-chrome-mv3.zip -Algorithm SHA256`。把示例中的文件名换成实际下载的文件名。只有摘要与清单中同名文件的记录一致时才解压。
3. Chrome 和 Edge（116 及以上版本）可在 `chrome://extensions` 或 `edge://extensions` 启用开发者模式，选择加载已解压的扩展，指定含 `manifest.json` 的目录。Firefox（140 及以上版本）可在 `about:debugging` 的「此 Firefox」中临时加载 `manifest.json`，重启后需重新加载。
4. 授权前请核对站点范围。如果浏览器策略禁止安装，请停止。撤销权限后要恢复使用，请重新授权并手动开启该站点。

### 从源码构建

准备 Node.js 22.12 或更高版本和 `package.json` 指定的 pnpm（v0.9.0-alpha.1 使用 12.28.0）。在项目根目录运行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm build
```

在 Chrome 或 Edge 加载 `.output/chrome-mv3`。Firefox 临时测试可运行 `pnpm build:firefox`，再到 `about:debugging` 加载 `.output/firefox-mv3/manifest.json`。当前没有签名的 Firefox 发行版。

## 开发

安装依赖后，运行 `pnpm dev` 进入开发模式。先停止开发服务，再运行以下检查。

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm exec playwright install chromium
pnpm test:e2e
pnpm build
pnpm audit:manifest
```

端到端测试使用 `WUMEN_E2E=1` 构建，可模拟撤销站点权限，未验证浏览器原生授权弹窗。测试结束后务必用 `pnpm build` 重新生成生产版，再审计或打包。详见[测试说明](docs/TESTING.md)。

## 发行验收

在已准备好的 Windows 工作区双击 `Wumen-Review.cmd`。本地[本人验收工作台](docs/WORKBENCH.md)按站点打开临时浏览器，分开记录自动观察和本人决定。另见[真实三态对照](docs/testing/closure-continuity.md)和[首次处理性能分析](docs/testing/startup-profile-v0.9.0.md)。

## 文档

- [Gate Intelligence 访问判定](docs/GATE_INTELLIGENCE.md)
- [内容可用性](docs/CONTENT_AVAILABILITY.md)
- [Restricted View](docs/RESTRICTED_VIEW.md)
- [架构说明](docs/ARCHITECTURE.md)
- [站点支持](docs/SITE_SUPPORT.md)
- [v0.4.0-rc.2 上游审计](docs/research/UPSTREAM_AUDIT_V0.4.0-RC.2.md)
- [v0.4.0 上游审计](docs/research/UPSTREAM_AUDIT_V0.4.0.md)
- [v0.3.0 上游审计](docs/research/UPSTREAM_AUDIT.md)
- [Gate Intelligence 研究](docs/research/GATE_INTELLIGENCE_RESEARCH.md)
- [Gate 测试矩阵](docs/testing/GATE_TEST_MATRIX.md)
- [测试说明](docs/TESTING.md)
- [隐私说明](docs/PRIVACY.md)
- [路线图](docs/ROADMAP.md)
- [参考资料](docs/REFERENCES.md)
- [第三方许可证](docs/THIRD_PARTY_LICENSES.md)
- [贡献指南](CONTRIBUTING.md)
- [安全策略](SECURITY.md)

## 许可证

[AGPL-3.0-only](LICENSE)。第三方依赖、参考项目与转换规则的来源见 [第三方许可证](docs/THIRD_PARTY_LICENSES.md)。

平台名称与商标归各自权利人所有，本项目与任何平台无官方关联。

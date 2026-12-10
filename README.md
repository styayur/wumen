# Wumen 无门

**让网页回到内容本身。**  
Open the web. Close the noise.

Wumen 是一个本地优先的 Chrome 扩展：按站点授权后，移除登录遮罩、广告和 App 引导，恢复正文复制与视频页体验。所有修改可逆，暂停即恢复原页面。

> 当前版本：`v0.2.0-rc.1`（Release Candidate）。manifest 版本为 `0.2.0`。本版聚焦权限撤销与运行时生命周期；P0 平台的匿名人工验收尚未完成，因此不标记 Stable。

![Popup 主界面](docs/testing/screenshots/automated-popup-main.png)

![信息中心](docs/testing/screenshots/automated-popup.png)

> 截图来自 Playwright 自动化 E2E（340px 视口，测试环境）。真实平台验收状态见 [v0.2.0 验收记录](docs/testing/acceptance-2026-12-10-v0.2.0.md)。

## 它做什么

- **免登录遮罩处理**：隐藏登录弹窗与遮罩，恢复页面滚动。
- **广告与推广过滤**：隐藏明确标注的广告模块，按文案过滤推广卡片。
- **App 下载提示隐藏**：移除「打开 App」「下载客户端」等引导。
- **文本复制恢复**：恢复正文选择与复制，阻止站点阻止复制的监听器。
- **视频体验增强**：隐藏播放器周边的 App 浮层，保留播放器、弹幕与字幕。
- **推荐内容过滤**：默认关闭，按明确推广文案过滤。

它**不做**这些事：

- 不伪造身份、Cookie 或登录状态。
- 不绕过会员、付费墙、DRM、验证码、年龄或地区限制。
- 不修改服务端请求或响应，不代理流量。
- 不上传浏览记录、页面正文或任何统计。

## 功能与默认状态

| 功能             | 默认 |
| ---------------- | ---- |
| 免登录遮罩处理   | 开启 |
| 广告和推广过滤   | 开启 |
| App 下载提示隐藏 | 开启 |
| 文本复制恢复     | 开启 |
| 视频体验增强     | 开启 |
| 推荐内容过滤     | 关闭 |

## 支持平台

| 平台     | 优先级 | 状态         | 说明                                 |
| -------- | ------ | ------------ | ------------------------------------ |
| 知乎     | P0     | beta         | 遮罩、广告、App 提示、复制           |
| 小红书   | P0     | beta         | 遮罩、广告、App 提示、复制           |
| 抖音     | P1     | experimental | 遮罩、广告、App 提示、视频浮层       |
| Bilibili | P1     | beta         | 遮罩、广告、App 提示、复制、视频浮层 |
| 微博     | P2     | experimental | 遮罩、广告、App 提示、复制           |

规则范围、选择器与已知限制见 [站点支持](docs/SITE_SUPPORT.md)。

验收状态分为 `implementation`、`automated`、`live`、`manual` 四层。fixture 测试通过只计入 `automated`；当前仅 Bilibili 在真实公网达到 `live: observed`，所有平台的 `manual` 均为 `not_executed`。知乎、小红书、抖音、微博的自动观测被登录、验证码或安全限制阻断，与未执行严格区分。

## 权限模型

安装时只申请：

- `storage`：保存本地设置。
- `scripting`：在已授权站点按需注入。
- `activeTab`：用户点击扩展时访问当前标签页。

站点权限是**可选的、按平台独立的**，不申请 `<all_urls>`。只有你在某个站点点击「开启增强」时，才会请求该站点的访问权限；随时可在信息中心的「权限说明」中撤销。

撤销某个平台的权限会同时停用该平台的全局增强，并让所有已打开的该平台标签页恢复原状；其他平台不受影响。从 Chrome 扩展管理页外部撤销权限同样会被处理；重新授权后需要你再次主动开启增强。

## 隐私

- 无服务器、无账号、无统计、无远程代码。
- 设置仅保存在 `chrome.storage.local`（键：`wumen.settings.v1`）。
- 诊断信息只在本地生成，URL 仅保留 origin + pathname。
- 详见 [隐私说明](docs/PRIVACY.md)。

## 安装

### 从发行包安装

1. 从 [Releases](https://github.com/styayur/wumen/releases) 下载 `wumen-0.2.0-rc.1-chrome-mv3.zip` 与 `SHA256SUMS`。
2. 校验：`sha256sum -c SHA256SUMS`（Windows 可用 `certutil -hashfile`）。
3. 解压 ZIP。
4. 打开 `chrome://extensions`，启用「开发者模式」，选择「加载已解压的扩展程序」，指向解压目录。
5. 打开受支持站点，点击工具栏中的 Wumen，选择「开启增强」。

### 从源码构建

```sh
pnpm install
pnpm build
```

加载 `.output/chrome-mv3`。

## 开发

```sh
pnpm install
pnpm dev            # WXT 开发模式
pnpm typecheck
pnpm lint
pnpm test           # 单元 + 集成
pnpm test:e2e       # E2E（自动执行 E2E 构建）
pnpm build          # 正式构建
```

E2E 首次运行前：

```sh
pnpm exec playwright install chromium
```

测试构建使用 `WUMEN_E2E=1`，会预授予站点权限并静态注册内容脚本，因为原生权限弹窗无法自动化。**该构建不随发行包发布**；详细说明见 [测试说明](docs/TESTING.md)。

## 当前验证状态

| 项目                       | 状态                                                                 |
| -------------------------- | -------------------------------------------------------------------- |
| Typecheck / Lint / Format  | 通过                                                                 |
| 单元 + 集成测试            | 63 项通过                                                            |
| Playwright E2E             | 6 项通过（含双标签页撤销、暂停后重注入、20 次暂停/恢复）             |
| 正式构建 manifest 最小权限 | 通过（无 `host_permissions`、无静态 `content_scripts`、无 E2E 消息） |
| 真实平台人工验收           | 未执行（P0 被登录/风控阻断）                                         |

真实平台自动观测：知乎公开问题页返回 HTTP 403；小红书探索页被安全限制；抖音触发验证码；微博跳转登录。Bilibili 视频详情页、搜索页与评论区在未登录状态可访问且 Wumen 已注入，但只记为 `live: observed`，不计为人工通过。完整记录见 [v0.2.0 验收记录](docs/testing/acceptance-2026-12-10-v0.2.0.md)。

## 文档

- [架构说明](docs/ARCHITECTURE.md)
- [站点支持](docs/SITE_SUPPORT.md)
- [测试说明](docs/TESTING.md)
- [隐私说明](docs/PRIVACY.md)
- [路线图](docs/ROADMAP.md)
- [参考资料](docs/REFERENCES.md)
- [第三方许可证](docs/THIRD_PARTY_LICENSES.md)
- [贡献指南](CONTRIBUTING.md)
- [安全策略](SECURITY.md)

## 许可证

[AGPL-3.0-only](LICENSE)。第三方依赖与参考项目见 [第三方许可证](docs/THIRD_PARTY_LICENSES.md)。

平台名称与商标归各自权利人所有，本项目与任何平台无官方关联。

# Wumen 无门

**让网页回到内容本身。**  
Open the web. Close the noise.

Wumen 是一个本地优先的 Chrome 扩展：在用户授予站点访问后，自动移除登录遮罩、广告和 App 引导，恢复正文复制与视频页体验。所有修改可逆，暂停即恢复原页面。

> 当前版本：`v0.3.0-rc.2`（Release Candidate）。manifest 版本为 `0.3.0`。本版聚焦 CSS 所有权隔离、登录意图判断、host 权限收窄、真实升级测试与长期运行验证；P0 平台的匿名人工验收尚未完成，因此不标记 Stable。

![Popup 主界面](docs/testing/screenshots/automated-popup-main.png)

![信息中心](docs/testing/screenshots/automated-popup-info.png)

> 截图来自 Playwright 自动化 E2E（340px 视口，测试环境）。真实平台验收状态见 [v0.3.0 验收记录](docs/testing/acceptance-2026-12-11-v0.3.0.md)。

## 它做什么

- **安装即增强**：安装并允许五个受支持站点后，五个平台自动运行，无需逐站点击，无欢迎页、引导页或浮层。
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

五个受支持站点默认均为开启。用户暂停某个站点后，状态会持久化；撤销权限或从 Chrome 管理页移除访问后，该站点保持停用，重新授权也不会自动恢复，必须再次手动开启。

## 支持平台

| 平台     | 优先级 | 状态         | 说明                                 |
| -------- | ------ | ------------ | ------------------------------------ |
| 知乎     | P0     | beta         | 遮罩、广告、App 提示、复制           |
| 小红书   | P0     | beta         | 遮罩、广告、App 提示、复制           |
| 抖音     | P1     | experimental | 遮罩、广告、App 提示、视频浮层       |
| Bilibili | P1     | beta         | 遮罩、广告、App 提示、复制、视频浮层 |
| 微博     | P2     | experimental | 遮罩、广告、App 提示、复制           |

规则范围、选择器、上游来源与已知限制见 [站点支持](docs/SITE_SUPPORT.md) 与 [上游审计](docs/research/UPSTREAM_AUDIT.md)。

验收状态分为 `implementation`、`automated`、`live`、`manual` 四层。fixture 测试通过只计入 `automated`。2026-12-11 的未登录公网观测中，仅 Bilibili 达成 `live: running`；知乎、小红书、抖音、微博分别被登录页、网络风险页、验证码与登录路由阻断。所有平台的 `manual` 均为 `not_executed`。

## 权限模型

安装时申请：

- `storage`：保存本地设置。
- `scripting`：在已授权站点按需补注入。
- `activeTab`：用户点击扩展时访问当前标签页。
- 十一条精确 host origin：`www.zhihu.com`、`zhuanlan.zhihu.com`、`www.xiaohongshu.com`、`www.douyin.com`、`www.bilibili.com`、`space.bilibili.com`、`live.bilibili.com`、`t.bilibili.com`、`search.bilibili.com`、`weibo.com`、`s.weibo.com`。

不申请 `<all_urls>`、`cookies`、`history`、`tabs` 或其他无关权限；host 权限逐平台列出实际存在用户网页的 origin，子域接口与 CDN 不在授权范围内。内容脚本通过静态 `content_scripts` 在这些站点以 `document_start` 运行，因此安装并允许访问后无需逐站点点击「开启增强」。从 v0.3.0-rc.1 及更早版本升级时，旧的通配授权自动覆盖新的精确 origin，无需重新授权。

用户仍可在 Chrome 扩展管理页按站点撤销访问，或使用 Popup 右上角开关暂停。撤销某个平台的权限会同时停用该平台的全局增强，并让所有已打开的该平台标签页恢复原状；其他平台不受影响。重新授权后需要再次主动开启。

## 隐私

- 无服务器、无账号、无统计、无远程代码。
- 设置仅保存在 `chrome.storage.local`（键：`wumen.settings.v2`；自动迁移 v1）。
- 诊断信息只在本地生成，URL 仅保留 origin + pathname。
- 详见 [隐私说明](docs/PRIVACY.md)。

## 安装

### 从发行包安装

1. 从 [Releases](https://github.com/styayur/wumen/releases) 下载 `wumen-0.3.0-rc.1-chrome-mv3.zip` 与 `SHA256SUMS`。
2. 校验：`sha256sum -c SHA256SUMS`（Windows 可用 `certutil -hashfile`）。
3. 解压 ZIP。
4. 打开 `chrome://extensions`，启用「开发者模式」，选择「加载已解压的扩展程序」，指向解压目录。
5. 在安装提示中允许五个受支持站点的访问；打开任意受支持站点，Wumen 会自动增强。若之后撤销了站点访问，可在 Popup 中重新授权并开启。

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
pnpm audit:manifest # 发行清单权限审计
```

E2E 首次运行前：

```sh
pnpm exec playwright install chromium
```

测试构建使用 `WUMEN_E2E=1`，会预授予站点权限，因为原生权限弹窗无法自动化。**该构建不随发行包发布**；详细说明见 [测试说明](docs/TESTING.md)。

## 当前验证状态

| 项目                       | 状态                                                          |
| -------------------------- | ------------------------------------------------------------- |
| Typecheck / Lint / Format  | 通过                                                          |
| 单元 + 集成测试            | 88 项通过                                                     |
| Playwright E2E             | 13 项通过（含安装即增强、迁移、撤销、所有权、20 次暂停/恢复） |
| 正式构建 manifest 权限门禁 | 通过（精确五个站点；无 `all_urls`、无无关权限、无 E2E 消息）  |
| 真实平台人工验收           | 未执行（四个平台被登录、风控或验证码阻断）                    |

真实平台自动观测：知乎跳转 `/signin` 并命中验证码；小红书跳转 `/website-login/error` 并提示网络风险；抖音命中验证码；微博跳转 `/newlogin`；四者均记录为 `restricted`，未伪装成成功。Bilibili 视频详情页在未登录状态可访问，Wumen 注入并隐藏 4 个已审查广告标记，记录为 `live: running`。完整记录见 [v0.3.0 验收记录](docs/testing/acceptance-2026-12-11-v0.3.0.md)。

## 文档

- [架构说明](docs/ARCHITECTURE.md)
- [站点支持](docs/SITE_SUPPORT.md)
- [上游审计](docs/research/UPSTREAM_AUDIT.md)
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

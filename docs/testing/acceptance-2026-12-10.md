# 验收记录：2026-12-10

## 结论

- 自动化测试全部通过。
- 真实平台匿名自动观测未能完成 P0 平台验收：知乎、小红书、抖音、微博均被登录跳转、验证码或安全限制阻断。
- Bilibili 首页在真实网络下加载成功，登录提示浮层被移除；但这只是自动信号，不构成人工 `passed`。
- 因此本次发布 `v0.1.0-rc.1`，不发布 Stable。

## 环境

| 项       | 值                                                  |
| -------- | --------------------------------------------------- |
| 日期     | 2026-12-10                                          |
| 构建     | `WUMEN_E2E=1 wxt build`（测试构建，预授予站点权限） |
| 浏览器   | Playwright Chromium 1255，全新临时配置              |
| 登录状态 | 未登录，无 Cookie 导入                              |
| 网络     | 真实公网                                            |
| 平台     | Windows 10.0.26300                                  |
| 扩展版本 | manifest 0.1.0                                      |

测试构建与正式构建的差异：测试构建预授予五个站点的 `host_permissions` 并静态注册内容脚本，因为原生权限弹窗无法自动化。正式构建不包含这些字段。

## 自动化测试

| 层级               | 命令             | 结果                           | 数量 |
| ------------------ | ---------------- | ------------------------------ | ---- |
| Typecheck          | `pnpm typecheck` | passed                         | —    |
| Lint               | `pnpm lint`      | passed（4 条 console warning） | —    |
| Unit + Integration | `pnpm test`      | passed                         | 50   |
| E2E                | `pnpm test:e2e`  | passed                         | 3    |
| Production build   | `pnpm build`     | passed                         | —    |

E2E 覆盖：

1. 知乎 fixture：登录遮罩、遮罩层、App 提示、广告隐藏；普通推荐保留；正文可复制；动态插入遮罩被处理；诊断消息返回脱敏 URL；通过存储暂停后实时恢复。
2. 小红书 fixture：登录容器、遮罩、下载提示隐藏；笔记正文可复制。
3. Popup：340px 宽度、主界面、i 信息中心七个分组、规则与许可证信息。

本轮截图保存在 [v0.1.0-rc.1 的截图目录](https://github.com/styayur/wumen/tree/2ef5fe070d2c791278c024ec5199265719816adf/docs/testing/screenshots)。后续验收更新了同名文件。

- `docs/testing/screenshots/automated-zhihu.png`
- `docs/testing/screenshots/automated-popup-main.png`
- `docs/testing/screenshots/automated-popup.png`

## 真实平台观测

原始数据见 [v0.1.0-rc.1 的观测记录](https://github.com/styayur/wumen/blob/2ef5fe070d2c791278c024ec5199265719816adf/docs/testing/real-platform-results.json)。
截图：`docs/testing/screenshots/real-<site>.png`

| 平台     | 优先级 | 最终 URL                                          | 观测结果                                                | 验收状态     | 说明                                     |
| -------- | ------ | ------------------------------------------------- | ------------------------------------------------------- | ------------ | ---------------------------------------- |
| 知乎     | P0     | `https://www.zhihu.com/signin`                    | 被重定向到登录页                                        | blocked      | 无法在未登录状态访问内容页               |
| 小红书   | P0     | `https://www.xiaohongshu.com/website-login/error` | 页面标题「安全限制」                                    | blocked      | 触发平台安全限制                         |
| 抖音     | P1     | `https://www.douyin.com/`                         | 页面标题「验证码中间页」                                | blocked      | 触发验证码                               |
| Bilibili | P1     | `https://www.bilibili.com/`                       | 首页加载成功；`.login-panel-popover` 被隐藏（hidden=1） | not_executed | 自动观测有正向信号；未进行人工内容页验收 |
| 微博     | P2     | `https://weibo.com/newlogin`                      | 被重定向到登录页                                        | blocked      | 无法在未登录状态访问首页                 |

状态定义：`passed` / `failed` / `blocked` / `not_executed`。自动信号不升级为 `passed`。

## 未覆盖项

- 原生 `permissions.request` 弹窗的人工授权流程未自动化。
- 未在真实平台内容页人工核对正文复制、视频浮层与推荐过滤。
- 未执行 Chrome Web Store 安装验收。
- Firefox 未支持，未测试。

## 复现

```sh
pnpm install
pnpm exec playwright install chromium
pnpm test
pnpm build:e2e
pnpm test:e2e

# 真实平台观测（测试构建、全新配置、未登录）
PLAYWRIGHT_BROWSERS_PATH=.cache/ms-playwright node scripts/real-platform-check.mjs
```

## 发行验证

发行地址：`https://github.com/styayur/wumen/releases/tag/v0.1.0-rc.1`（prerelease）。

| 项                | 结果                                                                                                                                                        |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub Actions CI | passed（run 48487634709）                                                                                                                                   |
| CodeQL            | passed（run 48487634570，javascript-typescript）                                                                                                            |
| 资产重新下载      | 两个 ZIP 与 `SHA256SUMS` 均通过 `sha256sum -c`                                                                                                              |
| 发行包 manifest   | `version 0.1.0`；permissions 仅 `storage`/`scripting`/`activeTab`；无 `host_permissions`、无静态 `content_scripts`                                          |
| 干净配置安装      | Playwright Chromium 1255 全新 profile 加载解压目录成功；`chrome.permissions.getAll()` 返回 `origins: []`；Popup 正常渲染并显示「本地运行 · 无浏览记录上传」 |

发行验证在 Release 创建后执行，因此该节内容未包含在本次源码归档中。

## 发布决定

P0 人工验收未完成，发布 `v0.1.0-rc.1`。待知乎与小红书在匿名全新配置下完成人工验收后，再评估 `v0.1.0` Stable。

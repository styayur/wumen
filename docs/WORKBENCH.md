# Wumen 验收工作台 · Owner review

当前的 v0.9.0-alpha.1 可用于试走验收流程。工作台不会给预发行版生成正式验收清单。正式版须在最终主线上重新验收，不能沿用 Alpha 的勾选或构建摘要。

## Windows 11 与 PowerShell 7

在准备好的正式验收目录双击 [Wumen-Review.cmd](../Wumen-Review.cmd)。也可在仓库根目录运行 `pnpm review` 或 `node scripts/workbench/index.mjs`。不要在个人浏览器中打开脚本目录里的 HTML 文件。新电脑需要 Git、Node.js 22.12 或更高、仓库指定的 pnpm、GitHub CLI、Python 和 Playwright Chromium。首次从源码使用时先构建两个生产目录。

```powershell
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm build
pnpm build:firefox
pnpm review
```

正式发行使用干净主线。E2E 构建后必须重新生成生产版。工作台默认将验收材料保存在 `.cache/health`，可通过 `HEALTH_OUT` 另选目录。临时浏览器配置存放在系统临时目录。自动检查会访问指定的公开站点，发行核验会读取 GitHub。建议每个主线提交使用独立工作区，保留旧目录及其原始时间。不要手动更换摘要或拼接长测数据。

## 一次真实验收

1. 核对顶部版本。在 **i** 中展开当前浏览器、提交、双构建 SHA-256 与工作目录。主视图按六个原站点和额外 Stable 站点显示进度。
2. 选择站点。**自动检查** 在自己的空白配置中检测公开入口、滚动、符合公开路径的详情和返回。看到真实验证或登录页会停止。它不改变人工勾选。— 表示缺少观察依据，× 表示未达到检查条件。可重新检查。
3. **匿名浏览 → 打开测试页** 会启动全新的 Chromium 并自动加载生产扩展。请检查公开内容、滚动、搜索、详情、原生登录、返回及实际限制。视频站还需确认换片、偏好、播放及物理 Esc。可在扩展 **i** 中开启或停用连续性，比较两种行为。新窗口中每一项由本人判断，核实一项再勾选一项。
4. **授权登录** 仅供已获授权的本人使用。先确认授权，再打开另一套独立的临时浏览器。请在网站原生窗口自行登录、验证会话和正常退出。工作台不提供密码或验证码输入框，也不接入该窗口的调试端口。不得将私人链接、账号、凭据、页面内容或截图作为报告提交。
5. 关闭本次全部测试窗口，返回工作台选择 **本人确认通过**。未通过或无法观察时选择 **未通过** 或 **跳过**。这些状态都不会产生通过证据。选择 **重试** 会使该项上次判断失效。未提交的勾选不会在下次启动时预先勾上。
6. 随时导出中文报告。已提交的结果保存在 `.cache/workbench/<绑定摘要>/progress.json`。再次启动时恢复相同提交、版本、站点范围及两个构建摘要的进度。超过七天或系统时间异常时需要复测。不要并行操作两个工作台。

## 发行人复核

- 当对应模式下的所有站点均由本人明确确认时，工作台在该进度目录写出 `manual.json` 或 `signed-in.json`。默认核验人为本仓库所有者 styayur，其身份最终以 GitHub 真实回执为准。空模板、自动观察及测试夹具没有签署效力。
- 在 **查看发行条件** 核对阻断并刷新。全部项目就绪后，点击 **生成验收清单**。工作台核对正式主线、PR、CI 与 CodeQL、校验当前站点和封存包、浏览器升级与回滚、性能和长测，核对人工证据时间。发行资料写入验收目录，文件冲突时拒绝覆盖。若更新站点评级引起主线或构建变化，重新验收最终版本。
- 所有者在 PR 核实并亲自发布工作台显示的原始单行确认文字。程序只读 GitHub，不会代发。保持窗口打开时每两分钟检查回执，也可手动检查。关闭后可在相同状态重新生成并核对原清单。只有真实身份、时间、内容、原文件摘要和仓库完整门禁均通过才可发布。
- 浏览器临时配置由 Chromium 自身管理，浏览器在登录期间会维护自身的会话数据。工作台仅写入初始禁用保存密码和自动填充的偏好，关闭后删除本次创建的临时配置。崩溃、强制断电或文件占用可能阻止清理。出现清理提示时，先关闭测试窗口，再在系统临时目录核对对应 `wumen-review-` 目录。工作台不访问已有个人配置。

运行 `node --test tests/workbench.test.mjs` 检查状态隔离、失效、重试和精确字节绑定。运行 `node scripts/workbench/check-ui.mjs` 在实际 Chromium 中验证中英文、窄屏、键盘返回焦点和触控。自动检查只进入预览模式，不授权或签收。完整规则见[发行验收](ACCEPTANCE.md)。

## English

Double-click **Wumen-Review.cmd** in a prepared Windows checkout, or run `pnpm review` after the build steps above. Select **Release checks** and expand **Version, builds and files** to verify the commit, build identities and local file locations. The workbench contacts public sites for checks and reads GitHub for release verification. Browser profiles live in the system temporary directory. Review each site in a fresh temporary Chromium profile. Anonymous checks run in a separate browser and never mark human checks complete.

Open **Signed out** to review public access, search, navigation, keyboard behavior, restoration and genuine restrictions. Check media controls, fullscreen and preferences on video sites. Only the authorized owner may start **Signed in**, sign in on the site, verify session continuity and sign out. The review window does not inspect the human browser. Close all test windows and confirm each decision yourself. Failed, skipped and expired steps need another review. Export creates a Chinese summary.

The workbench blocks **Prepare manifest** for prereleases such as v0.9.0-alpha.1. Repeat the checks on the final main commit. Once both reports, at least one reviewed Stable site, the complete test evidence and sealed archives qualify, use **Prepare manifest**. Inspect the exact bytes before posting the generated receipt yourself on the merged PR. The workbench reads GitHub to authenticate the receipt and invokes the existing release checks. It never posts approval or publishes assets.

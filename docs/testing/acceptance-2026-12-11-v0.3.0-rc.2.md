# 验收记录 v0.3.0-rc.2 — 2026-12-11

基线：`35e88e4`（补记 v0.3.0-rc.1 验收结果，发行标签指向 `7e8270a`）；目标版本：`v0.3.0-rc.2`；manifest 版本 `0.3.0`。

## 验收状态模型

沿用 [v0.3.0 验收记录](acceptance-2026-12-11-v0.3.0.md) 的状态模型：`implementation` / `automated` / `live` / `manual`。fixture 通过只计入 `automated`。

## 平台状态

平台实现与 live 状态与 v0.3.0-rc.1 相同，本轮未新增平台；变化集中在 CSS 所有权隔离、登录意图判定、host 权限收窄、升级路径与长期运行验证。

## 本轮改动验证

### CSS 所有权隔离

- 引擎属性值内嵌运行时实例 ID；`data-wumen-*` 只影响本实例写入的值，站点自有的同名属性不被覆盖，多实例并存互不干扰。
- 暂停/停用后按台账完整恢复：隐藏标记、自有样式节点、滚动锁全部释放。
- 新增真实 Chromium `getComputedStyle` 回归（E2E `computed styles: engine CSS only affects instance-owned values and reverts fully`）：断言最终计算样式而非属性值，站点自有标记保持可见、暂停后恢复原状。

### 登录意图判定

- 搜索框聚焦、评论框输入不再让行任何登录界面；登录表单输入、登录按钮点击才触发；主动点击登录时保留登录窗口 15 秒；保护范围只覆盖触发它的那个登录界面。
- 单元测试（`tests/unit/rule-engine.test.ts` login intent 组）与 E2E 覆盖知乎、小红书与通用 fixture。

### host 权限收窄

- v0.1.0-rc.1 与 v0.2.0-rc.1 的发行包将五条子域通配规则列在 `optional_host_permissions` 中，没有静态内容脚本。v0.3.0-rc.1 才将这五条规则用于 `host_permissions` 和静态 `content_scripts`。
- v0.3.0-rc.2 将匹配范围收窄到以下 11 个主机名，每条规则仍匹配 HTTP 和 HTTPS：`www.zhihu.com`、`zhuanlan.zhihu.com`、`www.xiaohongshu.com`、`www.douyin.com`、`www.bilibili.com`、`space.bilibili.com`、`live.bilibili.com`、`t.bilibili.com`、`search.bilibili.com`、`weibo.com`、`s.weibo.com`。
- 子域 API、CDN 与登录跳转域不再申请；不申请 `<all_urls>`。
- 兼容性：`patternCovers` 将旧通配授权按覆盖关系映射到新主机匹配规则，本轮升级测试无需重新授权；升级测试对 11 条规则逐一断言 `permissions.contains`。
- 逐平台用途与不需要注入的域名记录见 `docs/SITE_SUPPORT.md`。

### 真实版本升级验证

原始数据：`docs/testing/upgrade-v0.3.0-rc.2.json`（51/51 通过）。脚本：`scripts/upgrade-check.mjs`，使用 v0.2.0-rc.1 与 v0.3.0-rc.1 正式发行 ZIP 与 rc.2 生产构建。

三个场景：

| 场景                | 来源                        | 结果                                                  |
| ------------------- | --------------------------- | ----------------------------------------------------- |
| fresh-install-rc2   | rc.2 生产构建，干净配置     | 新装不创建未触达站点设置；11 条规则均已授权；自动增强 |
| upgrade-v0.2.0-rc.1 | v0.2.0-rc.1 发行 ZIP → rc.2 | 见下                                                  |
| upgrade-v0.3.0-rc.1 | v0.3.0-rc.1 发行 ZIP → rc.2 | 见下                                                  |

升级场景覆盖并全部通过：

- 旧设置（v1/v2）迁移为 v2 且在后台启动时落盘；暂停站点保持暂停；自定义功能开关（ads 关、recommend 开）原样保留。
- v0.2.0 遗留的动态内容脚本注册（`wumen-` 前缀、泛子域 matches）升级后被清理；收窄后的静态脚本接管。
- 旧通配授权覆盖全部新主机匹配规则。
- chrome://extensions 真实撤销站点访问（`developerPrivate.updateSiteAccess ON_CLICK`）→ `permissions.onRemoved` → 扩展显式停用该站点 → 页面不再注入 → popup 显示「缺少浏览器访问权限」（真实权限状态，仅 stub 活动标签页查询）。
- 重新授权（`ON_ALL_SITES`）恢复 host 访问，但明确停用的站点不自动恢复增强。

测试基建发现（记录于脚本注释与发行说明）：unpacked 原位升级会命中 Chromium 的扩展 Service Worker 脚本缓存（`<profile>/Default/Service Worker`）——重新注册的 SW 会继续评估旧版本的后台字节，而 manifest 已是新版本，表现为「新 manifest + 旧代码」。本轮未验证正式发行更新流程。升级测试在重启前清理该目录以模拟更新管线的重新注册；扩展存储（`Local Extension Settings`）不受影响。

自动化之外的人工项（记录于 JSON `manualOnly`）：原生 `permissions.request` 首次授权弹窗、真实发行更新审批页、真实公网平台升级后行为清单。

### 长期运行观测

原始数据：`docs/testing/soak-v0.3.0-rc.2.json`、`soak-v0.3.0-rc.1.json`、`soak-v0.2.0-rc.1.json`。脚本：`scripts/soak-test.mjs`。场景：30 分钟高频 DOM 插入、虚拟列表身份翻转、属性抖动、SPA 导航、弹窗创建销毁、多标签页切换；每 30 秒采样。

| 指标               | v0.2.0-rc.1    | v0.3.0-rc.1  | v0.3.0-rc.2 |
| ------------------ | -------------- | ------------ | ----------- |
| 实际时长           | 30.02 min      | 30.02 min    | 30.01 min   |
| 轮次               | 888            | 880          | 878         |
| 长任务数（>50 ms） | 708            | 1520         | 1674        |
| 长任务累计         | 48.6 s         | 105.0 s      | 115.4 s     |
| 最长长任务         | 176 ms         | 192 ms       | 173 ms      |
| JS Heap 增量       | +1.01 MB       | +1.21 MB     | +1.05 MB    |
| ScriptDuration     | 233.2 s        | 316.7 s      | 321.2 s     |
| TaskDuration       | 505.8 s        | 557.9 s      | 567.2 s     |
| 规则执行次数       | 12713          | 13625        | 13553       |
| DOM 台账记录数     | （无诊断字段） | （无该字段） | 5–27，有界  |
| 事件监听器         | —              | —            | 恒定 11     |
| MutationObserver   | —              | —            | 恒定 1      |

读数说明（原始 JSON 亦标注）：

- 三个版本在重载 fixture 下都出现了大量长任务。单凭长任务数无法判定整体性能。
- 本次 rc.2 比 rc.1 多 154 个长任务，累计时长多约 10.4 秒，堆增量略低。每个版本仅列出一次测量，无法据此估计波动范围或排除性能回退。
- v0.2.0 的长任务与脚本时长较低。其引擎没有台账重评估，比较时需要考虑这一差异。
- 三次运行在同一台机器上并发执行，绝对值受并发负载影响，版本间对照仅供参考；后续如需精确对比应串行复测。
- 观测期间的「规则已跳过：命中范围异常」为规则安全降级按设计工作（guard 命中数超限即整条跳过），三版本计数一致（1148 条）。

## 自动化测试

| 层级               | 结果                                                           |
| ------------------ | -------------------------------------------------------------- |
| Typecheck          | passed（strict）                                               |
| Lint               | passed（0 错误，6 条脚本目录既有 no-console 警告）             |
| Format             | passed                                                         |
| Unit + Integration | 107 passed（8 个文件）                                         |
| E2E                | 17 passed（含 computedStyle 回归与登录意图矩阵）               |
| Production build   | passed                                                         |
| Manifest 权限检查  | passed（十一条主机匹配规则，无 all_urls/E2E 消息）             |
| 依赖审计           | passed（`pnpm audit --audit-level high` 无已知漏洞）           |
| 升级检查           | 51/51 passed（`docs/testing/upgrade-v0.3.0-rc.2.json`）        |
| 长期运行           | 3 × 30 min 对照（`docs/testing/soak-*.json`）                  |
| 发行验证           | 30/30 passed（`docs/testing/release-verify-v0.3.0-rc.2.json`） |

## CI 与 CodeQL

对 `ce46ad1`（feat: ship Wumen v0.3.0-rc.2 integrity hardening release）：

| 运行   | 结论    | 链接                                                        |
| ------ | ------- | ----------------------------------------------------------- |
| CI     | success | <https://github.com/styayur/wumen/actions/runs/48724360354> |
| CodeQL | success | <https://github.com/styayur/wumen/actions/runs/48724360452> |

## 发行验证

- 标签：`v0.3.0-rc.2`（提交 `ce46ad1`），GitHub Release：<https://github.com/styayur/wumen/releases/tag/v0.3.0-rc.2>，标记为 Pre-release。
- 资产：`wumen-0.3.0-rc.2-chrome-mv3.zip`、`wumen-0.3.0-rc.2-source.zip`、`SHA256SUMS`。
- 从 Release 重新下载三个资产后执行 `sha256sum -c SHA256SUMS`：两项均为 `OK`。
- 发行验证脚本 `scripts/release-verify.mjs`（原始数据：`docs/testing/release-verify-v0.3.0-rc.2.json`，30/30 通过）以 node:crypto 复算下载产物的 SHA-256 并与下载的 `SHA256SUMS` 比对，然后在全新 Playwright Chromium 配置中验证下载的 ZIP：
  - 新装：manifest 版本 `0.3.0`、十一条主机匹配规则、无 `all_urls` 与 E2E 引用；`chrome.permissions.getAll()` 返回十一条主机匹配规则与 `storage`/`scripting`/`activeTab` 三项权限；存储初始为空；知乎 fixture 自动增强；Popup 渲染真实状态且 i 信息中心显示 `v0.3.0-rc.2`。
  - 迁移：v0.2.0-rc.1 发行 ZIP 安装并写入 v1 设置（知乎暂停 + 自定义功能开关、Bilibili 自定义功能开关）后原位升级为下载的 rc.2：v2 迁移落盘、暂停保留、自定义开关原样保留、遗留动态内容脚本清理、旧通配授权覆盖十一条主机匹配规则、暂停页不增强且启用页正常增强。
- `v0.1.0-rc.1`、`v0.2.0-rc.1`、`v0.3.0-rc.1` 的标签、Release 与资产保持不变，未被覆盖。

SHA-256：

| 资产                              | SHA-256                                                            |
| --------------------------------- | ------------------------------------------------------------------ |
| `wumen-0.3.0-rc.2-chrome-mv3.zip` | `bca7ab36d35edcd894d6d82fbbb306af66e5352ad42b8ed7028597e77bf5567a` |
| `wumen-0.3.0-rc.2-source.zip`     | `7db920e82302b1f5362c0afe39a11ce177474eb515e18f577049a6a687a72140` |

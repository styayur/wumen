# v0.5.0-alpha.2 整改记录

## 基线与保护

2026-12-12 通过 git ls-remote、git fetch、GitHub PR、Release、Actions、Code scanning 和 Rules API 只读核实。远端仅有 main 和 work/v0.5.0-alpha.1-core-foundation 两个头。七个发布均为预发布，分别为 v0.1.0-rc.1、v0.2.0-rc.1、v0.3.0-rc.1、v0.3.0-rc.2、v0.4.0-rc.1、v0.4.0-rc.2、v0.5.0-alpha.1。检查开始时只有 [PR #1](https://github.com/styayur/wumen/pull/1) 开放，处于草稿。

- 原工作区的 main 和同名施工分支仍在 536142d，11 个跟踪文件被改动、7 个新文件尚未跟踪。全部留在原处。另建 codex/v0.5.0-alpha.2 工作树。未强推、清理、重置或修改任何保护设置。
- 远端 [main](https://github.com/styayur/wumen/commit/ff11abb98021a09a1548b0a92bc7cb0ef33e0e5b) 相对共同祖先多一个已合并的 [PR #2](https://github.com/styayur/wumen/pull/2) 提交。它改了 3 个 .github 文件和 perf-stress、soak-test 两脚本，本分支相对 main 这五个文件零差异。
- PR #1 相对共同祖先多 3 个提交，涉及 34 个文件。d9ff91c 为核心，254373c 为迁移验证，附注标签 v0.5.0-alpha.1 解析至 254373c0716c336085e4d43edcb1dcef33985172。分支头 a334aa3921f737dde5b5719e64de335b24649f22 仅补 ROADMAP、alpha.1 验收及两份发布数据。下载的扩展 ZIP 为 `9a57d484f68659bf919482e825a734dafbb6aa68deb09a42aa422ba93943fd51`，与 GitHub digest 一致。
- 集成提交 3812123 第一父为 ff11abb，第二父为 a334aa3。新 PR 包括 PR #1 的改动。建议只评审一条集成线，PR #1 由所有者决定后续，保留所有历史记录。main 上原有 CI、CodeQL 完成且开放 Code scanning 告警 0。规则集要求 PR、最新基线、对话解决和六项检查。所有者仍独立决定是否合并。

## 可复核的施工顺序

| 阶段 | 提交和范围                                        | 复现与证据                                                                                                                                                   |
| ---- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0    | 3812123，隔离集成                                 | 在 alpha.1 标签归档单独安装锁定依赖，274 项单元与集成、28 项 E2E。原树未参与构建                                                                             |
| 1    | 92749bf，W-01 至 W-06                             | [真实抖音](../testing/douyin-v0.5.0-alpha.2.md)比较三版。修复前新增的活动实例、无效点击、恢复三项测试全部失败。登录按钮意图还经线上关闭图标复现              |
| 2–3  | 92749bf，W-07 至 W-12、W-16 至 W-19、W-22 至 W-23 | 独立基线归档配新增 core-invalidation 22 项，20 失败，2 项原已通过。新树全过。快速换路与知乎搜索原已通过，未算回归                                            |
| 4–5  | 92749bf，W-13、W-14、W-20、W-21                   | incremental-rules 初版 13 项在集成前代码失败 11 项。补充移动、媒体保护和目的主机等测试。按所有权启用规则 CSS，程序判断先于隐藏。没有为静态 CSS 放松 manifest |
| 产品 | 92749bf、765c5c3，W-15、W-24、W-25                | 状态行保留站点开关含义，另列实际效果。站点权限撤销彻底释放，普通暂停保留必要的设置桥与当前文档偏好                                                           |
| 6    | 45f359c、33594e7，W-26 至 W-28                    | 实测、基准、升级及 Windows 解压修正。首次资产验证因模块加载失败，修复脚本后重新运行。两项限制见总账                                                          |
| 7    | 发布候选                                          | [验收记录](../testing/acceptance-v0.5.0-alpha.2.md)列门禁与分发条件。仅限预发布，禁止据此自动合并                                                            |

## 规则与恢复边界

| 平台     | 目录规则 | 增量 | 兼容 |
| -------- | -------: | ---: | ---: |
| 知乎     |       11 |    7 |    4 |
| 小红书   |        6 |    4 |    2 |
| 抖音     |        6 |    5 |    1 |
| Bilibili |        9 |    8 |    1 |
| 微博     |        6 |    5 |    1 |
| RedNote  |        6 |    4 |    2 |

仍保留 Rule 定义入口和直接调用的兼容构造器。生产适配器经 RuleRegistry 把规格直接传入 RuleEngine，初始化与刷新仍需扫描。33 条可按受影响节点运算，含 6 条默认关闭的推荐规则。11 条登录或跨元素规则按 context-evidence、login-or-scroll 等原因记账。Gate 策略改变需重新检查保护与已有标记。另有 Bilibili 直播推荐过程式检查及 Douyin 原生交互。原有六站规则完整性以目录注册、失效测试和现场矩阵共同判断。声明式部分限于已核实标记的 CSS，无独立静态隐藏表或 DNR。

回滚时先暂停站点，正常页面会撤销本代持有的改变。已进入受限状态的播放器不强点，必要时重新加载页面。保留已验证 alpha.1、rc.2 包和原有设置键，可在隔离配置重新加载旧版复现。不得用新路径的解压安装假定 ID 和偏好自动迁移。代码回滚走单独评审的 revert，不改变 main 或旧标签。

## 复现入口

在独立目录按锁文件安装，按顺序执行 `pnpm typecheck`、`pnpm lint`、`pnpm format:check`、`pnpm test`、`pnpm test:e2e`，最后执行 `pnpm build`、`pnpm run audit:manifest`、`pnpm audit --audit-level high`。E2E 有专用消息和网络夹具，禁止直接发布其输出。发布使用生产目录。真实验收和压测都引用单独的解压目录。

```powershell
node scripts/performance-matrix.mjs --baseline=ALPHA1 --candidate=ALPHA2 --out=paired.json
node scripts/soak-test.mjs --extension=ALPHA2 --label=v0.5.0-alpha.2 --minutes=10 --out=soak.json
node scripts/upgrade-v2.mjs --previous=RC2 --previous=ALPHA1 --candidate=ALPHA2 --out=upgrade.json
node scripts/release-verify.mjs --version=0.5.0-alpha.2 --candidate
```

最后一项要求 `release/download-verify` 中有 v0.2.0-rc.1 Chrome ZIP，`.cache/release-0.5.0-alpha.2/local-candidate` 中同时包含这次的 Chrome ZIP、源码 ZIP 和 SHA256SUMS。复核下载包时把三份下载资产放入同级 downloaded 并去掉 --candidate。

# v0.5.0-alpha.3 整改记录

## 基线与保护

2026-12-12 通过 git ls-remote、gh PR/Release/Tag/Actions 只读核实。远端 main 为
`dab310ff0b3d2943ae45ae28a33cd0e2dec8b5ee`，即已合并的
[PR #3](https://github.com/styayur/wumen/pull/3)。[PR #1](https://github.com/styayur/wumen/pull/1)
保持 CLOSED，未重新打开或改写。八个历史发布均为预发布：v0.1.0-rc.1、v0.2.0-rc.1、
v0.3.0-rc.1、v0.3.0-rc.2、v0.4.0-rc.1、v0.4.0-rc.2、v0.5.0-alpha.1、v0.5.0-alpha.2，
标签与资产保留原样。

- 原工作区的 11 个跟踪修改和 7 个未跟踪文件全部留在原处，未清理、重置或覆盖。
  测试使用独立工作树，分支
  `codex/v0.5.0-alpha.3` 从 main 的 dab310f 开始。
- 未强推、未执行 reset --hard 或 clean，未修改分支保护、Ruleset 或仓库安全设置。
  所有改动只通过新提交和新的 Draft PR 进入评审，不自动合并 main，不发布 Stable。
- alpha.2 的验收与问题结论保留在提交历史中；本轮只更新当前适用的总账、整改记录和验收文档。

## 修订与验证顺序

| 阶段 | 提交和范围            | 复现与证据                                                                                                                                                                                                                                                                |
| ---- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | 基线核对              | main、PR、8 个预发布与标签只读核对；原工作区保持不动；新工作树锁定依赖                                                                                                                                                                                                    |
| 1    | c879309，W-29、W-30   | 播放器新增 `applied` 归属与点击观察窗口；D 增加表面变化后 Gate 还原、重试、用户改选不被覆盖等断言                                                                                                                                                                         |
| 2    | c879309，换片生命周期 | 以活动根和 `video.currentSrc \|\| src` 作为媒体身份；表面变化只重置一次性尝试；无效点击做 600 ms 有界复核，最多 3 次；旧任务按表面序号失效                                                                                                                                |
| 3    | c879309，W-26         | `MutationTargets` 按变更根共享子树快照，候选、保护信号和重判复用同一读取，批次结束释放                                                                                                                                                                                    |
| 4    | 真实抖音矩阵          | [10 下 + 10 上、滚轮、快速三连、暂停/恢复](../testing/douyin-next-video-v0.5.0-alpha.3.md)；弹幕用户选择取得 `user` 证据，Gate 登录面板往返因缺少证据标记 BLOCKED                                                                                                         |
| 5    | 5 对性能复测          | [配对结果](../testing/performance-v0.5.0-alpha.3.json)：选择器扫描 5232→2400（-54.1%），规则 p50/p95 不变，长任务 0；5 对比对中 alpha 堆增长均低于 rc2（-329 ~ -368 KB），不作泄漏结论                                                                                    |
| 6    | 30 分钟有界浸泡       | [浸泡结果](../testing/soak-v0.5.0-alpha.3.json)：有界 DOM（feed 上限 240 行，插入/移除/复用、属性变化、SPA 路由、弹窗创删、多标签、站点规则关闭/重启），实测 811 轮、59 样本、长任务 0、节点稳定 92→2526、堆 +1,567,504 B、诊断错误 0，记录堆、GC、长任务、渲染计时与资源 |
| 7    | 六站公开页面矩阵      | [矩阵](../testing/PLATFORM_ACCEPTANCE_MATRIX.md) 与 [验收记录](../testing/acceptance-v0.5.0-alpha.3.md)；访问受阻、未执行和未取得证据的项目逐项保留                                                                                                                       |
| 8    | Bilibili 导航推广     | 未登录顶栏「下载客户端」并入 `bilibili-app-download`，新增 `bilibili-nav-login-promo` 隐藏未登录登录推广；1536×960 与 1440×900 两视口实测，页头持久导航保留，登录意图窗口放行                                                                                             |
| 9    | 抖音同播放器表面身份  | 表面身份扩为五元（根/video/src/清屏/弹幕），5 种媒体事件触发有界复核，监听经 `ResourceScope` 注册、随节点拆除释放；12 例 FIXTURE_VERIFIED 矩阵                                                                                                                            |
| 10   | Gate 真实状态矩阵     | 7 行矩阵（none/app-promo/soft-login×2/auth-required/captcha/user-login-intent）；阻塞登录由原生保护放行，永不被隐藏；`gate-controller.test.ts` 固化                                                                                                                       |
| 11   | W-26 复审计数器       | 新增仅测试用途的原生 DOM 工作计数器（querySelectorAll/matches/closest/候选/保护/快照复用），不插桩 `Element.prototype`；`incremental-rules.test.ts` 断言增长方向                                                                                                          |
| 12   | 规则清单缺口审计      | 六站 45 条目录规则逐站复核父-子双重隐藏、广告角标残留、推广与认证混淆、复制恢复、SPA 陈旧规则；同元素异规则由外属所有权跳过，转换规则先释放旧属权                                                                                                                         |
| 13   | 发布候选              | Chrome MV3 ZIP、源码 ZIP、SHA256SUMS，`release-verify.mjs --candidate` 与重新下载核验均 44/44；标签 `v0.5.0-alpha.3` 打在 `8f1158a`，源码归档注释即该 SHA，包内内容脚本 `a719c50f`；GitHub Pre-release 已发布，仅预发布                                                   |     |

第 4 阶段的换片数据来自候选构建，发布包复测时播放器未能加载。第 8 阶段只记录当时的导航观察。v0.8.0 已[修复页头登录入口被误隐藏的问题](../../CHANGELOG.md)。

## 规则与恢复边界

| 平台     | 目录规则 | 增量 | 兼容 |
| -------- | -------: | ---: | ---: |
| 知乎     |       11 |    7 |    4 |
| 小红书   |        6 |    4 |    2 |
| 抖音     |        6 |    5 |    1 |
| Bilibili |       10 |    8 |    2 |
| 微博     |        6 |    5 |    1 |
| RedNote  |        6 |    4 |    2 |

目录规则共 45 条，其中 33 条按受影响节点增量执行，12 条登录或跨元素规则保留兼容求值并记录原因；
另有 Bilibili 直播推荐和抖音播放器两条过程式增强，合计 47 条。声明式部分只限已核实标记的
CSS，不存在独立静态隐藏表或 DNR。Bilibili 直播推荐和抖音原生开关仍按证据判定；用户或
站点后写入的状态不覆盖。

播放器新增的所有权只针对仍可读、仍等于扩展写入值的开关。表面变化、Gate 禁止、站点关闭、
暂停和适配器重建时，只回退仍可归属于扩展的改动；控件断开或已被站点改写时释放记录。
不可读、歧义或受 Gate 保护的控件不盲点、不推断写入。

## 复现入口

使用 `v0.5.0-alpha.3` 的独立工作区，按锁文件安装，依次执行 `pnpm typecheck`、`pnpm lint`、`pnpm format:check`、
`pnpm test`、`pnpm test:e2e`，最后执行 `pnpm build`、`pnpm run audit:manifest`、
`pnpm audit --audit-level high`。E2E 使用专用消息和网络夹具，禁止直接发布其输出。将 `ALPHA2`、`ALPHA3` 分别替换为解压后的两版扩展目录。每次复测使用新的本地输出目录，勿覆盖原始证据。

```sh
node scripts/live-douyin-deep.mjs --extension=.output/chrome-mv3 \
  --out=.cache/recheck/douyin-v0.5.0-alpha.3.json --switches=10
node scripts/perf-paired.mjs --rc2=ALPHA2 --alpha=ALPHA3 --pairs=5
node scripts/soak-test.mjs --extension=ALPHA3 --label=v0.5.0-alpha.3 \
  --minutes=30 --out=.cache/recheck/soak-v0.5.0-alpha.3.json
node scripts/live-matrix.mjs --extension=ALPHA3 --out=.cache/recheck/live-v0.5.0-alpha.3.json
# 最后一条命令检查本地候选包。预先将两个 ZIP 与 SHA256SUMS 放入
# .cache/release-0.5.0-alpha.3/local-candidate/，并将 v0.2.0-rc.1 的
# Chrome ZIP 放入 release/download-verify/。
node scripts/release-verify.mjs --version=0.5.0-alpha.3 --candidate
```

最后一个命令要求 `release/download-verify` 中有 v0.2.0-rc.1 Chrome ZIP，
`.cache/release-0.5.0-alpha.3/local-candidate` 中有本次 Chrome ZIP、源码 ZIP 和
SHA256SUMS。复核下载包时把三份下载资产放入同级 downloaded 并去掉 `--candidate`。

## 发布边界

本轮只发布独立预发布，不合并 main、不发布 Stable。回滚时先暂停站点，让正常页面撤销
本代持有的改变；已进入受限状态的播放器不强点，必要时重新加载。保留已验证的 alpha.1、
alpha.2、rc.2 包和原设置键，可在隔离配置重载旧版复现。代码回滚走单独评审的 revert，
不改变 main 或历史标签。

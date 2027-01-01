# Gate Intelligence 测试矩阵

本文记录 [v0.4.0-rc.1](acceptance-2026-12-11-v0.4.0-rc.1.md) 这一轮的检查。下表把 Gate Intelligence 覆盖拆成「Gate 类型 × 测试层级」，并记录每个平台的验收状态。fixture、单元与 E2E 通过只计入 `automated`，不代表真实平台通过。

状态定义：

- **implementation**：代码与配置存在。
- **automated**：单元、集成或 fixture E2E 通过。
- **live**：全新未登录配置访问真实公网并观测。
- **manual**：人工在真实平台完成验收。
- **not_observed / not_executed**：未观测 / 未执行，不能与 `restricted` 混用。

## Gate 类型矩阵

| Gate 类型         | 单元（分类/策略）                                     | 控制器/视图                                        | 适配器集成       | Playwright E2E                                           | 真实公网                    | 人工         |
| ----------------- | ----------------------------------------------------- | -------------------------------------------------- | ---------------- | -------------------------------------------------------- | --------------------------- | ------------ |
| `none`            | `gate-classifier` 无证据、空页面                      | `gate-controller` 未归因空页                       | —                | 知乎普通页面、RedNote 信息流                             | v0.3.0 观测（非 v0.4.0）    | not_executed |
| `app-promo`       | `gate-classifier`、`gate-policy` 可逆隐藏/关闭开关    | `gate-controller` 隐藏与恢复                       | RedNote App 推广 | RedNote 笔记页、RedNote 信息流                           | 未单独观测                  | not_executed |
| `soft-login`      | `gate-classifier` 可用内容/空内容                     | `gate-controller` 原生关闭与恢复、用户主动登录让行 | RedNote 登录容器 | RedNote 笔记页（规则先隐藏）                             | v0.3.0 Bilibili 观测        | not_executed |
| `auth-required`   | `gate-classifier` 登录路由、`gate-policy` 空+高置信度 | —                                                  | —                | 知乎 `/signin` 报告 `restricted`                         | v0.3.0 知乎/微博/小红书观测 | not_executed |
| `captcha`         | `gate-classifier` 优先于其他信号、`gate-policy` 门禁  | `gate-controller` 显示说明层                       | —                | RedNote 验证码 fixture（computedStyle、单句、暂停/恢复） | v0.3.0 知乎/抖音观测        | not_executed |
| `risk-control`    | `gate-classifier`、`gate-policy`                      | —                                                  | —                | RedNote 风控 fixture                                     | v0.3.0 小红书观测           | not_executed |
| `paywall`         | `gate-classifier`、`gate-policy` 空+高置信度          | —                                                  | —                | 无 fixture E2E                                           | 未观测                      | not_executed |
| `geo-restriction` | `gate-classifier`、`gate-policy` 空+高置信度          | —                                                  | —                | 无 fixture E2E                                           | 未观测                      | not_executed |
| `unknown`         | `gate-classifier` 低置信度、`gate-policy` 静默        | `gate-controller` 不显示                           | —                | —                                                        | —                           | not_executed |

说明：

- `soft-login` 的原生关闭只在控制器单元测试中验证；RedNote E2E 中登录容器先被规则隐藏，因此 E2E 断言的是「登录不可见、笔记保留、无说明层」的最终状态。
- `paywall` 与 `geo-restriction` 只有分类与策略单元测试，没有 fixture E2E；不得声称已完成真实页面覆盖。
- `auth-required` 的说明层在 `captcha` E2E 中验证了同一组件的显示、样式与暂停恢复；知乎 `/signin` 验证了状态上报，而非说明层截图。

## 内容可用性矩阵

| 场景                                | 覆盖                             | 结果 |
| ----------------------------------- | -------------------------------- | ---- |
| 去空白文本长度                      | `content-verifier.test.ts`       | 通过 |
| 隐藏 / `aria-hidden` / 透明元素排除 | 同上                             | 通过 |
| 文本 ready / partial / empty 三档   | 同上                             | 通过 |
| 图片未解码不算 ready                | 同上                             | 通过 |
| 空 `<video>` 外壳与可播放视频区分   | 同上                             | 通过 |
| 空壳卡片与有效卡片区分              | 同上                             | 通过 |
| 最强信号合并不被缺失表面掩盖        | 同上                             | 通过 |
| 无探针回退 `medium`                 | 同上                             | 通过 |
| pathname 脱敏                       | 同上                             | 通过 |
| 登录路由直接 `empty`                | `gate-classifier`、`gate-policy` | 通过 |
| 软登录 + 可用内容                   | `gate-policy`、`gate-controller` | 通过 |
| 软登录 + 空内容先关闭重查           | `gate-policy`、`gate-controller` | 通过 |
| 空页面无归因不提示                  | `gate-controller`                | 通过 |
| 内容恢复后移除说明层                | `gate-controller`                | 通过 |
| 连续变异不饿死求值                  | `gate-controller`                | 通过 |

## 平台矩阵

| 平台     | implementation | automated（v0.4.0）                                            | live                                                               | manual       |
| -------- | -------------- | -------------------------------------------------------------- | ------------------------------------------------------------------ | ------------ |
| 知乎     | 已实现         | 单元/集成/E2E（安装即增强、登录意图、20 次暂停恢复、受限状态） | v0.3.0 观测：`restricted`（`/signin` + 验证码）；v0.4.0 未重跑     | not_executed |
| 小红书   | 已实现         | 单元/集成/E2E（默认自动增强、登录遮罩）                        | v0.3.0 观测：`restricted`（`/website-login/error`）；v0.4.0 未重跑 | not_executed |
| RedNote  | 已实现         | 单元/集成/E2E（笔记、验证码、风控、信息流）                    | 未观测                                                             | not_executed |
| 抖音     | 已实现         | 单元/集成/E2E（播放器、描述、登录、推广、侧栏广告）            | v0.3.0 观测：`restricted`（验证码）；v0.4.0 未重跑                 | not_executed |
| Bilibili | 已实现         | 单元/集成/E2E（播放器、弹幕、广告）                            | v0.3.0 观测：`running`；v0.4.0 未重跑                              | not_executed |
| 微博     | 已实现         | 单元/集成/E2E（广告、登录、正文）                              | v0.3.0 观测：`restricted`（`/newlogin`）；v0.4.0 未重跑            | not_executed |

`live` 列标明了观测版本。v0.3.0 的观测不能写成 v0.4.0 的真实平台通过。

## 自动化证据

### 单元与集成

- `tests/unit/gate-classifier.test.ts`：13 项，覆盖九种 Gate 类型、低置信度不归因、文案不单独触发、证据提升、用户意图。
- `tests/unit/gate-policy.test.ts`：10 项，覆盖策略矩阵、功能开关、硬限制门禁、`unknown` 静默。
- `tests/unit/content-verifier.test.ts`：9 项，覆盖探针与合并规则。
- `tests/unit/restricted-view.test.ts`：6 项，覆盖实例、更新、销毁、隔离、样式边界、无装饰。
- `tests/unit/gate-controller.test.ts`：8 项，覆盖显示、恢复、用户意图、App 推广、动态更新与 debounce 饥饿。
- `tests/integration/adapters.test.ts`：RedNote 软登录与 App 推广的最终状态。
- 全套单元 + 集成：**158 项通过**（以 `pnpm test` 实际输出为准）。

### Playwright E2E

共 **24 项通过**，与 Gate Intelligence 直接相关的有：

1. RedNote 笔记页：登录、遮罩、App 推广隐藏，笔记保留，复制恢复。
2. RedNote 验证码：说明层精确文案、computedStyle、单一 `<p>`、无交互元素、原页面保留、暂停隐藏、恢复重现。
3. RedNote 风控：对应风控文案。
4. RedNote 信息流：App 推广隐藏，所有笔记可用。
5. 抖音：播放器与描述保留，登录、推广、侧栏广告隐藏。
6. 微博：广告与登录隐藏，正文可读。
7. 真实复制：站点 `copy` 拦截器不能拦截 Wumen 拥有的正文。
8. 受限页面状态：知乎 `/signin` 报告 `restricted`，不伪装成功。
9. 登录意图：搜索框、评论框不释放登录墙，点击登录才让行。
10. 站点所有权与 20 次暂停/恢复：说明层与规则修改可完全撤销。

E2E 使用 `context.route` 把真实域名映射到 `tests/fixtures` 静态页面，验证扩展行为，不代表真实平台人工验收。

### 下载资产校验

`scripts/release-verify.mjs` 使用 GitHub Release 下载的归档，37/37 通过：全新配置安装后 13 个 origin 全部授权，RedNote 自动增强与复制恢复，验证码说明层文案、`position: fixed`、背景色、原页面保留、暂停隐藏与恢复重现均符合预期；v0.2.0-rc.1 升级后 manifest 为 `0.4.0`，v1 设置迁移为 v2，暂停与自定义开关保留，遗留动态脚本被清理。原始数据见 `docs/testing/release-verify-v0.4.0-rc.1.json`。

### 性能与长期运行

- 压力测试：`docs/testing/perf-v0.4.0-rc.1.json`，六个场景（连续插入、虚拟列表、属性变化、SPA、动态模态、视频保留），0 个长任务，gate 正常求值。
- 15 分钟 soak：`docs/testing/soak-v0.4.0-rc.1.json`，实际 15.02 分钟、449 轮、31 次采样；长任务 133 个（合计 7658ms，最大 116ms），堆增长 669,980 字节，Observer 1、Listener 11，无运行时错误。
- 与 v0.3.0-rc.2 的 30 分钟 soak 对照：长任务 1674 个（合计 115,368ms，最大 173ms），堆增长 1,048,148 字节；折算每分钟长任务约 8.9 个 vs 55.8 个。两者时长不同，只作原始观测对照，不作通过结论。
- 与 v0.3.0-rc.1 对比：最大单次规则耗时 1.5ms vs 1.7ms，p95 1.0ms vs 1.2ms，长任务均为 0。

## 未覆盖

- RedNote 真实公网 smoke 与人工验收。
- `paywall` / `geo-restriction` 的 fixture E2E 与真实页面观测。
- 跨域 iframe 内的限制（`all_frames: false`）。
- 地区限制的稳定 DOM 证据。
- 长期选择器漂移监测。
- 真实用户误报率统计（本地诊断，不上传）。

这些缺口不得用 fixture 结果填补，也不得在发行说明中写成「已通过真实平台验收」。

## 复现命令

在 v0.4.0-rc.1 的独立工作区中使用 Node.js 22.12 或更高版本和 pnpm 12.28.0。以下示例把新结果放在本地缓存目录，不覆盖原始记录。E2E 测试结束后先重新构建生产版，再测性能。

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm test
pnpm test:e2e
pnpm build
pnpm audit:manifest
node scripts/perf-stress.mjs --extension=.output/chrome-mv3 --label=v0.4.0-rc.1 --out=.cache/recheck/perf-v0.4.0-rc.1.json
node scripts/soak-test.mjs --extension=.output/chrome-mv3 --label=v0.4.0-rc.1 --out=.cache/recheck/soak-v0.4.0-rc.1.json --minutes=15
```

当前主线的测试范围和命令见[测试说明](../TESTING.md)。

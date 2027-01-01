# 内容可用性

内容可用性（Content Availability）描述「页面上是否真的有用户想看的正文、图片、视频或信息流」，与「站点在阻止什么」是两个独立问题。实现位于 `src/core/gate-intelligence/content-verifier.ts` 与 `src/adapters/gates.ts`。

这里的四个状态供访问判定使用。v0.9.0-alpha.1 的[区域诊断](CONTINUITY.md)另行区分加载、报错、空列表等情况。内部探针返回 `empty` 可能仅仅因为没有找到目标，不能据此向用户报告列表为空。

## 四个状态

| 状态      | 含义                                           | 策略影响                               |
| --------- | ---------------------------------------------- | -------------------------------------- |
| `ready`   | 有足够正文、已解码图片、可播放视频或有效卡片   | 视为可用；不显示受限说明               |
| `partial` | 有部分可用内容，但不足以证明完整               | 视为可用；不覆盖页面；可触发软登录恢复 |
| `empty`   | 未发现候选、候选为空或处于专门登录路由         | 硬限制且高置信度时可显示受限说明       |
| `unknown` | 无法判定（页面类型未知、探针不适用、证据不足） | 不提示、不覆盖；等待后续求值           |

`partial` 不会被当成失败。一个只加载了部分图片的笔记仍可阅读，此时显示「内容不可用」会误导用户。

## 渲染检查

所有探针只统计「实际渲染」的元素：

- 没有 `hidden` 属性；
- 没有 `aria-hidden="true"`；
- `display` 不是 `none`；
- `visibility` 不是 `hidden` 或 `collapse`；
- `opacity` 不是 `0`。

该检查在 jsdom 与 Chromium 中行为一致，不依赖布局矩形。

## 探针

### 文本（`probeText`）

1. 查询平台声明的正文选择器，过滤未渲染元素。
2. 没有任何元素 → `empty` / `high`（`content:<label>:absent`）。
3. 取所有候选元素中最大的「去空白字符长度」。
4. 长度 ≥ `minLength` → `ready` / `high`。
5. 长度 ≥ `max(1, floor(minLength × 0.42))` → `partial` / `medium`。
6. 长度 > 0 但低于部分阈值 → `partial` / `low`。
7. 长度为 0 → `empty` / `high`（`text-empty`）。

去空白长度避免用空白节点伪造正文。`0.42` 是部分阈值系数，用于容忍摘要、截断或异步填充中的正文。

### 图片（`probeImages`）

1. 查询声明的图片选择器，过滤未渲染元素。
2. 没有图片 → `empty` / `high`（`images-absent`）。
3. 统计 `naturalWidth > 0 && naturalHeight > 0` 的已解码图片。
4. 已解码数量 ≥ `minLoaded` → `ready` / `high`。
5. 图片存在但未解码 → `partial` / `medium`（`images-unloaded`）。

懒加载中的图片不会被误判为 `ready`，也不会被误判为 `empty`。

### 视频（`probeVideo`）

1. 查询播放器选择器，过滤未渲染元素。
2. 没有视频 → `empty` / `high`（`video-absent`）。
3. 任一视频满足以下任一条件 → `ready` / `high`：
   - `readyState >= 2`（已有当前帧数据）；
   - `duration` 为有限正数；
   - `videoWidth > 0`。
4. 只有空 `<video>` 外壳 → `partial` / `medium`（`video-no-media`）。

这个内部信号只表明媒体已有部分数据，不保证一定可以播放。区域诊断另行检查当前帧。探针不调用播放 API，也不修改音量或画质。

### 卡片（`probeCards`）

1. 查询信息流卡片选择器，过滤未渲染元素。
2. 没有卡片 → `empty` / `high`（`cards-absent`）。
3. 单张卡片满足以下任一条件即为有效：
   - 去空白文本长度 ≥ `minText`；
   - 卡片自身或后代包含已解码图片或可播放视频。
4. 有效卡片数 ≥ `minCards` → `ready` / `high`。
5. 有效卡片数 > 0 但不足 → `partial` / `medium`。
6. 卡片外壳全部为空 → `empty` / `high`（`shell-only`）。

「有卡片 DOM」不等于「有内容」。空壳信息流判为 `empty`，防止把骨架屏当成可用页面。

## 合并规则

一个页面可能同时有正文、图片与视频。`combineProbes` 取最强信号：

```text
ready > partial > empty > unknown
```

- 最强结果为 `ready` → 置信度 `high`；
- 最强结果为 `partial` → 置信度 `medium`；
- 最强结果为 `empty` → 使用调用方提供的回退置信度（默认 `high`）；
- 证据保留所有探针结果，诊断可以看到「文本可用但图片缺失」这类组合。

示例：知乎文章正文达到 80 字但图片未加载 → 文本 `ready` 胜出，整体 `ready`；RedNote 笔记文本不足但图片已解码 → 图片 `ready` 胜出，整体 `ready`。

空输入单独返回 `empty`，置信度为 `medium`。

## 原六站的内部探针阈值

| 平台     | 页面类型             | 探针             | 阈值                                                                            |
| -------- | -------------------- | ---------------- | ------------------------------------------------------------------------------- |
| 知乎     | article              | 文本 + 图片      | `.RichText` / `.Post-RichText` / `article` ≥ 80 字；图片 ≥ 1                    |
| 知乎     | feed                 | 卡片             | `.TopstoryItem` 等，单卡 ≥ 20 字，≥ 2 张                                        |
| 知乎     | login                | 路由             | `/signin`、`/login` → `empty` / `high`                                          |
| 小红书   | note                 | 文本 + 图片      | 笔记文本 ≥ 20 字；`.note-slider` 等图片 ≥ 1                                     |
| 小红书   | feed / profile       | 卡片             | `.note-item` 等，单卡 ≥ 10 字，≥ 2 张                                           |
| 小红书   | login                | 路由             | `/login`、`/website-login` → `empty` / `high`                                   |
| RedNote  | note                 | 文本 + 图片      | 独立配置：笔记文本 ≥ 20 字；图片 ≥ 1                                            |
| RedNote  | feed / profile       | 卡片             | `.note-item` 等，单卡 ≥ 10 字，≥ 2 张                                           |
| RedNote  | login                | 路由             | `/login`、`/website-login` → `empty` / `high`                                   |
| 抖音     | video / feed         | 视频、文本或卡片 | 媒体数据或描述 ≥ 10 字，信息流另查至少 2 张有效卡片                             |
| 抖音     | profile              | 作品与作者       | 至少 1 张有效作品卡片。只有作者信息时至多为 partial                             |
| 抖音     | search / note / live | 按页面分类       | 搜索至少 2 张有效卡片，图文正文 ≥ 10 字或图片 ≥ 1，直播只读已授权页内的媒体数据 |
| Bilibili | search               | 卡片             | 搜索结果至少 2 张有效卡片，文本阈值为 4 字                                      |
| Bilibili | video                | 视频 + 标题      | 媒体数据，或标题 ≥ 4 字                                                         |
| Bilibili | article              | 文本 + 图片      | `.article-content` ≥ 60 字；图片 ≥ 1                                            |
| Bilibili | feed / profile       | 卡片             | `.bili-video-card` 等，单卡 ≥ 4 字，≥ 3 张                                      |
| 微博     | post                 | 文本 + 图片      | 正文 ≥ 20 字；图片 ≥ 1                                                          |
| 微博     | feed / profile       | 卡片             | `.card-wrap` 等，单卡 ≥ 10 字，≥ 2 张                                           |
| 所有平台 | login                | 路由             | 专门登录路由 → `empty` / `high`                                                 |
| 其他路径 | other                | 无               | `unknown` / `low`（`not-probed`）                                               |

表中卡片的最低文本长度与已加载媒体二者满足其一即可。抖音卡片的文本阈值为 4 字。阈值写在各平台 `GateProfile.contentProbe` 中，修改时必须同步更新本文档与测试。

## 防误判机制

1. **不依据单个节点**：文本长度取最大候选，图片统计解码数量，卡片要求有效数量与最低数量。
2. **渲染检查**：隐藏、透明或 `aria-hidden` 的节点不参与。
3. **稳定窗口**：首次注入 700ms、路由切换 500ms 内不强制判定，避免把加载中页面判为限制。
4. **缓存窗口**：非强制求值间隔至少 250ms，减少重复扫描。
5. **重查延迟**：软登录关闭后 450ms 再看内容，给页面恢复时间。
6. **连续两次规则**：已显示说明层后，只有连续两次 `none` / `unknown` 才隐藏，防止瞬时抖动导致闪烁。
7. **最强信号**：一个可用表面不会被另一个缺失表面掩盖。
8. **`partial` 可用**：不把部分内容判为限制，避免「能读却说不能读」。
9. **`unknown` 沉默**：无法判定时不显示说明，避免把未知当成限制。
10. **路由不等于内容**：登录路由直接给出 `empty`，但仍需高置信度硬限制证据才显示说明。

## 与策略的关系

| 可用性              | 硬限制                               | 软登录                       |
| ------------------- | ------------------------------------ | ---------------------------- |
| `ready` / `partial` | 不显示说明                           | 尝试原生关闭，恢复后继续增强 |
| `empty`             | 高置信度且不遮挡原生操作时才考虑显示 | 关闭并重查                   |
| `unknown`           | 不显示说明                           | 等待，不动作                 |

用户主动登录、可用登录表单和强制登录面板优先保留。上表中的恢复动作还要通过页面保护检查。内容探针不读取表单、不访问网络、不执行页面脚本、不修改 DOM。

## 已知限制

- 懒加载图片未解码时只能得到 `partial`，无法区分「尚未加载」与「永远不加载」。
- 视频以元数据可用为准，不验证实际播放权限；付费或 DRM 视频仍可能显示为 `ready`，但 Wumen 不会尝试播放或绕过。
- 骨架屏卡片如果有少量占位文本，可能被判为 `partial` 而非 `empty`；后续求值会纠正。
- SPA 首次渲染晚于稳定窗口时，可能短暂得到 `unknown`；不会触发说明层。
- 只判定顶层文档（`all_frames: false`），iframe 内内容不计入。
- 页面类型识别依赖 pathname；平台改版路径后可能落入 `other` 并得到 `unknown`。
- 地区限制、部分付费墙与风控页缺少稳定内容容器，可能只能得到 `empty` 或 `unknown`，需要谨慎解读。

## 测试索引

- `tests/unit/content-verifier.test.ts`：去空白长度、渲染过滤、文本三档、图片解码、视频外壳、卡片有效数量、最强信号合并、空输入回退、pathname 脱敏。
- `tests/unit/gate-classifier.test.ts`：内容状态与限制类型的组合。
- `tests/unit/gate-policy.test.ts`：`empty`/`unknown`/`partial` 的策略差异。
- `tests/e2e/extension.spec.ts`：RedNote 笔记、信息流、抖音、微博的可用内容保留。
- 完整矩阵见 [Gate 测试矩阵](testing/GATE_TEST_MATRIX.md)。

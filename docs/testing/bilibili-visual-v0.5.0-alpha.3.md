# Bilibili 首页与详情视觉回归 · v0.5.0-alpha.3

2026-12-13 用 [live-bilibili-visual.mjs](../../scripts/live-bilibili-visual.mjs) 在隔离的未登录 Chromium 159.0.8154.6 中直接加载生产构建，在两个视口（1536×960 与 1440×900，缩放 100%）逐项核对首页与视频详情页在增强、停用、恢复三种状态下的布局。原始描边、矩形、可见性与网格填充计数见 [1536×960 JSON](bilibili-visual-v0.5.0-alpha.3.json) 与 [1440×900 JSON](bilibili-visual-v0.5.0-alpha.3-1440x900.json)，截图见 `screenshots/bilibili-alpha3-*.png` 与 `screenshots/bilibili-promo-*.png`。结论以定量 DOM 探针为准（矩形、`display`、可见性与网格填充率），截图作为产物留档。

本轮内容脚本 SHA-256 `a719c50f1de7febf607c4ef993046ef42f141214684a1aa91382a655119ed2aa`；两个视口均为 `OBSERVED`，采样阶段为 settle / scroll / hover / hover-live / disabled / re-enabled / detail-enabled / detail-disabled / detail-reenabled。首页增强态 34 个卡片选择器命中、32 个可见、3 个扩展标记，两视口计数一致。

后续复核确认，页头的「登录」也用于原生登录。下表中的「已隐藏」是历史观察。[v0.8.0](../../CHANGELOG.md) 已修复误隐藏问题，后续验收应检查该入口仍可用。

## 本轮专项结论

| 关注项                     | 结果       | 证据                                                                                                                                                                                                 |
| -------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 顶部「下载客户端」入口     | **已隐藏** | 两个视口首页与详情头部的 `a.left-entry__item-trigger[href*="app.bilibili.com"]` 均带 `bilibili-app-download` 标记且 `display:none`；停用态恢复可见，重启用回归隐藏                                   |
| 顶部未登录头像「登录」入口 | **已隐藏** | `header-avatar-unlogin-wrap` 带 `bilibili-nav-login-promo` 标记且 `display:none`；停用/重启用可逆；登录意图窗口内不隐藏                                                                              |
| 页头持久导航               | 保留       | bodyText 依次保留 大会员 / 消息 / 动态 / 收藏 / 历史 / 创作中心 / 投稿；仅移除下载入口与未登录登录推广，未整段隐藏头部或搜索                                                                         |
| 登录弹窗                   | 已隐藏     | `login-panel-popover`（0×0）带 `bilibili-login-modal` 标记；本轮未实测打开扫码登录面板后的状态                                                                                                       |
| 右下角蓝色登录引导         | 未观测到   | 两视口首页 `fixed` 层只有右侧调色板、固定目录与侧边栏，`login-tip` 未命中；规则保留选择器，匿名环境无可见实例                                                                                        |
| 右上角浮动直播卡           | 未观测到   | 详情固定层无浮动直播卡；首页未登录不渲染直播推荐卡，直播过滤在匿名环境无法触发                                                                                                                       |
| 两处大块空白网格           | 未出现     | 首页主信息流网格 27/27 子项可见、最宽行填充宽度与网格宽度为 1355/1416 px（1536×960）和 1260/1320 px（1440×900）；唯一 0 可见的 `recommended-swipe-shim` 在停用态同样为 0，为站点端懒渲染而非扩展隐藏 |
| 广告移除后残留「广告」角标 | 未出现     | 停用态详情右侧栏 3 个可见「广告」标签（含创意 `ad-report-inner`），增强态归零，角标与容器一并移除                                                                                                    |
| 网格 / Flex / 瀑布流重排   | 未见空洞   | 详情左栏 `strip-ad left-banner` 隐藏后高度 1313→1204 的恢复可逆；无 grid 容器出现空洞                                                                                                                |
| 滚动 / 悬停新浮层          | 未观测到   | `scrolled` 与 `hover` 采样与基线一致，无新增受限浮层                                                                                                                                                 |

## 首页

- 状态：HTTP 200，Gate `none`，适配器运行，无错误。
- 内容：34 个卡片选择器命中，32 个可见；主信息流网格 `container.is-version8` 在两种视口的记录中均有 4 行，宽度见上表，27 个子项全部可见，无水平空洞。
- 扩展标记只有三项：下载客户端（`bilibili-app-download`）、未登录登录推广（`bilibili-nav-login-promo`）与登录弹窗（`bilibili-login-modal`），均不在信息流网格内，不产生网格槽。
- 侧边 swiper `recommended-swipe-shim` 在 1536×960 视口宽 554px，在 1440×900 视口宽 516px。两种视口下，4 个子项均 0×0；停用态同样如此，判定为站点端未初始化的懒渲染，而非扩展隐藏。
- 页头持久导航（大会员 / 消息 / 动态 / 收藏 / 历史 / 创作中心 / 投稿）在增强前后均保留。
- 未观测到浮动直播卡与右下角蓝色登录引导。

## 视频详情页

- 状态：HTTP 200，Gate `none`，适配器运行，无错误；扩展标记为 `bilibili-ads` / `bilibili-ad-cards` / `bilibili-app-download` / `bilibili-nav-login-promo` / `bilibili-login-modal`。
- 停用态右侧栏出现 3 个可见「广告」标签（位于同一张广告卡 `ad-report` 及其内层 `ad-report-inner`），增强态归零，证明创意与角标被一并移除，没有残留。
- 被隐藏的广告容器（`ad-report`、`video-page-operator-card-small`、`ad-report ad-floor-exp`）父级均为 `block` 或纵向列表，隐藏后正常塌陷；左栏 `strip-ad left-banner` 隐藏后高度由 1313px（停用）收缩到 1204px（增强），恢复后还原。
- 播放器在增强前后保留，原生播放交互在 [六站矩阵](PLATFORM_ACCEPTANCE_MATRIX.md) 中记为 `LIVE_OBSERVED`。

## 限制与边界

- 登录意图窗口（点击「立即登录」等入口后 15 秒内）按当时的设计应保留用户主动打开的登录面板；该保护由 `incremental-rules.test.ts` 的「stand the nav login promo down」与「keep the real auth panel intact」覆盖，真实点击登录后的面板状态属人工签字范围。
- 匿名未登录状态不渲染 Bilibili 首页直播推荐卡与右下角蓝色登录引导，相关规则保留选择器，效果留待登录态人工验收（`NOT_OBSERVED`）。
- 像素级人工比对未执行；本结论基于矩形、计算样式与网格填充计数，截图供人工复核。

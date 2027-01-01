# 上游审计（v0.3.0-rc.1）

审计日期：2026-12-10 至 2026-12-11。所有上游仓库均按固定提交读取，未使用浮动分支。本文记录每个平台的现有实现、上游对应实现、许可证、已知问题、是否采用以及对应测试。

## 方法

1. 通过 GitHub API 读取固定提交的目录树，定位与知乎、小红书、抖音、Bilibili、微博有关的实际源文件。
2. 阅读源文件中的选择器、观察器、DOM 修改方式与显隐策略，不依赖 README 宣传文案。
3. 读取仓库 `LICENSE` / `LICENCE.md` 或 GitHub 许可证元数据；无许可证的仓库只做行为研究。
4. 将结论分为四类：
   - **选择器转换**：把上游规则中的选择器写入 Wumen 规则，并加上 Wumen 的守卫、保护与撤销机制。
   - **行为参考**：只观察思路，不复制代码或规则。
   - **设计参考**：只参考生命周期、观察器或组件拆分。
   - **未采用**：固定快照中没有可安全转换的实现。
5. 每条采用的规则都必须在单元/集成测试或 E2E 中有对应断言；没有测试证据的条目不进入默认开启规则。

约束：Wumen 从未复制上述项目的源代码。除明确标注“规则参考”的选择器数据外，全部实现为独立编写。无许可证项目（yawf）只做行为研究，不复制代码、选择器或规则文本。

## 固定快照

| 项目                                                                            | 固定提交                                   | 提交日期   | 许可证                                | 审计范围                                             |
| ------------------------------------------------------------------------------- | ------------------------------------------ | ---------- | ------------------------------------- | ---------------------------------------------------- |
| [XIU2/UserScript](https://github.com/XIU2/UserScript)                           | `8ef9d3eb59974a9341ebf1b76a5f655ad266ec23` | 2026-09-07 | GPL-3.0                               | 知乎登录弹窗与页面清理                               |
| [WhiteSevs/TamperMonkeyScript](https://github.com/WhiteSevs/TamperMonkeyScript) | `d72ea4b6ad763137d5983f121de4301cd15e280a` | 2026-12-09 | GPL-3.0                               | 脚本生命周期、组件结构；当时未取得可供转换的桌面规则 |
| [the1812/Bilibili-Evolved](https://github.com/the1812/Bilibili-Evolved)         | `5015359f58a994d83083f80c6e5c9dab9c17bbfd` | 2026-12-06 | MIT + 附加分发限制                    | Bilibili 广告、播放器、动态页结构                    |
| [tiansh/yawf](https://github.com/tiansh/yawf)                                   | `4a179d8d37b50c5df93dc9cb21c2245501fed219` | 2026-02-02 | 未声明许可证                          | 微博结构化广告字段                                   |
| [AdguardTeam/AdguardFilters](https://github.com/AdguardTeam/AdguardFilters)     | `e842564e477355034374b62580f4f61ce9caa07e` | 2026-12-10 | GPL-3.0                               | 中文过滤规则                                         |
| [uBlockOrigin/uAssets](https://github.com/uBlockOrigin/uAssets)                 | `686a39b991c50f816a96776ca2e0bc8a4e6582d5` | 2026-12-10 | GPL-3.0                               | 固定快照规则审查                                     |
| [gorhill/uBlock](https://github.com/gorhill/uBlock)                             | `25949b66a46f3ffffe70986cf77c4f1d3529b8b3` | 2026-12-10 | GPL-3.0                               | 元素隐藏模型与 DOM 观察                              |
| [easylist/easylistchina](https://github.com/easylist/easylistchina)             | `2cbb483c24dc2567783a7a97234a9c76c616003e` | 2026-12-10 | EasyList 条款：CC BY-SA 3.0 / GPL-3.0 | 中文广告选择器                                       |

`easylist/easylistchina` 仓库本身没有 `LICENSE` 文件，EasyList 项目条款为 CC BY-SA 3.0 或 GPL-3.0。Wumen 只转换了少量选择器，并在 [THIRD_PARTY_LICENSES.md](../THIRD_PARTY_LICENSES.md) 中单独声明来源与许可，不把这些规则归入 Wumen 自有代码。

**后续勘误**　早期检索未覆盖整个仓库。后来的[扩展技术评审](MODERN_EXTENSION_TECHNOLOGY_REVIEW.md)在同一个 WhiteSevs 提交中核读了小红书和抖音模块。下表仅记录 v0.3.0-rc.1 当时采用的来源与测试。

## 平台矩阵

### 知乎

| 功能                       | Wumen 当前实现                                                                                                                                                                                                       | 上游项目 / 文件                                                      | 上游方法                                                                                                           | 许可证                 | 已知问题                                                                                                 | 是否采用         | 采用方式                                                                                                    | 测试                                                             |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------- | -------------------------------------------------------------------------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 登录弹窗                   | `.signFlowModal`、`.signFlow-account`、`.signFlow-qrcode`，`removeOverlay` + 解锁滚动                                                                                                                                | XIU2 `Zhihu-Enhanced.user.js`，`removeLogin()`                       | MutationObserver 监听新增节点；发现 `.signFlowModal` 时点击关闭按钮，或删除含“立即登录/注册”的节点；仅未登录时启用 | GPL-3.0                | 直接删除节点、不可撤销；只处理新增节点；浏览器/页面改版后失效（开放 issue #563）；还会隐藏问题页登录提示 | 行为参考         | 保留“只在登录语义明确时处理”的判定；Wumen 自己实现可逆 ledger、`requireLoginSignal`、滚动恢复和主动登录让行 | `tests/integration/adapters.test.ts` 知乎 8 项；E2E 新装自动增强 |
| 通用遮罩 `.Modal-backdrop` | 仅当 `.signFlowModal` 存在且具备登录证据时处理                                                                                                                                                                       | 同上；EasyList/AdGuard 无同名转换                                    | 上游不单独处理该遮罩                                                                                               | —                      | 通用遮罩也被图片查看器、评论框使用                                                                       | 自行观察到       | `requireAny` + `requireLoginSignal` + `maxMatches`；页面级登录框不会污染无关模态                            | 集成“页面级登录框不污染无关模态”；E2E 普通 sponsored 内容保留    |
| 通用 `.Modal-wrapper`      | 仅具备登录语义时处理，`[class*="Viewer"]` 例外                                                                                                                                                                       | 同上                                                                 | 上游按文本直接删除                                                                                                 | GPL-3.0                | 类名过宽，容易误伤普通对话框                                                                             | 行为参考         | `requireLoginSignal`、`protect`、`maxMatches`                                                               | 集成“普通模态保留”；规则引擎单元测试                             |
| 广告卡片                   | `.QuestionAdBanner`、`.TopstoryItem--advertCard`、`.MHotFeedAd`、`.MBannerAd`、`.Pc-word`、`.Pc-word-new`、`.RelatedReadings-adItem`、`.RichText-Ecommerce`、`.RichText-MCNLinkCardContainer`、`div[data-type="ad"]` | AdguardFilters `ChineseFilter/sections/specific.txt`；EasyList China | 静态 CSS 隐藏                                                                                                      | GPL-3.0 / CC BY-SA 3.0 | 纯 CSS 无命中上限；类名复用时可能过度隐藏                                                                | 是（选择器转换） | 只转换明确广告选择器；加 `maxMatches`、`protect` 保护正文/播放器；全部可撤销                                | 集成广告规则；规则目录一致性；Bilibili/知乎 E2E fixture          |
| 推广文本卡片               | 类名含 `Advert` / `sponsored` / `Commercial` 且文本命中明确推广词                                                                                                                                                    | 无直接上游规则                                                       | —                                                                                                                  | —                      | 仅按类名会误伤正文                                                                                       | 自行观察到       | `filterSponsoredContent` + `textPatterns` + 正文保护                                                        | 集成“普通推广内容不误伤”；规则引擎文本过滤测试                   |

### 小红书

| 功能            | Wumen 当前实现                                                              | 上游项目 / 文件                                                                                                   | 上游方法 | 许可证 | 已知问题                       | 是否采用   | 采用方式                                                         | 测试                                       |
| --------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | -------- | ------ | ------------------------------ | ---------- | ---------------------------------------------------------------- | ------------------------------------------ |
| 登录容器与遮罩  | `.login-container`、`.login-modal`、`.reds-mask`、`.login-mask`             | 固定快照中无可用桌面实现（XIU2 只有知乎；本次未核读 WhiteSevs 的小红书模块；AdGuard/EasyList 未见稳定登录选择器） | —        | —      | 平台结构变化快                 | 自行观察到 | `requireAny` + `requireLoginSignal` + 笔记正文保护；登录路由识别 | 集成 3 项；E2E 新装自动增强                |
| App 提示        | `.download-app`、`.open-app`、`.download-btn` 及同类名                      | 无                                                                                                                | —        | —      | 同类名可能命中普通下载按钮     | 自行观察到 | `maxMatches` 限制，`hideBanner` 可逆                             | 集成 App 提示                              |
| 推广笔记        | 类名含 `sponsored` / `commercial` / `note-ad` 且文本命中推广词              | 无                                                                                                                | —        | —      | 笔记正文可能包含“广告/推广”    | 自行观察到 | `filterSponsoredContent` + 笔记保护                              | 集成正文不误伤                             |
| 正文复制        | `.note-content`、`.note-text`、`.note-detail .desc`、`.note-scroller .desc` | 无                                                                                                                | —        | —      | 任意 `.desc` 会误伤个人简介    | 自行观察到 | 只处理笔记容器内的描述区域                                       | 集成“任意 `.desc` 不当作正文”              |
| 登录/风控错误页 | `/website-login/error` 等路径 + 强限制文案                                  | 无                                                                                                                | —        | —      | 旧实现会把错误页报告为 running | 自行观察到 | `inspectPage` 限制路径与文案检测；`status: restricted`           | 集成 `website-login/error`；真实公网 smoke |

### 抖音

| 功能            | Wumen 当前实现                                          | 上游项目 / 文件              | 上游方法      | 许可证                 | 已知问题                        | 是否采用         | 采用方式                                           | 测试                               |
| --------------- | ------------------------------------------------------- | ---------------------------- | ------------- | ---------------------- | ------------------------------- | ---------------- | -------------------------------------------------- | ---------------------------------- |
| 登录面板        | `#login-panel`、`.login-mask`、`[class*="login-panel"]` | 固定快照中无可用桌面登录实现 | —             | —                      | 登录面板与播放器距离近          | 自行观察到       | 播放器保护列表；可逆 removeOverlay                 | 适配器集成（规则目录与播放器保留） |
| 侧栏广告 iframe | `#videoSideBar iframe`                                  | EasyList China               | 静态 CSS 隐藏 | CC BY-SA 3.0 / GPL-3.0 | 只按侧栏结构，不区分正常 iframe | 是（选择器转换） | 限定 `#videoSideBar`，加 `maxMatches` 与播放器保护 | 抖音适配器集成                     |
| 信息流/搜索广告 | `[data-e2e="feed-ad"]`、`[data-e2e="search-ad"]`        | 无直接上游选择器             | —             | —                      | 站点可能调整 `data-e2e`         | 自行观察到       | 只处理显式广告标记                                 | 规则目录一致性                     |
| 视频 App 浮层   | `[class*="video-app-download"]`、`[class*="app-guide"]` | 无                           | —             | —                      | 可能命中播放器周边正常提示      | 自行观察到       | 播放器保护 + `maxMatches`                          | 适配器集成                         |

抖音真实公网在未登录状态触发验证码，当前只能记录 `blocked`，不能据此宣称规则在真实页面全部命中。

### Bilibili

| 功能               | Wumen 当前实现                                                                                                                                          | 上游项目 / 文件                                                                                           | 上游方法                                                                                    | 许可证                                      | 已知问题                                                                                | 是否采用                    | 采用方式                                                                                        | 测试                                                   |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| 登录弹窗/迷你登录  | `.bili-mini-mask`、`.bili-mini-login`、`.bili-mini-login-card`、`.login-panel`、`.login-panel-popover`                                                  | 固定快照中未找到稳定的同类登录选择器；`remove-mask-panel` 用于直播遮罩，不是登录弹窗                      | —                                                                                           | —                                           | 登录弹层与播放器、评论框相邻                                                            | 自行观察到                  | 播放器/弹幕/评论保护；可逆 removeOverlay；用户主动登录让行                                      | Bilibili E2E 保留播放器、弹幕与正文                    |
| 广告卡片与推广楼层 | `.ad-report`、`.ad-e1`、`.ad-f`、`.adcard-content`、`.bili-dyn-ads`、`.video-page-game-card-small`、`.eva-banner`、`.gg-floor-module`、`.index-promote` | Bilibili-Evolved `registry/lib/components/utils/remove-promotions/remove-promotions.scss`；EasyList China | 静态 CSS 隐藏；首页额外做预加载锚点，避免隐藏后出现空白；部分组件用 `:has()` 按广告标识过滤 | MIT + 附加分发限制 / CC BY-SA 3.0 / GPL-3.0 | 整段 `display:none` 无命中上限；隐藏首页卡片可能影响懒加载；`:has()` 规则依赖浏览器版本 | 是（选择器转换 + 行为参考） | 只取明确广告选择器；Wumen 不做首页预加载改写、不插入占位文本；加 `maxMatches` 与播放器/评论保护 | Bilibili E2E 隐藏广告卡片、保留播放器/弹幕；适配器集成 |
| 第三方跟踪运营卡   | `.operate-card[data-target-url*=".miaozhen."]`、`.operate-card[data-target-url*="doubleclick."]`                                                        | EasyList China                                                                                            | 静态 CSS 隐藏                                                                               | CC BY-SA 3.0 / GPL-3.0                      | 只匹配明确跟踪域名，正常运营卡保留                                                      | 是（选择器转换）            | 保留原属性选择器，`maxMatches` 限制                                                             | Bilibili fixture 中正常/跟踪运营卡对比；E2E            |
| 播放器与动态页结构 | 不修改播放器、弹幕、字幕、评论                                                                                                                          | Bilibili-Evolved `src/components/video/player-agent/*`、`registry/lib/components/feeds/*`                 | 组件化读取播放器状态、动态页卡片                                                            | MIT + 附加分发限制                          | 上游组件依赖内部 API，改动频繁                                                          | 设计参考                    | 只借鉴“播放器/评论是受保护区域”的边界，不复制组件或 API 调用                                    | E2E 播放器/弹幕/正文断言                               |
| App 下载入口       | `.m-navbar-app-download`、`.bili-app-download`、`[class*="app-download"]`                                                                               | 无稳定上游规则                                                                                            | —                                                                                           | —                                           | 同类名可能命中普通入口                                                                  | 自行观察到                  | `maxMatches` + 播放器保护                                                                       | 适配器集成                                             |

### 微博

| 功能           | Wumen 当前实现                                                                                                                                                                                 | 上游项目 / 文件                             | 上游方法                                                                                        | 许可证                                         | 已知问题                                                                                         | 是否采用                             | 采用方式                                                                                                       | 测试                                         |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------ | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| 结构化广告字段 | `[action-type="feed_list_ad"]`、`[adid]`、`[mark="ads"]`、`.wb-ad`、`div[feedtype="ad"]`、`div[ad-data]`、`.con_ad`、`.UG_bn_a`、`.pic_ad`、`a[action-type="realtimehot_ad"]`、`.wbpro-ad-tag` | tiansh/yawf `yyawf.user.js`；EasyList China | yawf 在 API 数据中读取 `content_auth`、热榜 `is_ad` 等字段后隐藏；EasyList 用 DOM 属性/类名隐藏 | 无许可证（仅行为参考）/ CC BY-SA 3.0 / GPL-3.0 | 无许可证项目不能复制；API 字段与 DOM 不同步；纯文本 `:contains(广告)` 规则可能误伤讨论广告的正文 | yawf 仅行为参考；EasyList 选择器转换 | Wumen 不修改网络请求；只读 DOM 明确 `feedtype`/`ad-data`/`adid` 等字段；加 `FEED_SAFE` 正文保护与 `maxMatches` | 微博集成 2 项；受保护正文断言                |
| 登录弹窗       | `#pl_login_form`、`.login-popup`、`.layer_login`、`[class*="loginLayer"]`                                                                                                                      | 固定快照中无稳定桌面登录选择器              | —                                                                                               | —                                              | 登录页可能整体跳转                                                                               | 自行观察到                           | 登录路由优先判定；可逆 removeOverlay                                                                           | 集成 `/newlogin` 报告 restricted；真实 smoke |
| App 提示与复制 | `[class*="app-download"]`、`.m-app-download`、`[class*="openApp"]`；`.WB_text`、`.detail_wbtext`                                                                                               | 无                                          | —                                                                                               | —                                              | 类名可能变化                                                                                     | 自行观察到                           | `maxMatches`；可逆复制恢复                                                                                     | 适配器集成；规则目录                         |

## 通用设计参考

| 上游                         | 文件                                                                  | 参考点                              | 未采用的部分                                                               |
| ---------------------------- | --------------------------------------------------------------------- | ----------------------------------- | -------------------------------------------------------------------------- |
| gorhill/uBlock               | `src/js/contentscript.js`、`src/js/scriptlets/dom-survey-elements.js` | 元素隐藏与低成本 DOM 观察的分层思路 | 不引入网络过滤、脚本注入或 uBlock 的规则解释器                             |
| WhiteSevs/TamperMonkeyScript | `scripts-vite/【移动端】bilibili优化/src/*`                           | 入口、组件、生命周期拆分            | 此次只核对移动端组件，未复制其代码                                         |
| uBlockOrigin/uAssets         | `filters/annoyances-others.txt`、`filters/quick-fixes.txt`            | 固定快照审查                        | 未找到可安全转换到五站默认规则的条目；不复制规则                           |
| AdguardFilters               | `ChineseFilter/sections/specific.txt`                                 | 中文站点明确广告选择器              | 不使用脚本注入、`json-prune` 或 `:contains` 文案规则；只转换少量明确选择器 |

## 许可证结论

- XIU2、WhiteSevs、AdGuard、uBlock Origin、uAssets 为 GPL-3.0；Wumen 为 AGPL-3.0-only，本次审计未发现引入这些项目的源代码。转换的选择器及其来源另列。
- Bilibili-Evolved 为 MIT + 附加分发限制。本次记录区分了选择器转换和组件代码复用。完整脚本的分发条件需另行核对。
- yawf 未声明许可证。Wumen 只观察“按结构化广告字段过滤”这一行为，未复制代码或规则文本。
- EasyList China 采用 CC BY-SA 3.0 / GPL-3.0 双许可。转换后的少量选择器保留来源标注 `easylistchina@2cbb483`，并在第三方许可证文档中单独列明；不把上游规则宣称为 Wumen 原创。
- 所有上游名称与商标归各自权利人所有。

## 已知限制

1. 选择器会随平台改版失效；低置信度规则默认不执行，零命中不视为失败。
2. 静态过滤列表没有业务语义，Wumen 通过 `requireLoginSignal`、`requireAny`、`protect`、`maxMatches` 和文本模式降低误伤，但仍不能覆盖所有页面变体。
3. 知乎、小红书、抖音、微博的未登录自动观测被登录墙、验证码或风控阻断，相关规则只达到 `automated` 与 fixture 级证据；不能写成真实平台人工通过。
4. 上游 issue 只能说明历史上出现过某类问题，不代表当前页面必然复现。XIU2 #563、AdGuard #246866、Bilibili-Evolved #5820 等仅作为维护风险参考。
5. Wumen 不修改 API 响应，因此 yawf 式“从接口数据精确识别广告”的实现不会照搬；只能依赖页面已有的结构化 DOM 字段。

## 证据索引

- 规则与来源：`src/adapters/*/index.ts`、`src/shared/upstream.ts`
- 规则引擎与页面状态：`src/core/rule-engine/index.ts`、`src/core/rule-engine/page-state.ts`
- 单元与集成：`tests/unit/*.test.ts`、`tests/integration/adapters.test.ts`
- E2E：`tests/e2e/extension.spec.ts`
- 性能：`docs/testing/perf-v0.3.0-rc.1.json`、`scripts/perf-stress.mjs`
- 真实公网：`docs/testing/live-smoke-2026-12-11-v0.3.0.json`、`scripts/live-smoke.mjs`
- 许可证：`docs/THIRD_PARTY_LICENSES.md`

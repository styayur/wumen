# 站点支持

0.9.0 的[三态匿名检查](testing/closure-continuity.md)中，Bilibili 视频的播放、主动暂停、恢复和原生全屏按钮已有正向观察。物理 Esc 与已授权账号仍需本人确认，保留 Beta。知乎公开问答仍可能返回访问限制，保留 Beta。抖音搜索的验证框和视频局部评论已有实测，作者作品、分页和切换的证据不足，继续为 Experimental。其余等级与[支持策略](../scripts/site-support.json)一致。

0.8.0 的 Stable 范围仅限核心，详见[一次性豁免](ACCEPTANCE.md)。没有站点因本次发行升级。Wumen 只在授权清单中的站点运行。各状态的含义如下。

- `stable`：规则稳定，已完成人工验收。
- `beta`：规则可用，仍可能因平台改版失效。
- `experimental` 代表规则覆盖有限，信息页标明实验性。
- `unavailable` 表示长期无法提供可验证支持。一次网络错误不会自动改变支持等级。

下方记录原有六站的历史验收。v0.8.0 和 v0.9.0-alpha.1 另有 11 个实验性站点，请查阅[开发期逐站观察和限制](RESILIENCE.md)。没有站点完成全部稳定版验收。

[发行策略清单](../scripts/site-support.json) 与扩展逐站对比。当前保留 4 个 Beta 和 13 个 Experimental。没有把一次 HEALTHY 自动升级为 Stable。LinkedIn 的英文、简中、繁中、日语邀请仅在已审核的组织或帖子结构、另有登录入口、表单折叠且未操作时生效。新结构撤销该规则，保留原生页面。

## 验收状态

平台状态分为四层：`implementation`（代码与规则存在）、`automated`（fixture/单元/集成通过）、`live`（真实公网自动观测）、`manual`（人工验收）。fixture 通过不计入 `live`，自动观测不计入 `manual`。

下表 `live` 列分别记录 v0.3.0 的公网观测与 rc.2 的局部匿名观察。两者都不能写成人工验收；fixture 通过只计入 `automated`。

| 平台     | implementation | automated（rc.2）                        | live（v0.3.0）                     | live（rc.2 局部观察）                                         | manual       |
| -------- | -------------- | ---------------------------------------- | ---------------------------------- | ------------------------------------------------------------- | ------------ |
| 知乎     | 已实现         | fixture E2E + 集成                       | restricted（跳转 /signin，验证码） | 未重跑                                                        | not_executed |
| 小红书   | 已实现         | fixture E2E + 集成                       | restricted（website-login/error）  | 未重跑                                                        | not_executed |
| RedNote  | 已实现         | fixture E2E + 集成 + `/zh` 首页/详情 E2E | 未观测                             | 详情跳转 `/login`（blocked）；登录弹窗 DOM 已观察，无关闭控件 | not_executed |
| 抖音     | 已实现         | fixture E2E + 集成 + 精选播放器 E2E      | restricted（验证码）               | `/jingxuan?modal_id=` 可达；`/video/<id>` 超时 blocked        | not_executed |
| Bilibili | 已实现         | 适配器集成 + fixture E2E + 首页过滤 E2E  | running（隐藏 4 个审查广告标记）   | 首页可达；未登录未见直播卡片；广告为 cm 链接                  | not_executed |
| 微博     | 已实现         | fixture E2E + 集成                       | restricted（/newlogin）            | 未重跑                                                        | not_executed |

`restricted` 表示平台主动阻断（登录、验证码、网络风险或限制路由），`not_executed` 表示人工验收未执行，`未观测` 表示本轮没有执行真实公网访问，`blocked` 表示访问被服务端阻断，四者不混用。rc.2 的完整记录见 [rc.2 验收记录](testing/acceptance-2026-12-11-v0.4.0-rc.2.md)。

## 权限范围

v0.8.0 和 v0.9.0-alpha.1 各声明 24 条主机规则。下表列出原六站，其中 RedNote 的两个主机只匹配 HTTPS，其他五站的 11 条规则同时匹配 HTTP 和 HTTPS。另 11 站各限一个 HTTPS 主机，详见[完整授权清单](../scripts/audit-manifest.mjs)。若升级时浏览器提示新增站点，请先逐项核对。

自 v0.3.0-rc.2 起，host 权限不再使用 `*://*.域名/*` 通配子域，而是逐平台声明实际存在用户网页的 origin。子域 API、CDN 与登录跳转域不在注入范围内。旧版本（v0.1.0-rc.1 至 v0.3.0-rc.1）授予的通配授权在浏览器语义上覆盖新的精确 origin，升级后无需重新授权，`permissions.contains` 与设置对账均按覆盖关系判断。

| 平台     | 保留的 match patterns                              | 不注入的域名（示例）                                                                       | 权限用途                                         | 兼容性影响                         |
| -------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------ | ---------------------------------- |
| 知乎     | `www.zhihu.com`、`zhuanlan.zhihu.com`              | `api.zhihu.com`（接口 XHR）、`static.zhihu.com`（静态资源）、视频 CDN                      | 在问题、回答、专栏页移除登录墙与广告，恢复复制   | 旧通配授权覆盖新范围，无需重新授权 |
| 小红书   | `www.xiaohongshu.com`                              | `edith.xiaohongshu.com`（接口）、`*.xhscdn.com`（CDN，本就未授权）                         | 笔记页登录容器、下载提示与复制恢复               | 同上                               |
| RedNote  | `rednote.com`、`www.rednote.com`                   | 任何子域 API、CDN、登录跳转与 Cookie 域（未声明）；不使用 `*://*.rednote.com/*`            | 笔记页登录容器、App 提示、推广与复制恢复         | 新站点，无旧授权                   |
| 抖音     | `www.douyin.com`                                   | `v.douyin.com`（短链跳转，最终落在 www 域）、接口域名                                      | 推荐页、搜索页与视频页的登录面板、广告、App 浮层 | 同上                               |
| Bilibili | `www`、`space`、`live`、`t`、`search.bilibili.com` | `api.bilibili.com`（接口 XHR）、`manga` / `member` / `game.bilibili.com` 等无规则子站      | 视频页、空间、直播、动态与搜索页的广告与登录弹窗 | 同上                               |
| 微博     | `weibo.com`、`s.weibo.com`                         | `card.weibo.com`（移动卡片页）、`passport.weibo.com`（SSO 跳转域，按 restricted 路径上报） | 首页信息流与搜索页的广告、登录弹窗、复制恢复     | 同上                               |

RedNote 的权限范围是 v0.4.0 新增，精确到两个 origin；它不继承小红书或其他平台的授权，也不使用通配子域。

收窄不改变任何已支持页面的行为：所有适配器规则的作用域名都在保留列表内。从 Chrome 扩展管理页按站点撤销访问时，收窄后的 origin 与旧通配授权都会触发相同的停用与恢复流程。

## 原六站的功能范围

v0.9.0-alpha.1 还可在知乎、抖音、Bilibili、TikTok 和 YouTube 启用[进度恢复](CONTINUITY.md)。该功能默认关闭，不能替代网站的播放授权。

| 平台     | 优先级 | 状态         | 访问判定 | 免登录遮罩 | 广告/推广 | App 提示 | 复制恢复 | 视频增强 | 推荐过滤 / 直播过滤 / 播放器偏好          |
| -------- | ------ | ------------ | -------- | ---------- | --------- | -------- | -------- | -------- | ----------------------------------------- |
| 知乎     | P0     | beta         | 是       | 是         | 是        | 是       | 是       | —        | 默认关闭 / — / —                          |
| 小红书   | P0     | beta         | 是       | 是         | 是        | 是       | 是       | —        | 默认关闭 / — / —                          |
| RedNote  | P0     | beta         | 是       | 是         | 是        | 是       | 是       | —        | 默认关闭 / — / —                          |
| 抖音     | P1     | experimental | 是       | 是         | 是        | 是       | —        | 是       | 默认关闭 / — / 默认开启（弹幕关、清屏开） |
| Bilibili | P1     | beta         | 是       | 是         | 是        | 是       | 是       | 是       | 默认关闭 / 默认开启 / —                   |
| 微博     | P2     | experimental | 是       | 是         | 是        | 是       | 是       | —        | 默认关闭 / — / —                          |

> `live` 与 `player` 是 rc.2 新增的独立开关，默认开启；`recommend`（非商业普通推荐过滤）仍默认关闭。直播过滤只作用于首页/推荐流与侧栏，不处理 `live.bilibili.com` 与播放器区域。

## 规则范围

规则来源、上游固定提交与许可证见 [v0.3.0 上游审计](research/UPSTREAM_AUDIT.md)、[v0.4.0 增量审计](research/UPSTREAM_AUDIT_V0.4.0.md) 与 [rc.2 增量审计](research/UPSTREAM_AUDIT_V0.4.0-RC.2.md)。所有规则只处理自身写入，站点在增强期间改写元素时以站点为准。

### 知乎

- 登录弹窗：`.signFlowModal`、`.signFlow-account`、`.signFlow-qrcode`，仅在具备登录语义时处理；用户主动登录时让行。
- 通用遮罩：`.Modal-backdrop` 仅在 `.signFlowModal` 存在且具备登录证据时处理；`.Modal-wrapper` 需自身或内部有登录语义，`[class*="Viewer"]` 例外。
- 登录引导横幅：`.LoginGuide`、`.TopstoryContent .LoginBanner`。
- App 引导：`.AppDownloadButton`、`.MobileAppHeader .OpenInAppButton` 及同类名。
- 广告：`[data-ad]`、`.Adblock`、`[data-ad-slot]`、`.QuestionAdBanner`、`.TopstoryItem--advertCard`、`.MHotFeedAd`、`.MBannerAd`、`.Pc-word`、`.Pc-word-new`、`.RelatedReadings-adItem`、`.RichText-Ecommerce`、`.RichText-MCNLinkCardContainer`、`div[data-type="ad"]`。
- 推广卡片：类名含 `Advert` / `sponsored` / `Commercial` 且文本包含「广告」「推广」「赞助」「品牌合作」；正文与播放器受保护。
- 正文复制：`.RichText`、`.Post-RichText`。

### 小红书

- 登录容器：`.login-container`、`.login-modal`；遮罩 `.reds-mask`、`.login-mask` 仅在登录容器存在且具备登录证据时处理。
- 登录/风控错误页：`/website-login/error` 等路径与风险提示只提供判断依据。是否显示受限说明还取决于内容和原生操作入口。
- App 提示：`.download-app`、`.open-app`、`.download-btn` 及同类名。
- 推广笔记：类名含 `sponsored` / `commercial` / `note-ad` 且文本包含推广标识；笔记正文受保护。
- 正文复制：`.note-content`、`.note-text`、`.note-detail .desc`、`.note-scroller .desc`；不再处理任意 `.desc`。

### RedNote

RedNote 使用独立 `SiteId`、独立适配器与独立 GateProfile；它与小红书共享探针实现，但不共享登录容器、路由或规则常量。

- 登录容器：`.login-container`、`.login-modal`；遮罩 `.reds-mask`、`.login-mask` 仅在登录容器存在且具备登录证据时处理。
- 登录/风控错误页：`/login`、`/website-login` 等路径按限制路由判定；验证码容器 `#redcaptcha` 与风控容器 `.access-modal` 只用于说明，不隐藏、不绕过。
- App 提示：`.open-app-btn`、`.download-app`、`[class*="open-app"]`。
- 推广笔记：类名含 `sponsored` / `commercial` / `note-ad` 且文本包含推广标识；笔记正文受保护。
- 正文复制：`.note-content`、`.note-text`、`.note-detail .desc`。
- 内容探针：笔记文本 ≥ 20 字或已解码图片 ≥ 1；信息流有效卡片 ≥ 2。
- 真实公网：v0.4.0 当时未执行公网检查，`live` 为未观测；自动化只达到 fixture 级证据。

### 抖音

- 登录面板：`#login-panel`、`.login-mask`、`[class*="login-panel"]`；播放器与视频信息受保护。
- 侧栏广告 iframe：`#videoSideBar iframe`。
- 信息流/搜索广告：`[data-e2e="feed-ad"]`、`[data-e2e="search-ad"]`。
- App 与视频浮层：`.download-app` / `.open-app` 类名，以及 `[class*="video-app-download"]`、`[class*="app-guide"]`。
- 不修改视频流、登录状态或平台鉴权。

### Bilibili

- 登录弹窗与迷你登录：`.bili-mini-mask`、`.bili-mini-login`、`.bili-mini-login-card`、`.login-panel`、`.login-panel-popover`。
- 广告：`.ad-report`、`[class*="ad-report"]`、`.bili-video-card.is-ad`、`.ad-e1`、`.ad-f`、`.adcard-content`、`.bili-dyn-ads`、`.video-page-game-card-small`、`.eva-banner`、`.gg-floor-module`、`.index-promote`。
- 第三方跟踪运营卡：`.operate-card[data-target-url*=".miaozhen."]`、`.operate-card[data-target-url*="doubleclick."]`。
- App 下载入口与播放器周边 App 引导浮层。
- 保留播放器、弹幕、字幕、音量与全屏；不触碰大会员与付费内容。
- 专栏与视频简介支持复制恢复。

### 微博

- 登录弹窗：`#pl_login_form`、`.login-popup`、`.layer_login`、`[class*="loginLayer"]`；`/newlogin` 等限制路由仍保留可用的原生登录表单。
- 结构化广告：`[action-type="feed_list_ad"]`、`[adid]`、`[mark="ads"]`、`.wb-ad`、`div[feedtype="ad"]`、`div[ad-data]`、`.con_ad`、`.UG_bn_a`、`.pic_ad`、`a[action-type="realtimehot_ad"]`、`.wbpro-ad-tag`。
- App 提示：`[class*="app-download"]`、`.m-app-download`、`[class*="openApp"]`。
- 正文复制：`.detail_wbtext`、`.WB_text`、`.weibo-text`；信息流正文受保护。
- 推荐流过滤默认关闭。

## 已知限制

- 平台改版会导致选择器失效。规则带有置信度与副作用说明，低置信度规则不会执行；零命中不视为失败。
- 部分广告由服务端直接返回且没有稳定标识，只能基于明确标记或文案过滤，可能漏过。
- 静态过滤列表中的选择器可能被站点复用到正常内容；Wumen 通过登录证据、命中上限与正文/播放器保护降低误伤，但不能覆盖所有页面变体。
- 登录遮罩移除仅影响前端展示，不能替代服务端鉴权，也不改变账号可访问的内容。
- 不处理验证码、付费墙、DRM、地区限制或年龄限制；这些情况由 Gate Intelligence 识别并如实说明，不尝试绕过。
- v0.3.0 对知乎、小红书、抖音、微博的未登录公网观测被阻断，相关规则只有 fixture 与自动化证据，不能写成真实平台人工通过。
- RedNote 在 v0.4.0 未执行真实公网 smoke；其 `live` 为未观测，`manual` 为未执行。
- v0.4.0 没有重跑五个既有平台的公网 smoke；v0.3.0 的观测与 rc.2 局部观察分列记录，不能当作 v0.4.0 通过证据。
- `all_frames: false`，跨域 iframe 内的限制不参与判定。

## 新增站点

新增前先确认站点采用独立适配器还是共用提示处理。后者由 [social-sites.ts](../src/shared/social-sites.ts) 定义站点标识和公开内容依据，适配器工厂按 `semanticPrompts` 选择共享实现。两类站点都要核对[站点评级](../scripts/site-support.json)、权限范围、保护条件和测试覆盖。

新增独立适配器时需要完成以下工作。

1. 在 `src/shared/sites.ts` 注册域名与精确 host 权限范围。
2. 在 `src/shared/types.ts` 增加 `SiteId`。
3. 在 `src/adapters/` 新建适配器与声明式规则。
4. 在 `src/adapters/gates.ts` 增加独立 `GateProfile`（选择器、限制路由、登录容器、关闭控件与内容探针）。
5. 在 `src/adapters/index.ts` 注册。
6. 添加单元/集成测试与 fixture；在 `scripts/audit-manifest.mjs` 与 E2E 路由中同步 origin。
7. 记录规则来源、置信度、上游固定提交与副作用。
8. 更新本文档和 `CHANGELOG.md`。新增来源另写对应版本的增量审计，保留旧版结论。

不得为新增站点扩大 `<all_urls>` 或追加与功能无关的权限；不得复用其他站点的登录容器或路由来冒充独立适配。

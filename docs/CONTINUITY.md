# Wumen 0.9.0 · Continuity

**Browse freely, sign in by choice. 自由浏览，自愿登录。**

## 使用指南

在支持的公开页面打开扩展，顶部开关只影响当前站点，底部开关暂停或恢复整个扩展。要登录，直接使用站点的原生登录按钮。账号输入框、支付、验证、地区和会员限制都应保留。页面恢复公开内容后，扩展按新页面重新判断。

在 [v0.9.0-alpha.1](https://github.com/styayur/wumen/releases/tag/v0.9.0-alpha.1) 的 **i → 功能开关** 中，可为抖音、Bilibili、TikTok、YouTube 和知乎开启「保持播放与阅读进度」。升级后该项默认关闭，原有抖音清屏与弹幕偏好仍单独控制。站点重建播放器时，扩展只对能够确认是同一媒体的单个播放器尝试恢复。多视频、画中画、全屏、受限内容或刚发生用户操作时会让行。它不会主动取消静音或提高音量。

在 **i → 诊断** 查看当前页面及各区域。作品已显示而分页要求登录时，已有作品继续保留，下一页由站点处理。没有显示内容可能是加载慢、列表为空或布局变化，不能单凭空白判断需要登录。关闭功能或暂停站点可停止增强。暂停会撤销仍由扩展持有的页面标记。平台处理过的原生点击无法撤回。

## User guide

The top switch pauses the current site. The bottom switch pauses the extension everywhere without resetting individual choices. Use the site's own sign-in controls. Account forms, verification, subscriptions and geographic limits remain under site control.

In [v0.9.0-alpha.1](https://github.com/styayur/wumen/releases/tag/v0.9.0-alpha.1), visit Zhihu, Bilibili, Douyin, TikTok or YouTube. Open **i → Features** to enable **Keep playback and reading position** for that site. Recovery uses only the current page’s memory and stops when you navigate away. It starts off, including after an upgrade. Douyin clear-screen and danmaku settings stay separate. A single replacement player must match the old media before Wumen can recover a reset position. Newer user choices, fullscreen, picture-in-picture, multiple players and access checks take priority. The extension never increases volume or unmutes a video.

Open **i → Diagnostics** to inspect the current page and its regions. If the next page requires an account, the visible works remain available. A blank list alone cannot establish a login requirement. Turn off continuity or pause the site to stop enhancements. Pausing removes changes still owned by Wumen. A native click already handled by the site cannot be undone.

## 页面与能力

| 类型             | 页面范围和证据                                                                                        | 让行条件                                                   |
| ---------------- | ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| 抖音短视频       | 首页、推荐、精选、弹层和视频详情分开观察。检查活动视频、作者、描述、评论和推荐。                      | 作者页的装饰视频、预载视频和直播不证明当前作品可播放。     |
| 作者、搜索与图文 | 作者与作品分开，搜索限定结果卡片，图文使用正文或已解码图片。                                          | 作品数、空挂载点、未解码图片均不能证明加载完成。           |
| 长视频与直播     | Bilibili、YouTube 使用明确播放器。直播只观察已授权页面。                                              | 不扩大到 live.douyin.com，不处理 DRM、广告播放或直播进度。 |
| 问答、文章和社交 | 知乎与 Bilibili 文章支持局部重建后的阅读恢复。TikTok 支持可确认的单一播放器。其余站点保留已审核规则。 | 登录选择、验证、输入、焦点和用户最新滚动优先。             |

| 状态           | 含义和处理                                                   |
| -------------- | ------------------------------------------------------------ |
| AVAILABLE      | 关键区域有可见证据。播放器需有可用帧。                       |
| PARTIAL        | 已有内容与局部失败或真实限制并存，或只显示作者等部分信息。   |
| LOGIN_REQUIRED | 登录路由、强制面板或明确的局部登录要求。由网站继续处理。     |
| LOADING        | 页面尚未加载完毕、区域繁忙或媒体正在加载。                   |
| EMPTY          | 在相应区域发现明确的空态提示。                               |
| LOAD_FAILED    | 区域报错或媒体报告错误。保留原生重试控件。                   |
| LAYOUT_CHANGED | 页面主体已渲染且有结构和文本，但预期区域缺失。这是排查线索。 |
| UNKNOWN        | 缺乏可靠证据。保持原生交互。                                 |

## Implementation and limits

[Page plans](../src/core/page-context/capabilities.ts) combine site capabilities and route type. Context discovery limits active features to visible surfaces where possible. [Regional diagnostics](../src/core/content/index.ts) examine a bounded number of candidates on request. They export status tokens only. The incremental gate retains its four internal probe levels for compatibility. Its legacy empty probe means missing evidence and cannot prove the user-facing EMPTY state. Local protection checks apply before a DOM transaction or native close. A native close is tried once per container per episode. Repeated actions remain bounded by the gate budget.

[Continuity](../src/core/continuity/index.ts) owns one route-scoped snapshot and weak references. Source and position are compared in memory and never added to diagnostics or settings. Scrolling and playback recovery stop on a route change. The browser handles cross-page history restoration. An automatic resume requires the observed dismissal itself to interrupt the same playing video synchronously. No retry follows a rejected play.

## 验收与发行说明

0.9.0 仍须完成常规验收。17 个站点继续保持 4 个 Beta 和 13 个 Experimental。未增加访问来源、扩展权限、远程规则或运行时依赖。登录选择保护与部分区域识别仍依赖站点结构。新样式使用现有 Preact 和本地 CSS。

The 0.9.0 release remains subject to [the normal acceptance procedure](ACCEPTANCE.md). No Stable site promotion or signed-in result is implied by automated evidence. The 0.8.0 exception has expired. See the [independent implementation review](research/CONTINUITY.md) and [test guide](TESTING.md).

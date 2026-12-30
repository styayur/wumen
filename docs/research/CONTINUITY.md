# Continuity 设计研究与独立实现对照

2026-12-30 UTC 核对 [margbug01/MyDouyin 固定快照][snapshot] `a5d903455dc38e27b69a3eed75770f7507faf189`、[Apache-2.0 许可证][license]和 [NOTICE][notice]。下表均指该快照或它的历史提交。仅阅读源文件、测试、问题记录与补丁，未运行该客户端，也未引入其代码、测试数据、规则、图标或依赖。

## Wumen 基线与适用范围

[主线 52c39e2 的内容探针](https://github.com/styayur/wumen/blob/52c39e2e103522ed9e1077e66ac5e3ade63a262b/src/adapters/gates.ts#L438-L501) 能识别作者、信息流和视频路径，但三者都用播放器和视频描述判断可用性。作者页即便已显示公开作品，也可能缺少这两个信号。反过来，常驻后台的视频也可能掩盖当前列表的失败。[页面上下文](https://github.com/styayur/wumen/blob/52c39e2e103522ed9e1077e66ac5e3ade63a262b/src/core/page-context/index.ts#L62-L74) 与探针对首页带播放弹层的路由还有不同解释。

MyDouyin 能区分具体请求的失败原因。Wumen 只能观察已获权限的页面和用户交互。以下给出独立实现与回归设计，实际支持范围以 Wumen 测试、实站观察和[站点等级](../SITE_SUPPORT.md)为准。文中的上游测试、客户端发布记录都不能用作 Wumen 验收回执。

## 作者主页案例

1. [#1459][issue-1459] 最初报告 Android 只显示 18 条作品。[ea520aec] 处理翻页期间关注作者造成的状态竞态，补上已加载数量和错误反馈。用户在 [0.4.14 回访][report]仍只能看到 90 条中的 20 条，反复重载结果相同。
2. [74f52005] 纠正将后续页拒绝误作正常结束的判断。提交也记录了 iOS 测试中失败重排引发的重复加载。[页面控制器][creator]将失败标记保留到用户重新拖动，避免渲染再次触发同一请求。维护者在提交中明确限定了匿名验证范围。
3. [d433b8cc] 补充首屏分支。即使作者资料请求成功，作品区域仍能独立显示失败或登录要求。[两组回归测试][test-1459]分别验证同一分页位置在可访问后继续、首屏加载失败与需要登录和真实空列表的区分。
4. [0.4.15 发布说明回复][v415]之后，用户仍反馈[站点要求验证][verify]。Wumen 应保留真实验证和原生登录入口。作品总数与列表长短的差异本身不足以证明需要登录、列表已空或实际已到末尾。

## 逐项借鉴矩阵

| 领域与来源                                                                           | 上游行为                                                                     | Wumen 的适用性与独立方案                                                                                                                                                                           |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 模式注册 · [mode.go][go-mode]、[抖音入口][go-init]                                   | 构造器分站注册，首次使用时创建，失败不缓存，重置时关闭                       | 复用站点适配器与页面生命周期。只为匹配页面启用相应能力，导航和暂停时释放资源。                                                                                                                     |
| 能力声明 · [Go 接口][go-api]、[ModeRegistry.swift][registry]、[未知模式][unknown]    | 将内容、布局、播放器和能力分开表达，内建描述优先，未加载与已加载空集合可区分 | 将站点、页面类型、功能组合成本地声明。未知页面保守处理，设置开关、访问权限和成熟度分别判断。无需动态插件。                                                                                         |
| 游客体验 · [Feed][feed]、[错误模型][error]                                           | 推荐、精选、作者、关注与历史各有条件，登录和重试的语义不同                   | 区分非必要邀请、局部要求和整页限制。用户主动登录、验证码、风控与付费提示保留原样。                                                                                                                 |
| 作者与作品 · [authorFeed][author]、[测试][test-1459]                                 | 作者资料、直播、作品和错误分开返回                                           | 作者可见时独立判断作品。只有明确空态才给出 `EMPTY`，明确加载错误标为 `LOAD_FAILED`，无作品节点时保守判断。                                                                                         |
| 分页 · [cursorPages][cursor]、[91f381d3]、[断网后重试测试][paging-failure]           | 下一页失败仍保留当前位置，正常结束另行处理                                   | 仅报告页面已展示的分页状态，保留前页和原生重试。站点自然追加后重查，扩展不请求下一页、不代点按钮。                                                                                                 |
| 搜索 · [SearchMulti][search]、[bef4daf7]、[分段测试][test-1690]、[局部失败测试][aux] | 视频可以先展示，作者和直播晚到或失败不抹除视频结果                           | 按区域判断已显示的结果和加载提示。不能用整个页面的首个视频或延迟列表推断全部搜索结果。                                                                                                             |
| 评论 · [Comments][comments]、[PR #219][pr-219]、[57af2a1f]                           | 评论、回复和视频分离，分页出错后保留用户重试入口                             | 登录才能评论不等于登录才能观看。保留原生表单、焦点和错误反馈，不触发自动加载。                                                                                                                     |
| 推荐与广告 · [feedCards][filter]、[2aa61195]                                         | 推荐、精选和用户主动查询的内容适用不同过滤条件                               | 仅在规则范围内依赖明确广告标记，避免匹配正文关键词、作者作品容器和活动播放器。                                                                                                                     |
| 图文 · [3f7f0e2c]、[PR #104][pr-104]、[2af5a973]                                     | 用户翻过的图片有独立位置，离开时清理不再需要的缓存                           | 图文以可见图片与正文为依据，保留站点轮播选择。离开时释放节点引用，不预取或保存图片。                                                                                                               |
| 多播放器 · [FeedPlayerPool.swift][pool]、[回收路径][release]                         | 活动与邻近播放器有清晰的归属，切换时分别处理                                 | 只对能唯一确定的当前媒体考虑恢复。预加载、来源变更或并发播放时让行，避免控制其他播放器。                                                                                                           |
| 倍速 · [#1735][issue-1735]、[e0d27bc2]、[作品身份][rate]                             | 单作品选择与默认值、临时加速分开                                             | 既有显式偏好与短时恢复分别处理。用户更新后的暂停、音量、静音或倍速优先，不因组件重建改写全局设置。                                                                                                 |
| 直播 · [PR #125][pr-125]、[f9c5fcac]                                                 | 区分无画面、主动暂停和后台窗口                                               | 只借鉴暂停与可见性保护。不重连、切流或跳转直播时间轴。[现有权限](https://github.com/styayur/wumen/blob/52c39e2e103522ed9e1077e66ac5e3ade63a262b/src/shared/sites.ts#L32-L44)未覆盖独立直播子域名。 |
| 沉浸与全屏 · [PR #148][pr-148]、[47b7879c]、[PR #287][pr-287]、[600d9030]            | 显式选择沉浸模式，分离播放器释放与系统窗口全屏                               | 尊重原生控件与用户选择。关闭邀请或挂载新播放器时不强制切换全屏、沉浸或光标状态。                                                                                                                   |
| 焦点与快捷键 · [#1222][issue-1222]、[78d6a683]                                       | 按当前焦点能否输入判断快捷键归属，避免漏列输入框                             | 编辑和登录期间不抢焦点、不阻止快捷键。输入框、可编辑区域和对话框都应作为反例。                                                                                                                     |
| 返回与阅读位置 · [#1418][issue-1418]、[42d86324]、[d7731910]、[56ab9e29]             | 先写频道位置丢失测试，再按频道恢复位置，进一步以可见卡片为锚点               | 在同一页面上下文中短时保护阅读位置。浏览器已有恢复、新滚动、内容身份不确定时让行。                                                                                                                 |
| 隐私边界 · [推荐去重记录][seen]、[模式接口][go-api]                                  | 客户端可跨运行保存已展示作品，负责账号与媒体会话                             | 不沿用此设计。禁止持久化观看记录、接管登录、访问私有接口、修改请求与响应、加载远程代码或处理媒体解密。                                                                                             |

## Wumen 回归设计

| 输入序列                                                     | 应检查的结果                                                                                    |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| 作者资料先到，作品仍在加载，随后显示空态或失败提示           | 资料保持 `AVAILABLE`。作品先为 `LOADING`，按后续明确信号进入 `EMPTY` 或 `LOAD_FAILED`。         |
| 公开作品已显示，分页要求登录，用户通过原生入口后站点继续追加 | 已加载作品保持可用，分页局部为 `LOGIN_REQUIRED`，页面为 `PARTIAL`。新内容到达后清除过期诊断。   |
| 页面出现空壳、隐藏旧节点或短暂替换容器                       | 缺少可靠证据时为 `UNKNOWN`。只有可核对的结构变化才报告 `LAYOUT_CHANGED`，不据此关闭或隐藏内容。 |
| 同一提示反复挂载，用户转入登录、切换作品或按下暂停           | 验证关闭次数有界，旧页面回调失效，主动操作与原生焦点保持，退出后无残留监听。                    |

这些序列可用独立构造的脱敏 DOM 重放。真实网页是否出现同类结构、扩展是否正确让行、登录后是否自然续接，需要分别保留对应环境的证据。

[snapshot]: https://github.com/margbug01/MyDouyin/tree/a5d903455dc38e27b69a3eed75770f7507faf189
[license]: https://github.com/margbug01/MyDouyin/blob/a5d903455dc38e27b69a3eed75770f7507faf189/LICENSE
[notice]: https://github.com/margbug01/MyDouyin/blob/a5d903455dc38e27b69a3eed75770f7507faf189/NOTICE
[go-mode]: https://github.com/margbug01/MyDouyin/blob/a5d903455dc38e27b69a3eed75770f7507faf189/internal/core/mode.go#L274-L333
[go-init]: https://github.com/margbug01/MyDouyin/blob/a5d903455dc38e27b69a3eed75770f7507faf189/internal/core/mode_douyin.go#L30-L40
[go-api]: https://github.com/margbug01/MyDouyin/blob/a5d903455dc38e27b69a3eed75770f7507faf189/internal/core/mode.go#L13-L65
[registry]: https://github.com/margbug01/MyDouyin/blob/a5d903455dc38e27b69a3eed75770f7507faf189/ios/MyDouyin/Core/ModeRegistry.swift#L145-L200
[unknown]: https://github.com/margbug01/MyDouyin/blob/a5d903455dc38e27b69a3eed75770f7507faf189/ios/MyDouyin/Core/ModeRegistry.swift#L243-L305
[feed]: https://github.com/margbug01/MyDouyin/blob/a5d903455dc38e27b69a3eed75770f7507faf189/internal/core/mode_douyin.go#L341-L398
[seen]: https://github.com/margbug01/MyDouyin/blob/a5d903455dc38e27b69a3eed75770f7507faf189/internal/core/mode_douyin.go#L489-L526
[filter]: https://github.com/margbug01/MyDouyin/blob/a5d903455dc38e27b69a3eed75770f7507faf189/internal/core/mode_douyin.go#L528-L555
[author]: https://github.com/margbug01/MyDouyin/blob/a5d903455dc38e27b69a3eed75770f7507faf189/internal/core/mode_douyin.go#L1095-L1185
[cursor]: https://github.com/margbug01/MyDouyin/blob/a5d903455dc38e27b69a3eed75770f7507faf189/internal/core/mode_douyin.go#L2423-L2512
[paging-failure]: https://github.com/margbug01/MyDouyin/blob/a5d903455dc38e27b69a3eed75770f7507faf189/internal/core/mode_douyin_test.go#L28-L52
[test-1459]: https://github.com/margbug01/MyDouyin/blob/a5d903455dc38e27b69a3eed75770f7507faf189/internal/core/mode_douyin_1459_test.go#L32-L70
[creator]: https://github.com/margbug01/MyDouyin/blob/a5d903455dc38e27b69a3eed75770f7507faf189/ios/MyDouyin/Features/Detail/CreatorProfileViewController.swift#L830-L854
[search]: https://github.com/margbug01/MyDouyin/blob/a5d903455dc38e27b69a3eed75770f7507faf189/internal/core/mode_douyin.go#L846-L924
[test-1690]: https://github.com/margbug01/MyDouyin/blob/a5d903455dc38e27b69a3eed75770f7507faf189/internal/core/mode_douyin_search_1690_test.go
[aux]: https://github.com/margbug01/MyDouyin/blob/a5d903455dc38e27b69a3eed75770f7507faf189/internal/core/mode_douyin_test.go#L655-L680
[comments]: https://github.com/margbug01/MyDouyin/blob/a5d903455dc38e27b69a3eed75770f7507faf189/internal/core/mode_douyin.go#L1522-L1551
[error]: https://github.com/margbug01/MyDouyin/blob/a5d903455dc38e27b69a3eed75770f7507faf189/internal/core/errors.go#L13-L30
[pool]: https://github.com/margbug01/MyDouyin/blob/a5d903455dc38e27b69a3eed75770f7507faf189/ios/MyDouyin/Features/Players/FeedPlayerPool.swift#L119-L195
[rate]: https://github.com/margbug01/MyDouyin/blob/a5d903455dc38e27b69a3eed75770f7507faf189/ios/MyDouyin/Features/Players/FeedPlayerPool.swift#L51-L61
[release]: https://github.com/margbug01/MyDouyin/blob/a5d903455dc38e27b69a3eed75770f7507faf189/ios/MyDouyin/Features/Players/FeedPlayerPool.swift#L241-L283
[report]: https://github.com/margbug01/MyDouyin/issues/1459#issuecomment-8023161704
[v415]: https://github.com/margbug01/MyDouyin/issues/1459#issuecomment-8036072173
[verify]: https://github.com/margbug01/MyDouyin/issues/1459#issuecomment-8053743872
[issue-1459]: https://github.com/margbug01/MyDouyin/issues/1459
[ea520aec]: https://github.com/margbug01/MyDouyin/commit/ea520aeccdbd7d49514fb16691e183f5be92ac9b
[74f52005]: https://github.com/margbug01/MyDouyin/commit/74f520052219bcfc51d390a775ebb54a8f89f54e
[d433b8cc]: https://github.com/margbug01/MyDouyin/commit/d433b8cceffc0815c7244da96b6ab744e4af87a9
[91f381d3]: https://github.com/margbug01/MyDouyin/commit/91f381d32d47d42ce1117467fb5669b6cb39b3c2
[bef4daf7]: https://github.com/margbug01/MyDouyin/commit/bef4daf7e0b464659d379f82b67670906cf20507
[57af2a1f]: https://github.com/margbug01/MyDouyin/commit/57af2a1fe59546e12b78c32eaaa1e30b0e8c27fb
[3f7f0e2c]: https://github.com/margbug01/MyDouyin/commit/3f7f0e2c4983b28bdbbbb661a04928681f4381c8
[2aa61195]: https://github.com/margbug01/MyDouyin/commit/2aa611951b8b0f22e9d6dde8fbaa6be980f092db
[e0d27bc2]: https://github.com/margbug01/MyDouyin/commit/e0d27bc2e55cf232698e86247679a7062ab082db
[f9c5fcac]: https://github.com/margbug01/MyDouyin/commit/f9c5fcacfc51c4cb0af7d9a4bb6e27fff9dadefd
[600d9030]: https://github.com/margbug01/MyDouyin/commit/600d9030b1498a3d7104a048826d065cc94d13ea
[78d6a683]: https://github.com/margbug01/MyDouyin/commit/78d6a6831a938d62e2f253f93f4cfbab573d93fc
[47b7879c]: https://github.com/margbug01/MyDouyin/commit/47b7879c19e2273161097e93c822381040c750cc
[42d86324]: https://github.com/margbug01/MyDouyin/commit/42d86324beda40344340993aa4bc04f1a9e95daa
[d7731910]: https://github.com/margbug01/MyDouyin/commit/d7731910c83f3d63d30007e96c612e529701c09f
[56ab9e29]: https://github.com/margbug01/MyDouyin/commit/56ab9e29bf4cf0583dc3851c2fd5cb13303a5f4e
[2af5a973]: https://github.com/margbug01/MyDouyin/commit/2af5a9730ba23a5af24f566f5f2caab28f847f76
[pr-219]: https://github.com/margbug01/MyDouyin/pull/219
[pr-125]: https://github.com/margbug01/MyDouyin/pull/125
[pr-148]: https://github.com/margbug01/MyDouyin/pull/148
[pr-287]: https://github.com/margbug01/MyDouyin/pull/287
[pr-104]: https://github.com/margbug01/MyDouyin/pull/104
[issue-1418]: https://github.com/margbug01/MyDouyin/issues/1418
[issue-1735]: https://github.com/margbug01/MyDouyin/issues/1735
[issue-1222]: https://github.com/margbug01/MyDouyin/issues/1222

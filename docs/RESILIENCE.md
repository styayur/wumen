# Resilience development preview · 韧性开发预览

The published alpha.3 archive covers six sites. The development build adds 11 experimental profiles. A healthy sample covers one browser session and one route. It does not establish complete site support or approval for release.

已发布的 alpha.3 覆盖原有六站。开发版新增 11 个实验性配置。健康状态描述单次匿名浏览的指定路径。网站可能按网络、时段、语言或实验分组返回不同页面。

## 实测范围

| 平台                          | 适配状态     | 本轮公开页面观测与限制                                                                                                                                             |
| ----------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Threads                       | Experimental | 在英文、简体中文、繁体中文和日文匿名样本中，首页欢迎弹窗和关联遮罩消失，可滚动及进入公开帖子。保留侧边栏登录入口。偏好设置不保证平台采用相同配色。                 |
| Instagram                     | Experimental | 首页为登录页。公开资料页可清理推广并滚动。点击 Reel 出现要求登录的提示时保留。日文和繁体中文页面会复用资料页推广容器，需重新判断。直接打开已有公开链接曾返回视频。 |
| Reddit                        | Experimental | 首页和社区入口返回 403，无真实治理证据。                                                                                                                           |
| 知乎                          | Beta         | 首页进入登录页，问题页返回 403。                                                                                                                                   |
| 小红书                        | Beta         | 网络安全限制阻断。                                                                                                                                                 |
| RedNote                       | Beta         | 可观察首页和信息流滚动，详情要求登录。                                                                                                                             |
| 抖音                          | Experimental | 返回验证码页面。                                                                                                                                                   |
| Bilibili                      | Beta         | 可观察首页、动态、搜索和视频页。播放切换未得到完整验证。                                                                                                           |
| 微博                          | Experimental | 部分请求返回带公开信息流的登录路径，搜索跨域。                                                                                                                     |
| X                             | Experimental | 公开账号请求发生网络错误。                                                                                                                                         |
| Facebook                      | Experimental | 公开资料页返回内容不一致，原生表单可能自动聚焦，优先保护输入。                                                                                                     |
| Pinterest                     | Experimental | 首页未取得公开 Pin 与推广同时出现的证据。                                                                                                                          |
| Quora                         | Experimental | 403 安全验证。                                                                                                                                                     |
| TikTok                        | Experimental | 探索页曾返回公开视频卡片，缺少稳定的弹窗对照。                                                                                                                     |
| LinkedIn                      | Experimental | 公开组织页仍有登录或应用推广，部分对话框包含受保护的表单。                                                                                                         |
| YouTube                       | Experimental | 首页仅有搜索引导，不能确认治理效果。                                                                                                                               |
| Medium                        | Experimental | 403 网络拦截。                                                                                                                                                     |
| Tumblr、Snapchat Web、Discord | 仅调查       | 分别观察到公开文章、浏览器不受支持、公开服务器目录。未加入权限清单。                                                                                               |

## 复核

- `pnpm build && pnpm audit:manifest` 生成生产配置的未签名开发构建并校验 24 条站点匹配规则和 3 项 API 权限。开发序号 `0.5.0.4` 用于与 alpha.3 的 `0.5.0.3` 对照。正式发行前必须单独确认升级顺序。
- `pnpm build:firefox` 生成 Firefox MV3 构建，声明不传输数据。Firefox Gecko ID 用于临时安装测试，尚未签名。
- 安装对应浏览器后运行 `node scripts/browser-smoke.mjs chromium chrome msedge firefox`。每个浏览器只使用临时配置，安装后检查双层遮罩、辅助技术可见性与链接命中，再卸载并重载。此项使用本地页面。
- `pnpm test:e2e` 会生成含测试消息的独立测试配置。完成后先运行 `pnpm build` 恢复生产配置，再运行 `node scripts/site-health.mjs`。可用站点 ID 筛选，如 `node scripts/site-health.mjs threads,instagram,reddit`。
- `PROBE_LOCALE` 和 `PROBE_THEME` 指定语言和色彩偏好。默认值为 `en-US` 和 `light`。仅在隔离环境显式设置 `LOCAL_SCREENSHOTS=1` 才保存匿名页面截图。GitHub Actions 不上传截图。
- 健康检查在同一标签页先停用、后启用，输出 `.cache/health/health.json` 和 `matrix.md`。固定入口、浏览器版本、脚本 SHA-256、可见控件数、命中计数和滚动证据可用于复查。当前仅对前三站尝试点击限定来源的公开帖子。其他站点不会因加载成功就得到 HEALTHY。
- 计划任务在默认分支每周二、五 UTC 04:17 运行。英文全站检查后，对 Threads 和 Instagram 追加简体中文、繁体中文和日文检查。按语言和配色分别读取同一分支上次成功任务的记录以延续最后健康时间。若证据丢失则显示空值。脚本只产生告警，缺少可重复验证的修复时不改规则、不自动合并、不发布。

| 状态       | 判据                                                                         |
| ---------- | ---------------------------------------------------------------------------- |
| HEALTHY    | 初始推广可见，启用后有治理命中，公开内容可交互，可滚动且实际点击进入公开详情 |
| DEGRADED   | 存在残留推广或内容仍被遮挡，需复核平台差异                                   |
| BROKEN     | 已发现公开内容且运行时报告错误或未启动                                       |
| BLOCKED    | HTTP、网络、验证页或详情登录要求阻断                                         |
| UNVERIFIED | 其余证据不足的情况，包括聚焦输入框、没有弹窗、无有效对照或未测导航           |

## 性能与参考项目

使用同一台机器和单独的未打包扩展目录运行 `node scripts/startup.mjs BASELINE_DIR CANDIDATE_DIR`。每个版本打开 20 个本地知乎样本页，记录导航开始至首个样式与首次隐藏的延迟。耗时包括浏览器加载和调度。另见[上游审计与本地对照](research/RESILIENCE.md)。

## 稳定发行门禁

当前没有可确认的登录态真实账号验收。不得导入用户个人配置、Cookie 或凭据。仍需获授权的登录测试环境和允许访问的公开站点样本。浏览器临时安装、模拟登录控件、CI 成功均不能替代真实验收。受限页面保持原状。

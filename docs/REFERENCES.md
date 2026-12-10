# 参考资料与来源

Wumen 的规则来自对公开页面行为的观察。以下项目与文档用于理解平台行为、DOM 结构与浏览器扩展能力。**未复制上述项目的源代码**；实现为独立编写的声明式选择器与通用规则引擎。

## 开源项目参考

| 项目                                                                            | 许可证             | 参考提交                                   | 参考内容                           | 使用方式               |
| ------------------------------------------------------------------------------- | ------------------ | ------------------------------------------ | ---------------------------------- | ---------------------- |
| [WhiteSevs/TamperMonkeyScript](https://github.com/WhiteSevs/TamperMonkeyScript) | GPL-3.0            | `d72ea4b6ad763137d5983f121de4301cd15e280a` | 知乎、小红书页面干扰元素与交互行为 | 仅行为观察，未复制代码 |
| [Bilibili-Evolved](https://github.com/the1812/Bilibili-Evolved)                 | MIT + 附加分发限制 | `5015359f58a994d83083f80c6e5c9dab9c17bbfd` | Bilibili 播放器周边元素与页面结构  | 仅行为观察，未复制代码 |
| [XIU2/UserScript](https://github.com/XIU2/UserScript)                           | GPL-3.0            | `8ef9d3eb59974a9341ebf1b76a5f655ad266ec23` | 通用页面清理思路                   | 仅行为观察，未复制代码 |
| [uBlock Origin](https://github.com/gorhill/uBlock)                              | GPL-3.0            | `d68bab052e417af44d656f99a4aff862efcf91b2` | 元素隐藏与过滤模型                 | 仅设计参考，未复制代码 |

许可证兼容性说明：

- Wumen 采用 AGPL-3.0-only。
- 上述 GPL-3.0 项目与本项目同为 copyleft，但本项目未包含其代码，因此不构成代码合并。
- Bilibili-Evolved 的附加分发限制不适用于本项目，因为未复制其代码或资源。
- 若未来需要直接复用上述代码，必须先完成许可证兼容性审查并更新本文档与 `THIRD_PARTY_LICENSES.md`。

## 平台与浏览器文档

- Chrome Extensions：Manifest V3、`optional_host_permissions`、`scripting.registerContentScripts`、`permissions` API、`storage` API。
  - https://developer.chrome.com/docs/extensions/reference/manifest
  - https://developer.chrome.com/docs/extensions/reference/api/permissions
  - https://developer.chrome.com/docs/extensions/reference/api/scripting
- WXT：https://wxt.dev/
- Preact：https://preactjs.com/
- Playwright：https://playwright.dev/
- Vitest：https://vitest.dev/

## 平台页面

规则依据以下公开页面的 DOM 行为观察（不包含登录后内容）：

- 知乎：https://www.zhihu.com/
- 小红书：https://www.xiaohongshu.com/
- 抖音：https://www.douyin.com/
- Bilibili：https://www.bilibili.com/
- 微博：https://weibo.com/

平台页面结构会变化。规则中的 `source` 字段记录观察时间，当前为 `Wumen DOM observation 2026-12; public behavior reference only`。

## 合规边界

- 不伪造身份、Cookie 或登录状态。
- 不绕过会员、付费墙、DRM、验证码、年龄或地区限制。
- 不修改服务端请求或响应。
- 不收集、上传或出售用户数据。

# 参考资料与来源

Wumen 的规则来自对公开页面行为的观察，以及少量公开过滤列表中的明确选择器。完整审计矩阵、源文件、固定提交与已知问题见 [v0.3.0 上游审计](research/UPSTREAM_AUDIT.md)；v0.4.0 的 RedNote 与 Gate Intelligence 增量见 [v0.4.0 上游审计](research/UPSTREAM_AUDIT_V0.4.0.md) 与 [Gate Intelligence 研究](research/GATE_INTELLIGENCE_RESEARCH.md)；v0.4.0-rc.2 的 Consent-O-Matic、WaterEast、Bilibili-Evolved 与 WhiteSevs 研究见 [rc.2 增量审计](research/UPSTREAM_AUDIT_V0.4.0-RC.2.md)。

**未复制上述项目的源代码。** 除明确标注为“选择器转换”的规则数据外，实现为独立编写的声明式选择器与通用规则引擎。无许可证项目只做行为研究。

v0.9.0 的 [Continuity 研究与独立实现对照](research/CONTINUITY.md) 跟踪 MyDouyin 的模式注册、游客分页、播放器生命周期及回归案例。该项目仅用于设计研究，Wumen 未引入其代码、规则、素材或运行时。

## 固定快照

| 项目                                                                            | 固定提交或版本                             | 许可证                                  | 参考内容                                     | 使用方式                          |
| ------------------------------------------------------------------------------- | ------------------------------------------ | --------------------------------------- | -------------------------------------------- | --------------------------------- |
| [margbug01/MyDouyin](https://github.com/margbug01/MyDouyin)                     | `a5d903455dc38e27b69a3eed75770f7507faf189` | Apache-2.0                              | 能力声明、作品分页、播放恢复与测试           | 仅参考设计，未复制代码或规则      |
| [XIU2/UserScript](https://github.com/XIU2/UserScript)                           | `8ef9d3eb59974a9341ebf1b76a5f655ad266ec23` | GPL-3.0                                 | 知乎登录弹窗检测与关闭                       | 行为参考，未复制代码              |
| [WhiteSevs/TamperMonkeyScript](https://github.com/WhiteSevs/TamperMonkeyScript) | `d72ea4b6ad763137d5983f121de4301cd15e280a` | GPL-3.0                                 | 抖音优化 / 小红书优化脚本的功能拆分与行为    | 设计 + 行为参考，未复制代码       |
| [the1812/Bilibili-Evolved](https://github.com/the1812/Bilibili-Evolved)         | `5015359f58a994d83083f80c6e5c9dab9c17bbfd` | MIT + 附加分发限制                      | 首页广告、直播推荐过滤、播放器与动态页结构   | 选择器转换 + 行为参考，未复制代码 |
| [cavi-au/Consent-O-Matic](https://github.com/cavi-au/Consent-O-Matic)           | `1.1.5`                                    | MIT                                     | Detector / Matcher / Action 分离与可撤消动作 | 架构参考，未复制代码              |
| [WaterEast RedNote remover](https://greasyfork.org/zh-CN/scripts/592542)        | `2.4.1`                                    | MIT                                     | RedNote 登录弹窗识别、正文保护与登录让行     | 行为参考，未复制代码              |
| [tiansh/yawf](https://github.com/tiansh/yawf)                                   | `4a179d8d37b50c5df93dc9cb21c2245501fed219` | 未声明许可证                            | 微博结构化广告字段                           | 仅行为参考，未复制代码或规则      |
| [AdguardTeam/AdguardFilters](https://github.com/AdguardTeam/AdguardFilters)     | `e842564e477355034374b62580f4f61ce9caa07e` | GPL-3.0                                 | 中文过滤列表中的明确广告选择器               | 选择器转换                        |
| [uBlockOrigin/uAssets](https://github.com/uBlockOrigin/uAssets)                 | `686a39b991c50f816a96776ca2e0bc8a4e6582d5` | GPL-3.0                                 | 固定快照规则审查                             | 已审查，无可安全转换条目          |
| [gorhill/uBlock](https://github.com/gorhill/uBlock)                             | `25949b66a46f3ffffe70986cf77c4f1d3529b8b3` | GPL-3.0                                 | 元素隐藏模型与低开销 DOM 观察                | 设计参考，未复制代码              |
| [easylist/easylistchina](https://github.com/easylist/easylistchina)             | `2cbb483c24dc2567783a7a97234a9c76c616003e` | CC BY-SA 3.0 / GPL-3.0（EasyList 条款） | 既有五个平台的少量明确广告选择器             | 选择器转换                        |

许可证兼容性说明：

- Wumen 采用 AGPL-3.0-only。
- GPL-3.0 项目与本项目同为 copyleft，但本项目未包含其源代码。
- Bilibili-Evolved 的 MIT 许可证附有再分发限制。上表区分了选择器转换、行为参考和源代码复用。Wumen 保留了选择器来源标注，未复制该项目的代码或资源。若扩大复用范围，必须先完成许可证审查。
- Consent-O-Matic（MIT）与 WaterEast RedNote 脚本（MIT）只作为架构/行为参考，未复制代码。
- yawf 无许可证，因此只观察行为，不复制代码、选择器或规则文本。
- EasyList China 采用 CC BY-SA 3.0 / GPL-3.0 双许可；转换后的选择器保留 `easylistchina@2cbb483` 来源标注，并在 [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) 中单独声明。若未来直接复用源代码，必须重新审查并更新本文档与第三方许可证清单。

## 平台与浏览器文档

- Chrome Extensions：Manifest V3、`host_permissions`、静态 `content_scripts`、`scripting`、`permissions`、`storage` API。
  - https://developer.chrome.com/docs/extensions/reference/manifest
  - https://developer.chrome.com/docs/extensions/reference/api/permissions
  - https://developer.chrome.com/docs/extensions/reference/api/scripting
- WXT：https://wxt.dev/
- Preact：https://preactjs.com/
- Playwright：https://playwright.dev/
- Vitest：https://vitest.dev/

## 原六站的页面来源

原六站规则依据以下公开页面的 DOM 行为观察（不包含登录后内容）。另 11 个实验站点的主机和公开内容依据见[站点配置](../src/shared/social-sites.ts)。

- 知乎：https://www.zhihu.com/
- 小红书：https://www.xiaohongshu.com/
- RedNote：https://www.rednote.com/
- 抖音：https://www.douyin.com/
- Bilibili：https://www.bilibili.com/
- 微博：https://weibo.com/

平台页面结构会变化。规则中的 `source` 字段记录观察时间或固定快照，当前包括 `wumen:observed:2026-12`、`easylistchina@2cbb483`、`adguard-cn@e842564` 与 `bilibili-evolved@5015359`。RedNote 规则全部为 `wumen:observed:2026-12`，未从过滤列表转换。

## 合规边界

- 不伪造身份、Cookie 或登录状态。
- 不绕过会员、付费墙、DRM、验证码、年龄或地区限制。
- 不修改服务端请求或响应。
- 不收集、上传或出售用户数据。

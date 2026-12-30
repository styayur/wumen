# 第三方许可证

Wumen 以 AGPL-3.0-only 发布。发行包只包含项目自身代码与下列运行时依赖。v0.4.0 未新增运行时依赖。

## 运行时依赖（打包进发行物）

### Preact 10.29.8

- 许可证：MIT
- 项目：https://github.com/preactjs/preact
- 用途：Popup 界面渲染
- 版权：Copyright (c) 2015-present Jason Miller

```text
MIT License

Copyright (c) 2015-present Jason Miller

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 开发依赖（不随发行包分发）

| 依赖                      | 许可证     | 用途           |
| ------------------------- | ---------- | -------------- |
| WXT                       | MIT        | 扩展构建框架   |
| Vite                      | MIT        | 构建工具       |
| TypeScript                | Apache-2.0 | 类型检查       |
| Vitest                    | MIT        | 单元/集成测试  |
| jsdom                     | MIT        | DOM 测试环境   |
| Playwright                | Apache-2.0 | E2E 测试       |
| ESLint、typescript-eslint | MIT        | 静态检查       |
| Prettier                  | MIT        | 代码格式化     |
| sharp                     | Apache-2.0 | 图标生成       |
| cross-env                 | MIT        | 跨平台环境变量 |
| globals、@eslint/js       | MIT        | ESLint 配置    |
| @types/node、@types/jsdom | MIT        | 类型声明       |

完整依赖树与版本见 `pnpm-lock.yaml`。

## 参考项目与规则来源

Wumen 未复制下列项目的源代码。部分规则选择器转换自公开过滤列表；它们在 `src/adapters/*/index.ts` 的 `source` 字段中保留固定快照标识。

| 项目                         | 许可证                                  | 固定提交     | 使用方式                                                   |
| ---------------------------- | --------------------------------------- | ------------ | ---------------------------------------------------------- |
| margbug01/MyDouyin           | Apache-2.0                              | `a5d903455d` | 仅参考能力声明、分页和播放恢复设计，未复制代码或规则       |
| WhiteSevs/TamperMonkeyScript | GPL-3.0                                 | `d72ea4b6ad` | 设计 + 行为参考：抖音/小红书优化脚本；未复制代码           |
| Bilibili-Evolved             | MIT + 附加分发限制                      | `5015359f58` | 选择器转换 + 行为参考；未复制代码或资源                    |
| Consent-O-Matic              | MIT                                     | `1.1.5`      | 架构参考：Detector/Matcher/Action 与可撤消动作；未复制代码 |
| WaterEast RedNote remover    | MIT                                     | `2.4.1`      | 行为参考：RedNote 登录弹窗与正文保护；未复制代码           |
| XIU2/UserScript              | GPL-3.0                                 | `8ef9d3eb59` | 行为参考：知乎登录弹窗检测；未复制代码                     |
| tiansh/yawf                  | 未声明许可证                            | `4a179d8d37` | 仅行为参考：结构化广告字段；未复制代码、选择器或规则文本   |
| AdguardTeam/AdguardFilters   | GPL-3.0                                 | `e842564e47` | 规则参考：中文站点明确广告选择器                           |
| uBlockOrigin/uAssets         | GPL-3.0                                 | `686a39b991` | 固定快照审查；未转换条目                                   |
| gorhill/uBlock               | GPL-3.0                                 | `25949b66a4` | 设计参考：元素隐藏与 DOM 观察；未复制代码                  |
| easylist/easylistchina       | CC BY-SA 3.0 / GPL-3.0（EasyList 条款） | `2cbb483c24` | 规则参考：既有五个平台的少量明确广告选择器                 |

RedNote 规则为独立观察（`wumen:observed:2026-12`），未从上述项目转换选择器，也未复制代码或规则文本。RedNote 的 GateProfile 与规则不附加新的第三方许可证义务。

### 规则数据的许可说明

- 从 EasyList China 转换的少量选择器保留来源标识。EasyList 项目条款为 CC BY-SA 3.0 或 GPL-3.0；相关规则数据不宣称为 Wumen 原创。
- AdGuard、uBlock Origin、uAssets、XIU2、WhiteSevs 为 GPL-3.0。Wumen 为 AGPL-3.0-only；项目未包含这些上游的源代码。
- Bilibili-Evolved 的 MIT 许可附带再分发限制。Wumen 未复制其代码或资源；若未来复用，必须重新审查。
- Consent-O-Matic 与 WaterEast RedNote 脚本为 MIT，仅作架构/行为参考，未复制代码。
- yawf 无许可证，因此不复制任何代码或规则文本，只做行为研究。
- 完整审计与源文件位置见 [docs/research/UPSTREAM_AUDIT.md](research/UPSTREAM_AUDIT.md)；v0.4.0 增量见 [docs/research/UPSTREAM_AUDIT_V0.4.0.md](research/UPSTREAM_AUDIT_V0.4.0.md)；rc.2 增量见 [docs/research/UPSTREAM_AUDIT_V0.4.0-RC.2.md](research/UPSTREAM_AUDIT_V0.4.0-RC.2.md)。

## 平台商标

知乎、小红书、RedNote、抖音、Bilibili、微博等名称与标识归各自权利人所有。本项目中仅用于说明兼容范围，不表示任何官方关联或背书。

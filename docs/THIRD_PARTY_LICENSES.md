# 第三方许可证

Wumen 以 AGPL-3.0-only 发布。发行包只包含项目自身代码与下列运行时依赖。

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

## 参考项目

规则来自公开页面行为观察，未复制第三方代码。参考项目与其许可证见 [REFERENCES.md](REFERENCES.md)。

- WhiteSevs/TamperMonkeyScript（GPL-3.0）
- Bilibili-Evolved（MIT + 附加分发限制）
- XIU2/UserScript（GPL-3.0）
- uBlock Origin（GPL-3.0）

若未来直接复用上述项目的代码或资源，必须在合并前完成许可证兼容性审查，并更新本文件。

## 平台商标

知乎、小红书、抖音、Bilibili、微博等名称与标识归各自权利人所有。本项目中仅用于说明兼容范围，不表示任何官方关联或背书。

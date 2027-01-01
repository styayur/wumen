# 贡献指南

感谢你关注 Wumen。提交前请确认改动符合项目边界：**只做前端体验增强，不伪造身份，不绕过服务端访问控制。**

## 开发环境

- Node.js >= 22.12.0
- pnpm 12（`packageManager` 已锁定版本）
- Chrome / Chromium >= 116

```sh
pnpm install --frozen-lockfile
pnpm dev            # WXT 开发模式
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm build
pnpm audit:manifest
```

E2E：

```sh
pnpm exec playwright install chromium
pnpm test:e2e
```

## 提交规范

使用 Conventional Commits：

```text
feat(zhihu): hide login guide banner
fix(bilibili): keep player when hiding app overlay
docs: clarify optional permissions
test: cover copy restoration on SPA navigation
chore(deps): bump wxt
```

一次提交只做一件事。不要在同一提交中混入无关格式化。

## 规则贡献要求

新增或修改规则时，PR 必须包含：

1. 目标页面（公开、未登录可访问）与观察日期。
2. 选择器依据：优先稳定的语义属性，避免仅依赖易变的哈希类名。
3. `confidence` 与 `sideEffects` 说明；误伤风险高的规则使用 `medium` 或 `low`。
4. 例外选择器（如正文容器同时使用 `.Modal-wrapper`）。
5. 单元/集成测试与 fixture；必要时补充 E2E。
6. 更新 `docs/SITE_SUPPORT.md` 与 `CHANGELOG.md`。
7. 若涉及访问限制判定，补充或更新 `GateProfile`、内容探针、分类/策略测试与 `docs/testing/GATE_TEST_MATRIX.md`。
8. 若新增站点，补充精确 host 权限、manifest 审计、E2E 路由与上游审计增量。

不得提交：

- 登录后的页面内容、Cookie、Token、账号数据或抓包。
- 绕过会员、付费墙、DRM、验证码、年龄或地区限制的规则。
- 远程加载的脚本、样式或规则。
- 与功能无关的权限扩展（尤其是 `<all_urls>`）。

## 代码要求

- TypeScript 严格模式，不引入 `any` 逃逸（测试中的类型桩除外）。
- DOM 修改必须可逆：使用实例作用域的 `data-wumen-*` 属性与自有样式节点，不要恢复全局选择器。
- 不新增网络请求、第三方统计、远程配置或云端判定。
- 诊断信息必须脱敏，不包含 query、hash、Cookie 或正文。
- Gate 判定不得仅凭单个 DOM 节点或通用文案；不得在证据不足时显示受限说明。
- Restricted View 必须保持单句、无装饰、无交互入口，并随暂停或内容恢复移除。
- 保持 Popup 极简：不使用卡片式仪表盘、阴影、渐变或常驻悬浮元素。

## 许可证

贡献即表示同意以 AGPL-3.0-only 授权。若引入第三方代码，必须先确认许可证兼容并更新 `docs/THIRD_PARTY_LICENSES.md`。

## 审查与发布

维护者会检查：

- 是否突破安全边界。
- 权限是否仍为最小集。
- 测试是否覆盖暂停/恢复与动态内容。
- 发行构建的 `manifest.json` 是否仅声明所需的三项扩展权限，以及 17 个适配器对应的 24 条主机匹配规则。核对静态 `content_scripts` 的作用域，确认发行包不含测试消息或无关域名。
- Gate 判定是否有单元/集成/E2E 证据，是否如实区分 `automated`、`live` 与 `manual`。

原有六个平台仍需匿名人工验收。支持等级、单次健康和工程检查单独记录，见 [Resilience](docs/RESILIENCE.md)。缺少必要验收时保留预发布状态。

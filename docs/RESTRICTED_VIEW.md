# Restricted View 受限说明页

Restricted View 是 Wumen 在「站点确实阻止访问、且内容确认为空」时显示的极简说明层。它不是错误页，不是登录替代品，也不是绕过手段。实现位于 `src/core/gate-intelligence/restricted-view.ts`，显示策略位于 `policy-engine.ts`。

## 何时显示

只有同时满足以下条件才会显示：

1. Gate 类型属于硬限制：`auth-required`、`captcha`、`risk-control`、`paywall`、`geo-restriction`。
2. 内容探针结果为 `empty`。
3. Gate 观测置信度为 `high`。

以下情况**不会**显示：

| 情况                        | 行为                                                                           |
| --------------------------- | ------------------------------------------------------------------------------ |
| 内容为 `ready` 或 `partial` | 视为可用，不覆盖页面                                                           |
| 内容为 `unknown`            | 证据不足，保持沉默                                                             |
| 只有低置信度选择器命中      | 分类为 `unknown`，不归因                                                       |
| 空页面没有任何平台限制证据  | 分类为 `none`，不提示                                                          |
| 用户主动点击登录            | 尊重用户意图，不显示                                                           |
| 功能开关关闭                | 不执行对应恢复或说明动作（硬限制说明不受功能开关影响，但仍需满足上述证据门禁） |
| 软登录且内容为空            | 先尝试原生关闭并重查，不直接显示                                               |

「验证码消失」「页面变白」「请求失败」都不等于内容可用，也不等于限制解除。只有探针确认内容可用或限制证据消失并连续两次求值后，说明层才会移除。

## 精确文案

中文（默认）：

| 键                       | 文案                                         |
| ------------------------ | -------------------------------------------- |
| `restrictedGuest`        | 该网站限制游客访问，当前内容无法加载。       |
| `restrictedAuthRequired` | 该网站要求登录后访问，当前内容无法加载。     |
| `restrictedCaptcha`      | 该网站要求完成安全验证，当前内容暂不可访问。 |
| `restrictedRiskControl`  | 该网站限制了当前访问，内容暂不可用。         |
| `restrictedPaywall`      | 该内容需要会员或付费权限，当前无法查看。     |
| `restrictedGeo`          | 该内容受地区访问限制，当前无法查看。         |

英文：

| Key                      | Text                                                                     |
| ------------------------ | ------------------------------------------------------------------------ |
| `restrictedGuest`        | This site restricts guest access, so the content cannot load.            |
| `restrictedAuthRequired` | This site requires sign-in before the content can load.                  |
| `restrictedCaptcha`      | This site requires a security check before the content can be viewed.    |
| `restrictedRiskControl`  | This site has limited the current access, so the content is unavailable. |
| `restrictedPaywall`      | This content requires a membership or paid access.                       |
| `restrictedGeo`          | This content is not available in your region.                            |

`unknown` 没有对应文案，也不会显示说明层。文案保持事实陈述，不推测用户身份、不指责站点、不提供「如何绕过」的建议。

## DOM 结构

```html
<div data-wumen-restricted="g1" id="wumen-restricted-g1" hidden>
  #shadow-root (open)
  <style>
    …
  </style>
  <p role="status" aria-live="polite">该网站要求登录后访问，当前内容无法加载。</p>
</div>
```

- 宿主节点追加到 `document.documentElement`，不在 `body` 内，避免被站点布局或清理逻辑影响。
- `data-wumen-restricted` 的值是控制器实例 ID（如 `g1`），用于唯一性与多实例隔离。
- Shadow Root 为 `open`，便于测试与调试；页面样式无法穿过 Shadow 边界装饰内部内容。
- 只有一个 `<p>`，带 `role="status"` 与 `aria-live="polite"`。
- 不包含按钮、链接、图标、Logo、菜单、错误码、卡片、边框、阴影、渐变或标语。
- 原页面 DOM 不会被删除、移动或改写；说明层只做视觉覆盖。

## 样式

宿主样式全部位于 Shadow Root 内：

```css
:host {
  all: initial;
  position: fixed;
  inset: 0;
  z-index: 2147483646;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #fafafa;
  color: #3f3f46;
  padding: 24px;
  text-align: center;
  font:
    400 16px/1.7 -apple-system,
    BlinkMacSystemFont,
    'Segoe UI',
    'PingFang SC',
    'Hiragino Sans GB',
    'Microsoft YaHei',
    sans-serif;
}
:host([hidden]) {
  display: none;
}
p {
  margin: 0;
  max-width: 32em;
  font: inherit;
  color: inherit;
}
::selection {
  background: transparent;
}
```

设计约束：

- `all: initial` 阻断页面继承样式。
- `position: fixed; inset: 0` 全屏居中。
- 浅灰背景 `#fafafa`、深灰文字 `#3f3f46`，不随站点主题变化。
- 单句最大宽度 `32em`，长句可换行。
- 不使用任何装饰性视觉元素。
- 选中高亮被移除，避免在说明层上产生额外交互痕迹；页面原有选择行为不受影响（说明层覆盖期间不可见）。

## 生命周期

| 操作                        | 行为                                                    |
| --------------------------- | ------------------------------------------------------- |
| `show(key)`                 | 首次创建宿主；若 key 变化则更新句子；移除 `hidden` 显示 |
| `hide()`                    | 移除宿主并清空引用；不触碰页面                          |
| `dispose()`                 | 等同于 `hide()`，由适配器销毁时调用                     |
| 内容恢复                    | 控制器调用 `hide(recovered=true)`，状态进入 `recovered` |
| Gate 类型变化               | 保持显示但更新句子（例如验证码 → 付费）                 |
| 连续两次 `none` / `unknown` | 隐藏说明层，回到 `observing`                            |
| SPA 路由变化                | `resetEpisode()` 隐藏说明层并重置恢复计数               |
| 暂停增强                    | 适配器 `dispose()` → 说明层移除，页面恢复原状           |
| 恢复增强                    | 重新创建适配器并求值；若限制仍成立则重新显示            |

### 唯一性与多实例

- 每个 `GateController` 拥有独立实例 ID。
- 创建前会移除同 ID 的残留宿主，防止重复渲染。
- 不同实例的宿主属性值不同，样式选择器只作用于自身属性值。
- 多个标签页、多个控制器互不覆盖；测试覆盖两个实例同时显示时各自的文案与隐藏行为。

## 可访问性

- `role="status"` 与 `aria-live="polite"` 让辅助技术以非打断方式读出说明。
- 说明层没有可聚焦控件，不劫持键盘焦点，不阻止页面滚动事件（覆盖层本身不监听交互）。
- 说明层是纯文本，不依赖颜色传达信息；对比度满足深灰字在浅灰底上的可读性。
- 不使用动画或闪烁。

## 恢复与暂停

- 说明层不是永久状态。内容恢复（`ready`/`partial`）时立即移除。
- 暂停站点时，适配器销毁会移除说明层，原页面完整恢复。
- 重新开启后，只有再次满足「硬限制 + 空内容 + 高置信度」时才显示，不会因为历史状态直接盖页。
- 撤销站点权限时与暂停相同：内容脚本销毁，说明层移除。

## 验证证据

自动化已覆盖：

- 单元测试：单实例创建、中文句子、类型切换更新、隐藏/销毁不触碰页面、实例隔离、样式边界、无装饰元素。
- Playwright E2E（真实 Chromium）：
  - RedNote 验证码 fixture：说明层可见，句子精确匹配；
  - computedStyle 验证 `position: fixed`、`inset: 0`、背景 `rgb(250, 250, 250)`、文字 `rgb(63, 63, 70)`；
  - Shadow Root 内只有一个 `<p>`，没有 `button`、`a`、`img`、`svg`；
  - 原页面正文节点仍存在；
  - 暂停后说明层消失，恢复后重新出现；
  - 风控 fixture 显示对应风控文案。

真实 RedNote 公网页面在 v0.4.0 本轮未执行人工或自动观测，因此 `live` 与 `manual` 均未完成。

## 非目标

- 不提供登录、注册、验证或付费入口。
- 不解释平台内部风控原因，不猜测封禁时长。
- 不提供绕过限制的步骤、链接或工具。
- 不替代平台自身的错误页或登录页。
- 不在证据不足时「占位」显示。

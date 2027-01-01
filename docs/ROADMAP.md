# 路线图

[v0.8.0](https://github.com/styayur/wumen/releases/tag/v0.8.0) 是稳定版，[v0.9.0-alpha.1](CONTINUITY.md) 供试用进度恢复与区域诊断。两版均有 17 个站点，4 个为 Beta，13 个为 Experimental。扩展的发行渠道与站点评级分开管理。

下列阶段保留原计划和当时的验收状态。未勾选项不代表当前完全没有实现。例如，Firefox 已提供临时安装包，商店签名和跨会话更新仍需另验。现行发行要求见文末。

## Phase 0：工程基础

- [x] Manifest V3 + WXT + TypeScript + Preact + pnpm。
- [x] 最小权限清单与按站点可选权限。
- [x] ESLint、Prettier、TypeScript 严格模式。
- [x] Vitest 单元/集成测试。
- [x] Playwright E2E 与 E2E 构建模式。
- [x] CI、CodeQL、依赖审计。

## Phase 1：v0.1.0 核心能力

- [x] 免登录遮罩处理（可逆）。
- [x] 广告、推广与 App 下载提示过滤。
- [x] 正文复制恢复。
- [x] 视频页 App 浮层隐藏（Bilibili、抖音）。
- [x] 推荐内容过滤（默认关闭）。
- [x] 知乎、小红书、抖音、Bilibili、微博适配器。
- [x] 极简 Popup 与 i 信息中心。
- [x] 本地设置、诊断脱敏、清除数据。
- [ ] 真实平台人工验收（P0 必须）。
- [ ] 根据验收修复规则并发布 v0.1.0 Stable。

## Phase 1.5：v0.2.0 可靠性与生命周期

- [x] 单平台权限撤销关闭全局增强并恢复所有已打开标签页。
- [x] 处理 Chrome 扩展管理页的外部撤销与重启后的状态修复。
- [x] ContentRuntime 监听器、定时器、WXT 上下文生命周期成对释放。
- [x] 双标签页、跨平台撤销、20 次暂停/恢复测试。
- [x] 平台验收四态模型（implementation / automated / live / manual）。
- [x] Bilibili 视频、搜索、评论区真实公网观测。
- [ ] P0 真实平台人工验收。

## Phase 2：v0.3.0 透明度与规则质量

- [x] 安装并授权后五个站点自动增强，无逐站点击与欢迎 UI。
- [x] 正式构建改为精确五站点静态内容脚本与 host 权限。
- [x] 设置 schema v2 与 v1 迁移，保留暂停和自定义功能。
- [x] Mutation ledger、站点所有权与可逆恢复。
- [x] 登录证据、命中上限、正文/播放器保护与动态降级。
- [x] 页面状态区分运行、暂停、缺权限、平台限制、适配器错误与不支持。
- [x] 固定提交上游审计、许可证核查与规则来源标注。
- [x] 压力测试与 v0.2 同环境性能对比。
- [x] 未登录公网 smoke 与 Bilibili `live: running` 观测。
- [ ] P0 真实平台匿名人工验收。
- [ ] 根据人工验收修复误伤并发布 Stable。

## Phase 2.5：v0.4.0 Gate Intelligence

- [x] 九种 Gate 类型与确定性分类器。
- [x] 脱敏证据（selector / text / route / content / interaction）。
- [x] 内容可用性探针（文本、图片、视频、卡片）与最强信号合并。
- [x] 策略门禁：硬限制 + 空内容 + 高置信度才显示说明。
- [x] Restricted View：Shadow DOM、单句、无装饰、可恢复。
- [x] 软登录原生关闭与延迟重查。
- [x] RedNote 独立适配与精确 host 权限。
- [x] Gate 单元/集成/E2E、压力测试与 15 分钟 soak。
- [ ] 六个平台（含 RedNote）真实公网 smoke 与人工验收。
- [ ] 根据人工验收调整阈值、文案与选择器。

## Phase 2.6：v0.5.0-alpha.1 Core Foundation

- [x] RuleSpec 与旧规则兼容、PageContext、ObserverHub 和页面资源作用域。
- [x] Bilibili 直播推荐和抖音播放器偏好接入共享观察，以局部变化为输入。
- [x] Gate 接入页面作用域，保留站点探针；访问保护作为规则执行的输入。
- [x] 通过候选质量门禁和下载复验，发布 alpha.1；真实站点人工验收另行记录。见 [alpha.1 验收记录](testing/acceptance-v0.5.0-alpha.1.md)。

### v0.5.0-alpha.2

- 为更多简单 DOM 规则建立候选索引，先证明保护与恢复等价，再移除对应的全文档回退。
- 区分 Gate 探针与规则查询的实际开销，补充 DOM 根替换、快速导航和持续变更的配对场景。
- 继续使用同一套 RuleSpec；CSS/DNR 仅记录接入位置，权限或后端变更另行审计。见 [退出条件](research/CORE_FOUNDATION_DESIGN.md#alpha2-退出条件)。

## Phase 3：稳定性与规则质量

- [ ] 采用更稳定的语义锚点，减少纯类名依赖。
- [ ] 为每条规则补充真实页面证据与回归样本。
- [ ] 增加规则命中统计的本地导出（仍不上传）。
- [ ] 评估 Firefox 兼容性（需要额外权限模型验证）。

## Phase 4：能力扩展

- [ ] 候选站点评估：CSDN、掘金等。
- [ ] 阅读模式实验（正文提取与排版），保持可逆。
- [ ] 视频页画质与播放器偏好记忆（不触碰 DRM）。
- [ ] 站点规则的版本化迁移。

## Phase 5：发行与维护

- [x] 自动化构建产物 ZIP 与 SHA256SUMS。
- [x] 源码归档与第三方许可证清单。
- [ ] Chrome Web Store 上架评估。
- [ ] 长期兼容性监控与规则更新流程。

## 当前发行条件

v0.8.0 的一次性授权已失效。正式版按[验收规则](ACCEPTANCE.md)核对主线、两种生产构建、站点健康、性能、人工和授权登录态实测、封存附件及真实回执。至少一个站点须经核定达到 Stable。两版的清单均限于 24 条主机匹配规则，详见[权限审计](../scripts/audit-manifest.mjs)。自动化维护的能力和限制见[维护边界](AUTONOMY.md)。

### 早期六站阶段的发布门禁（历史记录）

- 单元/集成/E2E 全部通过。
- `pnpm audit:manifest` 通过：只允许六个受支持站点的静态内容脚本与 host 权限，拒绝 `<all_urls>`、无关域名、测试消息与远程代码。
- 依赖审计无 high/critical。
- P0 平台完成匿名全新配置人工验收。
- 未完成上述门禁时只发布对应版本的 `vX.Y.Z-rc.N`，不得标记 Stable。

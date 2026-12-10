# 路线图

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

## Phase 2：稳定性与规则质量

- [ ] 采用更稳定的语义锚点，减少纯类名依赖。
- [ ] 为每条规则补充真实页面证据与回归样本。
- [ ] 增加规则命中统计的本地导出（仍不上传）。
- [ ] 评估 Firefox 兼容性（需要额外权限模型验证）。

## Phase 3：能力扩展

- [ ] 候选站点评估：CSDN、掘金等。
- [ ] 阅读模式实验（正文提取与排版），保持可逆。
- [ ] 视频页画质与播放器偏好记忆（不触碰 DRM）。
- [ ] 站点规则的版本化迁移。

## Phase 4：发行与维护

- [x] 自动化构建产物 ZIP 与 SHA256SUMS。
- [x] 源码归档与第三方许可证清单。
- [ ] Chrome Web Store 上架评估。
- [ ] 长期兼容性监控与规则更新流程。

## 发布门禁

- 单元/集成/E2E 全部通过。
- 正式构建 manifest 不含 `host_permissions` 与静态 `content_scripts`。
- 依赖审计无 high/critical。
- P0 平台完成匿名全新配置人工验收。
- 未完成上述门禁时只发布对应版本的 `vX.Y.Z-rc.N`，不得标记 Stable。

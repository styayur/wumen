# Wumen Replay · 公开结构回放

Run the collector only from the developer checkout. It opens a new, unsigned-in browser context per fixed public URL. There is no extension recording API. For example, run `node scripts/replay.mjs capture .cache/replay threads,linkedin`. A nonpublic redirect, verification marker, missing public item or failed network request can leave a site without a sample. Review the generated files before sharing. Keep full runs outside Git.

The collector projects a public content anchor and selected promotion containers with their visible controls. The closed vocabulary records parent indices, roles, normalized action categories and viewport coordinates in 1/64 units. Each trace contains at most five time samples. Sampling can miss short transitions. Text, arbitrary attributes, links, inputs, cookies, images and private routes are excluded. A sample never reproduces a site account, complete layout, page script or access decision.

Use `node scripts/replay.mjs compare tests/replay HISTORY_DIR CURRENT_DIR` to replay all indexed samples in fresh tabs, including a browser without Wumen. All page traffic is fulfilled locally or aborted. The renderer synthesizes English labels, compresses time and uses fixed placeholders. The evidence describes only those projections. Pass `REPLAY_DIR` to `node scripts/bench.mjs HISTORY_DIR CURRENT_DIR` to include that comparison in Bench.

## 采集、去重与证据边界

开发者可以通过 `PROBE_LOCALE` 和 `PROBE_VIEWPORT=compact` 切换采样环境。只在固定公开入口和匿名临时配置采集。结构记录包含来源、采集时间、浏览器版本、语言偏好、视口、采集器版本和有序帧。跳过表单、编辑区、嵌入框、媒体与正文所在容器。对照时会核对格式和文件名摘要。名称由站点、语言、视口、角色、控制类别和几何序列确定。时间戳和浏览器版本不参与去重。重复采集保留第一份样本，对比最近记录时分别报告结构语义变化和几何变化。

首批样本来自 2026-12-20 UTC 的公开 Threads 首页和 LinkedIn 组织页。回放的占位文本和压缩时间不会还原实际焦点、全部文字与动态脚本。缺少语义、没有观察到推广或者回放结果相同均不能证明当前线上治理有效。

## 事务和验收

可选推广、社交弹窗与公开邀请在提交前确认目标归属、正文、焦点、原有滚动能力、可见导航和播放状态。页面同步移除目标、结构变化或写入失败会撤销该功能。同一页面的预算暂停由原有 FeatureBudget 管理。检查范围限于当前同步执行和最多 24 个导航、搜索或媒体控件，后续变化仍需观察器和交互探针复核。原有六站的专用适配器按各自生命周期运行。

`node scripts/acceptance-matrix.mjs HEALTH_DIR EXTENSION_DIR` 将同一构建的健康记录按入口和详情页拆开。Chrome、Edge 和 Firefox 临时安装验收独立记录。缺少对应浏览器公开页面样本时，矩阵保留 NOT_TESTED。功能命中是规则计数，不能单独证明用户任务成功。默认关闭普通推荐过滤，现有站点分别为 Beta 或 Experimental。没有获审的 Stable 站点时，构建保留开发状态。

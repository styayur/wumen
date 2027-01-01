# Autonomy · 维护边界

The development build does not download rules or run inference. The browser still ships the same reviewed title vocabulary and only acts after deterministic checks. The maintenance workflow runs on GitHub. Scheduled probes are requested at 19:17 UTC on Sundays and Wednesdays. A recovery window at 04:43 UTC on Mondays and Thursdays checks for a missing observation. A recent scheduled report or active run suppresses a duplicate scan. Pull request and manual runs collect evidence only.

## 安全边界

主时段为周日、周三 19:17 UTC。周一、周四 04:43 UTC 复核本轮是否缺测。[周期核验](ACCEPTANCE.md)要求本周期已有经过校验的完整报告或仍在执行的计划任务，才会跳过网站访问。手动运行、PR 和仅做时段检查的运行不能覆盖上次观测。GitHub 的[计划触发机制](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)可能延迟或丢弃事件。补跑时段也受此限制。

- 健康探针只使用公开固定入口和隔离配置。每次保存站点、语言、功能命中总数、有限结构信号、构建和规则文件版本。未知值保留空值。网络、站点限制、探针异常、运行时错误、媒体疑点和推广残留分别记录。变更提示只用于复核。
- 仅主线的计划任务能发起修复。将仓库变量 `WUMEN_PAUSE_REPAIRS` 设为 `true` 可暂停修复并继续观测。也可在 Actions 中停用整个工作流。首次运行缺历史时不会生成修复。
- 仅当同环境上次健康且当前 Threads 桌面静态推广重复残留时，独立托管作业才有资格复核。固定文件只包含已审标题字面量。只允许从本文件最近的前一提交恢复一条已审核且缺失的标题。新增任意文案、删除、改代码、改预算和修改其他文件均不在候选范围。
- 验证作业只读。必须复现同一构建的故障，恢复标题后跑单元、集成、E2E、变异、构建、权限和四语言探针。写入作业独立签出默认分支，确认主线未移动并重新计算历史候选，只允许同一文件，按原始文件版本和全状态 PR 去重。无自动批准、合并或发行。GitHub Actions 必须有建立 PR 的权限才能完成草稿提交。
- 规则版本和执行审计分别见 Git 历史及每次运行的 `site-health/maintenance.json`、作业摘要与条件上传的 `repair-evidence`。[工作流](../.github/workflows/site-health.yml)为 `site-health` 设置了 90 天的保留期，为 `repair-evidence` 设置了 30 天的保留期。下载后可在本地按运行号存档。维护审计不代替任何发行门禁。

## Candidate-only research

Run `node scripts/lab/mutations.mjs BUILD > dataset.json`, then `node scripts/lab/classifiers.mjs dataset.json`. Each record contains geometric and semantic features from synthetic browser fixtures. Inputs include a page-wide challenge flag observed in the fixture. Model inputs exclude the expected label, rule hits, hidden state, site text, class names and sample ID. The offline study uses one 1280 px round, 124 development records and 21 fixed holdout records. Other widths and repeats remain in the browser report. It compares a deterministic feature predicate, a fixed score, logistic regression, a depth-limited tree and 32 logistic gradient boosting rounds. JSON sizes cover parameters only. CPU timings are batched Node measurements and exclude DOM extraction.

四个正例和十七个保护场景不足以证明泛化能力。初测中，视口外的三个正例没有满足严格几何条件。加权评分、逻辑回归、决策树、梯度提升和原有浏览器规则都命中四个正例，保护组零误判。静态评分和线性系数可逐项检查，单树可以沿分支检查，提升模型需要累加多棵树。没有证据表明引入模型能改善生产效果，未增加扩展依赖。详见[固定源码研究](research/ADAPTATION.md)。

## Release limits

Distribution archives are unsigned. A successful probe job can still produce a blocked readiness report. For a stable release, follow the [owner-maintained or independent review process](ACCEPTANCE.md). Both require a verified receipt, manual and authorized signed-in evidence, at least one reviewed Stable site and all automated checks. The one-time 0.8.0 exception has expired. The workflow requests 90 days of retention for site health reports and 30 for repair evidence. An action declining a proposal is evidence of a guard. It does not demonstrate that a production repair or a draft PR succeeded.

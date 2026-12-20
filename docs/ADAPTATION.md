# Adaptation · 适应性实验

The production path uses a page-local intent window, a build-time registry and a 500 ms debounce for noninitial mutations in hidden tabs. Returning to the foreground advances the next check. Public evidence, feature gates and reversible verification still govern every supported invitation. Neither geometric overlap nor candidate similarity is wired to a DOM operation.

The registry covers four LinkedIn invitations and one desktop Threads layout. It pins the context, operation, positive evidence, vetoes, revision, budget, sample, origin of evidence, verification and rollback. The runtime consumes packaged constants. Extending an operation requires an audited code change. See [the registry](../src/core/rule-spec/registry.ts).

## 离线对照

运行 `node scripts/lab/mutations.mjs .output/chrome-mv3 20261220`。测试只使用离线合成页面。按语言切换控件文案，交替改变层级、类名、元素顺序、页面宽度及定位。每次同时挂入多个控件并重新渲染，比较启用和停用。固定[留出集](../tests/fixtures/holdout.json)不随种子变化。原始行记录种子、样本、轮次、视口、特征、构建和判定。相同场景的复测相互关联，不能视为独立站点样本。

首次试验把验证码和全部卡片放在同一文档，页面保护使全部 64 个推广观测均保持原状。保留完整含验证码的 300 次观测，预期全页让行，另跑 280 次不含验证码的对照。两个开发构建在对照中分别命中 64/64，保护组误隐藏 0/516，停用恢复 580/580。实验指纹仅提出 32/64 个正样本，不能证明相对既有规则有收益。此处没有正式审核的线上识别率。

`node scripts/lab/paired.mjs REPORT.json BUILD1 BUILD2` 在无扩展和指定的解压构建间交错执行正反两轮。每轮每组 6 次页面导航，记录首次隐藏时间及加入 100 个动态节点至 10 个广告节点全部命中的时间。无扩展组没有隐藏延迟，采集原始页面加载时间、长任务、堆、任务耗时和资源计数。指纹算法离线读取视口相交面积、抽样层叠顺序、布局占用、内容关系、动作、角色、意图及不含文本的局部结构摘要。指纹只提供候选与漂移原因。

## Limitations

The lab normalizes four languages of control text on the same isolated origin. It does not cover four localized sites. First paint, network variation, authenticated sessions and browser store installation require separate evidence. All archives remain unsigned development builds.

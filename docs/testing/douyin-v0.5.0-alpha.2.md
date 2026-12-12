# 抖音精选页现场记录

2026-12-12，Windows，上海时间。目标为[用户指定的精选视频弹窗](https://www.douyin.com/jingxuan?modal_id=7715442131309693178)。输入只有文字描述，没有随附原截图文件。诊断只记控件状态、聚合数量与枚举。没有连接现有私人标签、复制浏览器配置、读取登录数据、调用私有接口或修改用户的安装。

## 版本和证据范围

- Chrome 159.0.8154.58 的 Default 配置登记了本机解压加载的 Wumen，ID 为 `lhob…moij（本机 ID 已脱敏）`，没有禁用原因。磁盘 manifest 为 0.4.0，SHA-256 为 `0f348aec7a26ad54588888b9dbc6bfbeb5e5a34352669f8931ad39f3345f47d2`。13 个文件分别按相对路径和 SHA-256 比较，全部等于 [rc.2 发布包](https://github.com/styayur/wumen/releases/tag/v0.4.0-rc.2)。ZIP 为 `e61e97ba6ddc030d323b1449f0a381b438381df6962119dda2df17dbbb748ede`，内容脚本为 `37da2bf8982a8446d86d449fa87287251c362721b39d974dbf06881e2751967b`。
- 该页匹配 `*://www.douyin.com/*`。原 Chrome 标签当时的权限、脚本内存版本、开关设置和注入时序为 **BLOCKED**。没有可读取该标签的现成调试会话。磁盘登记和隔离复测不能还原截图发生时的一切条件。
- 在全新 Chromium 159.0.8154.6 配置中，分别加载该目录和 [alpha.1 ZIP](https://github.com/styayur/wumen/releases/tag/v0.5.0-alpha.1) 解压目录。两者 HTTP 200、权限允许、内容脚本可应答、适配器运行。没有预置设置，player 默认开启。rc.2 尚无现代 PageContext。alpha.1 路由识别为 player，旧 Gate 内容分类为 feed。稳定后记录到 Gate none，旧包无独立的 player 放行和生效回包。不能从 running 推断两个功能成功。

## 如何复现

1. 在全新无登录配置访问目标，等到活动视频下出现 xg-icon。最早出现的 video 来自页面头部。验证码登录文案也曾出现在主播放器挂载前，不能把它单独当作 CAPTCHA。真实播放器晚于最初 4 秒采样。页面含预加载实例，活动容器由 data-e2e=feed-active-video 指明。活动视频本身也可能位于 .header-ui 祖先下。
2. 如果出现可关闭登录面板，在原生界面正常关闭。登录面板可拦截鼠标，不能点穿。出现实际验证或没有可用关闭入口时停止。独立的[常规矩阵](PLATFORM_ACCEPTANCE_MATRIX.md)没有执行此步骤，保留了阻塞结果。
3. 打开原生清屏开关，比较按钮 class、播放器 class、按钮伪元素 transform 和 aria-checked。对弹幕图标悬停，读取下一步操作提示，点击后再读。原生实验使用页面已提供的按钮和图标，无服务端写入。切换前后测得下列差异。

| 证据                                                                 | 关闭                            | 开启                          |
| -------------------------------------------------------------------- | ------------------------------- | ----------------------------- |
| 清屏 xg-icon.xgplayer-immersive-switch-setting 内的 button.xg-switch | 没有 xg-switch-checked          | 有 xg-switch-checked          |
| .xgplayer 根                                                         | 没有 immersive-player-switch-on | 有 immersive-player-switch-on |
| aria-checked / 外层 data-state                                       | true / normal                   | true / normal                 |
| 伪元素 transform                                                     | none                            | 水平偏移 8 px                 |
| 弹幕的原生 tooltip                                                   | 打开弹幕 B                      | 关闭弹幕 B                    |
| 当前图标结构的色值及圆点 x                                           | #A1A1A1、15.691                 | #FE2C55、18                   |

清屏标签确实属于这个开关。旧版找得到清屏按钮，却将固定的 true 当成已开启。右侧栏是否消失由网站的原生清屏选项决定，Wumen 不直接隐藏互动、正文或整个播放器。旧弹幕选择器在当前控件上命中 0 个。容器 data-e2e=danmaku-container 下首个图标的可聚焦 span 管理提示，直接 click 不改变状态。其内部 span[role=img] 的 click 真正切换了弹幕。播放页可同时存在两个 xgplayer，旧实现没有排除预加载实例。

修复只对这种实测 xg-icon 使用两处 class 的一致状态，保留其他已知控件的 ARIA 和 data-state 读取。弹幕要求已识别的容器、层级、提示 ID 和图标证据成对吻合，提示文字存在时还要一致。样式属于不稳定站点实现，漂移时返回 unreadable。不会基于猜测连续点击。用户输入单独记账，程序点击不记为偏好。关闭登录层时，真实指针落在 path，向上命中包含登录文字的 div，曾误触发 15 秒登录意图。现在跳过面板内的这类触发，仍保留真正的主动登录保护。

## 候选包实测

[原始状态序列](douyin-v0.5.0-alpha.2.json) 来自候选 ZIP，内容脚本 `006021b4d4cd1d5e39c1a9e2a400156976d1219483608c7252df2151f826df29`。脚本使用新的本地浏览器配置。交互模式允许点已核实位置的可见关闭图标、操作原生控件、切换该临时配置中的站点设置。遇未知布局中止。

```powershell
node scripts/live-douyin.mjs --extension=EXTRACTED_DIR --out=RESULT.json --interact
```

| 阶段             | 清屏 | 弹幕 | 判读                                                             |
| ---------------- | ---- | ---- | ---------------------------------------------------------------- |
| 初次挂载         | 关   | 开   | 有两个实例、一个活动。Gate auth-required，未点穿登录层           |
| 正常关闭后       | 开   | 关   | ready，Gate 允许，两项 applied，提示为打开弹幕                   |
| 暂停             | 关   | 开   | 运行停止，输入区标记归零                                         |
| 恢复             | 开   | 关   | 再次确认原生开关和 tooltip                                       |
| 手动反选         | 关   | 开   | 两项 user                                                        |
| 连续两次向下切换 | 关   | 开   | 验证旧活动节点脱离或失去活动身份，重新读取新控件。两次选择都保留 |

**PASS** 限定上述一次公开页序列。七次读数均在播放，速率 1、音量 0.5，音量、进度、字幕、速率、全屏节点仍在。检查未触发这些控件各自的完整操作，尤其字幕轨道和全屏切换仍为 **NOT_EXECUTED**。同一路由独立替换控件由夹具覆盖。是否每次都发生站点自行重建、是否跨所有账号布局稳定，仍无证据。图标漂移、主站改版、程序点击被站点拒绝以及受保护时无法安全回滚均需保留未确认状态。

export interface UpstreamReference {
  name: string;
  url: string;
  license: string;
  revision: string;
  usageZh: string;
  usageEn: string;
  /** True when a reviewed rule was converted into a Wumen rule. */
  adapted?: boolean;
}

/**
 * Pinned snapshots displayed in the information panel. See docs/REFERENCES.md
 * for the audits and design notes. Only converted rules set adapted.
 */
export const UPSTREAM_REFERENCES: readonly UpstreamReference[] = Object.freeze([
  {
    name: 'margbug01/MyDouyin',
    url: 'https://github.com/margbug01/MyDouyin',
    license: 'Apache-2.0',
    revision: 'a5d903455dc38e27b69a3eed75770f7507faf189',
    usageZh: '仅参考能力声明、作品分页状态与播放恢复的设计和测试。未复用代码或规则。',
    usageEn:
      'Design and test reference for capabilities, pagination and playback recovery. No code or rules reused.',
  },
  {
    name: 'XIU2/UserScript',
    url: 'https://github.com/XIU2/UserScript',
    license: 'GPL-3.0',
    revision: '8ef9d3eb59974a9341ebf1b76a5f655ad266ec23',
    usageZh: '行为参考：知乎登录弹窗检测与关闭；未复制代码',
    usageEn: 'Behavior reference: Zhihu login-modal detection and close; no code copied',
  },
  {
    name: 'WhiteSevs/TamperMonkeyScript',
    url: 'https://github.com/WhiteSevs/TamperMonkeyScript',
    license: 'GPL-3.0',
    revision: 'd72ea4b6ad763137d5983f121de4301cd15e280a',
    usageZh: '设计参考：脚本生命周期与抖音/小红书优化脚本的功能拆分；未复制代码',
    usageEn: 'Design reference: script lifecycle and Douyin/XHS scripts; no code copied',
  },
  {
    name: 'the1812/Bilibili-Evolved',
    url: 'https://github.com/the1812/Bilibili-Evolved',
    license: 'MIT + 附加分发限制（未复制代码）',
    revision: '5015359f58a994d83083f80c6e5c9dab9c17bbfd',
    usageZh: '行为参考：Bilibili 播放器、动态页结构、直播推荐与 removePromotions 组件；未复制代码',
    usageEn:
      'Behavior reference: Bilibili player, dynamic page, live recommendations and removePromotions; no code copied',
  },
  {
    name: 'cavi-au/Consent-O-Matic',
    url: 'https://github.com/cavi-au/Consent-O-Matic',
    license: 'MIT（仅行为参考）',
    revision: '1.1.5',
    usageZh: '架构参考：Detector / Matcher / Action 分离与可撤消动作；未复制代码',
    usageEn:
      'Architecture reference: Detector/Matcher/Action split and reversible actions; no code copied',
  },
  {
    name: 'WaterEast RedNote login remover (Greasy Fork 592542)',
    url: 'https://greasyfork.org/zh-CN/scripts/592542',
    license: 'MIT（仅行为参考）',
    revision: '2.4.1',
    usageZh: '行为参考：RedNote 登录弹窗识别、正文保护与登录让行；未复制代码',
    usageEn:
      'Behavior reference: RedNote login modal, content protection and login yielding; no code copied',
  },
  {
    name: 'tiansh/yawf',
    url: 'https://github.com/tiansh/yawf',
    license: '未声明许可证（仅行为参考）',
    revision: '4a179d8d37b50c5df93dc9cb21c2245501fed219',
    usageZh: '行为参考：按结构化广告字段过滤微博；未复制代码',
    usageEn: 'Behavior reference: structured Weibo ad fields; no code copied',
  },
  {
    name: 'AdguardTeam/AdguardFilters',
    url: 'https://github.com/AdguardTeam/AdguardFilters',
    license: 'GPL-3.0',
    revision: 'e842564e477355034374b62580f4f61ce9caa07e',
    usageZh: '规则参考：转换知乎、抖音、Bilibili 的少量明确广告选择器',
    usageEn: 'Rule reference: a few explicit ad selectors for Zhihu, Douyin, Bilibili',
    adapted: true,
  },
  {
    name: 'uBlockOrigin/uAssets',
    url: 'https://github.com/uBlockOrigin/uAssets',
    license: 'GPL-3.0',
    revision: '686a39b991c50f816a96776ca2e0bc8a4e6582d5',
    usageZh: '规则参考：审查固定快照，未选中可安全转换的规则',
    usageEn: 'Rule reference: pinned snapshot reviewed; no rule converted',
  },
  {
    name: 'gorhill/uBlock',
    url: 'https://github.com/gorhill/uBlock',
    license: 'GPL-3.0',
    revision: '25949b66a46f3ffffe70986cf77c4f1d3529b8b3',
    usageZh: '设计参考：元素隐藏模型与低开销 DOM 观察',
    usageEn: 'Design reference: element hiding and cheap DOM observation',
  },
  {
    name: 'easylist/easylistchina',
    url: 'https://github.com/easylist/easylistchina',
    license: 'CC BY-SA 3.0 / GPL-3.0（规则集）',
    revision: '2cbb483c24dc2567783a7a97234a9c76c616003e',
    usageZh: '规则参考：转换五个平台的少量明确广告选择器',
    usageEn: 'Rule reference: a few explicit ad selectors across the five platforms',
    adapted: true,
  },
]);

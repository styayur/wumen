import type { GatePhase, GatePolicyAction, GateType } from '@/core/gate-intelligence/types';
import type { PageType } from '@/core/page-context';
import type { Locale } from '@/shared/i18n';
import type { AdapterDiagnostics, SiteDefinition } from '@/shared/types';

type Availability = NonNullable<AdapterDiagnostics['availability']>;
type Region = keyof Availability['regions'];
type Pair = readonly [zh: string, en: string];

// Keep popup vocabulary out of the content script loaded into every supported tab.
const regions = {
  body: ['正文', 'Main content'],
  player: ['播放器', 'Player'],
  author: ['作者信息', 'Author'],
  works: ['作品列表', 'Posts'],
  comments: ['评论区', 'Comments'],
  feed: ['推荐流', 'Feed'],
  pagination: ['分页', 'More results'],
} satisfies Record<Region, Pair>;

const states = {
  AVAILABLE: ['可用', 'Available'],
  PARTIAL: ['部分可用', 'Partly available'],
  LOGIN_REQUIRED: ['需要登录', 'Sign-in required'],
  LOADING: ['加载中', 'Loading'],
  EMPTY: ['暂无内容', 'No content'],
  LOAD_FAILED: ['加载失败', 'Failed to load'],
  LAYOUT_CHANGED: ['页面结构变化', 'Layout changed'],
  UNKNOWN: ['未确认', 'Unconfirmed'],
} satisfies Record<Availability['state'], Pair>;

const pageTypes = {
  unknown: ['未识别', 'Unrecognized'],
  home: ['首页', 'Home'],
  search: ['搜索结果', 'Search results'],
  detail: ['详情页', 'Detail'],
  player: ['播放页', 'Playback'],
  live: ['直播', 'Live'],
  login: ['登录页', 'Sign-in'],
  feed: ['信息流', 'Feed'],
  profile: ['作者主页', 'Profile'],
} satisfies Record<PageType, Pair>;

const gates = {
  none: ['未发现限制', 'No restriction detected'],
  'app-promo': ['App 引导', 'App prompt'],
  'soft-login': ['登录邀请', 'Sign-in invitation'],
  'auth-required': ['需要登录', 'Sign-in required'],
  captcha: ['安全验证', 'Security check'],
  'risk-control': ['访问受限', 'Access limited'],
  paywall: ['付费限制', 'Paid access'],
  'geo-restriction': ['地区限制', 'Region restriction'],
  unknown: ['未确认', 'Unconfirmed'],
} satisfies Record<GateType, Pair>;

const phases = {
  idle: ['未开始', 'Idle'],
  observing: ['观察中', 'Observing'],
  deciding: ['判断中', 'Checking'],
  recovering: ['恢复中', 'Recovering'],
  restricted: ['访问受限', 'Restricted'],
  recovered: ['已恢复', 'Recovered'],
} satisfies Record<GatePhase, Pair>;

const actions = {
  none: ['保留原状', 'Leave unchanged'],
  'hide-app-promo': ['隐藏 App 引导', 'Hide app prompt'],
  'recover-soft-login': ['尝试关闭登录邀请', 'Try dismissing invitation'],
  'show-restricted': ['显示限制提示', 'Explain restriction'],
  recheck: ['等待复查', 'Check again'],
} satisfies Record<GatePolicyAction, Pair>;

const pageState = {
  ready: ['已识别', 'Recognized'],
  pending: ['等待内容', 'Pending'],
  unknown: ['未识别', 'Unrecognized'],
};

const names: Partial<Record<SiteDefinition['id'], string>> = {
  zhihu: 'Zhihu',
  xiaohongshu: 'Xiaohongshu',
  douyin: 'Douyin',
  weibo: 'Weibo',
};

export function diagnosticLabels(locale: Locale) {
  const index = locale === 'zh' ? 0 : 1;
  const fallback = states.UNKNOWN[index];
  return {
    site: (site: SiteDefinition) => (locale === 'en' && names[site.id]) || site.name,
    page: (page: PageType) => pageTypes[page]?.[index] ?? fallback,
    context: (state: keyof typeof pageState) => pageState[state]?.[index] ?? fallback,
    gate: (gate: GateType) => gates[gate]?.[index] ?? fallback,
    phase: (phase: GatePhase) => phases[phase]?.[index] ?? fallback,
    action: (action: GatePolicyAction) => actions[action]?.[index] ?? fallback,
    state: (state: Availability['state']) => states[state]?.[index] ?? fallback,
    // Only display recognized categories. Neither page text nor arbitrary diagnostic keys belong here.
    regions: (data: Availability) =>
      (Object.keys(regions) as Region[]).flatMap((key) => {
        const state = data.regions[key];
        return state
          ? [{ key, label: regions[key][index], value: states[state]?.[index] ?? fallback }]
          : [];
      }),
  };
}

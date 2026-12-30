import type { FeatureFlags, FeatureId, WumenSettings } from './types';

export const STORAGE_KEY = 'wumen.settings.v2';
export const LEGACY_STORAGE_KEYS = ['wumen.settings.v1'] as const;
export const SETTINGS_SCHEMA_VERSION = 2 as const;
export const EXTENSION_VERSION = '0.9.0-alpha.1';
// Numeric MV3 version sorts above 0.8.0 and below the future 0.9.0 stable build.
export const MANIFEST_VERSION = '0.8.0.1';
export const PROJECT_URL = 'https://github.com/styayur/wumen';
export const ISSUES_URL = 'https://github.com/styayur/wumen/issues';

export const FEATURE_ORDER: readonly FeatureId[] = [
  'login-wall',
  'ads',
  'app-prompt',
  'copy',
  'video',
  'recommend',
  'live',
  'player',
  'continuity',
];

export const DEFAULT_FEATURE_FLAGS: Readonly<FeatureFlags> = Object.freeze({
  'login-wall': true,
  ads: true,
  'app-prompt': true,
  copy: true,
  video: true,
  recommend: false,
  live: true,
  player: true,
  continuity: false,
});

export const FEATURE_LABELS: Readonly<Record<FeatureId, { zh: string; en: string }>> =
  Object.freeze({
    'login-wall': { zh: '登录遮罩净化', en: 'Login overlay removal' },
    ads: { zh: '广告及推广净化', en: 'Ad and promotion filtering' },
    'app-prompt': { zh: 'App 引导净化', en: 'Hide app download prompts' },
    copy: { zh: '文本选择与复制恢复', en: 'Restore text selection and copy' },
    video: { zh: '安全的媒体增强', en: 'Safe media enhancement' },
    recommend: { zh: '非商业普通推荐内容过滤', en: 'Non-commercial recommendation filtering' },
    live: { zh: '直播推荐卡片过滤', en: 'Live recommendation filtering' },
    continuity: { zh: '保持播放与阅读进度', en: 'Keep playback and reading position' },
    player: { zh: '播放器偏好（弹幕与清屏）', en: 'Player preferences (danmaku and clear screen)' },
  });

export const DEFAULT_SETTINGS: Readonly<WumenSettings> = Object.freeze({
  schemaVersion: SETTINGS_SCHEMA_VERSION,
  sites: {},
});

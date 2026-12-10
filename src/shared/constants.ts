import type { FeatureFlags, FeatureId, WumenSettings } from './types';

export const STORAGE_KEY = 'wumen.settings.v1';
export const SETTINGS_SCHEMA_VERSION = 1 as const;
export const EXTENSION_VERSION = '0.1.0';
export const PROJECT_URL = 'https://github.com/styayur/wumen';
export const ISSUES_URL = 'https://github.com/styayur/wumen/issues';

export const FEATURE_ORDER: readonly FeatureId[] = [
  'login-wall',
  'ads',
  'app-prompt',
  'copy',
  'video',
  'recommend',
];

export const DEFAULT_FEATURE_FLAGS: Readonly<FeatureFlags> = Object.freeze({
  'login-wall': true,
  ads: true,
  'app-prompt': true,
  copy: true,
  video: true,
  recommend: false,
});

export const FEATURE_LABELS: Readonly<Record<FeatureId, { zh: string; en: string }>> =
  Object.freeze({
    'login-wall': { zh: '免登录遮罩处理', en: 'Login overlay removal' },
    ads: { zh: '广告和推广过滤', en: 'Ad and promotion filtering' },
    'app-prompt': { zh: 'App 下载提示隐藏', en: 'Hide app download prompts' },
    copy: { zh: '文本复制恢复', en: 'Restore text selection and copy' },
    video: { zh: '视频体验增强', en: 'Video experience enhancement' },
    recommend: { zh: '推荐内容过滤', en: 'Recommendation filtering' },
  });

export const DEFAULT_SETTINGS: Readonly<WumenSettings> = Object.freeze({
  schemaVersion: SETTINGS_SCHEMA_VERSION,
  sites: {},
});

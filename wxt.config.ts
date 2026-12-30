import { EXTENSION_VERSION, MANIFEST_VERSION } from './src/shared/constants';
import { defineConfig } from 'wxt';
import { registry, verifyRegistry } from './src/core/rule-spec/registry';
import { SITE_MATCH_PATTERNS } from './src/shared/sites';

const isE2E = process.env.WUMEN_E2E === '1';
verifyRegistry(registry);

const ICONS = {
  16: '/icon/16.png',
  32: '/icon/32.png',
  48: '/icon/48.png',
  128: '/icon/128.png',
} as const;

export default defineConfig({
  srcDir: 'src',
  vite: () => ({
    define: {
      __WUMEN_E2E__: JSON.stringify(isE2E),
    },
  }),
  manifest: ({ browser }) => ({
    name: 'Wumen 无门',
    short_name: 'Wumen',
    description: '让网页回到内容本身。本地运行的网页增强扩展。',
    version: MANIFEST_VERSION,
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: {
            gecko: {
              id: 'wumen@styayur.github.io',
              strict_min_version: '140.0',
              data_collection_permissions: { required: ['none'] },
            },
          },
        }
      : { version_name: EXTENSION_VERSION, minimum_chrome_version: '116' }),
    default_locale: 'zh_CN',
    permissions: ['storage', 'activeTab', 'scripting'],
    // Reviewed scope: listed platforms only. No <all_urls>, no
    // cookies/history/tabs. Site access can still be restricted or revoked by
    // the user in Chrome, in which case the content script simply never runs.
    host_permissions: [...SITE_MATCH_PATTERNS],
    icons: { ...ICONS },
    action: {
      default_title: 'Wumen 无门',
      default_icon: { ...ICONS },
    },
  }),
});

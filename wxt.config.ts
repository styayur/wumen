import { defineConfig } from 'wxt';
import { SITE_MATCH_PATTERNS } from './src/shared/sites';

const isE2E = process.env.WUMEN_E2E === '1';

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
  manifest: {
    name: 'Wumen 无门',
    short_name: 'Wumen',
    description: '让网页回到内容本身。本地运行的网页增强扩展。',
    version: '0.2.0',
    default_locale: 'zh_CN',
    minimum_chrome_version: '116',
    permissions: ['storage', 'scripting', 'activeTab'],
    optional_host_permissions: [...SITE_MATCH_PATTERNS],
    icons: { ...ICONS },
    action: {
      default_title: 'Wumen 无门',
      default_icon: { ...ICONS },
    },
  },
  hooks: {
    'build:manifestGenerated': (_wxt, manifest) => {
      // The adapter script is registered at runtime through chrome.scripting so
      // that no site permission is granted at install time.
      manifest.content_scripts = (manifest.content_scripts ?? []).filter(
        (script) => !(script.js ?? []).some((file) => file.includes('wumen')),
      );
      if (manifest.content_scripts.length === 0) {
        delete manifest.content_scripts;
      }

      if (isE2E) {
        // E2E builds pre-grant host permissions because the native permission
        // prompt cannot be automated. This mode is never shipped.
        manifest.host_permissions = [...SITE_MATCH_PATTERNS];
        manifest.content_scripts = [
          {
            matches: [...SITE_MATCH_PATTERNS],
            js: ['content-scripts/wumen.js'],
            run_at: 'document_start',
          },
        ];
      } else {
        delete manifest.host_permissions;
      }
    },
  },
});

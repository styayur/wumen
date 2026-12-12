import { defineBackground } from 'wxt/utils/define-background';
import { browser } from 'wxt/browser';
import {
  cleanupLegacyRegisteredScripts,
  disableSites,
  disableSitesForRemovedOrigins,
  reconcileSettingsWithPermissions,
  type PermissionLifecycleDeps,
} from '@/core/permission-manager';
import type { StorageAreaLike } from '@/core/settings';
import type { SiteId } from '@/shared/types';
import type { RuntimeMessage } from '@/shared/messages';
import { getSiteById, matchSiteUrl } from '@/shared/sites';

const EXECUTE_SCRIPT_FILE = '/content-scripts/wumen.js';
const HANDLED_MESSAGES = new Set<string>([
  'wumen:enable-site',
  'wumen:disable-site',
  'wumen:get-diagnostics-for-tab',
]);
if (__WUMEN_E2E__) {
  HANDLED_MESSAGES.add('wumen:e2e-simulate-permission-removal');
}

const lifecycleDeps: PermissionLifecycleDeps = {
  permissions: browser.permissions,
  storage: browser.storage.local as unknown as StorageAreaLike,
  tabs: browser.tabs,
};

const scriptingApi = {
  getRegisteredContentScripts: () => browser.scripting.getRegisteredContentScripts(),
  unregisterContentScripts: (options: { ids: string[] }) =>
    browser.scripting.unregisterContentScripts(options),
};

async function hasSiteAccess(siteId: string): Promise<boolean> {
  const site = getSiteById(siteId);
  if (!site) {
    return false;
  }
  try {
    return await browser.permissions.contains({ origins: [...site.matchPatterns] });
  } catch {
    return false;
  }
}

async function injectIntoCurrentTab(tabId: number): Promise<{ ok: boolean; error?: string }> {
  try {
    await browser.scripting.executeScript({
      target: { tabId },
      files: [EXECUTE_SCRIPT_FILE],
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

async function pauseInTab(tabId: number, siteId: SiteId): Promise<void> {
  try {
    await browser.tabs.sendMessage(tabId, { type: 'wumen:pause', siteId });
  } catch {
    // No content script is running in this tab.
  }
}

async function handleMessage(message: RuntimeMessage): Promise<unknown> {
  switch (message.type) {
    case 'wumen:enable-site': {
      // Static content scripts cover every supported site once host access is
      // granted. Injection here only makes a freshly re-granted permission take
      // effect without a full reload.
      if (!(await hasSiteAccess(message.siteId))) {
        return { ok: false, error: 'permission-not-granted' };
      }
      const tab = await browser.tabs.get(message.tabId);
      if (matchSiteUrl(tab.url ?? '')?.id !== message.siteId) {
        return { ok: false, error: 'site-mismatch' };
      }
      return injectIntoCurrentTab(message.tabId);
    }
    case 'wumen:disable-site': {
      await pauseInTab(message.tabId, message.siteId);
      return { ok: true };
    }
    case 'wumen:get-diagnostics-for-tab': {
      try {
        return await browser.tabs.sendMessage(message.tabId, { type: 'wumen:get-diagnostics' });
      } catch {
        return { ok: false, error: 'content-script-unavailable' };
      }
    }
    case 'wumen:e2e-simulate-permission-removal': {
      if (!__WUMEN_E2E__) {
        return { ok: false, error: 'unknown-message' };
      }
      const disabled = await disableSites([message.siteId], lifecycleDeps);
      return { ok: true, disabled };
    }
    default:
      return { ok: false, error: 'unknown-message' };
  }
}

async function reconcileAll(): Promise<void> {
  // Upgrades from pre-v0.3.0 builds leave dynamic content-script registrations
  // with broader match patterns behind; remove them so only the static,
  // narrowed scripts remain.
  await cleanupLegacyRegisteredScripts(scriptingApi);
  await reconcileSettingsWithPermissions(lifecycleDeps);
}

export default defineBackground(() => {
  void reconcileAll();

  browser.runtime.onInstalled.addListener(() => {
    void reconcileAll();
  });

  browser.runtime.onStartup.addListener(() => {
    void reconcileAll();
  });

  browser.permissions.onRemoved.addListener((removed) => {
    void disableSitesForRemovedOrigins(removed.origins ?? [], lifecycleDeps);
  });

  browser.runtime.onMessage.addListener((message: RuntimeMessage, _sender, sendResponse) => {
    if (typeof message !== 'object' || message === null || !HANDLED_MESSAGES.has(message.type)) {
      return false;
    }
    void handleMessage(message)
      .then((response) => sendResponse(response))
      .catch((error) => {
        sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) });
      });
    return true;
  });
});

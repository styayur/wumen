import { defineBackground } from 'wxt/utils/define-background';
import { browser } from 'wxt/browser';
import {
  disableSites,
  disableSitesForRemovedOrigins,
  reconcileSettingsWithPermissions,
  type PermissionLifecycleDeps,
} from '@/core/permission-manager';
import type { StorageAreaLike } from '@/core/settings';
import type { RuntimeMessage } from '@/shared/messages';
import { getSiteById, SITE_DEFINITIONS } from '@/shared/sites';
import type { SiteDefinition } from '@/shared/types';

const SCRIPT_PREFIX = 'wumen-';
const CONTENT_SCRIPT_FILE = 'content-scripts/wumen.js';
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

function scriptId(site: SiteDefinition): string {
  return `${SCRIPT_PREFIX}${site.id}`;
}

function registration(site: SiteDefinition) {
  return {
    id: scriptId(site),
    matches: [...site.matchPatterns],
    js: [CONTENT_SCRIPT_FILE],
    runAt: 'document_start' as const,
    persistAcrossSessions: true,
  };
}

async function getGrantedOrigins(): Promise<Set<string>> {
  try {
    const permissions = await browser.permissions.getAll();
    return new Set(permissions.origins ?? []);
  } catch {
    return new Set();
  }
}

async function reconcileContentScripts(): Promise<void> {
  const granted = await getGrantedOrigins();
  const wanted = SITE_DEFINITIONS.filter((site) =>
    site.matchPatterns.some((pattern) => granted.has(pattern)),
  );

  let registered: Array<{ id: string }> = [];
  try {
    registered = await browser.scripting.getRegisteredContentScripts();
  } catch {
    registered = [];
  }

  const ours = registered.filter((script) => script.id.startsWith(SCRIPT_PREFIX));
  const wantedIds = new Set(wanted.map(scriptId));
  const staleIds = ours.map((script) => script.id).filter((id) => !wantedIds.has(id));
  if (staleIds.length > 0) {
    try {
      await browser.scripting.unregisterContentScripts({ ids: staleIds });
    } catch (error) {
      console.warn('[Wumen] failed to unregister stale content scripts', error);
    }
  }

  const registeredIds = new Set(registered.map((script) => script.id));
  const missing = wanted.filter((site) => !registeredIds.has(scriptId(site)));
  if (missing.length === 0) {
    return;
  }

  try {
    await browser.scripting.registerContentScripts(missing.map(registration));
  } catch (error) {
    console.warn('[Wumen] failed to register content scripts', error);
  }
}

async function ensureRegistered(siteId: string): Promise<boolean> {
  const site = getSiteById(siteId);
  if (!site) {
    return false;
  }

  let granted = false;
  try {
    granted = await browser.permissions.contains({ origins: [...site.matchPatterns] });
  } catch {
    granted = false;
  }
  if (!granted) {
    return false;
  }

  let existing: Array<{ id: string }> = [];
  try {
    existing = await browser.scripting.getRegisteredContentScripts({ ids: [scriptId(site)] });
  } catch {
    existing = [];
  }

  if (existing.length === 0) {
    try {
      await browser.scripting.registerContentScripts([registration(site)]);
    } catch (error) {
      console.warn('[Wumen] failed to register site script', error);
      return false;
    }
  }
  return true;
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

async function disposeInTab(tabId: number): Promise<void> {
  try {
    await browser.tabs.sendMessage(tabId, { type: 'wumen:dispose' });
  } catch {
    // No content script is running in this tab.
  }
}

async function handleMessage(message: RuntimeMessage): Promise<unknown> {
  switch (message.type) {
    case 'wumen:enable-site': {
      const registered = await ensureRegistered(message.siteId);
      if (!registered) {
        return { ok: false, error: 'permission-not-granted' };
      }
      return injectIntoCurrentTab(message.tabId);
    }
    case 'wumen:disable-site': {
      await disposeInTab(message.tabId);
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
      await reconcileContentScripts();
      return { ok: true, disabled };
    }
    default:
      return { ok: false, error: 'unknown-message' };
  }
}

async function reconcileAll(): Promise<void> {
  await reconcileSettingsWithPermissions(lifecycleDeps);
  await reconcileContentScripts();
}

export default defineBackground(() => {
  void reconcileAll();

  browser.runtime.onInstalled.addListener(() => {
    void reconcileAll();
  });

  browser.runtime.onStartup.addListener(() => {
    void reconcileAll();
  });

  browser.permissions.onAdded.addListener(() => {
    void reconcileContentScripts();
  });

  browser.permissions.onRemoved.addListener((removed) => {
    void (async () => {
      await disableSitesForRemovedOrigins(removed.origins ?? [], lifecycleDeps);
      await reconcileContentScripts();
    })();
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

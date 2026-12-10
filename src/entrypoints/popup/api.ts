import { browser } from 'wxt/browser';
import {
  clearSettings,
  createDefaultSiteSettings,
  getSiteSettings,
  loadSettings,
  setFeatureEnabled,
  setSiteEnabled,
  type StorageAreaLike,
} from '@/core/settings';
import { formatDiagnostics } from '@/core/diagnostics';
import type { DiagnosticsResponse } from '@/shared/messages';
import { matchSiteUrl } from '@/shared/sites';
import type { AdapterDiagnostics, FeatureId, SiteDefinition, SiteSettings } from '@/shared/types';

const storage = browser.storage.local as unknown as StorageAreaLike;

export interface PopupSnapshot {
  tabId: number | null;
  url: string;
  site: SiteDefinition | null;
  granted: boolean;
  settings: SiteSettings;
  diagnostics: AdapterDiagnostics | null;
}

export async function fetchDiagnostics(tabId: number): Promise<AdapterDiagnostics | null> {
  try {
    const response = (await browser.runtime.sendMessage({
      type: 'wumen:get-diagnostics-for-tab',
      tabId,
    })) as DiagnosticsResponse | undefined;
    return response?.ok ? response.diagnostics : null;
  } catch {
    return null;
  }
}

export async function readSnapshot(): Promise<PopupSnapshot> {
  const tabs = await browser.tabs.query({ active: true, currentWindow: true });
  const tab = tabs[0];
  const url = tab?.url ?? '';
  const site = matchSiteUrl(url);
  const settings = await loadSettings(storage);
  const siteSettings = site ? getSiteSettings(settings, site.id) : createDefaultSiteSettings();

  let granted = false;
  let diagnostics: AdapterDiagnostics | null = null;

  if (site) {
    try {
      granted = await browser.permissions.contains({ origins: [...site.matchPatterns] });
    } catch {
      granted = false;
    }
    if (granted && typeof tab?.id === 'number') {
      diagnostics = await fetchDiagnostics(tab.id);
    }
  }

  return {
    tabId: typeof tab?.id === 'number' ? tab.id : null,
    url,
    site,
    granted,
    settings: siteSettings,
    diagnostics,
  };
}

export async function requestSiteAccess(site: SiteDefinition): Promise<boolean> {
  try {
    return await browser.permissions.request({ origins: [...site.matchPatterns] });
  } catch {
    return false;
  }
}

export async function enableSite(site: SiteDefinition, tabId: number | null): Promise<boolean> {
  await setSiteEnabled(storage, site.id, true);
  if (tabId === null) {
    return true;
  }
  try {
    const response = (await browser.runtime.sendMessage({
      type: 'wumen:enable-site',
      siteId: site.id,
      tabId,
    })) as { ok?: boolean } | undefined;
    return response?.ok === true;
  } catch {
    return false;
  }
}

export async function pauseSite(site: SiteDefinition, tabId: number | null): Promise<void> {
  await setSiteEnabled(storage, site.id, false);
  if (tabId === null) {
    return;
  }
  try {
    await browser.runtime.sendMessage({
      type: 'wumen:disable-site',
      siteId: site.id,
      tabId,
    });
  } catch {
    // The content script may already be gone; the setting is still saved.
  }
}

export async function revokeSiteAccess(site: SiteDefinition, tabId: number | null): Promise<void> {
  await setSiteEnabled(storage, site.id, false);
  try {
    await browser.permissions.remove({ origins: [...site.matchPatterns] });
  } catch {
    // Permission may already be gone.
  }
  if (tabId !== null) {
    try {
      await browser.runtime.sendMessage({
        type: 'wumen:disable-site',
        siteId: site.id,
        tabId,
      });
    } catch {
      // Ignore.
    }
  }
}

export async function updateFeature(
  site: SiteDefinition,
  feature: FeatureId,
  enabled: boolean,
): Promise<void> {
  await setFeatureEnabled(storage, site.id, feature, enabled);
}

export async function clearLocalData(): Promise<void> {
  await clearSettings(storage);
}

export function diagnosticsToText(diagnostics: AdapterDiagnostics): string {
  return formatDiagnostics(diagnostics);
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand('copy');
    textarea.remove();
    return copied;
  }
}

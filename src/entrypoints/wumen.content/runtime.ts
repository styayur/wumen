import { browser } from 'wxt/browser';
import { createAdapterForSite } from '@/adapters';
import type { SiteAdapter } from '@/core/adapter-manager';
import { createEmptyDiagnostics, pushError, sanitizeError } from '@/core/diagnostics';
import {
  getSiteSettings,
  loadSettings,
  normalizeSettings,
  type StorageAreaLike,
} from '@/core/settings';
import { STORAGE_KEY } from '@/shared/constants';
import type { RuntimeMessage } from '@/shared/messages';
import { matchSiteUrl } from '@/shared/sites';
import type { FeatureFlags, SiteDefinition, SiteSettings, WumenSettings } from '@/shared/types';

const GLOBAL_FLAG = '__wumenRuntimeActive';
const ROUTE_APPLY_DELAYS_MS = [300, 1000];

export interface ContentContextLike {
  addEventListener(target: Window, type: string, handler: (event: Event) => void): void;
}

type WindowWithFlag = Window & { [GLOBAL_FLAG]?: boolean };

export class ContentRuntime {
  private readonly site: SiteDefinition;
  private readonly ctx: ContentContextLike;
  private readonly storage = browser.storage.local as unknown as StorageAreaLike;
  private adapter: SiteAdapter | null = null;
  private settings: WumenSettings | null = null;
  private disposed = false;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private readonly errors: string[] = [];

  constructor(site: SiteDefinition, ctx: ContentContextLike) {
    this.site = site;
    this.ctx = ctx;
  }

  async start(): Promise<void> {
    this.settings = await loadSettings(this.storage);
    const siteSettings = getSiteSettings(this.settings, this.site.id);
    if (siteSettings.enabled) {
      await this.enableAdapter(siteSettings);
    }

    this.watchSettings();
    this.watchRoutes();
    this.watchMessages();
  }

  private async enableAdapter(siteSettings: SiteSettings): Promise<void> {
    if (this.disposed || this.adapter) {
      return;
    }
    const adapter = createAdapterForSite(this.site.id, {
      document,
      features: siteSettings.features,
      getUrl: () => location.href,
    });
    if (!adapter) {
      return;
    }
    this.adapter = adapter;
    try {
      await adapter.initialize();
    } catch (error) {
      pushError(this.errors, sanitizeError(error));
    }
  }

  private disableAdapter(): void {
    this.adapter?.dispose();
    this.adapter = null;
  }

  private watchSettings(): void {
    browser.storage.onChanged.addListener((changes, areaName) => {
      if (this.disposed || areaName !== 'local' || !changes[STORAGE_KEY]) {
        return;
      }
      const next = normalizeSettings(changes[STORAGE_KEY].newValue);
      const previous = this.settings;
      this.settings = next;
      const siteSettings = getSiteSettings(next, this.site.id);

      if (!siteSettings.enabled) {
        this.disableAdapter();
        return;
      }

      if (!this.adapter) {
        void this.enableAdapter(siteSettings);
        return;
      }

      const previousSettings = previous ? getSiteSettings(previous, this.site.id) : null;
      if (!previousSettings || !sameFeatures(previousSettings.features, siteSettings.features)) {
        this.disableAdapter();
        void this.enableAdapter(siteSettings);
      }
    });
  }

  private watchRoutes(): void {
    const handleRouteChange = (): void => {
      if (this.disposed) {
        return;
      }
      const current = matchSiteUrl(location.href);
      if (!current || current.id !== this.site.id) {
        this.disableAdapter();
        return;
      }
      this.adapter?.applyRules();
      for (const delay of ROUTE_APPLY_DELAYS_MS) {
        const timer = setTimeout(() => {
          this.timers.delete(timer);
          if (!this.disposed && this.adapter) {
            this.adapter.applyRules();
          }
        }, delay);
        this.timers.add(timer);
      }
    };

    this.ctx.addEventListener(window, 'wxt:locationchange', handleRouteChange);
    this.ctx.addEventListener(window, 'popstate', handleRouteChange);

    const navigation = (window as Window & { navigation?: EventTarget }).navigation;
    navigation?.addEventListener('navigate', handleRouteChange);
  }

  private watchMessages(): void {
    browser.runtime.onMessage.addListener((message: RuntimeMessage, _sender, sendResponse) => {
      if (this.disposed) {
        return false;
      }

      switch (message.type) {
        case 'wumen:ping':
          sendResponse({ ok: true, siteId: this.site.id, running: this.adapter !== null });
          return false;
        case 'wumen:get-diagnostics':
          sendResponse({ ok: true, diagnostics: this.getDiagnostics() });
          return false;
        case 'wumen:refresh':
          this.adapter?.applyRules();
          sendResponse({ ok: true });
          return false;
        case 'wumen:dispose':
          this.dispose();
          sendResponse({ ok: true });
          return false;
        default:
          return false;
      }
    });
  }

  private getDiagnostics() {
    if (this.adapter) {
      const diagnostics = this.adapter.getDiagnostics();
      return { ...diagnostics, errors: [...diagnostics.errors, ...this.errors].slice(0, 20) };
    }
    return {
      ...createEmptyDiagnostics(this.site.id, this.site.adapterVersion, location.href),
      errors: [...this.errors],
    };
  }

  private dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.disableAdapter();
    for (const timer of this.timers) {
      clearTimeout(timer);
    }
    this.timers.clear();
    delete (window as WindowWithFlag)[GLOBAL_FLAG];
  }
}

function sameFeatures(left: FeatureFlags, right: FeatureFlags): boolean {
  for (const key of Object.keys(left) as Array<keyof FeatureFlags>) {
    if (left[key] !== right[key]) {
      return false;
    }
  }
  return true;
}

export function getSiteForLocation(): SiteDefinition | null {
  return matchSiteUrl(location.href);
}

export function markRuntimeActive(): boolean {
  const target = window as WindowWithFlag;
  if (target[GLOBAL_FLAG]) {
    return false;
  }
  target[GLOBAL_FLAG] = true;
  return true;
}

export function clearRuntimeActive(): void {
  delete (window as WindowWithFlag)[GLOBAL_FLAG];
}

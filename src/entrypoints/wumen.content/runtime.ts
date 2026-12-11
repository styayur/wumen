import { browser } from 'wxt/browser';
import { createAdapterForSite } from '@/adapters';
import type { AdapterEnvironment, SiteAdapter } from '@/core/adapter-manager';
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
import type {
  FeatureFlags,
  SiteDefinition,
  SiteId,
  SiteSettings,
  WumenSettings,
} from '@/shared/types';

const GLOBAL_FLAG = '__wumenRuntimeActive';
const ROUTE_APPLY_DELAYS_MS = [300, 1000];

export interface ContentContextLike {
  onInvalidated?(callback: () => void): (() => void) | void;
}

export type RuntimeMessageHandler = (
  message: RuntimeMessage,
  sendResponse: (response: unknown) => void,
) => boolean | void;

export interface RuntimeBridge {
  loadSettings(): Promise<WumenSettings>;
  subscribeSettings(listener: (next: WumenSettings) => void): () => void;
  subscribeMessages(handler: RuntimeMessageHandler): () => void;
}

type AdapterFactory = (siteId: SiteId, env: AdapterEnvironment) => SiteAdapter | null;

export interface ContentRuntimeOptions {
  bridge?: RuntimeBridge;
  document?: Document;
  getUrl?: () => string;
  createAdapter?: AdapterFactory;
}

type WindowWithFlag = Window & { [GLOBAL_FLAG]?: boolean };

function createBrowserBridge(storage: StorageAreaLike): RuntimeBridge {
  return {
    loadSettings: () => loadSettings(storage),
    subscribeSettings(listener) {
      const handler = (changes: Record<string, { newValue?: unknown }>, areaName: string): void => {
        if (areaName !== 'local' || !changes[STORAGE_KEY]) {
          return;
        }
        listener(normalizeSettings(changes[STORAGE_KEY].newValue));
      };
      browser.storage.onChanged.addListener(handler);
      return () => browser.storage.onChanged.removeListener(handler);
    },
    subscribeMessages(handler) {
      const listener = (
        message: unknown,
        _sender: unknown,
        sendResponse: (response?: unknown) => void,
      ): boolean => {
        if (typeof message !== 'object' || message === null || !('type' in message)) {
          return false;
        }
        return handler(message as RuntimeMessage, sendResponse) === true;
      };
      browser.runtime.onMessage.addListener(listener);
      return () => browser.runtime.onMessage.removeListener(listener);
    },
  };
}

export class ContentRuntime {
  private readonly site: SiteDefinition;
  private readonly ctx: ContentContextLike;
  private readonly bridge: RuntimeBridge;
  private readonly doc: Document;
  private readonly getUrl: () => string;
  private readonly adapterFactory: AdapterFactory;
  private adapter: SiteAdapter | null = null;
  private settings: WumenSettings | null = null;
  private disposed = false;
  private started = false;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private readonly teardown: Array<() => void> = [];
  private routeHandler: ((event: Event) => void) | null = null;
  private navigation: EventTarget | null = null;
  private invalidatedCleanup: (() => void) | null = null;
  private readonly errors: string[] = [];

  constructor(site: SiteDefinition, ctx: ContentContextLike, options: ContentRuntimeOptions = {}) {
    this.site = site;
    this.ctx = ctx;
    this.doc = options.document ?? document;
    this.getUrl = options.getUrl ?? (() => location.href);
    this.adapterFactory =
      options.createAdapter ?? ((siteId, env) => createAdapterForSite(siteId, env));
    this.bridge =
      options.bridge ?? createBrowserBridge(browser.storage.local as unknown as StorageAreaLike);
  }

  async start(): Promise<void> {
    if (this.started || this.disposed) {
      return;
    }
    this.started = true;

    const removeInvalidated = this.ctx.onInvalidated?.(() => this.dispose());
    this.invalidatedCleanup = typeof removeInvalidated === 'function' ? removeInvalidated : null;

    const settings = await this.bridge.loadSettings();
    if (this.disposed) {
      return;
    }
    this.settings = settings;
    const siteSettings = getSiteSettings(settings, this.site.id);

    this.teardown.push(
      this.bridge.subscribeSettings((next) => {
        this.handleSettingsChange(next);
      }),
    );
    this.teardown.push(
      this.bridge.subscribeMessages((message, sendResponse) =>
        this.handleMessage(message, sendResponse),
      ),
    );
    this.watchRoutes();

    if (siteSettings.enabled) {
      await this.enableAdapter(siteSettings);
    }
  }

  private async enableAdapter(siteSettings: SiteSettings): Promise<void> {
    if (this.disposed || this.adapter) {
      return;
    }
    const adapter = this.adapterFactory(this.site.id, {
      document: this.doc,
      features: siteSettings.features,
      getUrl: this.getUrl,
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

  private handleSettingsChange(next: WumenSettings): void {
    if (this.disposed) {
      return;
    }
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
  }

  private watchRoutes(): void {
    const view = this.doc.defaultView;
    if (!view) {
      return;
    }

    const handleRouteChange = (event?: Event): void => {
      if (this.disposed) {
        return;
      }
      // During a Navigation API `navigate` event location.href can still be the
      // previous URL, so prefer the event's destination when it is available.
      const destination = (event as { destination?: { url?: string } } | undefined)?.destination;
      const current = matchSiteUrl(destination?.url ?? this.getUrl());
      if (!current || current.id !== this.site.id) {
        this.disableAdapter();
        return;
      }
      if (!this.adapter && this.settings) {
        const siteSettings = getSiteSettings(this.settings, this.site.id);
        if (siteSettings.enabled) {
          void this.enableAdapter(siteSettings);
        }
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

    this.routeHandler = handleRouteChange;
    view.addEventListener('popstate', handleRouteChange);

    const navigation = (view as Window & { navigation?: EventTarget }).navigation;
    if (navigation) {
      navigation.addEventListener('navigate', handleRouteChange);
      this.navigation = navigation;
    }
  }

  private handleMessage(
    message: RuntimeMessage,
    sendResponse: (response: unknown) => void,
  ): boolean | void {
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
      case 'wumen:site-disabled':
        if (message.siteId === this.site.id) {
          this.dispose();
          sendResponse({ ok: true });
        } else {
          sendResponse({ ok: false, ignored: true });
        }
        return false;
      case 'wumen:dispose':
        this.dispose();
        sendResponse({ ok: true });
        return false;
      default:
        return false;
    }
  }

  private getDiagnostics() {
    if (this.adapter) {
      const diagnostics = this.adapter.getDiagnostics();
      const counters = diagnostics.resourceCounters ?? {
        ledgerEntries: 0,
        eventListeners: 0,
        mutationObservers: 0,
      };
      return {
        ...diagnostics,
        errors: [...diagnostics.errors, ...this.errors].slice(0, 20),
        resourceCounters: {
          ...counters,
          eventListeners: counters.eventListeners + this.ownListenerCount(),
        },
      };
    }
    return {
      ...createEmptyDiagnostics(this.site.id, this.site.adapterVersion, this.getUrl()),
      errors: [...this.errors],
    };
  }

  /** Listener registrations this runtime holds outside the adapter. */
  private ownListenerCount(): number {
    if (this.disposed) {
      return 0;
    }
    // storage.onChanged + runtime.onMessage + popstate (+ Navigation API).
    return 3 + (this.navigation ? 1 : 0);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.disableAdapter();

    for (const teardown of this.teardown) {
      teardown();
    }
    this.teardown.length = 0;

    const view = this.doc.defaultView;
    if (view && this.routeHandler) {
      view.removeEventListener('popstate', this.routeHandler);
    }
    if (this.navigation && this.routeHandler) {
      this.navigation.removeEventListener('navigate', this.routeHandler);
    }
    this.navigation = null;
    this.routeHandler = null;

    for (const timer of this.timers) {
      clearTimeout(timer);
    }
    this.timers.clear();

    const invalidatedCleanup = this.invalidatedCleanup;
    this.invalidatedCleanup = null;
    invalidatedCleanup?.();

    clearRuntimeActive();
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

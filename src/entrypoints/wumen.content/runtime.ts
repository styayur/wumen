import { browser } from 'wxt/browser';
import { createAdapterForSite } from '@/adapters';
import type { AdapterEnvironment, SiteAdapter } from '@/core/adapter-manager';
import { createEmptyDiagnostics, pushError } from '@/core/diagnostics';
import { watchRoutes } from '@/core/page-context';
import { ResourceRegistry, ResourceScope, TaskScheduler } from '@/core/runtime';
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
  private readonly scope = new ResourceScope(new ResourceRegistry());
  private readonly scheduler = new TaskScheduler();
  private readonly session = new Map<string, unknown>();
  private adapterScope: ResourceScope | null = null;
  private departing = false;
  private suspended = false;
  private transition = 0;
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
    if (typeof removeInvalidated === 'function') this.scope.add('listener', removeInvalidated);

    const view = this.doc.defaultView;
    if (view) {
      this.scope.listen(view, 'pagehide', (event) => {
        if (!(event as PageTransitionEvent).persisted) {
          this.dispose();
          return;
        }
        this.transition++;
        this.suspended = true;
        this.disableAdapter();
      });
      this.scope.listen(view, 'pageshow', (event) => {
        if (!(event as PageTransitionEvent).persisted || !this.suspended) return;
        const token = ++this.transition;
        const previous = this.settings;
        void this.bridge
          .loadSettings()
          .then((settings) => {
            if (this.disposed || token !== this.transition) return;
            this.suspended = false;
            this.departing = false;
            // A newer storage event wins over the snapshot from the cache restore.
            this.handleSettingsChange(
              this.settings !== previous && this.settings ? this.settings : settings,
            );
          })
          .catch((error) => pushError(this.errors, error));
      });
    }
    const initial = await this.bridge.loadSettings();
    const settings = this.settings ?? initial;
    if (this.disposed) {
      return;
    }
    this.settings = settings;
    const siteSettings = getSiteSettings(settings, this.site.id);

    this.scope.add(
      'listener',
      this.bridge.subscribeSettings((next) => {
        this.handleSettingsChange(next);
      }),
    );
    this.scope.add(
      'listener',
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
    if (
      this.settings?.globallyEnabled === false ||
      this.disposed ||
      this.adapter ||
      this.departing ||
      this.suspended ||
      !this.isCurrentSite(this.getUrl())
    ) {
      return;
    }
    const scope = this.scope.child();
    this.adapterScope = scope;
    try {
      const adapter = this.adapterFactory(this.site.id, {
        document: this.doc,
        features: siteSettings.features,
        getUrl: this.getUrl,
        scope,
        scheduler: this.scheduler,
        session: this.session,
      });
      if (!adapter) {
        this.disableAdapter();
        return;
      }
      this.adapter = adapter;
      await adapter.initialize();
    } catch (error) {
      // An older initialization must not disable a replacement adapter.
      if (this.adapterScope === scope) {
        pushError(this.errors, error);
        this.disableAdapter();
      }
    }
  }

  private disableAdapter(): void {
    const adapter = this.adapter;
    const scope = this.adapterScope;
    this.adapter = null;
    this.adapterScope = null;
    try {
      adapter?.dispose();
    } catch (error) {
      pushError(this.errors, error);
    } finally {
      this.disposeScope(scope);
    }
  }

  private disposeScope(scope: ResourceScope | null): void {
    try {
      scope?.dispose();
    } catch (error) {
      pushError(this.errors, error);
    }
  }

  private isCurrentSite(url: string): boolean {
    return matchSiteUrl(url)?.id === this.site.id;
  }

  private resumeCurrentSite(): void {
    if (!this.settings || this.adapter) return;
    const siteSettings = getSiteSettings(this.settings, this.site.id);
    if (siteSettings.enabled) void this.enableAdapter(siteSettings);
  }

  private handleSettingsChange(next: WumenSettings): void {
    if (this.disposed) {
      return;
    }
    const previous = this.settings;
    this.settings = next;
    const siteSettings = getSiteSettings(next, this.site.id);

    if (next.globallyEnabled === false || !siteSettings.enabled) {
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
    watchRoutes(
      this.doc,
      this.getUrl,
      (url) => {
        if (this.disposed) return;
        this.departing = false;
        if (!this.isCurrentSite(url)) {
          this.disableAdapter();
        } else if (!this.adapter) {
          this.resumeCurrentSite();
        } else if (this.adapter.changeRoute) {
          this.adapter.changeRoute(url);
        } else {
          this.adapter.applyRules();
        }
      },
      this.scope,
    );

    const view = this.doc.defaultView as (Window & { navigation?: EventTarget }) | null;
    const navigation = view?.navigation;
    if (!navigation) return;

    this.scope.listen(navigation, 'navigate', (event) => {
      const destination = (event as Event & { destination?: { url?: string } }).destination?.url;
      if (this.disposed || event.defaultPrevented || !destination) return;
      // A proposal can suspend work on departure, but never starts a new route.
      if (!this.isCurrentSite(destination)) {
        this.departing = true;
        this.disableAdapter();
      } else if (this.departing) {
        this.departing = false;
        this.resumeCurrentSite();
      }
    });
    this.scope.listen(navigation, 'navigateerror', () => {
      if (!this.departing) return;
      this.departing = false;
      this.resumeCurrentSite();
    });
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
      case 'wumen:pause':
        // Keep the document's trusted choices while paused. Permission loss
        // still tears down the entire bridge via site-disabled below.
        if (message.siteId === this.site.id) this.disableAdapter();
        sendResponse({ ok: message.siteId === this.site.id });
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
    const diagnostics =
      this.adapter?.getDiagnostics() ??
      createEmptyDiagnostics(this.site.id, this.site.adapterVersion, this.getUrl());
    const resources = this.scope.registry.snapshot();
    return {
      ...diagnostics,
      siteEnabled:
        this.settings && this.settings.globallyEnabled !== false
          ? getSiteSettings(this.settings, this.site.id).enabled
          : false,
      errors: [...diagnostics.errors, ...this.errors].slice(0, 20),
      resourceCounters: {
        ledgerEntries: diagnostics.resourceCounters?.ledgerEntries ?? 0,
        eventListeners: resources.listener,
        mutationObservers: diagnostics.resourceCounters?.mutationObservers ?? resources.observer,
        animationFrames: resources.raf,
        observerSubscriptions: resources.subscription,
        timers: resources.timer,
        pendingTasks: resources.task,
        pageContexts: resources.context,
        domResources: resources.dom,
        released: resources.released,
      },
    };
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.disableAdapter();
    this.disposeScope(this.scope);
    this.session.clear();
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

import { inspectContent } from '@/core/content';
import { createContinuity } from '@/core/continuity';
import { matchSiteUrl } from '@/shared/sites';
import { pushError, sanitizeError, sanitizeUrl } from '@/core/diagnostics';
import type { EnhancementFactory, SiteEnhancement } from '@/core/enhancement';
import { GateController } from '@/core/gate-intelligence';
import type { GateProfile } from '@/core/gate-intelligence/types';
import { ObserverHub, MutationBuffer, type MutationBatch } from '@/core/observation';
import { contextChanged, resolvePageContext, type PageContext } from '@/core/page-context';
import { ResourceRegistry, ResourceScope, TaskScheduler } from '@/core/runtime';
import { RuleEngine } from '@/core/rule-engine';
import { inspectPage } from '@/core/rule-engine/page-state';
import { RuleRegistry } from '@/core/rule-spec';
import type {
  AdapterDiagnostics,
  AdapterStatus,
  EnginePerformance,
  FeatureId,
  FeatureFlags,
  PageReport,
  Rule,
  RuleDegradation,
  SiteDefinition,
  SiteId,
} from '@/shared/types';

export interface AdapterEnvironment {
  document: Document;
  features: FeatureFlags;
  getUrl: () => string;
  scope?: ResourceScope;
  scheduler?: TaskScheduler;
  session?: Map<string, unknown>;
}

export interface SiteAdapter {
  readonly id: SiteId;
  readonly name: string;
  readonly domains: readonly string[];
  readonly version: string;
  readonly capabilities: readonly FeatureId[];
  match(url: URL | string): boolean;
  initialize(): Promise<void>;
  applyRules(): void;
  changeRoute?(url: string): void;
  observe(): void;
  dispose(): void;
  getDiagnostics(): AdapterDiagnostics;
}

const OBSERVE_DEBOUNCE_MS = 120;
const OBSERVE_ATTRIBUTES = [
  'class',
  'id',
  'hidden',
  'aria-hidden',
  'aria-label',
  'href',
  'data-testid',
  'data-test-id',
  'data-promoted',
  'role',
  'data-e2e',
  'action-type',
  'style',
  'type',
  'name',
  'autocomplete',
  'src',
];

const EMPTY_PAGE: PageReport = {
  contentDetected: false,
  loginWallVisible: false,
  restrictionSignal: null,
};

const EMPTY_PERFORMANCE: EnginePerformance = {
  totalRuns: 0,
  selectorScans: 0,
  lastRunMs: 0,
  p50Ms: 0,
  p95Ms: 0,
  maxMs: 0,
  ruleTimings: [],
};

export class BaseAdapter implements SiteAdapter {
  readonly id: SiteId;
  readonly name: string;
  readonly domains: readonly string[];
  readonly version: string;
  readonly capabilities: readonly FeatureId[];

  private readonly site: SiteDefinition;
  private readonly rules: RuleRegistry;
  private readonly compatibility: RuleDegradation[] = [];
  private readonly env: AdapterEnvironment;
  private readonly gateProfile: GateProfile | null;
  private engine: RuleEngine | null = null;
  private gate: GateController | null = null;
  private readonly enhancementFactory: EnhancementFactory | null;
  private readonly scope: ResourceScope;
  private readonly scheduler: TaskScheduler;
  private readonly hub: ObserverHub;
  private readonly session: Map<string, unknown>;
  private continuity: SiteEnhancement | null = null;
  private enhancement: SiteEnhancement | null = null;
  private pending = new MutationBuffer();
  private awaitingBody = false;
  private lastPolicy = 0;
  private refreshOnAllow = false;
  private refreshProtection = false;
  private routeScope: ResourceScope | null = null;
  private context: PageContext | null = null;
  private url = '';
  private observedUrl = '';
  private generation = 0;
  private observing = false;
  private running = false;
  private disposed = false;
  private applyCount = 0;
  private lastRunAt: string | null = null;
  private fatalError: string | null = null;
  private readonly errors: string[] = [];

  constructor(
    site: SiteDefinition,
    rules: readonly Rule[],
    env: AdapterEnvironment,
    gateProfile: GateProfile | null = null,
    enhancementFactory: EnhancementFactory | null = null,
  ) {
    this.site = site;
    this.id = site.id;
    this.name = site.name;
    this.domains = site.domains;
    this.version = site.adapterVersion;
    this.capabilities = site.capabilities;
    const validation = { document: env.document };
    this.rules = new RuleRegistry([], validation);
    for (const rule of rules) {
      try {
        if (rule.platform !== site.id) throw new TypeError('site does not match adapter');
        this.rules.registerLegacy(rule);
      } catch (error) {
        this.compatibility.push({
          ruleId: rule.id,
          kind: 'safety',
          reason: `legacy-spec: ${sanitizeError(error)}`,
        });
      }
    }
    this.env = env;
    this.session = env.session ?? new Map();
    this.gateProfile = gateProfile;
    this.enhancementFactory = enhancementFactory;
    this.scope = env.scope?.child() ?? new ResourceScope(new ResourceRegistry());
    this.scheduler = env.scheduler ?? new TaskScheduler();
    this.hub = ObserverHub.forDocument(env.document);
  }

  match(url: URL | string): boolean {
    try {
      return matchSiteUrl(new URL(url, this.env.getUrl()))?.id === this.id;
    } catch {
      return false;
    }
  }

  async initialize(): Promise<void> {
    if (this.disposed || this.running) {
      return;
    }
    this.running = true;
    this.changeRoute(this.env.getUrl());
  }

  changeRoute(url: string): void {
    if (!this.running || this.url === url) return;
    this.closePage();
    this.url = url;
    this.observedUrl = this.env.getUrl();
    const document = this.env.document;
    this.awaitingBody = document.readyState === 'loading' && !document.body?.firstElementChild;
    const scope = this.scope.child();
    this.routeScope = scope;
    scope.add('context', () => {
      this.context = null;
    });
    const generation = ++this.generation;
    const getContext = () => this.context ?? resolvePageContext(document, this.id, url, generation);
    this.context = getContext();
    const allows = (feature: FeatureId) => this.gate?.allowsFeature(feature) ?? true;
    const engine = new RuleEngine({
      document,
      url,
      session: this.session,
      specs: this.rules.list({ pageType: this.context.pageType }),
      scheduleContinuation: () => this.queueBatch(scope),
      intentChanged: () => this.queueBatch(scope),
      features: this.env.features,
      site: this.site,
      scope,
      allows,
      protects: (element) => this.gate?.protects(element) ?? false,
    });
    this.engine = engine;
    scope.add('dom', () => this.hub.write(() => engine.restore()));
    if (this.gateProfile) {
      const gate = new GateController({
        document,
        profile: this.gateProfile,
        getUrl: () => url,
        features: this.env.features,
        isUserInitiated: () => engine.hasActiveLoginIntent(),
        beforeSoftDismiss: () => this.continuity?.beforeSoftDismiss?.(),
        schedule: (callback, delayMs) =>
          this.scheduler.schedule(
            scope,
            'gate',
            () => {
              callback();
              if (this.lastPolicy !== gate.policyRevision) this.queueBatch(scope);
            },
            delayMs,
          ),
        getContext,
        write: (callback) => this.hub.write(callback),
      });
      this.gate = gate;
      scope.add('dom', () => this.hub.write(() => gate.dispose()));
      gate.start();
      const onMedia = (event: Event) => {
        const node = event.target as Element | null;
        if (!node?.matches?.('img,video,audio')) return;
        this.queueBatch(scope, {
          added: [],
          removed: [],
          parents: [],
          text: [],
          attributes: new Map([[node, new Set(['src'])]]),
        });
      };
      scope.listen(document, 'loadeddata', onMedia, true);
      scope.listen(document, 'load', onMedia, true);
    }
    if (this.site.semanticPrompts && document.defaultView)
      scope.listen(document.defaultView, 'resize', () => this.queueBatch(scope));
    scope.listen(document, 'visibilitychange', () => {
      if (!document.hidden) this.queueBatch(scope);
    });
    // A streamed document can deliver just the header in the first body
    // batch. Flush queued parser changes once without rescanning an idle
    // document or changing the debounce for subsequent SPA updates.
    if (document.readyState === 'loading') {
      const release = scope.listen(document, 'DOMContentLoaded', () => {
        release();
        // The parser's final MutationObserver delivery can follow this
        // listener. Cross the microtask checkpoint before checking the queue.
        this.scheduler.schedule(
          scope,
          'parser-ready',
          () => this.scheduler.expedite(scope, 'apply'),
          1,
        );
      });
    }
    this.observe();
    this.runRules();
    if (scope.disposed) return;
    const startLayer = (factory: EnhancementFactory | typeof createContinuity) => {
      const child = scope.child();
      try {
        const instance = factory(
          {
            document,
            getUrl: this.env.getUrl,
            runtime: {
              hub: this.hub,
              scope: child,
              scheduler: this.scheduler,
              getContext,
              session: this.session,
              allows,
              isUserInitiated: () => engine.hasActiveLoginIntent(),
              protects: (element) =>
                !!this.gate && (this.gate.pending || this.gate.protects(element)),
              isDeparting: () => this.disposed,
            },
          },
          this.env.features,
        );
        if (instance) {
          scope.add('dom', () => instance.dispose());
          instance.start();
          return instance;
        }
      } catch (error) {
        pushError(this.errors, error);
      }
      child.dispose();
      return null;
    };
    if (this.env.features.continuity) this.continuity = startLayer(createContinuity);
    if (this.enhancementFactory && !scope.disposed)
      this.enhancement = startLayer(this.enhancementFactory);
  }

  applyRules(): void {
    if (this.disposed) return;
    const url = this.env.getUrl();
    if (url !== this.url && this.match(url)) this.changeRoute(url);
    else this.runRules();
  }

  observe(): void {
    const scope = this.routeScope;
    if (!scope || this.observing) return;
    this.observing = true;
    this.hub.subscribe(scope, (batch) => this.queueBatch(scope, batch), {
      attributes: [...OBSERVE_ATTRIBUTES, ...(this.engine?.observedAttributes ?? [])],
      characterData: true,
    });
  }

  private queueBatch(scope: ResourceScope, batch?: MutationBatch): void {
    if (scope.disposed || scope !== this.routeScope) return;
    if (batch) {
      // A browser without the Navigation API can still observe SPA rerenders.
      const url = this.env.getUrl();
      if (url !== this.observedUrl && url !== this.url && this.match(url)) {
        this.changeRoute(url);
        return;
      }
      if (!this.context || contextChanged(this.context, batch)) {
        this.context = resolvePageContext(this.env.document, this.id, this.url, this.generation);
      }
      // This subscription runs before any enhancement sees the batch. Close
      // player access until new restriction evidence has been evaluated.
      this.gate?.invalidate(batch);
      this.refreshOnAllow ||= this.gate?.allowsFeature('player') === false;
      this.refreshProtection ||= this.gate?.pending === true;
      this.pending.merge(batch);
    }
    // At document_start the initial scan often sees only the head. Expedite
    // the first body batch once, retaining normal throttling for the rest.
    const firstBody = this.awaitingBody && !!batch && !!this.env.document.body?.firstElementChild;
    if (firstBody) this.awaitingBody = false;
    this.scheduler.schedule(
      scope,
      'apply',
      () => {
        const merged = this.pending.finish(this.env.document);
        this.pending = new MutationBuffer();
        this.runRules(merged);
      },
      firstBody ? 0 : batch && this.env.document.hidden ? 500 : OBSERVE_DEBOUNCE_MS,
    );
  }

  private closePage(): void {
    try {
      this.routeScope?.dispose();
    } catch (error) {
      pushError(this.errors, error);
    }
    this.routeScope = null;
    this.enhancement = null;
    this.continuity = null;
    this.pending = new MutationBuffer();
    this.lastPolicy = 0;
    this.refreshOnAllow = false;
    this.refreshProtection = false;
    this.observing = false;
    this.gate = null;
    this.engine = null;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.running = false;
    this.closePage();
    this.scope.dispose();
    if (!this.env.session) this.session.clear();
  }

  getDiagnostics(): AdapterDiagnostics {
    const engineErrors = this.engine?.getErrors() ?? [];
    const page = this.inspectPage();
    const gate = this.gate?.getDiagnostics() ?? null;
    const availability = inspectContent(
      this.env.document,
      this.site,
      this.context?.pageType ?? 'unknown',
      gate?.gateType === 'auth-required',
    );
    if (availability.state === 'PARTIAL' || availability.state === 'AVAILABLE')
      page.contentDetected = true;
    else if (this.id === 'douyin') page.contentDetected = false;
    const status = this.status(page);
    const resources = this.scope.registry.snapshot();
    const counters = {
      ledgerEntries: this.engine?.getOwnedAttributeCount() ?? 0,
      eventListeners: resources.listener,
      mutationObservers: this.hub.snapshot().actualObservers,
      animationFrames: resources.raf,
      observerSubscriptions: resources.subscription,
      timers: resources.timer,
      pendingTasks: resources.task,
      pageContexts: resources.context,
      domResources: resources.dom,
      released: resources.released,
    };
    return {
      siteId: this.id,
      adapterVersion: this.version,
      running: this.running && !this.disposed,
      observerActive: this.observing,
      lastRunAt: this.lastRunAt,
      applyCount: this.applyCount,
      ruleStats: [
        ...(this.engine?.getRuleStats() ?? []),
        ...(this.enhancement?.getRuleStats?.() ?? []),
      ],
      errors: [...this.errors, ...engineErrors].slice(0, 20),
      url: sanitizeUrl(this.env.getUrl()),
      status,
      statusReason: this.statusReason(status, page),
      page,
      availability,
      gate,
      player: this.enhancement?.getDiagnostics?.(),
      degradations: [...this.compatibility, ...(this.engine?.getDegradations() ?? [])],
      performance: this.engine?.getPerformance() ?? { ...EMPTY_PERFORMANCE },
      resourceCounters: counters,
      corePerformance: {
        observation: this.hub.snapshot(),
        scheduler: this.scheduler.snapshot(),
        ...(this.engine?.getExecutionMetrics() ?? { legacyFallbackRuns: 0, legacyFallbackMs: 0 }),
        gatePerformance: this.gate?.getPerformance(),
        gateAllowed:
          this.gate?.allowsFeature(this.id === 'douyin' ? 'player' : 'login-wall') ?? true,
        pageState: this.context?.state ?? 'unknown',
        generation: this.generation,
        pageType: this.context?.pageType ?? 'unknown',
      },
    };
  }

  private inspectPage(): PageReport {
    try {
      return inspectPage(this.env.document, this.site, this.env.getUrl());
    } catch (error) {
      pushError(this.errors, error);
      return { ...EMPTY_PAGE };
    }
  }

  private status(page: PageReport): AdapterStatus {
    if (this.fatalError) {
      return 'error';
    }
    if (this.gate) {
      if (!page.contentDetected && page.restrictionSignal) return 'restricted';
      return this.gate.isRestricted ? 'restricted' : 'running';
    }
    if (page.restrictionSignal || page.loginWallVisible) {
      return 'restricted';
    }
    return 'running';
  }

  private statusReason(status: AdapterStatus, page: PageReport): string | null {
    if (status === 'error') {
      return this.fatalError;
    }
    if (this.gate) {
      if (!this.gate.isRestricted) {
        return status === 'restricted' ? 'page:restricted' : null;
      }
      const gate = this.gate.getDiagnostics();
      return `gate:${gate.gateType}:${gate.content}`;
    }
    if (page.restrictionSignal) {
      return page.restrictionSignal;
    }
    if (page.loginWallVisible) {
      return 'login-wall-visible';
    }
    return null;
  }

  private runRules(batch?: MutationBatch): void {
    const engine = this.engine;
    const scope = this.routeScope;
    if (this.disposed || !engine || !scope || scope.disposed) return;
    try {
      // Only the initial/explicit scan needs unconditional evaluation. Running
      // this before rules captures initial evidence without a duplicate pass.
      if (batch) this.gate?.evaluateChanges();
      else this.gate?.evaluateNow(true);
      // Native recovery may have navigated synchronously.
      if (scope.disposed) return;
      const revision = this.gate?.policyRevision ?? 0;
      this.hub.write(() => engine.apply(batch, revision !== this.lastPolicy));
      if (scope.disposed) return;
      this.continuity?.refresh?.();
      const protectionChanged = this.refreshProtection || revision !== this.lastPolicy;
      this.refreshProtection = false;
      this.lastPolicy = revision;
      this.applyCount += 1;
      this.lastRunAt = new Date().toISOString();
      if (protectionChanged || this.id === 'bilibili') {
        // A gate revision also covers allow -> deny: the behavior layer must be
        // able to restore native state before it stops operating.
        if (protectionChanged) this.enhancement?.refresh?.();
      } else if (this.gate && !this.gate.allowsFeature('player')) this.refreshOnAllow = true;
      else if (this.refreshOnAllow) {
        this.refreshOnAllow = false;
        this.enhancement?.refresh?.();
      }
    } catch (error) {
      this.fatalError = sanitizeError(error);
      pushError(this.errors, error);
    }
  }
}

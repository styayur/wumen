import { pushError, sanitizeError, sanitizeUrl } from '@/core/diagnostics';
import type { EnhancementFactory } from '@/core/enhancement';
import { GateController } from '@/core/gate-intelligence';
import type { GateProfile } from '@/core/gate-intelligence/types';
import { ObserverHub } from '@/core/observation';
import { resolvePageContext, type PageContext } from '@/core/page-context';
import { ResourceRegistry, ResourceScope, TaskScheduler } from '@/core/runtime';
import { RuleEngine } from '@/core/rule-engine';
import { inspectPage } from '@/core/rule-engine/page-state';
import {
  adaptLegacyRule,
  isBilibiliProceduralHideRule,
  RuleRegistry,
  toLegacyRule,
} from '@/core/rule-spec';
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
const OBSERVE_ATTRIBUTES = ['class', 'id', 'hidden', 'aria-hidden'];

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
  private readonly session = new Map<string, unknown>();
  private routeScope: ResourceScope | null = null;
  private context: PageContext | null = null;
  private url = '';
  private generation = 0;
  private observing = false;
  private legacyFallbackRuns = 0;
  private legacyFallbackMs = 0;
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
        this.rules.register(adaptLegacyRule(rule, validation));
      } catch (error) {
        this.compatibility.push({
          ruleId: rule.id,
          kind: 'safety',
          reason: `legacy-spec: ${sanitizeError(error)}`,
        });
      }
    }
    this.env = env;
    this.gateProfile = gateProfile;
    this.enhancementFactory = enhancementFactory;
    this.scope = env.scope?.child() ?? new ResourceScope(new ResourceRegistry());
    this.scheduler = env.scheduler ?? new TaskScheduler();
    this.hub = ObserverHub.forDocument(env.document);
  }

  match(url: URL | string): boolean {
    let hostname: string;
    try {
      hostname = new URL(url, this.env.getUrl()).hostname.toLowerCase();
    } catch {
      return false;
    }
    return this.domains.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`));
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
    const document = this.env.document;
    const scope = this.scope.child();
    this.routeScope = scope;
    scope.add('context', () => {
      this.context = null;
    });
    const generation = ++this.generation;
    const getContext = () => this.context ?? resolvePageContext(document, this.id, url, generation);
    this.context = getContext();
    const allows = (feature: FeatureId) => this.gate?.allowsFeature(feature) ?? true;
    const rules = this.rules
      .list({ pageType: this.context.pageType })
      .flatMap((spec) => (isBilibiliProceduralHideRule(spec) ? [] : [toLegacyRule(spec)]));
    const engine = new RuleEngine({
      document,
      rules,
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
        schedule: (callback, delayMs) => this.scheduler.schedule(scope, 'gate', callback, delayMs),
        getContext,
        write: (callback) => this.hub.write(callback),
      });
      this.gate = gate;
      scope.add('dom', () => this.hub.write(() => gate.dispose()));
      gate.captureBaseline();
      gate.start();
    }
    this.runRules(false);
    this.observe();
    if (this.enhancementFactory) {
      const enhancementScope = scope.child();
      try {
        const enhancement = this.enhancementFactory(
          {
            document,
            getUrl: () => url,
            runtime: {
              hub: this.hub,
              scope: enhancementScope,
              scheduler: this.scheduler,
              getContext,
              session: this.session,
              allows,
            },
          },
          this.env.features,
        );
        scope.add('dom', () => enhancement.dispose());
        enhancement.start();
      } catch (error) {
        enhancementScope.dispose();
        pushError(this.errors, error);
      }
    }
  }

  applyRules(): void {
    if (this.disposed) return;
    const url = this.env.getUrl();
    if (url !== this.url && this.match(url)) this.changeRoute(url);
    else this.runRules(false);
  }

  observe(): void {
    const scope = this.routeScope;
    if (!scope || this.observing) return;
    this.observing = true;
    this.hub.subscribe(
      scope,
      (batch) => {
        if (scope.disposed) return;
        const context = this.context;
        if (
          !context?.root?.isConnected ||
          [context.content, context.player, context.feed].some(
            (root) => root && !root.isConnected,
          ) ||
          batch.added.some((node) => node.matches('html, body, main, [role="main"]'))
        ) {
          this.context = resolvePageContext(this.env.document, this.id, this.url, this.generation);
        }
        if (batch.added.length || batch.removed.length || batch.attributes.size) {
          this.scheduler.schedule(
            scope,
            'legacy-apply',
            () => this.runRules(true),
            OBSERVE_DEBOUNCE_MS,
          );
        }
      },
      { attributes: OBSERVE_ATTRIBUTES },
    );
  }

  private closePage(): void {
    try {
      this.routeScope?.dispose();
    } catch (error) {
      pushError(this.errors, error);
    }
    this.routeScope = null;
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
    this.session.clear();
  }

  getDiagnostics(): AdapterDiagnostics {
    const engineErrors = this.engine?.getErrors() ?? [];
    const page = this.inspectPage();
    const status = this.status(page);
    const resources = this.scope.registry.snapshot();
    const counters = {
      ledgerEntries: this.engine?.getOwnedAttributeCount() ?? 0,
      eventListeners: resources.listener,
      mutationObservers: resources.observer,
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
      ruleStats: this.engine?.getRuleStats() ?? [],
      errors: [...this.errors, ...engineErrors].slice(0, 20),
      url: sanitizeUrl(this.env.getUrl()),
      status,
      statusReason: this.statusReason(status, page),
      page,
      gate: this.gate?.getDiagnostics() ?? null,
      degradations: [...this.compatibility, ...(this.engine?.getDegradations() ?? [])],
      performance: this.engine?.getPerformance() ?? { ...EMPTY_PERFORMANCE },
      resourceCounters: counters,
      corePerformance: {
        observation: this.hub.snapshot(),
        scheduler: this.scheduler.snapshot(),
        legacyFallbackRuns: this.legacyFallbackRuns,
        legacyFallbackMs: this.legacyFallbackMs,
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
        return null;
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

  private runRules(fallback: boolean): void {
    if (this.disposed || !this.engine) {
      return;
    }
    // Gate judgement runs before rules so a dialog inserted at runtime is
    // evidenced before a rule hides it. Later evaluation stays debounced.
    try {
      this.gate?.evaluateNow(true);
    } catch (error) {
      pushError(this.errors, error);
    }
    const engine = this.engine;
    const started = performance.now();
    try {
      this.hub.write(() => engine.apply());
      this.applyCount += 1;
      this.lastRunAt = new Date().toISOString();
    } catch (error) {
      this.fatalError = sanitizeError(error);
      pushError(this.errors, error);
    } finally {
      if (fallback) {
        this.legacyFallbackRuns += 1;
        this.legacyFallbackMs += performance.now() - started;
      }
    }
    this.gate?.requestEvaluation();
  }
}

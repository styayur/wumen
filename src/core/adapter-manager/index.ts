import { pushError, sanitizeError, sanitizeUrl } from '@/core/diagnostics';
import type { EnhancementFactory, SiteEnhancement } from '@/core/enhancement';
import { GateController } from '@/core/gate-intelligence';
import type { GateProfile } from '@/core/gate-intelligence/types';
import { RuleEngine } from '@/core/rule-engine';
import { inspectPage } from '@/core/rule-engine/page-state';
import type {
  AdapterDiagnostics,
  AdapterStatus,
  EnginePerformance,
  FeatureId,
  FeatureFlags,
  PageReport,
  Rule,
  SiteDefinition,
  SiteId,
} from '@/shared/types';

export interface AdapterEnvironment {
  document: Document;
  features: FeatureFlags;
  getUrl: () => string;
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
  private readonly rules: readonly Rule[];
  private readonly env: AdapterEnvironment;
  private readonly gateProfile: GateProfile | null;
  private engine: RuleEngine | null = null;
  private gate: GateController | null = null;
  private enhancement: SiteEnhancement | null = null;
  private readonly enhancementFactory: EnhancementFactory | null;
  private observer: MutationObserver | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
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
    this.rules = rules;
    this.env = env;
    this.gateProfile = gateProfile;
    this.enhancementFactory = enhancementFactory;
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
    this.engine = new RuleEngine({
      document: this.env.document,
      rules: this.rules,
      features: this.env.features,
      site: this.site,
    });
    if (this.gateProfile) {
      this.gate = new GateController({
        document: this.env.document,
        profile: this.gateProfile,
        getUrl: this.env.getUrl,
        features: this.env.features,
        isUserInitiated: () => this.engine?.hasActiveLoginIntent() ?? false,
      });
      // Evidence must be captured while the login dialog is still visible;
      // legacy rules below may hide it in the same tick.
      this.gate.captureBaseline();
    }
    try {
      this.runRules();
    } catch (error) {
      this.fatalError = sanitizeError(error);
      pushError(this.errors, error);
    }
    this.gate?.start();
    if (this.enhancementFactory) {
      try {
        this.enhancement = this.enhancementFactory(
          { document: this.env.document, getUrl: this.env.getUrl },
          this.env.features,
        );
        this.enhancement.start();
      } catch (error) {
        pushError(this.errors, error);
      }
    }
    this.observe();
  }

  applyRules(): void {
    if (this.disposed) {
      return;
    }
    this.runRules();
  }

  observe(): void {
    if (this.disposed || this.observer || !this.env.document.documentElement) {
      return;
    }

    const root = this.env.document.documentElement;
    this.observer = new MutationObserver((mutations) => {
      if (this.disposed || !this.engine || this.engine.isApplying()) {
        return;
      }
      if (!mutations.some(isRelevantMutation)) {
        return;
      }
      this.scheduleApply();
    });
    this.observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [...OBSERVE_ATTRIBUTES],
    });
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.running = false;

    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.observer?.disconnect();
    this.observer = null;
    try {
      this.enhancement?.dispose();
    } catch (error) {
      pushError(this.errors, error);
    }
    this.enhancement = null;
    this.gate?.dispose();
    this.gate = null;
    this.engine?.restore();
    this.engine = null;
  }

  getDiagnostics(): AdapterDiagnostics {
    const engineErrors = this.engine?.getErrors() ?? [];
    const page = this.inspectPage();
    const status = this.status(page);
    const counters = this.engine
      ? {
          ledgerEntries: this.engine.getOwnedAttributeCount(),
          eventListeners: this.engine.getListenerCount(),
          mutationObservers: this.observer ? 1 : 0,
        }
      : undefined;
    return {
      siteId: this.id,
      adapterVersion: this.version,
      running: this.running && !this.disposed,
      observerActive: this.observer !== null,
      lastRunAt: this.lastRunAt,
      applyCount: this.applyCount,
      ruleStats: this.engine?.getRuleStats() ?? [],
      errors: [...this.errors, ...engineErrors].slice(0, 20),
      url: sanitizeUrl(this.env.getUrl()),
      status,
      statusReason: this.statusReason(status, page),
      page,
      gate: this.gate?.getDiagnostics() ?? null,
      degradations: this.engine?.getDegradations() ?? [],
      performance: this.engine?.getPerformance() ?? { ...EMPTY_PERFORMANCE },
      resourceCounters: counters,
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

  private scheduleApply(): void {
    if (this.timer !== null) {
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      this.runRules();
    }, OBSERVE_DEBOUNCE_MS);
  }

  private runRules(): void {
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
    try {
      this.engine.apply();
      this.applyCount += 1;
      this.lastRunAt = new Date().toISOString();
    } catch (error) {
      pushError(this.errors, error);
    }
    this.gate?.requestEvaluation();
  }
}

function isElementNode(node: unknown): node is Element {
  return Boolean(node) && (node as Node).nodeType === 1;
}

function isRelevantMutation(mutation: MutationRecord): boolean {
  if (mutation.type === 'attributes') {
    if (!RuleEngine.isEphemeralAttribute(mutation.attributeName)) {
      return false;
    }
    const target = mutation.target;
    return !(isElementNode(target) && target.hasAttribute('data-wumen-owner'));
  }
  if (mutation.type !== 'childList') {
    return false;
  }
  if (mutation.removedNodes.length > 0) {
    return true;
  }
  for (const node of mutation.addedNodes) {
    if (!isElementNode(node)) {
      continue;
    }
    if (node.id === 'wumen-style' || node.id.startsWith('wumen-style-')) {
      continue;
    }
    if (node.hasAttribute('data-wumen-owner')) {
      continue;
    }
    return true;
  }
  return false;
}

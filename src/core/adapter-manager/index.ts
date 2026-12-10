import { pushError, sanitizeError, sanitizeUrl } from '@/core/diagnostics';
import { RuleEngine } from '@/core/rule-engine';
import type {
  AdapterDiagnostics,
  FeatureId,
  FeatureFlags,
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

export class BaseAdapter implements SiteAdapter {
  readonly id: SiteId;
  readonly name: string;
  readonly domains: readonly string[];
  readonly version: string;
  readonly capabilities: readonly FeatureId[];

  private readonly site: SiteDefinition;
  private readonly rules: readonly Rule[];
  private readonly env: AdapterEnvironment;
  private engine: RuleEngine | null = null;
  private observer: MutationObserver | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private disposed = false;
  private applyCount = 0;
  private lastRunAt: string | null = null;
  private readonly errors: string[] = [];

  constructor(site: SiteDefinition, rules: readonly Rule[], env: AdapterEnvironment) {
    this.site = site;
    this.id = site.id;
    this.name = site.name;
    this.domains = site.domains;
    this.version = site.adapterVersion;
    this.capabilities = site.capabilities;
    this.rules = rules;
    this.env = env;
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
    });
    this.runRules();
    this.observe();
  }

  applyRules(): void {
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
    this.observer.observe(root, { childList: true, subtree: true });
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
    this.engine?.restore();
    this.engine = null;
  }

  getDiagnostics(): AdapterDiagnostics {
    const engineErrors = this.engine?.getErrors() ?? [];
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
    };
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
    try {
      this.engine.apply();
      this.applyCount += 1;
      this.lastRunAt = new Date().toISOString();
    } catch (error) {
      pushError(this.errors, sanitizeError(error));
    }
  }
}

function isRelevantMutation(mutation: MutationRecord): boolean {
  if (mutation.type !== 'childList') {
    return false;
  }
  for (const node of mutation.addedNodes) {
    if (node.nodeType !== 1) {
      continue;
    }
    const element = node as Element;
    if (element.id === 'wumen-style' || element.hasAttribute('data-wumen-hidden')) {
      continue;
    }
    return true;
  }
  return false;
}

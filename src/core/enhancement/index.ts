import type { ObserverHub } from '@/core/observation';
import type { PageContext } from '@/core/page-context';
import type { ResourceScope, TaskScheduler } from '@/core/runtime';
import type { FeatureFlags, FeatureId, PlayerDiagnostics, RuleRunStat } from '@/shared/types';

export interface EnhancementEnvironment {
  document: Document;
  getUrl: () => string;
  runtime?: {
    hub: ObserverHub;
    scope: ResourceScope;
    scheduler: TaskScheduler;
    getContext: () => PageContext;
    session: Map<string, unknown>;
    protects?: (element: Element) => boolean;
    isDeparting?: () => boolean;
    allows: (feature: FeatureId) => boolean;
  };
}

/** A site-local behavior layer that is not expressible as a selector rule. */
export interface SiteEnhancement {
  start(): void;
  refresh?(): void;
  getRuleStats?(): RuleRunStat[];
  getDiagnostics?(): PlayerDiagnostics;
  dispose(): void;
}

export type EnhancementFactory = (
  env: EnhancementEnvironment,
  features: FeatureFlags,
) => SiteEnhancement;

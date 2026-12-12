import type { GateDiagnostics } from '@/core/gate-intelligence/types';
import type { ObserverHub } from '@/core/observation';
import type { PageType } from '@/core/page-context';
import type { TaskScheduler } from '@/core/runtime';

export type SiteId = 'zhihu' | 'xiaohongshu' | 'douyin' | 'bilibili' | 'weibo' | 'rednote';

export type FeatureId =
  'login-wall' | 'ads' | 'app-prompt' | 'copy' | 'video' | 'recommend' | 'live' | 'player';

export type Confidence = 'high' | 'medium' | 'low';

export type RuleAction =
  | 'hide'
  | 'removeOverlay'
  | 'restoreScroll'
  | 'restoreSelection'
  | 'restoreCopy'
  | 'hideBanner'
  | 'filterSponsoredContent';

/**
 * Evidence requirements evaluated before a rule may touch the DOM. Rules that
 * cannot prove their context is present are skipped rather than applied on a
 * guess; this is the rule-level safety downgrade.
 */
export interface RuleGuard {
  /** Skip the rule unless at least one of these selectors exists in the document. */
  requireAny?: string[];
  /** Only hide elements that carry explicit login semantics. */
  requireLoginSignal?: boolean;
  /** If the selector matches more elements than this, the rule is considered anomalous and skipped. */
  maxMatches?: number;
  /** Never hide an element that matches or contains one of these selectors. */
  protect?: string[];
}

export interface Rule {
  id: string;
  platform: SiteId;
  feature: FeatureId;
  description: string;
  selector: string;
  action: RuleAction;
  confidence: Confidence;
  priority: number;
  enabledByDefault: boolean;
  exceptions?: string[];
  source: string;
  version: string;
  /** Used by filterSponsoredContent; element text must contain one of these. */
  textPatterns?: string[];
  /** Hide the rule's target and also unlock page scrolling. */
  unlockScroll?: boolean;
  guard?: RuleGuard;
  sideEffects?: string;
}

export interface FeatureFlags {
  'login-wall': boolean;
  ads: boolean;
  'app-prompt': boolean;
  copy: boolean;
  video: boolean;
  recommend: boolean;
  live: boolean;
  player: boolean;
}

export interface SiteSettings {
  enabled: boolean;
  features: FeatureFlags;
}

export interface WumenSettings {
  schemaVersion: 2;
  sites: Partial<Record<SiteId, SiteSettings>>;
}

export interface SiteDefinition {
  id: SiteId;
  name: string;
  domains: readonly string[];
  matchPatterns: readonly string[];
  adapterVersion: string;
  status: 'stable' | 'beta' | 'experimental';
  capabilities: readonly FeatureId[];
  homepage: string;
  /** Selectors that prove the platform rendered real content (not a login-only page). */
  contentSelectors: readonly string[];
  /** Selectors used to tell whether a login wall is still visible. */
  loginSelectors: readonly string[];
}

export interface RuleRunStat {
  ruleId: string;
  matched: number;
}

export interface RuleTiming {
  ruleId: string;
  runs: number;
  lastMatched: number;
  lastMs: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
}

export interface EnginePerformance {
  totalRuns: number;
  selectorScans: number;
  lastRunMs: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
  ruleTimings: RuleTiming[];
}

export interface RuleDegradation {
  ruleId: string;
  /** A bounded match count is a safe limit, not a runtime failure. */
  kind?: 'safety' | 'limit';
  reason: string;
}

export type AdapterStatus = 'running' | 'restricted' | 'error';

/** Live resource usage of one content runtime, for long-run observation. */
export interface ResourceCounters {
  /** Attributes currently owned by the DOM ledger. */
  ledgerEntries: number;
  /** Event listener registrations held by the engine and the runtime. */
  eventListeners: number;
  /** MutationObservers held by the adapter. */
  mutationObservers: number;
  observerSubscriptions?: number;
  timers?: number;
  pendingTasks?: number;
  pageContexts?: number;
  domResources?: number;
  released?: number;
}

export interface PageReport {
  contentDetected: boolean;
  loginWallVisible: boolean;
  restrictionSignal: string | null;
}

export interface AdapterDiagnostics {
  siteId: SiteId;
  adapterVersion: string;
  running: boolean;
  observerActive: boolean;
  lastRunAt: string | null;
  applyCount: number;
  ruleStats: RuleRunStat[];
  errors: string[];
  /** Sanitized: origin + pathname only, no query or hash. */
  url: string;
  status: AdapterStatus;
  statusReason: string | null;
  page: PageReport;
  /** Gate Intelligence judgement; null while the adapter has not started. */
  gate: GateDiagnostics | null;
  degradations: RuleDegradation[];
  performance: EnginePerformance;
  resourceCounters?: ResourceCounters;
  corePerformance?: {
    observation: ReturnType<ObserverHub['snapshot']>;
    scheduler: ReturnType<TaskScheduler['snapshot']>;
    legacyFallbackRuns: number;
    legacyFallbackMs: number;
    generation: number;
    pageType: PageType;
  };
}

export interface PopupSiteState {
  site: SiteDefinition | null;
  granted: boolean;
  enabled: boolean;
  running: boolean;
  diagnostics: AdapterDiagnostics | null;
}

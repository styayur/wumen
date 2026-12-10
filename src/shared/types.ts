export type SiteId = 'zhihu' | 'xiaohongshu' | 'douyin' | 'bilibili' | 'weibo';

export type FeatureId = 'login-wall' | 'ads' | 'app-prompt' | 'copy' | 'video' | 'recommend';

export type Confidence = 'high' | 'medium' | 'low';

export type RuleAction =
  | 'hide'
  | 'removeOverlay'
  | 'restoreScroll'
  | 'restoreSelection'
  | 'restoreCopy'
  | 'hideBanner'
  | 'filterSponsoredContent';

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
  sideEffects?: string;
}

export interface FeatureFlags {
  'login-wall': boolean;
  ads: boolean;
  'app-prompt': boolean;
  copy: boolean;
  video: boolean;
  recommend: boolean;
}

export interface SiteSettings {
  enabled: boolean;
  features: FeatureFlags;
}

export interface WumenSettings {
  schemaVersion: 1;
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
}

export interface RuleRunStat {
  ruleId: string;
  matched: number;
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
}

export interface PopupSiteState {
  site: SiteDefinition | null;
  granted: boolean;
  enabled: boolean;
  running: boolean;
  diagnostics: AdapterDiagnostics | null;
}

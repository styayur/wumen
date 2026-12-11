import type { FeatureFlags } from '@/shared/types';

export interface EnhancementEnvironment {
  document: Document;
  getUrl: () => string;
}

/** A site-local behavior layer that is not expressible as a selector rule. */
export interface SiteEnhancement {
  start(): void;
  dispose(): void;
}

export type EnhancementFactory = (
  env: EnhancementEnvironment,
  features: FeatureFlags,
) => SiteEnhancement;

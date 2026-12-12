import type { GateProbes } from './probes';
import type { Confidence, SiteId } from '@/shared/types';

export type GateType =
  | 'none'
  | 'app-promo'
  | 'soft-login'
  | 'auth-required'
  | 'captcha'
  | 'risk-control'
  | 'paywall'
  | 'geo-restriction'
  | 'unknown';

export type ContentAvailability = 'ready' | 'partial' | 'empty' | 'unknown';

export type EvidenceSource =
  'selector' | 'text' | 'route' | 'content' | 'interaction' | 'platform-signal';

/** Sanitized evidence tokens only: never page text, URLs with query, cookies or tokens. */
export interface GateEvidence {
  source: EvidenceSource;
  value: string;
  confidence: Confidence;
  timestamp: number;
}

export interface GateObservation {
  siteId: SiteId;
  pageType: string;
  gateType: GateType;
  content: ContentAvailability;
  confidence: Confidence;
  evidence: GateEvidence[];
  userInitiated: boolean;
  /** A login page with its own usable sign-in form must not be covered. */
  loginFormUsable?: boolean;
  blockingLogin?: boolean;
  observedAt: number;
}

export type RestrictedMessageKey =
  | 'restricted.guest'
  | 'restricted.authRequired'
  | 'restricted.captcha'
  | 'restricted.riskControl'
  | 'restricted.paywall'
  | 'restricted.geo';

export type GatePolicyAction =
  'none' | 'hide-app-promo' | 'recover-soft-login' | 'show-restricted' | 'recheck';

export interface GatePolicyDecision {
  action: GatePolicyAction;
  gateType: GateType;
  content: ContentAvailability;
  confidence: Confidence;
  showRestricted: boolean;
  messageKey: RestrictedMessageKey | null;
  reason: string;
}

export type GatePhase =
  'idle' | 'observing' | 'deciding' | 'recovering' | 'restricted' | 'recovered';

export interface GateTransition {
  from: GatePhase;
  to: GatePhase;
  at: number;
}

export interface GateDiagnostics {
  phase: GatePhase;
  gateType: GateType;
  content: ContentAvailability;
  confidence: Confidence;
  pageType: string;
  evidence: Array<{ source: EvidenceSource; value: string; confidence: Confidence }>;
  policyAction: GatePolicyAction;
  policyReason: string;
  restrictedViewShown: boolean;
  userInitiated: boolean;
  lastTransition: string | null;
  transitions: number;
  recoveryAttempts: number;
}

/** A platform-declared selector group. Selector hits alone are weak proof. */
export interface GateSelectorSignal {
  /** Stable token used in diagnostics; never the page text. */
  id: string;
  selectors: readonly string[];
  confidence: Confidence;
}

export type GateSignalGroup =
  'login' | 'blocking-login' | 'captcha' | 'risk' | 'paywall' | 'geo' | 'app-promo';

export interface MatchedGateSignal {
  group: GateSignalGroup;
  id: string;
  confidence: Confidence;
  count: number;
}

export interface ContentProbeResult {
  availability: ContentAvailability;
  confidence: Confidence;
  evidence: GateEvidence[];
}

/** Platform-specific content verifier. Never decides availability from one DOM node. */
export interface ContentProbe {
  detectPageType(doc: Document, url: string): string;
  inspect(doc: Document, url: string, pageType: string, probes?: GateProbes): ContentProbeResult;
}

export interface GateProfile {
  siteId: SiteId;
  loginSignals: readonly GateSelectorSignal[];
  /** Blocking native auth surfaces must remain accessible, even over a loaded video. */
  blockingLoginSignals?: readonly GateSelectorSignal[];
  captchaSignals: readonly GateSelectorSignal[];
  riskSignals: readonly GateSelectorSignal[];
  paywallSignals: readonly GateSelectorSignal[];
  geoSignals: readonly GateSelectorSignal[];
  appPromoSignals: readonly GateSelectorSignal[];
  /** Paths that are dedicated login / verification routes. */
  restrictedRoutes: readonly RegExp[];
  /** Containers that hold a login dialog; used only for native-close recovery. */
  loginContainers: readonly string[];
  /** Full-page login backdrops that must be hidden with the container when no native close exists. */
  loginBackdrops?: readonly string[];
  /** Site-owned classes that lock page scrolling while a login dialog is open. */
  scrollLockClasses?: readonly string[];
  /** Selectors for the site's own close control, scoped inside a login container. */
  softGateCloseSelectors: readonly string[];
  /** Typical login triggers; user clicks here are treated as deliberate intent. */
  loginTriggerSelectors: readonly string[];
  contentProbe: ContentProbe;
}

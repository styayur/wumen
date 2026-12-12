import type { FeatureFlags } from '@/shared/types';
import { messageKeyForGate } from './messages';
import type {
  ContentAvailability,
  GateObservation,
  GatePolicyDecision,
  GatePolicyAction,
  RestrictedMessageKey,
} from './types';

export interface PolicyContext {
  features: Pick<FeatureFlags, 'login-wall' | 'app-prompt'>;
}

function decision(
  observation: GateObservation,
  action: GatePolicyAction,
  reason: string,
  restricted: RestrictedMessageKey | null = null,
): GatePolicyDecision {
  return {
    action,
    gateType: observation.gateType,
    content: observation.content,
    confidence: observation.confidence,
    showRestricted: restricted !== null,
    messageKey: restricted,
    reason,
  };
}

function hardGateAllowed(
  content: ContentAvailability,
  confidence: GateObservation['confidence'],
): boolean {
  // Only a high-confidence hard gate over a settled empty page may replace the
  // page with the restricted view.
  return content === 'empty' && confidence === 'high';
}

export function decidePolicy(
  observation: GateObservation,
  context: PolicyContext,
): GatePolicyDecision {
  const { gateType, content, confidence } = observation;
  if (observation.blockingLogin) return decision(observation, 'none', 'native-blocking-login');

  if (observation.userInitiated && (gateType === 'soft-login' || gateType === 'auth-required')) {
    return decision(observation, 'none', 'user-initiated-login');
  }

  switch (gateType) {
    case 'app-promo':
      if (!context.features['app-prompt']) {
        return decision(observation, 'none', 'feature-disabled:app-prompt');
      }
      return decision(observation, 'hide-app-promo', 'app-promo:reversible-hide');

    case 'soft-login':
      if (!context.features['login-wall']) {
        return decision(observation, 'none', 'feature-disabled:login-wall');
      }
      if (content === 'ready' || content === 'partial') {
        return decision(observation, 'recover-soft-login', 'soft-login:content-usable');
      }
      if (content === 'empty') {
        return decision(observation, 'recheck', 'soft-login:close-then-recheck');
      }
      return decision(observation, 'none', 'soft-login:content-unknown');

    case 'auth-required':
      if (observation.pageType === 'login' && observation.loginFormUsable === true) {
        // A login page with its own usable form is the site's remedy. Covering
        // it with the restricted view would prevent the user from signing in.
        return decision(observation, 'none', 'dedicated-login-route');
      }
      if (content !== 'empty') {
        return decision(observation, 'none', 'content-available');
      }
      if (!hardGateAllowed(content, confidence)) {
        return decision(observation, 'none', 'auth-required:confidence-insufficient');
      }
      return decision(
        observation,
        'show-restricted',
        'auth-required:empty:high',
        messageKeyForGate(gateType),
      );

    case 'captcha':
    case 'risk-control':
    case 'paywall':
    case 'geo-restriction':
      if (!hardGateAllowed(content, confidence)) {
        return decision(observation, 'none', `${gateType}:not-actionable`);
      }
      return decision(
        observation,
        'show-restricted',
        `${gateType}:empty:high`,
        messageKeyForGate(gateType),
      );

    case 'none':
      return decision(observation, 'none', 'no-gate');

    case 'unknown':
      return decision(observation, 'none', 'insufficient-evidence');
  }
}

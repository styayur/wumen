import type { Confidence, SiteId } from '@/shared/types';
import { nowStamp } from './content-verifier';
import type {
  ContentAvailability,
  GateEvidence,
  GateObservation,
  GateSignalGroup,
  GateType,
  MatchedGateSignal,
} from './types';

const CONFIDENCE_RANK: Record<Confidence, number> = { low: 1, medium: 2, high: 3 };

export interface ClassifyGateInput {
  siteId: SiteId;
  pageType: string;
  content: ContentAvailability;
  contentEvidence: readonly GateEvidence[];
  matched: readonly MatchedGateSignal[];
  routeMatched: boolean;
  evidence: readonly GateEvidence[];
  userInitiated: boolean;
  loginFormUsable?: boolean;
}

function groupConfidence(
  matched: readonly MatchedGateSignal[],
  group: GateSignalGroup,
): Confidence | null {
  let best: Confidence | null = null;
  for (const signal of matched) {
    if (signal.group !== group) {
      continue;
    }
    if (best === null || CONFIDENCE_RANK[signal.confidence] > CONFIDENCE_RANK[best]) {
      best = signal.confidence;
    }
  }
  return best;
}

function distinctSources(evidence: readonly GateEvidence[]): number {
  return new Set(evidence.map((item) => item.source)).size;
}

/** Two independent signals (selector + route/text) turn medium into high. */
function elevate(base: Confidence, evidence: readonly GateEvidence[]): Confidence {
  if (base === 'medium' && distinctSources(evidence) >= 2) {
    return 'high';
  }
  return base;
}

function hasGroup(matched: readonly MatchedGateSignal[], group: GateSignalGroup): boolean {
  return matched.some((signal) => signal.group === group);
}

export function classifyGate(input: ClassifyGateInput): GateObservation {
  const evidence: GateEvidence[] = [...input.evidence, ...input.contentEvidence];
  if (input.userInitiated) {
    evidence.push({
      source: 'interaction',
      value: 'interaction:user-login',
      confidence: 'high',
      timestamp: nowStamp(),
    });
  }

  const build = (gateType: GateType, confidence: Confidence): GateObservation => ({
    siteId: input.siteId,
    pageType: input.pageType,
    gateType,
    content: input.content,
    confidence,
    evidence,
    userInitiated: input.userInitiated,
    loginFormUsable: input.loginFormUsable,
    blockingLogin: hasGroup(input.matched, 'blocking-login'),
    observedAt: nowStamp(),
  });

  const onlyLowConfidence =
    input.matched.length > 0 &&
    input.matched.every((signal) => signal.confidence === 'low') &&
    !input.routeMatched;

  if (onlyLowConfidence) {
    return build('unknown', 'low');
  }

  const captcha = groupConfidence(input.matched, 'captcha');
  if (captcha) {
    return build('captcha', elevate(captcha, evidence));
  }

  const risk = groupConfidence(input.matched, 'risk');
  if (risk) {
    return build('risk-control', elevate(risk, evidence));
  }

  const paywall = groupConfidence(input.matched, 'paywall');
  if (paywall) {
    return build('paywall', elevate(paywall, evidence));
  }

  const geo = groupConfidence(input.matched, 'geo');
  if (geo) {
    return build('geo-restriction', elevate(geo, evidence));
  }

  const blockingLogin = groupConfidence(input.matched, 'blocking-login');
  if (blockingLogin) return build('auth-required', blockingLogin);

  const login = groupConfidence(input.matched, 'login');
  if (login) {
    if (input.content === 'ready' || input.content === 'partial') {
      return build('soft-login', login === 'high' ? 'high' : 'medium');
    }
    // A login dialog on a dedicated login route is a server gate. A modal over
    // an empty canvas could still be a soft gate; recovery closes it first.
    if (input.routeMatched) {
      return build('auth-required', elevate(login, evidence));
    }
    return build('soft-login', login === 'high' ? 'high' : 'medium');
  }

  if (input.routeMatched) {
    return build('auth-required', elevate('medium', evidence));
  }

  if (hasGroup(input.matched, 'app-promo')) {
    return build('app-promo', groupConfidence(input.matched, 'app-promo') ?? 'medium');
  }

  return build('none', 'high');
}

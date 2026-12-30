import { describe, expect, it } from 'vitest';
import { classifyGate, type ClassifyGateInput } from '@/core/gate-intelligence/gate-classifier';
import type {
  GateEvidence,
  GateSignalGroup,
  MatchedGateSignal,
} from '@/core/gate-intelligence/types';

function signal(
  group: GateSignalGroup,
  confidence: MatchedGateSignal['confidence'] = 'high',
  id = `${group}-signal`,
): MatchedGateSignal {
  return { group, id, confidence, count: 1 };
}

function evidence(
  source: GateEvidence['source'],
  confidence: GateEvidence['confidence'] = 'high',
): GateEvidence {
  return { source, value: `${source}:token`, confidence, timestamp: 0 };
}

function classify(overrides: Partial<ClassifyGateInput> = {}) {
  const input: ClassifyGateInput = {
    siteId: 'rednote',
    pageType: 'note',
    content: 'empty',
    contentEvidence: [evidence('content')],
    matched: [],
    routeMatched: false,
    evidence: [],
    userInitiated: false,
    ...overrides,
  };
  return classifyGate(input);
}

describe('classifyGate', () => {
  it('keeps dedicated login routes native even if public content is stale', () => {
    expect(
      classify({ content: 'ready', matched: [signal('login')], routeMatched: true }).gateType,
    ).toBe('auth-required');
  });

  it('reports none when no gate evidence exists, even on an empty page', () => {
    const observation = classify();
    expect(observation.gateType).toBe('none');
    expect(observation.confidence).toBe('high');
  });

  it('does not attribute a gate from low-confidence selector hits alone', () => {
    const observation = classify({ matched: [signal('login', 'low')] });
    expect(observation.gateType).toBe('unknown');
    expect(observation.confidence).toBe('low');
  });

  it('ignores generic text evidence that never matched a platform selector', () => {
    const observation = classify({ evidence: [evidence('text', 'medium')] });
    expect(observation.gateType).toBe('none');
  });

  it('classifies a rendered captcha above every other signal', () => {
    const observation = classify({
      matched: [signal('login'), signal('captcha')],
      evidence: [evidence('selector')],
    });
    expect(observation.gateType).toBe('captcha');
    expect(observation.confidence).toBe('high');
  });

  it('elevates a medium selector when text or route corroborates it', () => {
    const observation = classify({
      matched: [signal('captcha', 'medium')],
      evidence: [evidence('selector', 'medium')],
      contentEvidence: [evidence('content', 'high'), evidence('text', 'medium')],
    });
    expect(observation.gateType).toBe('captcha');
    expect(observation.confidence).toBe('high');
  });

  it('maps risk, paywall and geo groups to their gate types', () => {
    expect(classify({ matched: [signal('risk')] }).gateType).toBe('risk-control');
    expect(classify({ matched: [signal('paywall')] }).gateType).toBe('paywall');
    expect(classify({ matched: [signal('geo')] }).gateType).toBe('geo-restriction');
  });

  it('treats a login dialog over usable content as a soft login', () => {
    const observation = classify({
      content: 'ready',
      matched: [signal('login')],
      evidence: [evidence('selector')],
    });
    expect(observation.gateType).toBe('soft-login');
    expect(observation.confidence).toBe('high');
  });

  it('treats a login dialog over an empty page as a soft login candidate', () => {
    const observation = classify({
      matched: [signal('login')],
      evidence: [evidence('selector')],
    });
    expect(observation.gateType).toBe('soft-login');
  });

  it('treats a login dialog on a dedicated login route as auth-required', () => {
    const observation = classify({
      matched: [signal('login')],
      routeMatched: true,
      evidence: [evidence('selector'), evidence('route', 'medium')],
    });
    expect(observation.gateType).toBe('auth-required');
    expect(observation.confidence).toBe('high');
  });

  it('raises a medium login signal with a restricted route to high confidence', () => {
    const observation = classify({
      matched: [signal('login', 'medium')],
      routeMatched: true,
      evidence: [evidence('selector', 'medium'), evidence('route', 'medium')],
    });
    expect(observation.gateType).toBe('auth-required');
    expect(observation.confidence).toBe('high');
  });

  it('classifies a dedicated login route alone as auth-required', () => {
    const observation = classify({
      routeMatched: true,
      evidence: [evidence('route', 'medium')],
    });
    expect(observation.gateType).toBe('auth-required');
    // route + independent content evidence
    expect(observation.confidence).toBe('high');
  });

  it('classifies app promotion only when no stronger gate exists', () => {
    const observation = classify({
      content: 'ready',
      matched: [signal('app-promo', 'high')],
      evidence: [evidence('selector')],
    });
    expect(observation.gateType).toBe('app-promo');
  });

  it('records deliberate user login intent as interaction evidence', () => {
    const observation = classify({
      content: 'ready',
      matched: [signal('login')],
      userInitiated: true,
    });
    expect(observation.userInitiated).toBe(true);
    expect(observation.evidence.some((item) => item.source === 'interaction')).toBe(true);
  });
});

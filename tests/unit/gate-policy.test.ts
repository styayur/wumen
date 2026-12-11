import { describe, expect, it } from 'vitest';
import { decidePolicy } from '@/core/gate-intelligence/policy-engine';
import type {
  ContentAvailability,
  GateObservation,
  GateType,
} from '@/core/gate-intelligence/types';
import type { Confidence } from '@/shared/types';
import { allFeatures } from '../helpers';

function observation(
  gateType: GateType,
  content: ContentAvailability,
  confidence: Confidence = 'high',
  userInitiated = false,
): GateObservation {
  return {
    siteId: 'rednote',
    pageType: 'note',
    gateType,
    content,
    confidence,
    evidence: [],
    userInitiated,
    observedAt: 0,
  };
}

const features = allFeatures();

describe('decidePolicy', () => {
  it('hides app promotions reversibly when the feature is on', () => {
    const decision = decidePolicy(observation('app-promo', 'ready'), { features });
    expect(decision.action).toBe('hide-app-promo');
    expect(decision.showRestricted).toBe(false);
  });

  it('does nothing when the app-prompt feature is off', () => {
    const decision = decidePolicy(observation('app-promo', 'ready'), {
      features: allFeatures({ 'app-prompt': false }),
    });
    expect(decision.action).toBe('none');
  });

  it('never covers a dedicated login page that has its own usable form', () => {
    const loginPage = { ...observation('auth-required', 'empty'), pageType: 'login' };
    expect(decidePolicy({ ...loginPage, loginFormUsable: true }, { features }).action).toBe('none');
    const covered = decidePolicy({ ...loginPage, loginFormUsable: false }, { features });
    expect(covered.action).toBe('show-restricted');
  });

  it('closes a soft login over usable content', () => {
    expect(decidePolicy(observation('soft-login', 'ready'), { features }).action).toBe(
      'recover-soft-login',
    );
    expect(decidePolicy(observation('soft-login', 'partial'), { features }).action).toBe(
      'recover-soft-login',
    );
  });

  it('closes and rechecks a soft login over an empty page without claiming success', () => {
    const decision = decidePolicy(observation('soft-login', 'empty'), { features });
    expect(decision.action).toBe('recheck');
    expect(decision.showRestricted).toBe(false);
  });

  it('waits when the soft login has no settled content signal', () => {
    expect(decidePolicy(observation('soft-login', 'unknown'), { features }).action).toBe('none');
  });

  it('respects a deliberate user login', () => {
    expect(
      decidePolicy(observation('soft-login', 'ready', 'high', true), { features }).action,
    ).toBe('none');
    expect(
      decidePolicy(observation('auth-required', 'empty', 'high', true), { features }).action,
    ).toBe('none');
  });

  it('shows the restricted view only for high-confidence empty hard gates', () => {
    const cases: Array<[GateType, string]> = [
      ['auth-required', 'restricted.authRequired'],
      ['captcha', 'restricted.captcha'],
      ['risk-control', 'restricted.riskControl'],
      ['paywall', 'restricted.paywall'],
      ['geo-restriction', 'restricted.geo'],
    ];
    for (const [gateType, messageKey] of cases) {
      const decision = decidePolicy(observation(gateType, 'empty'), { features });
      expect(decision.action).toBe('show-restricted');
      expect(decision.showRestricted).toBe(true);
      expect(decision.messageKey).toBe(messageKey);
    }
  });

  it('never covers usable content with a hard gate', () => {
    for (const content of ['ready', 'partial', 'unknown'] as ContentAvailability[]) {
      expect(decidePolicy(observation('captcha', content), { features }).action).toBe('none');
    }
  });

  it('never shows a policy prompt for low-confidence hard gates', () => {
    expect(decidePolicy(observation('captcha', 'empty', 'medium'), { features }).action).toBe(
      'none',
    );
    expect(decidePolicy(observation('auth-required', 'empty', 'medium'), { features }).action).toBe(
      'none',
    );
  });

  it('does not attribute empty pages with no gate evidence or unknown gates', () => {
    expect(decidePolicy(observation('none', 'empty'), { features }).showRestricted).toBe(false);
    expect(decidePolicy(observation('unknown', 'empty', 'low'), { features }).showRestricted).toBe(
      false,
    );
  });
});

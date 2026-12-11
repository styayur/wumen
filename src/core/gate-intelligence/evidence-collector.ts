import type { Confidence } from '@/shared/types';
import { isElementRendered, nowStamp, sanitizePathname } from './content-verifier';
import type {
  GateEvidence,
  GateProfile,
  GateSelectorSignal,
  GateSignalGroup,
  MatchedGateSignal,
} from './types';

const TEXT_CORROBORATION: Record<
  'captcha' | 'risk' | 'paywall' | 'geo',
  { token: string; pattern: RegExp }
> = {
  captcha: {
    token: 'text:captcha-label',
    pattern: /验证码|安全验证|人机验证|captcha|verify/i,
  },
  risk: {
    token: 'text:risk-label',
    pattern: /访问异常|操作过于频繁|风控|风险|请稍后再试|access denied/i,
  },
  paywall: {
    token: 'text:paywall-label',
    pattern: /会员|付费|订阅|购买后|premium|subscribe/i,
  },
  geo: {
    token: 'text:geo-label',
    pattern: /地区|地域|区域|not available in your (country|region)/i,
  },
};

export interface GateEvidenceCollection {
  evidence: GateEvidence[];
  matched: MatchedGateSignal[];
  routeMatched: boolean;
  /** Elements that produced each group's selector evidence. */
  hits: Partial<Record<GateSignalGroup, Element[]>>;
}

function selector(
  count: number,
  group: GateSignalGroup,
  id: string,
  confidence: Confidence,
): GateEvidence {
  return {
    source: 'selector',
    value: `${group}:${id}:${count}`,
    confidence,
    timestamp: nowStamp(),
  };
}

function collectGroup(
  doc: Document,
  group: GateSignalGroup,
  signals: readonly GateSelectorSignal[],
  requireRendered: boolean,
  evidence: GateEvidence[],
  matched: MatchedGateSignal[],
): Element[] {
  const hits: Element[] = [];
  const seen = new Set<Element>();

  for (const signal of signals) {
    const matchedElements: Element[] = [];
    for (const query of signal.selectors) {
      let found: Element[] = [];
      try {
        found = Array.from(doc.querySelectorAll(query));
      } catch {
        // Invalid selectors stay silent here; the rule engine reports them.
      }
      for (const element of found) {
        if (requireRendered && !isElementRendered(element)) {
          continue;
        }
        if (seen.has(element)) {
          continue;
        }
        seen.add(element);
        matchedElements.push(element);
        hits.push(element);
      }
    }

    if (matchedElements.length > 0) {
      matched.push({
        group,
        id: signal.id,
        confidence: signal.confidence,
        count: matchedElements.length,
      });
      evidence.push(selector(matchedElements.length, group, signal.id, signal.confidence));
    }
  }

  return hits;
}

function addTextCorroboration(
  group: 'captcha' | 'risk' | 'paywall' | 'geo',
  elements: readonly Element[],
  evidence: GateEvidence[],
): void {
  const rule = TEXT_CORROBORATION[group];
  const hit = elements.some((element) => rule.pattern.test(element.textContent ?? ''));
  if (hit) {
    evidence.push({
      source: 'text',
      value: rule.token,
      confidence: 'medium',
      timestamp: nowStamp(),
    });
  }
}

/**
 * Reads only platform-declared containers plus the route. Generic text is
 * corroboration, never the reason a gate is classified.
 */
export function collectGateEvidence(
  doc: Document,
  url: string,
  profile: GateProfile,
): GateEvidenceCollection {
  const evidence: GateEvidence[] = [];
  const matched: MatchedGateSignal[] = [];
  const hits: Partial<Record<GateSignalGroup, Element[]>> = {};

  hits.login = collectGroup(doc, 'login', profile.loginSignals, true, evidence, matched);
  const captchaHits = collectGroup(doc, 'captcha', profile.captchaSignals, true, evidence, matched);
  const riskHits = collectGroup(doc, 'risk', profile.riskSignals, true, evidence, matched);
  const paywallHits = collectGroup(doc, 'paywall', profile.paywallSignals, true, evidence, matched);
  const geoHits = collectGroup(doc, 'geo', profile.geoSignals, true, evidence, matched);
  hits['app-promo'] = collectGroup(
    doc,
    'app-promo',
    profile.appPromoSignals,
    true,
    evidence,
    matched,
  );
  hits.captcha = captchaHits;
  hits.risk = riskHits;
  hits.paywall = paywallHits;
  hits.geo = geoHits;

  addTextCorroboration('captcha', captchaHits, evidence);
  addTextCorroboration('risk', riskHits, evidence);
  addTextCorroboration('paywall', paywallHits, evidence);
  addTextCorroboration('geo', geoHits, evidence);

  const path = sanitizePathname(url);
  const routeMatched = profile.restrictedRoutes.some((pattern) => pattern.test(path));
  if (routeMatched) {
    evidence.push({
      source: 'route',
      value: 'route:restricted',
      confidence: 'medium',
      timestamp: nowStamp(),
    });
  }

  return { evidence, matched, routeMatched, hits };
}

import type { GateProbes } from './probes';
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
  probes?: GateProbes,
): Element[] {
  const hits: Element[] = [];
  const seen = new Set<Element>();

  for (const signal of signals) {
    const matchedElements: Element[] = [];
    for (const query of signal.selectors) {
      let found: Element[] = [];
      try {
        found = Array.from(probes ? probes.read(doc, query) : doc.querySelectorAll(query));
      } catch {
        // Invalid selectors stay silent here; the rule engine reports them.
      }
      for (const element of found) {
        if (
          requireRendered &&
          !isElementRendered(element, {
            ignoreOwnedHides: group !== 'login' && group !== 'app-promo',
          })
        ) {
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
  probes?: GateProbes,
): GateEvidenceCollection {
  const evidence: GateEvidence[] = [];
  const matched: MatchedGateSignal[] = [];
  const hits: Partial<Record<GateSignalGroup, Element[]>> = {};

  hits['blocking-login'] = collectGroup(
    doc,
    'blocking-login',
    profile.blockingLoginSignals ?? [],
    true,
    evidence,
    matched,
    probes,
  );
  hits.login = collectGroup(doc, 'login', profile.loginSignals, true, evidence, matched, probes);
  const captchaHits = collectGroup(
    doc,
    'captcha',
    profile.captchaSignals,
    true,
    evidence,
    matched,
    probes,
  );
  const riskHits = collectGroup(doc, 'risk', profile.riskSignals, true, evidence, matched, probes);
  const paywallHits = collectGroup(
    doc,
    'paywall',
    profile.paywallSignals,
    true,
    evidence,
    matched,
    probes,
  );
  const geoHits = collectGroup(doc, 'geo', profile.geoSignals, true, evidence, matched, probes);
  hits['app-promo'] = collectGroup(
    doc,
    'app-promo',
    profile.appPromoSignals,
    true,
    evidence,
    matched,
    probes,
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
  // A verification shell on Douyin search sometimes has no matching class.
  // A title alone cannot distinguish it from a search for the same words.
  if (
    profile.siteId === 'douyin' &&
    /^\/search(?:\/|$)/.test(path) &&
    /验证码|安全验证/.test(doc.title) &&
    !captchaHits.length &&
    doc.getElementById('root') &&
    !doc.querySelector('main,[data-e2e="search-result"],a[href],form,video,input')
  ) {
    const frames = doc.getElementsByTagName('iframe');
    if (frames.length === 1 && isElementRendered(frames[0]!)) {
      const id = 'douyin-search-verification';
      captchaHits.push(frames[0]!);
      matched.push({ group: 'captcha', id, confidence: 'medium', count: 1 });
      evidence.push(selector(1, 'captcha', id, 'medium'));
    }
  }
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

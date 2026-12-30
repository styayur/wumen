import type { GateProbes } from './probes';
import type { Confidence } from '@/shared/types';
import type { ContentAvailability, ContentProbeResult, GateEvidence } from './types';

const TEXT_WEIGHT = 0.42;

export interface TextCheck {
  selectors: readonly string[];
  /** Weighted characters (whitespace removed) that prove real body text. */
  minLength: number;
}

export interface ImageCheck {
  selectors: readonly string[];
  /** How many decoded images prove a usable image note. */
  minLoaded: number;
}

export interface VideoCheck {
  selectors: readonly string[];
}

export interface CardCheck {
  selectors: readonly string[];
  /** Text characters that make one card non-empty. */
  minText: number;
  /** Valid cards that prove a usable feed. */
  minCards: number;
}

interface ProbeOutcome {
  availability: ContentAvailability;
  confidence: Confidence;
  evidence: GateEvidence;
}

export function nowStamp(): number {
  return Date.now();
}

/**
 * Rendered check that also works in jsdom (no layout rect required). Ancestors
 * are walked because a login container hidden by `display: none` on a wrapper
 * is invisible even when its own computed style is normal.
 */
export function isElementRendered(
  element: Element,
  options?: { ignoreOwnedHides: boolean; styles?: WeakMap<Element, CSSStyleDeclaration> },
): boolean {
  const view = element.ownerDocument.defaultView;
  for (let node: Element | null = element; node !== null; node = node.parentElement) {
    if (node.hasAttribute('hidden') || node.getAttribute('aria-hidden') === 'true') {
      return false;
    }
    if (!view) {
      continue;
    }
    // A challenge may arrive inside a previously hidden soft-login surface.
    // Treat that surface as visible for hard-gate evidence so it can be released.
    const ownedHide =
      options?.ignoreOwnedHides &&
      node.matches(
        '[data-wumen-gate-login], [data-wumen-hidden], [data-wumen-gate-promo], [data-wumen-live-hidden], [data-wumen-player-hidden]',
      ) &&
      (node as HTMLElement).style?.display !== 'none';
    let style = options?.styles?.get(node);
    if (!style) {
      style = view.getComputedStyle(node);
      options?.styles?.set(node, style);
    }
    if (
      (!ownedHide && style.display === 'none') ||
      style.visibility === 'hidden' ||
      style.visibility === 'collapse'
    ) {
      return false;
    }
    if (style.opacity !== '' && Number(style.opacity) === 0) {
      return false;
    }
    if (node === node.ownerDocument.documentElement) {
      break;
    }
  }
  return true;
}

/** Whitespace-free text length: stable across jsdom and Chromium. */
export function textLength(element: Element): number {
  return (element.textContent ?? '').replace(/\s+/g, '').length;
}

function queryAll(doc: Document, selectors: readonly string[], probes?: GateProbes): Element[] {
  const found = new Set<Element>();
  for (const selector of selectors) {
    try {
      const results = probes ? probes.read(doc, selector, true) : doc.querySelectorAll(selector);
      for (const node of results) found.add(node);
    } catch {
      // Invalid selectors are ignored here; they are reported by the rule engine.
    }
  }
  return [...found];
}

function evidence(
  value: string,
  confidence: Confidence,
  source: GateEvidence['source'] = 'content',
): GateEvidence {
  return { source, value, confidence, timestamp: nowStamp() };
}

function loadedImage(element: Element): boolean {
  if (element.tagName !== 'IMG') {
    return false;
  }
  const image = element as HTMLImageElement;
  return image.naturalWidth > 0 && image.naturalHeight > 0;
}

function mediaReady(element: Element): boolean {
  if (element.tagName !== 'VIDEO' && element.tagName !== 'AUDIO') {
    return false;
  }
  const media = element as HTMLMediaElement;
  return (
    media.readyState >= 2 ||
    (Number.isFinite(media.duration) && media.duration > 0) ||
    (element.tagName === 'VIDEO' && (element as HTMLVideoElement).videoWidth > 0)
  );
}

function containsLoadedMedia(element: Element, probes?: GateProbes): boolean {
  if (loadedImage(element) || mediaReady(element)) {
    return true;
  }
  return Array.from(probes ? probes.media(element) : element.querySelectorAll('img, video')).some(
    (child) => loadedImage(child) || mediaReady(child),
  );
}

export function probeText(
  doc: Document,
  check: TextCheck,
  label: string,
  probes?: GateProbes,
): ProbeOutcome {
  const elements = queryAll(doc, check.selectors, probes).filter((el) => isElementRendered(el));
  if (elements.length === 0) {
    return {
      availability: 'empty',
      confidence: 'high',
      evidence: evidence(`content:${label}:absent`, 'high'),
    };
  }

  let max = 0;
  for (const element of elements) {
    max = Math.max(max, textLength(element));
  }

  const threshold = Math.max(1, Math.floor(check.minLength * TEXT_WEIGHT));
  if (max >= check.minLength) {
    return {
      availability: 'ready',
      confidence: 'high',
      evidence: evidence(`content:${label}:text>=${check.minLength}`, 'high'),
    };
  }
  if (max >= threshold) {
    return {
      availability: 'partial',
      confidence: 'medium',
      evidence: evidence(`content:${label}:text-partial`, 'medium'),
    };
  }
  if (max > 0) {
    return {
      availability: 'partial',
      confidence: 'low',
      evidence: evidence(`content:${label}:text-short`, 'low'),
    };
  }
  return {
    availability: 'empty',
    confidence: 'high',
    evidence: evidence(`content:${label}:text-empty`, 'high'),
  };
}

export function probeImages(
  doc: Document,
  check: ImageCheck,
  label: string,
  probes?: GateProbes,
): ProbeOutcome {
  const images = queryAll(doc, check.selectors, probes).filter((el) => isElementRendered(el));
  if (images.length === 0) {
    return {
      availability: 'empty',
      confidence: 'high',
      evidence: evidence(`content:${label}:images-absent`, 'high'),
    };
  }

  const loaded = images.filter(loadedImage).length;
  if (loaded >= check.minLoaded) {
    return {
      availability: 'ready',
      confidence: 'high',
      evidence: evidence(`content:${label}:images-loaded>=${check.minLoaded}`, 'high'),
    };
  }
  return {
    availability: 'partial',
    confidence: 'medium',
    evidence: evidence(`content:${label}:images-unloaded`, 'medium'),
  };
}

export function probeVideo(
  doc: Document,
  check: VideoCheck,
  label: string,
  probes?: GateProbes,
): ProbeOutcome {
  const videos = queryAll(doc, check.selectors, probes).filter((el) => isElementRendered(el));
  if (videos.length === 0) {
    return {
      availability: 'empty',
      confidence: 'high',
      evidence: evidence(`content:${label}:video-absent`, 'high'),
    };
  }
  if (videos.some(mediaReady)) {
    return {
      availability: 'ready',
      confidence: 'high',
      evidence: evidence(`content:${label}:video-ready`, 'high'),
    };
  }
  return {
    availability: 'partial',
    confidence: 'medium',
    evidence: evidence(`content:${label}:video-no-media`, 'medium'),
  };
}

export function probeCards(
  doc: Document,
  check: CardCheck,
  label: string,
  probes?: GateProbes,
): ProbeOutcome {
  const cards = queryAll(doc, check.selectors, probes).filter((el) => isElementRendered(el));
  if (cards.length === 0) {
    return {
      availability: 'empty',
      confidence: 'high',
      evidence: evidence(`content:${label}:cards-absent`, 'high'),
    };
  }

  let valid = 0;
  for (const card of cards) {
    if (textLength(card) >= check.minText || containsLoadedMedia(card, probes)) {
      valid += 1;
    }
  }

  if (valid >= check.minCards) {
    return {
      availability: 'ready',
      confidence: 'high',
      evidence: evidence(`content:${label}:cards>=${check.minCards}`, 'high'),
    };
  }
  if (valid > 0) {
    return {
      availability: 'partial',
      confidence: 'medium',
      evidence: evidence(`content:${label}:cards-partial`, 'medium'),
    };
  }
  return {
    availability: 'empty',
    confidence: 'high',
    evidence: evidence(`content:${label}:shell-only`, 'high'),
  };
}

const RANK: Record<ContentAvailability, number> = {
  unknown: 0,
  empty: 1,
  partial: 2,
  ready: 3,
};

/** Strongest signal wins, so one usable surface is never masked by an absent one. */
export function combineProbes(
  outcomes: readonly ProbeOutcome[],
  fallbackConfidence: Confidence = 'high',
): ContentProbeResult {
  if (outcomes.length === 0) {
    return {
      availability: 'empty',
      confidence: 'medium',
      evidence: [evidence('content:none', 'medium')],
    };
  }

  let best = outcomes[0] as ProbeOutcome;
  for (const outcome of outcomes) {
    if (RANK[outcome.availability] > RANK[best.availability]) {
      best = outcome;
    }
  }

  const confidence: Confidence =
    best.availability === 'ready'
      ? 'high'
      : best.availability === 'partial'
        ? 'medium'
        : fallbackConfidence;

  return {
    availability: best.availability,
    confidence,
    evidence: outcomes.map((outcome) => outcome.evidence),
  };
}

export function sanitizePathname(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return '';
  }
}

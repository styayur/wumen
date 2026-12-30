import type { MutationBatch } from '@/core/observation';
import { percentile } from '@/core/rule-engine/metrics';
import type { GateProfile } from './types';

export type ChangeKind = 'gate' | 'content' | 'unrelated';

/**
 * Count real queries at their call sites, without patching the page. The
 * content selectors are those actually requested by this route's probe.
 * Weak references avoid retaining removed feed items between evaluations.
 */
export class GateProbes {
  private readonly signals: string;
  private readonly content = new Set<string>();
  private previous = new WeakSet<Element>();
  private previousContent = new WeakSet<Element>();
  private readonly timings: number[] = [];
  private evaluations = 0;
  private totalMs = 0;
  private probeQueries = 0;
  private subtreeQueries = 0;
  private classificationQueries = 0;

  constructor(profile: GateProfile, loginForm: string) {
    this.signals = [
      ...[
        ...profile.loginSignals,
        ...(profile.blockingLoginSignals ?? []),
        ...profile.riskSignals,
        ...profile.captchaSignals,
        ...profile.paywallSignals,
        ...profile.geoSignals,
        ...profile.appPromoSignals,
      ].flatMap((signal) => signal.selectors),
      // Search can mount its native verification frame after the first scan.
      // This is an invalidation hint only. The collector requires the route,
      // title and empty shell before classifying a challenge.
      ...(profile.siteId === 'douyin' ? ['#root > iframe', 'title'] : []),
      ...profile.loginContainers,
      ...(profile.loginBackdrops ?? []),
      loginForm,
    ].join(',');
  }

  begin(): void {
    this.content.clear();
    this.previous = new WeakSet();
    this.previousContent = new WeakSet();
  }

  record(duration: number): void {
    this.totalMs += duration;
    this.evaluations += 1;
    this.timings.push(duration);
    if (this.timings.length > 120) this.timings.shift();
  }

  snapshot() {
    return {
      evaluations: this.evaluations,
      probeQueries: this.probeQueries,
      subtreeQueries: this.subtreeQueries,
      classificationQueries: this.classificationQueries,
      p50Ms: percentile(this.timings, 0.5),
      p95Ms: percentile(this.timings, 0.95),
      totalMs: this.totalMs,
    };
  }

  /** Document queries used by content, gate selectors and usable-form detection. */
  read(doc: Document, selector: string, content = false): NodeListOf<Element> {
    this.probeQueries++;
    const matches = doc.querySelectorAll(selector);
    if (content) this.content.add(selector);
    const previous = content ? this.previousContent : this.previous;
    for (const el of matches) {
      previous.add(el);
      // For combinators, losing a class/id on a parent may invalidate
      // descendants that are still connected to the document.
      if (/\s/.test(selector))
        for (let node = el.parentElement; node; node = node.parentElement) previous.add(node);
    }
    return matches;
  }

  media(card: Element): NodeListOf<Element> {
    this.subtreeQueries++;
    return card.querySelectorAll('img, video');
  }

  private contains(node: Element, selector: string): boolean {
    if (!selector) return false;
    if (node.matches(selector)) return true;
    if (!node.childElementCount) return false;
    this.classificationQueries++;
    return !!node.querySelector(selector);
  }

  /** Separate structural gates from content changes. A new card alone cannot
   * lower an already ready feed. Removals, visibility changes and edits can. */
  classify(batch: MutationBatch, ready: boolean): ChangeKind {
    const content = [...this.content].join(',');
    let changed = false;
    for (const node of batch.added) {
      if (this.contains(node, this.signals)) return 'gate';
      if (!ready && this.contains(node, content)) changed = true;
    }
    for (const node of batch.removed) {
      if (this.contains(node, this.signals)) return 'gate';
      if (this.previous.has(node)) return 'gate';
      if (this.previousContent.has(node) || this.contains(node, content)) changed = true;
    }
    for (const [node, names] of batch.attributes) {
      if (
        ![...names].some((name) =>
          [
            'id',
            'class',
            'style',
            'hidden',
            'aria-hidden',
            'data-e2e',
            'type',
            'name',
            'autocomplete',
            'action-type',
            'src',
          ].includes(name),
        )
      )
        continue;
      if (this.previous.has(node) || this.contains(node, this.signals)) return 'gate';
      if (this.previousContent.has(node) || this.contains(node, content)) changed = true;
    }
    for (const node of [...batch.text, ...batch.parents]) {
      if (node.closest(this.signals)) return 'gate';
      if (content && node.closest(content)) changed = true;
    }
    return changed ? 'content' : 'unrelated';
  }
}

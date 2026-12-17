import type { MutationBatch } from '@/core/observation';
import type { LegacyDomRuleSpec } from '@/core/rule-spec';
import type { EngineMetrics } from './metrics';

export type DomPlan = LegacyDomRuleSpec & {
  fallback: string | null;
  ancestors: string;
  attributes: string[];
};

// The incremental backend handles simple compound selectors, comma lists
// and descendant combinators. Relational, sibling and positional selectors
// need a wider invalidation boundary. Keep those on the compatibility path.
export function compilePlan(spec: LegacyDomRuleSpec): DomPlan {
  const selectors = [
    spec.match.selector,
    ...(spec.match.exceptions ?? []),
    ...(spec.guard?.protect ?? []),
    ...(spec.guard?.requireAny ?? []),
  ];
  const attributes = new Set(['class', 'id']);
  for (const selector of selectors) {
    for (const match of selector.matchAll(/\[\s*([\w-]+)/g)) {
      attributes.add(match[1]!.toLowerCase());
    }
  }
  if (spec.guard?.destination === 'bilibili-commercial') attributes.add('href');
  if (spec.guard?.destination === 'ad-tracker') attributes.add('data-target-url');
  let fallback: string | null = null;
  if (spec.guard?.requireAny?.length || spec.guard?.requireLoginSignal) {
    fallback = 'context-evidence';
  } else if (
    spec.featureId === 'login-wall' ||
    spec.action.action === 'removeOverlay' ||
    spec.action.action === 'restoreScroll' ||
    spec.action.unlockScroll
  ) {
    fallback = 'login-or-scroll';
  } else if (selectors.some((selector) => /[:+>~\\]|\[[^\]]*[\s,]/.test(selector))) {
    fallback = 'complex-selector';
  }
  const ancestors = fallback
    ? ''
    : selectors
        .flatMap((selector) =>
          selector.split(',').flatMap((part) => part.trim().split(/\s+/).slice(0, -1)),
        )
        .join(',');
  return { ...spec, fallback, ancestors, attributes: [...attributes] };
}

/** Mutation roots are shared by all plans. Parent signals can invalidate text,
 * protection and link predicates up the tree, but are never subtree scan roots. */
export class MutationTargets {
  private readonly direct = new Set<Element>();
  private readonly roots = new Set<Element>();
  private readonly changed = new Set<Element>();
  private readonly removed: boolean;
  private moved?: Set<Element>;
  private descendants?: Set<Element>;
  // One immutable descendant snapshot per mutation root is shared by every
  // rule in this batch. The cache dies with the batch, so a later DOM change
  // can never be served a stale subtree.
  private readonly snapshots = new Map<Element, Element[]>();

  constructor(batch: MutationBatch) {
    this.removed = !!batch.removed.length;
    for (const node of batch.added) {
      if (node.isConnected) this.roots.add(node);
    }
    for (const node of batch.attributes.keys()) {
      if (node.isConnected) this.changed.add(node);
    }
    for (const node of [...this.roots, ...this.changed, ...batch.parents, ...batch.text]) {
      if (!node.isConnected) continue;
      for (let el: Element | null = node; el && !this.direct.has(el); el = el.parentElement) {
        if (el === el.ownerDocument.body || el === el.ownerDocument.documentElement) break;
        this.direct.add(el);
      }
    }
    // Coalescing multiple batches can reintroduce nested roots.
    for (const node of this.roots) {
      for (let parent = node.parentElement; parent; parent = parent.parentElement) {
        if (this.roots.has(parent)) {
          this.roots.delete(node);
          break;
        }
      }
    }
  }

  // Revalidate only owned elements in touched subtrees. Removed nodes can
  // move again before the scheduled run, so also check disconnection then.
  affected(plan: DomPlan, elements: Set<Element>, metrics: EngineMetrics): Set<Element> {
    const collect = (roots: Set<Element>, seed: Set<Element>) => {
      const result = new Set(seed);
      for (const node of roots) {
        if (!node.childElementCount) continue;
        if (node === node.ownerDocument.body || node === node.ownerDocument.documentElement)
          continue;
        metrics.countScan(node);
        node
          .querySelectorAll('[data-wumen-copy],[data-wumen-hidden]')
          .forEach((el) => result.add(el));
      }
      return result;
    };
    this.moved ??= collect(this.roots, this.direct);
    const nodes = plan.ancestors
      ? (this.descendants ??= collect(this.changed, this.moved))
      : this.moved;
    const result = new Set<Element>();
    for (const node of nodes) if (elements.has(node)) result.add(node);
    const global = (roots: Set<Element>) =>
      [...roots].some(
        (node) => node === node.ownerDocument.body || node === node.ownerDocument.documentElement,
      );
    if (global(this.roots) || (plan.ancestors && global(this.changed))) return elements;
    if (this.removed) {
      for (const node of elements) if (!node.isConnected) result.add(node);
    }
    return result;
  }

  private snapshot(root: Element, metrics: EngineMetrics): Element[] {
    let elements = this.snapshots.get(root);
    if (!elements) {
      metrics.countScan(root);
      elements = [root, ...root.querySelectorAll('*')];
      metrics.recordSubtreeSnapshot(elements.length);
      this.snapshots.set(root, elements);
    } else {
      metrics.recordSubtreeReuse(elements.length);
    }
    return elements;
  }

  candidates(plan: DomPlan, metrics: EngineMetrics, deferred: readonly Element[]): Element[] {
    const selector = plan.match.selector;
    const result = new Set<Element>();
    const consider = (el: Element) => {
      metrics.countCandidate();
      metrics.countMatch();
      if (el.isConnected && el.matches(selector)) result.add(el);
    };
    deferred.forEach(consider);
    // Roots (and their whole subtree) come from the shared snapshot below.
    this.direct.forEach((el) => {
      if (!this.roots.has(el)) consider(el);
    });
    const collect = (root: Element, metricsRef: EngineMetrics) => {
      for (const node of this.snapshot(root, metricsRef)) consider(node);
    };
    this.roots.forEach((root) => collect(root, metrics));
    // A wrapper can acquire a matching class after children have mounted.
    // Loss of that class is covered by affected() during revalidation.
    if (plan.ancestors) {
      for (const node of this.changed) {
        if (!this.roots.has(node) && node.matches(plan.ancestors)) collect(node, metrics);
      }
    }
    for (const node of result) metrics.countIncrementalNode(node);
    return [...result];
  }
}

function webHost(raw: string | null): string {
  if (!raw) return '';
  try {
    const url = new URL(raw, 'https://www.bilibili.com/');
    if (url.protocol === 'http:' || url.protocol === 'https:') return url.hostname;
  } catch {
    // Unknown destinations stay visible.
  }
  return '';
}

export function matchesPredicate(element: Element, plan: DomPlan, metrics: EngineMetrics): boolean {
  if (plan.action.action === 'filterSponsoredContent' && plan.match.textPatterns?.length) {
    const text = (element.textContent ?? '').toLowerCase();
    if (!plan.match.textPatterns.some((pattern) => text.includes(pattern.toLowerCase())))
      return false;
  }
  switch (plan.guard?.destination) {
    case 'bilibili-commercial':
      metrics.countScan(element);
      return Array.from(element.querySelectorAll('a[href]')).some(
        (link) => webHost(link.getAttribute('href')) === 'cm.bilibili.com',
      );
    case 'ad-tracker': {
      const host = webHost(element.getAttribute('data-target-url'));
      return ['doubleclick.net', 'doubleclick.com', 'miaozhen.com'].some(
        (domain) => host === domain || host.endsWith('.' + domain),
      );
    }
    default:
      return true;
  }
}

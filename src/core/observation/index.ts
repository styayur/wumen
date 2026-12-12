import type { ResourceScope, ResourceRegistry } from '@/core/runtime';

export interface MutationBatch {
  added: readonly Element[];
  removed: readonly Element[];
  parents: readonly Element[];
  attributes: ReadonlyMap<Element, ReadonlySet<string>>;
  text: readonly Element[];
}

interface Filter {
  attributes?: readonly string[];
  characterData?: boolean;
}

interface Subscription {
  deliver: (batch: MutationBatch) => void;
  filter: Filter;
}

const hubs = new WeakMap<Document, ObserverHub>();

function element(node: Node): Element | null {
  return node.nodeType === 1 ? (node as Element) : null;
}

export class ObserverHub {
  static forDocument(doc: Document): ObserverHub {
    let hub = hubs.get(doc);
    if (!hub) {
      hub = new ObserverHub(doc);
      hubs.set(doc, hub);
    }
    return hub;
  }

  private observer: MutationObserver | null = null;
  private readonly subscribers = new Set<Subscription>();
  private readonly registries = new Map<ResourceRegistry, { count: number; release: () => void }>();
  private pending: MutationRecord[] = [];
  private queued = false;
  private writes = 0;
  private attributeNames = new Set<string>();
  private characterData = false;
  private readonly metrics = {
    callbacks: 0,
    records: 0,
    uniqueNodes: 0,
    duplicateNodes: 0,
    nodeSignals: 0,
    suppressedRecords: 0,
    lastBatchMs: 0,
  };

  private constructor(private readonly doc: Document) {}

  snapshot() {
    const { nodeSignals, duplicateNodes } = this.metrics;
    return { ...this.metrics, duplicateRatio: nodeSignals ? duplicateNodes / nodeSignals : 0 };
  }

  subscribe(
    scope: ResourceScope,
    deliver: Subscription['deliver'],
    filter: Filter = {},
  ): () => void {
    if (scope.disposed) return () => {};
    const entry = { deliver, filter };
    this.subscribers.add(entry);
    let usage = this.registries.get(scope.registry);
    if (!usage) {
      usage = { count: 0, release: scope.registry.acquire('observer') };
      this.registries.set(scope.registry, usage);
    }
    usage.count += 1;
    this.configure();
    return scope.add('subscription', () => {
      this.subscribers.delete(entry);
      if (--usage.count === 0) {
        usage.release();
        this.registries.delete(scope.registry);
      }
      this.configure();
    });
  }

  write<T>(work: () => T): T {
    if (!this.observer || this.writes) return work();
    this.enqueue(this.observer.takeRecords());
    this.writes += 1;
    try {
      return work();
    } finally {
      this.metrics.suppressedRecords += this.observer.takeRecords().length;
      this.writes -= 1;
    }
  }

  private configure(): void {
    if (!this.subscribers.size) {
      this.observer?.disconnect();
      this.observer = null;
      this.pending = [];
      this.attributeNames.clear();
      this.characterData = false;
      return;
    }
    const attributes = new Set<string>();
    let characterData = false;
    for (const { filter } of this.subscribers) {
      for (const name of filter.attributes ?? []) attributes.add(name);
      characterData ||= filter.characterData === true;
    }
    if (
      this.observer &&
      characterData === this.characterData &&
      attributes.size === this.attributeNames.size &&
      [...attributes].every((name) => this.attributeNames.has(name))
    )
      return;
    const Observer = this.doc.defaultView?.MutationObserver ?? MutationObserver;
    this.observer ??= new Observer((records) => {
      this.metrics.callbacks += 1;
      this.enqueue(records);
    });
    this.enqueue(this.observer.takeRecords());
    this.attributeNames = attributes;
    this.characterData = characterData;
    this.observer.observe(this.doc, {
      childList: true,
      subtree: true,
      characterData,
      ...(attributes.size > 0 && { attributes: true, attributeFilter: [...attributes] }),
    });
  }

  private enqueue(records: MutationRecord[]): void {
    if (!records.length) return;
    for (const record of records) this.pending.push(record);
    if (this.queued) return;
    this.queued = true;
    queueMicrotask(() => this.flush());
  }

  private flush(): void {
    this.queued = false;
    const records = this.pending;
    this.pending = [];
    if (!records.length) return;
    const start = performance.now();
    const added = new Set<Element>();
    const removed = new Set<Element>();
    const parents = new Set<Element>();
    const text = new Set<Element>();
    const attributes = new Map<Element, Set<string>>();
    const touched = new Set<Element>();
    const track = (node: Element) => {
      this.metrics.nodeSignals += 1;
      if (touched.has(node)) this.metrics.duplicateNodes += 1;
      touched.add(node);
    };
    for (const record of records) {
      const target = element(record.target);
      if (record.type === 'childList') {
        for (const node of record.addedNodes) {
          const child = element(node);
          if (child) {
            track(child);
            if (this.doc.contains(child)) added.add(child);
          }
        }
        for (const node of record.removedNodes) {
          const child = element(node);
          if (child) {
            track(child);
            removed.add(child);
          }
        }
        if (target && this.doc.contains(target)) parents.add(target);
      } else if (target && record.attributeName && this.doc.contains(target)) {
        track(target);
        let names = attributes.get(target);
        if (!names) attributes.set(target, (names = new Set()));
        names.add(record.attributeName);
      } else if (
        record.type === 'characterData' &&
        record.target.parentElement &&
        this.doc.contains(record.target)
      ) {
        track(record.target.parentElement);
        text.add(record.target.parentElement);
      }
    }
    this.metrics.records += records.length;
    this.metrics.uniqueNodes += touched.size;
    const roots = (nodes: Set<Element>, collapse: boolean) =>
      [...nodes].filter((node) => {
        for (let parent = node.parentElement; collapse && parent; parent = parent.parentElement) {
          if (nodes.has(parent)) return false;
        }
        return true;
      });
    const addedRoots = roots(added, true);
    const removedNodes = [...removed].filter((node) => !this.doc.contains(node));
    for (const entry of [...this.subscribers]) {
      if (!this.subscribers.has(entry)) continue;
      const changes = new Map<Element, Set<string>>();
      for (const [node, names] of attributes) {
        const matching = new Set(
          [...names].filter((name) => entry.filter.attributes?.includes(name)),
        );
        if (matching.size) changes.set(node, matching);
      }
      const textChanges = entry.filter.characterData ? [...text] : [];
      if (
        addedRoots.length ||
        removedNodes.length ||
        parents.size ||
        changes.size ||
        textChanges.length
      ) {
        entry.deliver({
          added: addedRoots,
          removed: removedNodes,
          parents: [...parents],
          attributes: changes,
          text: textChanges,
        });
      }
    }
    this.metrics.lastBatchMs = performance.now() - start;
  }
}

export type ResourceKind =
  'observer' | 'subscription' | 'listener' | 'timer' | 'task' | 'context' | 'dom' | 'other';

export class ResourceRegistry {
  private readonly active: Record<ResourceKind, number> = {
    observer: 0,
    subscription: 0,
    listener: 0,
    timer: 0,
    task: 0,
    context: 0,
    dom: 0,
    other: 0,
  };
  private released = 0;

  acquire(kind: ResourceKind): () => void {
    this.active[kind] += 1;
    let live = true;
    return () => {
      if (!live) return;
      live = false;
      this.active[kind] -= 1;
      this.released += 1;
    };
  }

  snapshot() {
    return { ...this.active, released: this.released };
  }
}

export class ResourceScope {
  private readonly releases = new Set<() => void>();
  private parentRelease?: () => void;
  private closed = false;

  constructor(readonly registry: ResourceRegistry) {}

  get disposed(): boolean {
    return this.closed;
  }

  child(): ResourceScope {
    const child = new ResourceScope(this.registry);
    child.parentRelease = this.add('other', () => child.dispose());
    return child;
  }

  add(kind: ResourceKind, cleanup: () => void): () => void {
    if (this.closed) {
      cleanup();
      return () => {};
    }
    const decrement = this.registry.acquire(kind);
    const release = () => {
      if (this.releases.delete(release)) {
        decrement();
        cleanup();
      }
    };
    this.releases.add(release);
    return release;
  }

  listen(target: EventTarget, type: string, listener: EventListener, capture = false): () => void {
    target.addEventListener(type, listener, capture);
    return this.add('listener', () => target.removeEventListener(type, listener, capture));
  }

  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    this.parentRelease?.();
    this.parentRelease = undefined;
    const errors: unknown[] = [];
    for (const release of [...this.releases].reverse()) {
      try {
        release();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) throw new AggregateError(errors, 'Resource cleanup failed');
  }
}

export class TaskScheduler {
  private readonly pending = new WeakMap<ResourceScope, Map<string, () => void>>();
  private processedNodes = 0;
  private lastQueueDelayMs = 0;
  private maxQueueDelayMs = 0;

  countNodes(count: number): void {
    this.processedNodes += count;
  }

  snapshot() {
    return {
      processedNodes: this.processedNodes,
      lastQueueDelayMs: this.lastQueueDelayMs,
      maxQueueDelayMs: this.maxQueueDelayMs,
    };
  }

  schedule(
    scope: ResourceScope,
    key: string,
    task: () => void,
    delayMs = 0,
    frame?: Window,
  ): () => void {
    if (scope.disposed) return () => {};
    let queue = this.pending.get(scope);
    if (!queue) {
      queue = new Map();
      this.pending.set(scope, queue);
    }
    const existing = queue.get(key);
    if (existing) return existing;
    if (queue.size >= 64) throw new Error('Task scope capacity exceeded');
    const entries = queue;
    const queuedAt = performance.now();
    let cancelDelivery: (() => void) | undefined;
    const release = scope.add('task', () => {
      entries.delete(key);
      cancelDelivery?.();
    });
    entries.set(key, release);
    const run = () => {
      if (scope.disposed || entries.get(key) !== release) return;
      release();
      this.lastQueueDelayMs = performance.now() - queuedAt;
      this.maxQueueDelayMs = Math.max(this.maxQueueDelayMs, this.lastQueueDelayMs);
      task();
    };
    if (delayMs > 0) {
      const timer = setTimeout(run, Math.min(delayMs, 10_000));
      cancelDelivery = scope.add('timer', () => clearTimeout(timer));
    } else if (frame) {
      const id = frame.requestAnimationFrame(run);
      cancelDelivery = scope.add('other', () => frame.cancelAnimationFrame(id));
    } else {
      queueMicrotask(run);
    }
    return release;
  }
}

export type ResourceKind =
  'observer' | 'subscription' | 'listener' | 'timer' | 'raf' | 'task' | 'context' | 'dom' | 'other';

export class ResourceRegistry {
  private readonly active: Record<ResourceKind, number> = {
    observer: 0,
    subscription: 0,
    listener: 0,
    timer: 0,
    raf: 0,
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

interface PendingTask {
  deadline: number;
  release: () => void;
  task: () => void;
}

export class TaskScheduler {
  private readonly pending = new WeakMap<ResourceScope, Map<string, PendingTask>>();
  private processedNodes = 0;
  private lastQueueDelayMs = 0;
  private maxQueueDelayMs = 0;

  countNodes(count: number): void {
    this.processedNodes += count;
  }

  /** Bring forward one queued callback. An idle scope stays idle. */
  expedite(scope: ResourceScope, key: string): void {
    const pending = this.pending.get(scope)?.get(key);
    if (pending) this.schedule(scope, key, pending.task);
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
    const queuedAt = performance.now();
    const delay = Math.max(0, Math.min(delayMs, 10_000));
    // The latest callback wins, but additional work cannot defer a due task.
    // A pending frame may be suspended in a background tab. Explicit immediate
    // work must still be able to replace it.
    const deadline = frame && !delay ? Infinity : queuedAt + delay;
    const existing = queue.get(key);
    if (existing) {
      if (existing.deadline <= deadline) {
        existing.task = task;
        return existing.release;
      }
      existing.release();
    }
    if (queue.size >= 64) throw new Error('Task scope capacity exceeded');
    const entries = queue;
    let cancelDelivery: (() => void) | undefined;
    const release = scope.add('task', () => {
      entries.delete(key);
      cancelDelivery?.();
    });
    const pending = { deadline, release, task };
    entries.set(key, pending);
    const run = () => {
      if (scope.disposed || entries.get(key) !== pending) return;
      release();
      this.lastQueueDelayMs = performance.now() - queuedAt;
      this.maxQueueDelayMs = Math.max(this.maxQueueDelayMs, this.lastQueueDelayMs);
      pending.task();
    };
    if (delay > 0) {
      const timer = setTimeout(run, delay);
      cancelDelivery = scope.add('timer', () => clearTimeout(timer));
    } else if (frame) {
      const id = frame.requestAnimationFrame(run);
      cancelDelivery = scope.add('raf', () => frame.cancelAnimationFrame(id));
    } else {
      queueMicrotask(run);
    }
    return release;
  }
}

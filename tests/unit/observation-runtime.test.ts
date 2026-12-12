import { afterEach, describe, expect, it, vi } from 'vitest';
import { ObserverHub, type MutationBatch } from '@/core/observation';
import { ResourceRegistry, ResourceScope, TaskScheduler } from '@/core/runtime';

const flush = async (): Promise<void> => {
  for (let i = 0; i < 4; i += 1) await Promise.resolve();
};

const scopes: ResourceScope[] = [];

function setup() {
  const doc = document.implementation.createHTMLDocument();
  const registry = new ResourceRegistry();
  const scope = new ResourceScope(registry);
  scopes.push(scope);
  return { doc, registry, scope, hub: ObserverHub.forDocument(doc) };
}

afterEach(() => {
  for (const scope of scopes.splice(0)) scope.dispose();
  vi.useRealTimers();
});

describe('ObserverHub', () => {
  it('shares one observer, normalizes the added root and attributes, and releases removals', async () => {
    const { doc, registry, scope, hub } = setup();
    const batches: MutationBatch[] = [];
    const second: MutationBatch[] = [];
    const childScope = scope.child();
    hub.subscribe(scope, (batch) => batches.push(batch), { attributes: ['class', 'href'] });
    hub.subscribe(childScope, (batch) => second.push(batch), { attributes: ['href'] });
    expect(ObserverHub.forDocument(doc)).toBe(hub);
    expect(registry.snapshot()).toMatchObject({ observer: 1, subscription: 2 });
    const card = doc.createElement('article');
    const link = doc.createElement('a');
    doc.body.append(card);
    card.append(link);
    card.className = 'first';
    card.className = 'second';
    link.setAttribute('href', '/video');
    link.setAttribute('title', 'not observed');
    await flush();
    expect(batches).toHaveLength(1);
    expect(batches[0]?.added).toEqual([card]);
    expect(batches[0]?.attributes).toEqual(
      new Map([
        [card, new Set(['class'])],
        [link, new Set(['href'])],
      ]),
    );
    expect(second[0]?.attributes).toEqual(new Map([[link, new Set(['href'])]]));
    expect(hub.snapshot().duplicateRatio).toBeGreaterThan(0);
    childScope.dispose();
    link.remove();
    await flush();
    expect(second).toHaveLength(1);
    expect(batches.at(-1)?.removed).toEqual([link]);
    expect(batches.at(-1)?.parents).toEqual([card]);
    scope.dispose();
    doc.body.append(card);
    await flush();
    expect(batches).toHaveLength(2);
    expect(registry.snapshot()).toMatchObject({ observer: 0, subscription: 0 });
  });

  it('suppresses scoped writes without discarding already queued page mutations', async () => {
    const { doc, scope, hub } = setup();
    const read = vi.fn<(batch: MutationBatch) => void>();
    hub.subscribe(scope, read, { attributes: ['class', 'data-wumen-demo'] });
    doc.body.setAttribute('class', 'page');
    hub.write(() => {
      doc.body.setAttribute('data-wumen-demo', 'extension');
      doc.body.append(doc.createElement('style'));
    });
    doc.body.setAttribute('data-wumen-demo', 'page');
    await flush();
    const batches = read.mock.calls.map(([batch]) => batch);
    expect(batches.flatMap((batch) => batch.added)).toEqual([]);
    expect(batches.flatMap((batch) => [...(batch.attributes.get(doc.body) ?? [])]).sort()).toEqual([
      'class',
      'data-wumen-demo',
    ]);
    expect(hub.snapshot().suppressedRecords).toBe(2);
  });

  it('only publishes character-data edits to opted-in subscribers', async () => {
    const { doc, scope, hub } = setup();
    const normal = vi.fn();
    const text = vi.fn();
    doc.body.textContent = 'before';
    hub.subscribe(scope, normal);
    hub.subscribe(scope, text, { characterData: true });
    (doc.body.firstChild as Text).data = 'after';
    await flush();
    expect(normal).not.toHaveBeenCalled();
    expect(text).toHaveBeenCalledWith(expect.objectContaining({ text: [doc.body] }));
  });
});

describe('TaskScheduler and ResourceScope', () => {
  it('retains the earliest fixed deadline under repeated work and cancels the old scope', async () => {
    vi.useFakeTimers();
    const { scope, registry } = setup();
    const scheduler = new TaskScheduler();
    const page = scope.child();
    const work = vi.fn();
    const obsolete = vi.fn();
    for (let i = 0; i < 20; i += 1) {
      scheduler.schedule(page, 'work', work, 10);
      await vi.advanceTimersByTimeAsync(1);
    }
    expect(work).toHaveBeenCalledTimes(2);
    scheduler.schedule(page, 'obsolete', obsolete, 10);
    page.dispose();
    page.dispose();
    await vi.advanceTimersByTimeAsync(20);
    expect(obsolete).not.toHaveBeenCalled();
    expect(registry.snapshot()).toMatchObject({ other: 0, timer: 0, task: 0 });
  });
});

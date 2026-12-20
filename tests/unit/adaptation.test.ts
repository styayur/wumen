import { it, expect, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { registry, verifyRegistry } from '@/core/rule-spec/registry';
import { PageIntent } from '@/core/rule-engine/intent';

it('accepts only packaged operations, bounded budgets and reviewed evidence', () => {
  verifyRegistry(registry);
  for (const entry of registry) expect(existsSync('tests/fixtures/' + entry.fixture)).toBe(true);
  const read = vi.fn(() => 0);
  const hostile = Object.defineProperty({ ...registry[0] }, 'budgetMs', { get: read });
  for (const item of [
    hostile,
    { ...registry[0], vetoes: [] },
    { ...registry[0], operation: 'click' },
    { ...registry[0], script: 'remote' },
    { ...registry[0], budgetMs: 1000 },
    { ...registry[0], require: [] },
  ])
    expect(() => verifyRegistry([item, ...registry.slice(1)])).toThrow();
  expect(read).not.toHaveBeenCalled();
});

it.each([
  ['<a href="/about">About</a>', 'navigation'],
  ['<button aria-haspopup="dialog">Open</button>', 'window'],
  ['<button aria-label="分享">X</button>', 'share'],
  ['<button>More</button>', 'unknown'],
])('honors %s before and across an SPA route without retaining nodes', (html, kind) => {
  const session = new Map<string, unknown>();
  const state = new PageIntent(session);
  document.body.innerHTML = html;
  expect(state.state(0)).toBe('automatic');
  state.record(document.body.firstElementChild!, 10);
  expect(state.state(11)).toBe(kind);
  expect(state.state(11, true)).toBe('protected');
  expect(new PageIntent(session).state(15)).toBe(kind);
  expect(state.protectDialog(20)).toBe(kind !== 'navigation');
  state.record(document.body.firstElementChild!, 40, true);
  expect(state.state(41)).toBe('login');
  expect(state.state(16000)).toBe('automatic');
  expect(JSON.stringify([...session])).not.toContain('href');
  document.body.replaceChildren();
});

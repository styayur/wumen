import { SocialPrompts } from '@/core/rule-engine/prompts';
import { DomLedger } from '@/core/rule-engine/ledger';
import { requireSiteById } from '@/shared/sites';
import { allFeatures } from '../helpers';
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

it('leaves a recycled TikTok provider chooser and its scroll lock under native control', () => {
  const mock = vi
    .spyOn(Element.prototype, 'getClientRects')
    .mockReturnValue([new DOMRect(0, 0, 250, 70)] as unknown as DOMRectList);
  const site = requireSiteById('tiktok');
  document.body.innerHTML =
    '<style>[data-wumen-hidden]{display:none!important}</style><main><video></video></main><section role="dialog" aria-modal="true"><h2>Log in to TikTok</h2><button>Log in</button><button>Continue with Google</button><button>Close</button></section>';
  const dialog = document.querySelector('section')!;
  const ledger = new DomLedger();
  const prompts = new SocialPrompts(document, site, ledger, 'test', allFeatures());
  try {
    const scan = () => prompts.apply(undefined, false, site.homepage, false, () => true);
    expect(scan()).toBe(false);
    expect(ledger.ownedAttributes).toBe(0);
    dialog.querySelector('h2')!.textContent = 'Sign up to follow';
    dialog.querySelectorAll('button')[1]!.remove();
    scan();
    expect(dialog.hasAttribute('data-wumen-hidden')).toBe(true);
    dialog.querySelector('h2')!.textContent = 'Log in to TikTok';
    expect(scan()).toBe(false);
    expect(dialog.hasAttribute('data-wumen-hidden')).toBe(false);
  } finally {
    prompts.dispose();
    mock.mockRestore();
    document.body.replaceChildren();
  }
});

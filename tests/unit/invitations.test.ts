import { it, expect, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import {
  localizedInvitations,
  invitationRules,
  validateInvitations,
} from '@/core/rule-spec/invitations';
import { FeatureBudget } from '@/core/rule-engine/budget';

import { RuleEngine } from '@/core/rule-engine';
import { requireSiteById } from '@/shared/sites';
import { allFeatures } from '../helpers';

import type { RuleDegradation } from '@/shared/types';

it('accepts only reviewed capabilities with bounded local inputs', () => {
  validateInvitations(invitationRules);
  for (const spec of invitationRules)
    expect(existsSync('tests/fixtures/' + spec.fixture)).toBe(true);
  for (const patch of [
    { eval: 'execute' },
    { id: 'linkedin-post-invitation' },
    { id: 'linkedin-company-app' },
    { actions: ['Dismiss', 'Join now'] },
    { actions: ['Dismiss', 'Open the app'] },
    { origin: 'https://example.org' },
    { actions: ['Skip'] },
    { operation: 'click' },
    { budgetMs: 999 },
    { guard: null },
    { onFailure: 'continue' },
    { verify: undefined },
    { feature: 'app-prompt' },
  ]) {
    expect(() => validateInvitations([{ ...invitationRules[0], ...patch }])).toThrow();
  }
  expect(() => validateInvitations([invitationRules[1], invitationRules[1]])).toThrow();
});

it('rejects executable or sparse list entries without reading them', () => {
  const get = vi.fn(() => 'Dismiss');
  const actions = Object.defineProperty([...invitationRules[0].actions], 0, {
    get,
    enumerable: true,
  });
  const rules = Object.defineProperty([...invitationRules], 0, { get, enumerable: true });
  expect(() => validateInvitations(rules)).toThrow();
  expect(() => validateInvitations([{ ...invitationRules[0], actions }])).toThrow();
  expect(() => validateInvitations(new Array(4))).toThrow();
  expect(get).not.toHaveBeenCalled();
});

it('restores on sustained overrun, pauses until the next page and counts no recovery as a hit', () => {
  const budget = new FeatureBudget('test', 6),
    report: RuleDegradation[] = [];
  let time = 0;
  const spy = vi.spyOn(performance, 'now').mockImplementation(() => time);
  try {
    const work = vi.fn(() => {
        time += 10;
        return true;
      }),
      rollback = vi.fn(),
      error = vi.fn();
    expect([1, 2, 3, 4].map(() => budget.run(work, rollback, report, error))).toEqual([
      true,
      true,
      false,
      false,
    ]);
    expect(rollback).toHaveBeenCalledOnce();
    expect(work).toHaveBeenCalledTimes(3);
    expect(error).not.toHaveBeenCalled();
    expect(report[0]?.reason).toBe('time-limit');
  } finally {
    spy.mockRestore();
  }
});

it.each(localizedInvitations)(
  'requires a public article, separate $login link and exact localized invitation',
  (entry) => {
    const spy = vi
      .spyOn(Element.prototype, 'getClientRects')
      .mockReturnValue([new DOMRect(0, 0, 200, 50)] as unknown as DOMRectList);
    const site = requireSiteById('linkedin');
    const fixture = readFileSync('tests/fixtures/linkedin-company.html', 'utf8');
    document.body.innerHTML =
      '<style>.hidden{display:none}</style>' + fixture.split('<body>')[1]!.split('</body>')[0];
    const header = document.querySelector('header a')!;
    header.setAttribute('href', 'https://www.linkedin.com/login');
    header.textContent = entry.login;
    const node = document.querySelector('section[role=dialog]')!;
    node.querySelector('h2')!.textContent = entry.posts;
    node.querySelectorAll('button,a').forEach((el, i) => {
      el.removeAttribute('aria-label');
      el.textContent = entry.actions[i]!;
    });
    const overlay = node.parentElement!;
    const engine = new RuleEngine({
      document,
      site,
      url: site.homepage + 'posts/public',
      features: allFeatures(),
    });
    try {
      engine.apply();
      expect(overlay.hasAttribute('data-wumen-hidden')).toBe(true);
      const reserved = node.querySelector('form [role="alert"]')!;
      reserved.textContent = 'Verification required';
      engine.apply();
      expect(overlay.hasAttribute('data-wumen-hidden')).toBe(false);
      reserved.textContent = '';
      engine.apply();
      expect(overlay.hasAttribute('data-wumen-hidden')).toBe(true);
      const alert = document.createElement('div');
      alert.setAttribute('role', 'alert');
      node.append(alert);
      engine.apply();
      expect(overlay.hasAttribute('data-wumen-hidden')).toBe(false);
      alert.remove();
      header.setAttribute('aria-disabled', 'true');
      engine.apply();
      expect(overlay.hasAttribute('data-wumen-hidden')).toBe(false);
      header.removeAttribute('aria-disabled');
      engine.apply();
      expect(overlay.hasAttribute('data-wumen-hidden')).toBe(true);
      const guard = document.createElement('iframe');
      guard.title = 'reCAPTCHA';
      document.body.append(guard);
      engine.apply();
      expect(overlay.hasAttribute('data-wumen-hidden')).toBe(false);
      guard.remove();
      engine.apply();
      expect(overlay.hasAttribute('data-wumen-hidden')).toBe(true);
      node.querySelector('h2')!.textContent = 'Authorize payment';
      engine.apply();
      expect(overlay.hasAttribute('data-wumen-hidden')).toBe(false);
      expect(engine.getDegradations().some((d) => d.reason === 'structure-drift')).toBe(true);
      node.querySelector('h2')!.textContent = entry.posts;
      engine.apply();
      expect(overlay.hasAttribute('data-wumen-hidden')).toBe(false);
      expect(document.querySelector('main')!.getAttribute('aria-hidden')).toBe('true');
    } finally {
      engine.restore();
      spy.mockRestore();
      document.body.innerHTML = '';
    }
  },
);

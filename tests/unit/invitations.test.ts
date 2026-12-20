import { it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { invitationRules, validateInvitations } from '@/core/rule-spec/invitations';
import { FeatureBudget } from '@/core/rule-engine/budget';
import { vi } from 'vitest';
import type { RuleDegradation } from '@/shared/types';

it('accepts only reviewed capabilities with bounded local inputs', () => {
  validateInvitations(invitationRules);
  for (const spec of invitationRules)
    expect(existsSync('tests/fixtures/' + spec.fixture)).toBe(true);
  for (const patch of [
    { eval: 'execute' },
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

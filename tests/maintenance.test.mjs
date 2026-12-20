import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decision, file, safeRollback, observation } from '../scripts/maintenance.mjs';

test('only one known missing title may be restored from local history', () => {
  const old = JSON.parse(readFileSync(file, 'utf8')),
    current = old.slice(1);
  assert.equal(safeRollback(current, old), true);
  for (const bad of [
    [...current, 'execute user input'],
    old.slice(1),
    [...current, current[0]],
    [],
    {},
    null,
    old.slice(0, 3),
  ]) {
    assert.equal(safeRollback(current, bad), false);
  }
  assert.equal(safeRollback(old.slice(2), old), false);
  const plan = { regression: true, previous: 'abc' };
  assert.equal(decision(plan), 'request-independent-reproduction');
  assert.equal(decision({ ...plan, duplicate: true }), 'reject-duplicate');
  assert.equal(decision({ ...plan, paused: true }), 'paused');
  assert.equal(decision({ ...plan, previous: null }), 'reject-no-safe-title-revision');
  assert.equal(decision({ ...plan, regression: false }), 'no-confirmed-signal');
});
test('classifies failures and records bounded drift without passing page text to Actions', () => {
  const row = {
    site: 'threads',
    status: 'DEGRADED',
    reason: 'static-promotion-remains',
    before: { dialogs: 1, static: { card: true } },
    runtime: { staticMatches: 0 },
  };
  const observed = observation(row, { ...row, before: { dialogs: 1 } });
  assert.deepEqual(observed.changed, ['card']);
  assert.equal(observed.features.static, 0);
  assert.equal(observed.features.ads, null);
  for (const [patch, expected] of [
    [{ incomplete: true }, 'harness'],
    [{ status: 'BROKEN' }, 'runtime'],
    [{ status: 'BLOCKED' }, 'access'],
    [{ status: 'BLOCKED', blocked: 'network-or-timeout' }, 'network'],
    [{ status: 'UNVERIFIED' }, 'insufficient-evidence'],
  ])
    assert.equal(observation({ ...row, reason: 'unknown', ...patch }).failure, expected);
  const bad = observation({
    ...row,
    status: 'RAW',
    reason: 'RAW',
    before: { dialogs: 'RAW' },
    runtime: { matches: 'RAW' },
  });
  assert.ok(!JSON.stringify(bad).includes('RAW'));
  assert.throws(() => observation({ ...row, site: '__proto__' }));
});

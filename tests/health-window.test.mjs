import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseWindow } from '../scripts/health-window.mjs';
const now = Date.parse('2026-12-21T04:43:00Z');
const run = (databaseId, age, extra = {}) => ({
  event: 'schedule',
  headBranch: 'main',
  status: 'completed',
  conclusion: 'success',
  databaseId,
  createdAt: new Date(now - age * 3600000).toISOString(),
  ...extra,
});
function select(runs, options = {}) {
  return chooseWindow({
    runs,
    branch: 'main',
    current: '90',
    scheduled: true,
    now,
    hasArtifact: (id) => id !== 15,
    ...options,
  });
}

test('the second window only samples when the first observation is missing or failed', () => {
  assert.deepEqual(select([]), { probe: true, prior: '', reason: 'observation-due' });
  assert.deepEqual(select([run(30, 10)]), { probe: false, prior: 30, reason: 'already-observed' });
  assert.equal(select([run(20, 1, { status: 'in_progress', conclusion: null })]).probe, false);
  assert.equal(select([run(20, 1, { conclusion: 'failure' })]).probe, true);
  assert.equal(select([run(20, 10)], { scheduled: false }).probe, true);
});

test('skip-only and expired runs never displace valid older history', () => {
  const list = [
    run(10, 83),
    run(15, 10),
    run(90, 0),
    run(30, 7, { event: 'workflow_dispatch' }),
    run(35, 1, { event: 'pull_request' }),
    run(40, 1, { headBranch: 'dev' }),
    run(50, 1, { createdAt: 'invalid' }),
    run('bad', 4),
    run(55, -10),
  ];
  assert.deepEqual(select(list), { probe: true, prior: 10, reason: 'observation-due' });
  assert.equal(select([...list, run(70, 8)]).prior, 70);
  assert.equal(select([run(80, 16)]).probe, true);
});

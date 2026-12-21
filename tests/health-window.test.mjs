import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cycle, previous } from '../scripts/health-cycle.mjs';
import { chooseWindow } from '../scripts/health-window.mjs';
import { verifiedArtifact } from '../scripts/github-artifact.mjs';
const now = Date.parse('2026-12-21T04:43:00Z'),
  primary = '17 19 * * 0,3',
  retry = '43 4 * * 1,4';
const id = cycle(retry, now).id;
const run = (n, h = 0, patch = {}) => ({
  event: 'schedule',
  head_branch: 'main',
  status: 'completed',
  conclusion: 'success',
  id: n,
  created_at: new Date(now - h * 3600000).toISOString(),
  ...patch,
});
function select(runs, changes = {}) {
  return chooseWindow({
    runs,
    current: run(90),
    cron: retry,
    now,
    read: (r) => {
      if (r.id === 15) throw Error('Damaged ZIP');
      return {
        summary: {
          run: r.id,
          observation: 'complete',
          task: 'success',
          cycle: Date.parse(r.created_at) >= Date.parse(id) ? id : previous(id),
        },
      };
    },
    ...changes,
  });
}
test('UTC primary, delayed and recovery events share exactly one bounded cycle', () => {
  assert.equal(id, '2026-12-20T19:17:00.000Z');
  assert.equal(cycle(primary, Date.parse('2026-12-20T22:21:12Z')).id, id);
  assert.equal(cycle(primary, now).id, id);
  assert.equal(cycle(retry, now + 7 * 3600000), null);
  assert.equal(cycle(retry, now - 1000), null);
  assert.equal(previous(id), '2026-12-16T19:17:00.000Z');
  assert.equal(previous(previous(id)), '2026-12-13T19:17:00.000Z');
  assert.equal(select([], { now: now + 7 * 3600000 }).reason, 'invalid-event');
  assert.equal(select([], { cron: 'manual' }).probe, false);
});
test('missed primary runs once, duplicate and manual events cannot rewrite history', () => {
  assert.equal(select([]).probe, true);
  assert.equal(select([run(30, 6)]).reason, 'already-observed');
  assert.equal(select([run(20, 1, { status: 'in_progress' })]).reason, 'already-running');
  assert.equal(select([run(20, 6, { conclusion: 'failure' })]).probe, true);
  const manual = select([run(30, 6)], { current: run(90, 0, { event: 'workflow_dispatch' }) });
  assert.equal(manual.prior, '');
  assert.equal(manual.history.length, 0);
  const r = select([
    run(1, 97),
    run(2, 98),
    run(15, 5),
    run(90),
    run(20, 3, { event: 'workflow_dispatch' }),
    run(40, 1, { head_branch: 'other' }),
    run(55, -1),
  ]);
  assert.equal(r.probe, true);
  assert.equal(r.prior, 1);
  assert.deepEqual(r.rejected, [15]);
  assert.equal(r.history.length, 1);
  const stale = select([run(10, 250)], {
    read: (r) => ({
      summary: {
        run: r.id,
        task: 'success',
        observation: 'complete',
        cycle: previous(previous(id)),
      },
    }),
  });
  assert.equal(stale.probe, true);
  assert.equal(stale.prior, '');
});
test('a named, nonempty scheduled artifact with corrupt bytes is rejected before parsing', () => {
  const run = {
    id: 1,
    head_sha: '1'.repeat(40),
    run_started_at: '2026-12-20T19:17:00Z',
    updated_at: '2026-12-20T19:30:00Z',
  };
  const artifact = {
    name: 'site-health',
    workflow_run: run,
    id: 88,
    expired: false,
    size_in_bytes: 4,
    created_at: '2026-12-20T19:25:00Z',
    digest: 'sha256:' + 'a'.repeat(64),
  };
  assert.throws(
    () =>
      verifiedArtifact(
        run,
        'site-health',
        () => assert.fail(),
        (_, binary) => (binary ? Buffer.from('XXXX') : { artifacts: [artifact], total_count: 1 }),
      ),
    /digest mismatch/,
  );
});

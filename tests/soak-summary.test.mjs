import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize } from '../scripts/soak-summary.mjs';

const run = {
  complete: true,
  label: 'control',
  browser: 'test',
  scriptSha256: null,
  actualMinutes: 60,
  rounds: 1200,
  longTasks: { count: 0 },
  samples: Array.from({ length: 121 }, (_, i) => ({
    phase: i === 120 ? 'final' : 'sample',
    elapsedMinutes: i / 2,
    heap: 4000,
    postGC: 1000 + i,
    processCpuSeconds: 2 + i * 3,
    pages: 2,
    dom: { nodes: 50, jsEventListeners: 2, documents: 1 },
  })),
};

test('uses observed CPU time and two regression windows, with absent counters distinct from zero', () => {
  const summary = summarize(run);
  assert.equal(summary.observedCpuPercentOfOneCore, 10);
  assert.deepEqual(summary.postGCBytesPerMinute, { afterTenMinutes: 2, lastTwentyMinutes: 2 });
  assert.deepEqual(summary.postGCMedianBytesByThird, [1019.5, 1059.5, 1100]);
  assert.equal(summary.afterTenMinutes.content.ledgerEntries, null);
  const samples = run.samples.map((p) => ({
    ...p,
    postGC: p.elapsedMinutes < 30 ? p.postGC : 1060,
  }));
  assert.equal(summarize({ ...run, samples }).postGCBytesPerMinute.lastTwentyMinutes, 0);
  assert.ok(summarize({ ...run, samples }).postGCBytesPerMinute.afterTenMinutes > 0);
});

test('refuses short, partial or discontinuous runs and nonnumeric counters', () => {
  for (const change of [
    { actualMinutes: 59.9 },
    { plannedMinutes: 480 },
    { complete: false },
    { samples: run.samples.slice(0, -1) },
    { samples: run.samples.filter((p) => p.elapsedMinutes < 32 || p.elapsedMinutes > 37) },
    { samples: run.samples.with(12, { ...run.samples[12], postGC: null }) },
    { samples: run.samples.with(20, { ...run.samples[20], processCpuSeconds: 0 }) },
  ])
    assert.throws(() => summarize({ ...run, ...change }));
});

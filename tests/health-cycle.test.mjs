import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { cycle, verifyObservation } from '../scripts/health-cycle.mjs';
import { reports } from '../scripts/acceptance-evidence.mjs';
import { sha256 } from '../scripts/github-artifact.mjs';
import { targets } from '../scripts/public-targets.mjs';
import { observation } from '../scripts/maintenance.mjs';

test('a complete observation of blocked sites carries no repair or health claim', (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'cycle-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const start = '2026-12-20T19:22:00Z',
    end = Date.parse(start) + 120000;
  const run = {
    id: 2,
    run_attempt: 1,
    created_at: start,
    head_sha: '1'.repeat(40),
    event: 'schedule',
    path: '.github/workflows/site-health.yml',
    head_branch: 'main',
    repository: { full_name: 'styayur/wumen' },
    status: 'completed',
    conclusion: 'success',
  };
  const meta = {
    ...cycle('17 19 * * 0,3', Date.parse(start)),
    run: 2,
    attempt: 1,
    commit: run.head_sha,
    files: {},
  };
  const build = { version: '0.8.0', displayVersion: '0.8.0', buildSha256: 'a'.repeat(64) };
  const samples = [];
  function save(file, doc) {
    const content = JSON.stringify(doc);
    meta.files[file] = sha256(content);
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  let english;
  for (const file of reports) {
    const isolated = file.startsWith('isolated/');
    const locale = isolated ? 'zh-CN' : file === 'health.json' ? 'en-US' : file.split('/')[0];
    const sites = isolated
      ? ['threads']
      : locale === 'en-US'
        ? Object.keys(targets)
        : ['threads', 'instagram'];
    const results = sites.map((site) => ({
      site,
      host: targets[site][0],
      blocked: 'http-403',
      http: 403,
      status: 'BLOCKED',
      reason: 'http-403',
      staticStatus: 'BLOCKED',
      staticReason: 'http-403',
    }));
    if (!isolated) for (const row of results) samples.push({ locale, ...observation(row) });
    const doc = {
      profile: isolated ? 'isolated' : 'standard',
      locale,
      results,
      measuredAt: start,
      ...build,
      hash: 'b'.repeat(64),
      browser: 'test',
      viewport: { width: 1280, height: 850 },
      colorScheme: isolated || locale === 'en-US' || locale === 'ja-JP' ? 'light' : 'dark',
      workflow: { run: '2', attempt: '1', commit: run.head_sha, job: 'probe' },
    };
    if (locale === 'en-US') english = doc;
    save(file, doc);
  }
  save('maintenance.json', {
    schema: 1,
    commit: run.head_sha,
    measuredAt: start,
    samples,
    build,
    action: 'no-confirmed-signal',
  });
  const read = () => verifyObservation(root, run, meta, end);
  const { summary } = read();
  assert.equal(summary.observation, 'complete');
  assert.equal(summary.repair, 'unconfirmed');
  assert.equal(summary.states['en-US/threads'], 'BLOCKED');
  assert.throws(() => verifyObservation(root, { ...run, event: 'workflow_dispatch' }, meta, end));
  assert.throws(() => verifyObservation(root, run, { ...meta, id: '2026-12-16T19:17:00Z' }, end));
  writeFileSync(path.join(root, 'health.json'), '{}');
  assert.throws(read, /Damaged/);
  for (const change of [
    (d) => d.results.pop(),
    (d) => (d.results[0].status = 'HEALTHY'),
    (d) => (d.workflow.commit = '2'.repeat(40)),
    (d) => (d.measuredAt = '2026-12-16T19:17:00Z'),
    (d) => (d.results[1].incomplete = true),
  ]) {
    const changed = structuredClone(english);
    change(changed);
    save('health.json', changed);
    assert.throws(read);
  }
});

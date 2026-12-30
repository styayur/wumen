import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  binding,
  scopeFor,
  record,
  report,
  newState,
  checks,
  current,
  textReport,
} from '../scripts/workbench/model.mjs';
import { immutable, prepare, receiptText } from '../scripts/workbench/evidence.mjs';
import { pages } from '../scripts/workbench/browser.mjs';
import { originalSites } from '../scripts/acceptance-evidence.mjs';
import { sha256 } from '../scripts/github-artifact.mjs';

test('an Alpha cannot produce a Stable receipt', () => {
  assert.throws(() => prepare({ version: '0.9.0-alpha.1' }, {}), /blocked/);
});

const id = {
  commit: 'synthetic',
  buildSha256: 'fixture',
  firefoxSha256: 'fixture-ff',
  version: 'test',
  scope: ['bilibili'],
};
const time = '2000-01-01T00:00:00.000Z';
const clock = Date.parse(time);
const opened = { key: 'bilibili/manual', startedAt: time, browser: 'test-only' };
const choice = {
  site: 'bilibili',
  mode: 'manual',
  decision: 'PASS',
  confirm: true,
  answers: checks('bilibili', 'manual'),
};

test('review scope contains the original six and all promoted sites in policy order', () => {
  assert.deepEqual(scopeFor({ douyin: 'stable', threads: 'stable', linkedin: 'stable' }), [
    ...originalSites,
    'threads',
    'linkedin',
  ]);
  for (const site of originalSites)
    assert.ok(pages(site).every((s) => new URL(s).protocol === 'https:'));
  assert.throws(() => pages('https://example.org/'));
});
test('automatic observations cannot satisfy any manual case, including authorization', () => {
  const s = newState(id);
  s.observations.bilibili = { entry: true, detail: true, scroll: true, restore: true };
  assert.throws(() => report(id, s, 'manual', clock));
  assert.throws(() => report(id, s, 'signed-in', clock));
  for (const input of [
    { confirm: false },
    { answers: [] },
    { answers: choice.answers.slice(0, -1) },
    { mode: 'signed-in' },
    { site: 'other' },
    { decision: 'SUCCESS' },
  ])
    assert.throws(() => record(id, s, { ...choice, ...input }, opened, time));
  assert.throws(() => record(id, s, choice, undefined, time));
  assert.deepEqual(s.rows, {});
});
test('explicit anonymous decisions bind both browser digests, expire and remain distinct from signed-in work', () => {
  const s = newState(id);
  record(id, s, choice, opened, time);
  const data = report(id, s, 'manual', clock);
  assert.equal(data.cases[0].fullscreen, true);
  assert.equal(data.cases[0].browser, 'test-only');
  assert.throws(() => report(id, s, 'signed-in', clock));
  for (const k of ['commit', 'buildSha256', 'firefoxSha256', 'version']) {
    const other = { ...id, [k]: 'changed' };
    assert.notEqual(binding(id), binding(other));
    assert.throws(() => report(other, s, 'manual', clock));
  }
  assert.throws(() => report(id, s, 'manual', clock + 7 * 86400000 + 1));
  assert.equal(current(s.rows[opened.key], clock - 1), false);
});
test('skips, failures and retries never make an incomplete case publishable', () => {
  const s = newState(id);
  for (const decision of ['SKIP', 'FAIL', 'RETRY']) {
    record(id, s, { ...choice, decision }, undefined, time);
    assert.throws(() => report(id, s, 'manual', clock));
  }
  assert.deepEqual(s.rows, {});
  assert.match(textReport(id, s, [], clock), /待核验/);
});
test('manifest text binds exact bytes and refuses to replace an existing set', () => {
  const d = mkdtempSync(join(tmpdir(), 'wumen-proof-test-'));
  try {
    const body = '{"fixture":true}\n';
    immutable(d, 'fixture.json', body);
    immutable(d, 'fixture.json', body);
    assert.throws(() => immutable(d, 'fixture.json', body.trim()));
    const raw = readFileSync(join(d, 'fixture.json'));
    assert.equal(
      receiptText('synthetic', raw),
      'Wumen owner acceptance synthetic sha256:' + sha256(raw),
    );
    assert.notEqual(receiptText('synthetic', raw), receiptText('synthetic', body.trim()));
  } finally {
    rmSync(join(d, 'fixture.json'), { force: true });
    rmSync(d, { recursive: true });
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { assess, promptMatches, metaLocale, healthFiles } from '../scripts/health-status.mjs';

test('requests distinct Japanese and Chinese Meta pages for localized probes', () => {
  assert.deepEqual(['ja-JP', 'zh-TW', 'zh-Hant', 'zh-CN', 'en-US'].map(metaLocale), [
    'ja',
    'zh-tw',
    'zh-tw',
    'zh-cn',
    'en',
  ]);
});

test('first CI run writes only to the output directory and keeps locale-specific history intact', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'wumen-health-'));
  const out = path.join(root, 'current'),
    prior = path.join(root, 'previous');
  const report = {
    locale: 'ja-JP',
    colorScheme: 'light',
    results: [{ site: 'threads', lastHealthy: '2026-12-20T00:00:00Z' }],
  };
  try {
    const files = healthFiles(out, prior);
    assert.deepEqual(files.history('ja-JP', 'light'), []);
    files.save(report);
    assert.equal(existsSync(prior), false);
    assert.deepEqual(JSON.parse(readFileSync(path.join(out, 'health.json'), 'utf8')), report);
    healthFiles(prior).save(report);
    files.save({ ...report, results: [] });
    assert.deepEqual(files.history('ja-JP', 'light'), report.results);
    assert.deepEqual(files.history('zh-TW', 'light'), []);
    assert.deepEqual(files.history('ja-JP', 'dark'), []);
  } finally {
    for (const dir of [out, prior]) {
      const file = path.join(dir, 'health.json');
      if (existsSync(file)) unlinkSync(file);
      if (existsSync(dir)) rmdirSync(dir);
    }
    rmdirSync(root);
  }
});

const sample = {
  before: { content: 5, promo: 1 },
  after: { content: 5, interactive: true, promo: 0 },
  runtime: { running: true, matches: 1 },
  navigated: true,
  scrolled: true,
};
test('network and verification failures take precedence over extension symptoms', () => {
  for (const blocked of ['network-or-timeout', 'http-403', 'detail-access-check']) {
    assert.equal(assess({ ...sample, blocked, runtime: { running: false } })[0], 'BLOCKED');
  }
  assert.equal(assess({ ...sample, after: { blocked: true } })[0], 'BLOCKED');
});
test('an untested clean page, missing runtime, lost content or missing interaction cannot pass', () => {
  for (const patch of [
    { before: { content: 1 } },
    { after: { content: 0 } },
    { runtime: null },
    { navigated: false },
    { scrolled: false },
  ]) {
    assert.equal(assess({ ...sample, ...patch })[0], 'UNVERIFIED');
  }
});
test('protected forms and missing evidence cannot issue regression warnings', () => {
  assert.equal(
    assess({ ...sample, after: { content: 5, promo: 1, focusedForm: true } })[0],
    'UNVERIFIED',
  );
  assert.equal(assess({ ...sample, incomplete: true })[0], 'UNVERIFIED');
  assert.equal(assess({ ...sample, incomplete: true, blocked: 'http-403' })[0], 'BLOCKED');
});
test('distinguishes regression symptoms from verified recovery', () => {
  assert.equal(assess(sample)[0], 'HEALTHY');
  assert.equal(assess({ ...sample, after: { content: 5, promo: 1 } })[0], 'DEGRADED');
  assert.equal(assess({ ...sample, runtime: { running: true, errors: 1 } })[0], 'BROKEN');
});
test('Threads is not an ad rule and scroll markers do not prove prompt removal', () => {
  assert.equal(
    promptMatches(
      [
        'threads-signup-invitation',
        'threads-scroll-lock',
        'threads-backdrop',
        'bilibili-ads',
        'zhihu-copy',
      ].map((ruleId) => ({ ruleId, matched: 1 })),
    ),
    1,
  );
});

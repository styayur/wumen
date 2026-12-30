import { promotionGate } from '../scripts/promotion-probe.mjs';
import { acceptanceIssues, tierReview, review } from '../scripts/release-readiness.mjs';
import { confirmed, eligible, regression } from '../scripts/repair-plan.mjs';
import { targets, publicLinks, protectedRoute } from '../scripts/public-targets.mjs';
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
  runtime: { running: true, matches: 1, errors: 0 },
  retained: true,
  restored: { content: 5, promo: 1, marked: 0 },
  resumed: { content: 5, promo: 0, interactive: true },
  detail: { content: 1, interactive: true },
  navigated: true,
  scrolled: true,
};
test('network and verification failures take precedence over extension symptoms', () => {
  for (const blocked of ['network-or-timeout', 'http-403', 'detail-access-check']) {
    assert.equal(assess({ ...sample, blocked, runtime: { running: false } })[0], 'BLOCKED');
  }
  assert.equal(assess({ ...sample, after: { blocked: true } })[0], 'BLOCKED');
});
test('losing the native Bilibili header entry is a regression even without a dialog', () => {
  for (const lost of ['after', 'resumed']) {
    const row = {
      ...sample,
      site: 'bilibili',
      before: { ...sample.before, promo: 0, headerLogin: true },
      after: { ...sample.after, headerLogin: true },
      resumed: { ...sample.resumed, headerLogin: true },
    };
    row[lost].headerLogin = false;
    assert.deepEqual(assess(row), ['DEGRADED', 'login-entry-lost']);
  }
});
test('an untested clean page, missing runtime, lost content or missing interaction cannot pass', () => {
  for (const patch of [
    { before: { content: 1 } },
    { after: { content: 0 } },
    { runtime: null },
    { navigated: false },
    { scrolled: false },
    { retained: false },
    { restored: null },
    { detail: { content: 1, interactive: false } },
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

const now = Date.parse('2026-12-20T08:00:00Z');
function promotionSample() {
  const control = {
    count: 1,
    card: true,
    rail: 337,
    feed: 640,
    center: 143,
    own: 0,
    footer: true,
    overflow: 0,
  };
  const result = {
    count: 0,
    card: false,
    rail: 0,
    feed: 640,
    center: 0,
    account: true,
    footer: true,
    overflow: 0,
    own: 9,
  };
  const stage = { content: 17, media: 20, interactive: true, promo: 0, lang: 'en' };
  const row = {
    site: 'threads',
    host: 'www.threads.com/',
    http: 200,
    status: 'HEALTHY',
    staticStatus: 'HEALTHY',
    runtime: { running: true, errors: 0, staticMatches: 1 },
    scrolled: true,
    navigated: true,
    retained: true,
    before: { ...stage, static: { ...control } },
    after: { ...stage, static: { ...result } },
    restored: { ...stage, static: { ...control } },
    resumed: { ...stage, static: { ...result } },
    detail: { ...stage, static: { ...result } },
  };
  return {
    browser: 'chromium',
    locale: 'en-US',
    colorScheme: 'light',
    measuredAt: new Date(now - 10000).toISOString(),
    hash: 'current',
    results: [row],
  };
}

test('requires disappearance, layout, restoration and navigation in the same session', () => {
  const row = promotionSample().results[0];
  assert.equal(promotionGate(row)[0], 'HEALTHY');
  for (const mutate of [
    (r) => (r.before.static.card = false),
    (r) => (r.after.static.account = false),
    (r) => (r.after.static.footer = false),
    (r) => (r.after.static.center = 100),
    (r) => (r.after.static.feed = 320),
    (r) => (r.after.static.overflow = 30),
    (r) => (r.after.static.rail = 337),
    (r) => (r.restored.static.own = 3),
    (r) => (r.resumed.static.count = 1),
    (r) => (r.retained = false),
    (r) => (r.after.media = 1),
    (r) => (r.detail.static.card = true),
    (r) => (r.runtime.errors = 1),
    (r) => (r.resumed.interactive = false),
    (r) => (r.navigated = false),
    (r) => (r.runtime.staticMatches = 0),
  ]) {
    const copy = structuredClone(row);
    mutate(copy);
    assert.notEqual(promotionGate(copy)[0], 'HEALTHY', String(mutate));
  }
});
test('access checks during any phase take precedence over rule failures', () => {
  for (const phase of ['before', 'after', 'restored', 'resumed', 'detail']) {
    const row = promotionSample().results[0];
    row[phase].blocked = true;
    row.after.static.card = true;
    assert.equal(promotionGate(row)[0], 'BLOCKED');
    assert.equal(assess({ ...row, staticStatus: 'BLOCKED' })[0], 'BLOCKED');
  }
});
test('rejects stale or incomplete evidence and rechecks the underlying observation', () => {
  const run = promotionSample();
  const check = () => review(run, 'en-US', 'current', now, ['threads']);
  assert.deepEqual(check(), []);
  assert.ok(review(run, 'en-US', 'current', now).length >= 16);
  assert.ok(review(run, 'en-US', 'other', now, ['threads']).length);
  assert.ok(review(run, 'en-US', 'current', now + 8 * 86400000, ['threads']).length);
  run.results[0].after.lang = 'ja';
  assert.ok(check().length);
  run.results[0].after.lang = 'en';
  run.results[0].after.static.rail = 337;
  assert.ok(check().length);
  run.results.push(run.results[0]);
  assert.ok(check().length);
});
test('repair needs an older healthy revision and a confirmed residual card, never a verification wall', () => {
  const previous = promotionSample(),
    attempt = promotionSample();
  previous.hash = 'previous';
  previous.measuredAt = new Date(now - 86400000).toISOString();
  const row = attempt.results[0];
  row.staticStatus = row.status = 'DEGRADED';
  row.reason = 'static-promotion-remains';
  row.after.static = row.resumed.static = { ...row.before.static };
  assert.ok(eligible(previous, attempt, 'current', now));
  const first = {
    ...attempt,
    viewport: { width: 1280, height: 850 },
    buildSha256: 'a'.repeat(64),
    workflow: { run: '6', attempt: '1', job: 'probe', commit: 'b'.repeat(40) },
  };
  const repeat = structuredClone(first);
  repeat.workflow.job = 'reproduce';
  repeat.measuredAt = new Date(now - 1000).toISOString();
  const check = (r) => confirmed(previous, first, r, 'current', first.buildSha256, now);
  assert.equal(check(repeat), true);
  for (const mutate of [
    (r) => delete r.workflow,
    (r) => (r.workflow.job = 'probe'),
    (r) => (r.workflow.run = '7'),
    (r) => (r.workflow.attempt = '2'),
    (r) => (r.workflow.commit = 'c'.repeat(40)),
    (r) => (r.buildSha256 = 'd'.repeat(64)),
    (r) => (r.viewport.width = 820),
    (r) => (r.measuredAt = first.measuredAt),
    (r) => (r.results[0].runtime.limits = [{ reason: 'structure-drift' }]),
    (r) => (r.results[0].detail.blocked = true),
  ]) {
    const copy = structuredClone(repeat);
    mutate(copy);
    assert.equal(check(copy), false, String(mutate));
  }
  assert.ok(!eligible(null, attempt, 'current', now));
  assert.ok(!eligible({ ...previous, hash: 'current' }, attempt, 'current', now));
  assert.ok(!regression(attempt, 'other', now));
  for (const mutate of [
    (r) => (r.http = 403),
    (r) => (r.blocked = 'challenge'),
    (r) => (r.status = 'BROKEN'),
    (r) => (r.after.focusedForm = true),
    (r) => (r.retained = false),
    (r) => (r.detail.blocked = true),
    (r) => (r.incomplete = true),
    (r) => (r.navigated = false),
    (r) => (r.runtime.errors = 1),
    (r) => (r.runtime.running = false),
    (r) => (r.status = 'UNVERIFIED'),
    (r) => (r.before.static.card = false),
  ]) {
    const copy = structuredClone(attempt);
    mutate(copy.results[0]);
    assert.ok(!eligible(previous, copy, 'current', now), String(mutate));
  }
});
test('all 17 anonymous entry points have a public detail link and exclude account routes', () => {
  assert.equal(Object.keys(targets).length, 17);
  for (const [id, [host, selector, detail]] of Object.entries(targets)) {
    assert.ok(host && selector && (detail || publicLinks[id]?.[0]));
    if (!detail) assert.ok(!publicLinks[id][1].test('/login'));
  }
});

const build = { version: '0.5.0.6', displayVersion: '0.6.0-dev.3', buildSha256: 'a'.repeat(64) };
test('experimental access limits are recorded while safety failures block all tiers', () => {
  const run = { ...promotionSample(), ...build };
  const row = {
    site: 'reddit',
    host: targets.reddit[0],
    http: 403,
    blocked: 'http-403',
    status: 'BLOCKED',
    staticStatus: 'BLOCKED',
    reason: 'http-403',
  };
  run.results = [row];
  const check = () => tierReview(run, 'en-US', 'current', build, ['reddit'], now);
  assert.deepEqual(check().issues, []);
  assert.equal(check().warnings.length, 1);
  row.runtime = { errors: 1 };
  assert.ok(check().issues.length);
  delete row.runtime;
  run.buildSha256 = 'b'.repeat(64);
  assert.ok(check().issues.includes('en-US different-package'));
  run.buildSha256 = build.buildSha256;
  run.results.push(row);
  assert.ok(check().issues.length);
});
test('known stable-target control cannot be replaced by a cleaner label or an off-site target', () => {
  const run = { ...promotionSample(), ...build };
  const check = () => tierReview(run, 'en-US', 'current', build, ['threads'], now);
  const row = run.results[0];
  row.reason = assess(row)[1];
  assert.deepEqual(check().issues, []);
  row.restored.static.rail = 0;
  assert.ok(check().issues.length);
  row.host = 'elsewhere';
  assert.ok(check().issues.length);
});
test('rollback, media, login entry and drift are checked separately', () => {
  assert.equal(assess({ ...sample, restored: { content: 5, promo: 0 } })[0], 'DEGRADED');
  assert.equal(
    assess({
      ...sample,
      before: { ...sample.before, loginEntries: 1 },
      after: { ...sample.after, loginEntries: 0 },
    })[1],
    'login-entry-lost',
  );
  assert.equal(
    assess({
      ...sample,
      before: { ...sample.before, playing: 1 },
      after: { ...sample.after, playing: 0 },
    })[1],
    'media-interrupted',
  );
  assert.equal(
    assess({
      ...sample,
      runtime: { ...sample.runtime, limits: [{ reason: 'structure-drift' }] },
    })[1],
    'classifier-paused',
  );
  assert.ok(acceptanceIssues(null, build, now).length);
  assert.ok(
    acceptanceIssues({ ...build, measuredAt: new Date(now).toISOString() }, build, now).length >=
      13,
  );
});

test('stop on account or verification routes even with public previews', () => {
  for (const pathname of [
    '/newlogin',
    '/newlogin/',
    '/accounts/login/',
    '/auth/challenge/x',
    '/SIGNUP',
    '/checkpoint',
  ])
    assert.ok(protectedRoute(pathname));
  for (const pathname of [
    '/company/nasa',
    '/post/newlogin-news',
    '/videos/123',
    '/posts/login-help',
  ])
    assert.ok(!protectedRoute(pathname));
});

test('only a first Threads connection failure qualifies for one fresh sample', async () => {
  const { sampleEntry } = await import('../scripts/health-status.mjs');
  for (const [site, first, n] of [
    ['threads', { blocked: 'network-or-timeout' }, 2],
    ['threads', { blocked: 'network-or-timeout', http: 200 }, 1],
    ['threads', { blocked: 'redirect-or-check' }, 1],
    ['threads', { incomplete: true }, 1],
    ['linkedin', { blocked: 'network-or-timeout' }, 1],
  ]) {
    let calls = 0;
    const result = await sampleEntry(site, async () => {
      calls++;
      return first;
    });
    assert.equal(calls, n);
    assert.equal(result.firstAttempt, n === 2 ? 'network-or-timeout' : undefined);
  }
});

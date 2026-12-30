import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  assetNames,
  verifyAssets,
  verifyMain,
  verifyReview,
  verifyWorkflow,
  verifyReceipt,
  requiredSteps,
} from '../scripts/release-provenance.mjs';
import {
  acceptanceIssues,
  inspectBrowser,
  inspectCases,
  checkEvidenceTime,
  firefoxTransition,
} from '../scripts/acceptance-evidence.mjs';
import { firefoxSettings } from '../scripts/browser-session.mjs';
import { verifiedArtifact } from '../scripts/github-artifact.mjs';
import { paired } from '../scripts/paired-analysis.mjs';

// Fabricated objects are scoped to these parser tests and never exported.
const head = '1'.repeat(40),
  prHead = '2'.repeat(40),
  tree = '3'.repeat(40),
  hash = 'a'.repeat(64);
const root = 'https://github.com/styayur/wumen/';
const now = Date.parse('2026-12-20T15:00:00Z'),
  at = (n) => new Date(now - n * 1000).toISOString();
const a = {
  commit: head,
  version: '0.8.0',
  buildSha256: hash,
  firefoxSha256: hash,
  review: root + 'pull/6',
  reviewId: 7,
  ci: root + 'actions/runs/10',
  codeql: root + 'actions/runs/11',
  measuredAt: at(20),
};
const key = 'pulls/6/reviews?per_page=100&page=1';
const base = { full_name: 'styayur/wumen' };
const run = {
  id: 10,
  head_sha: head,
  head_branch: 'main',
  repository: base,
  event: 'push',
  status: 'completed',
  conclusion: 'success',
  run_attempt: 1,
  path: '.github/workflows/ci.yml',
  run_started_at: at(400),
  updated_at: at(50),
};
const jobNames = ['lint-and-typecheck', 'unit-and-integration', 'build', 'e2e', 'audit'];
const jobs = jobNames.map((name) => ({
  name,
  head_sha: head,
  run_id: 10,
  run_attempt: 1,
  status: 'completed',
  conclusion: 'success',
  started_at: at(300),
  completed_at: at(60),
  steps: requiredSteps[name].map((step) => ({
    name: step,
    status: 'completed',
    conclusion: 'success',
  })),
}));
const review = {
  id: 7,
  state: 'APPROVED',
  commit_id: prHead,
  submitted_at: at(600),
  user: { type: 'User', login: 'test-fixture', id: 31 },
  author_association: 'COLLABORATOR',
};
const responses = {
  '': { default_branch: 'main' },
  'commits/main': { sha: head },
  ['commits/' + prHead]: { commit: { tree: { sha: tree } } },
  ['commits/' + head]: { commit: { tree: { sha: tree } } },
  'pulls/6': {
    number: 6,
    merged: true,
    merged_at: at(500),
    base: { ref: 'main', repo: base },
    head: { sha: prHead },
    merge_commit_sha: head,
    user: { login: 'author', id: 29 },
  },
  [key]: [review],
};
test('binds the latest independent decision to the reviewed tree and main SHA', () => {
  const check = (d) => verifyReview(a, head, (k) => d[k], now);
  assert.equal(check(responses).tree, tree);
  for (const change of [
    (d) => (d['pulls/6'].merged = false),
    (d) => (d['pulls/6'].merge_commit_sha = prHead),
    (d) => (d['commits/' + head].commit.tree.sha = head),
    (d) => (d[key] = []),
    (d) => (d[key][0].user.id = 29),
    (d) => (d[key][0].user.type = 'Bot'),
    (d) => (d[key][0].user.login = 'AUTHOR'),
    (d) => (d[key][0].commit_id = head),
    (d) => (d[key][0].submitted_at = at(200)),
    (d) => (d[key][0].submitted_at = at(700000)),
    (d) => d[key].push({ ...review, state: 'DISMISSED' }),
    (d) => d[key].push({ ...review, state: 'CHANGES_REQUESTED' }),
  ]) {
    const data = structuredClone(responses);
    change(data);
    assert.throws(() => check(data), String(change));
  }
  for (const change of [
    { commit: prHead },
    { firefoxSha256: 'b'.repeat(64) },
    { reviewId: 1 },
    { review: 'https://example.com/pull/6' },
  ])
    assert.throws(() => verifyMain({ ...a, ...change }, head, hash, (k) => responses[k], now));
  assert.throws(() =>
    verifyReceipt(check(responses), 4, hash, a, () => ({ id: 4, body: 'approved' }), now),
  );
});
test('owner waiver keeps the merged tree, outstanding objections and authenticated report receipt', () => {
  const owner = { id: 324560549, login: 'styayur', type: 'User' };
  const repo = { ...base, id: 1490898098, owner };
  const data = structuredClone(responses);
  data[''] = repo;
  data['pulls/6'].base.repo = repo;
  data['pulls/6'].user = owner;
  data[key] = [];
  const request = { ...a, reviewWaiver: 'owner-maintained' };
  delete request.reviewId;
  const verify = (x = request) => verifyReview(x, head, (k) => data[k], now);
  const proof = { ...verify(), ci: run, codeql: run };
  assert.equal(proof.reviewer, undefined);
  assert.equal(proof.reviewWaiver, request.reviewWaiver);
  const comment = {
    id: 4,
    issue_url: 'https://api.github.com/repos/styayur/wumen/issues/6',
    user: owner,
    author_association: 'OWNER',
    created_at: at(10),
    updated_at: at(10),
    body: 'Wumen owner acceptance ' + head + ' sha256:' + hash,
  };
  const receipt = (patch) =>
    verifyReceipt(proof, 4, hash, request, () => ({ ...comment, ...patch }), now);
  assert.equal(receipt({}), 'styayur');
  for (const patch of [
    { user: review.user },
    { user: { ...owner, type: 'Bot' } },
    { author_association: 'COLLABORATOR' },
    { body: 'approved' },
    { updated_at: at(1) },
    { created_at: at(40), updated_at: at(40) },
  ])
    assert.throws(() => receipt(patch));
  for (const change of [
    { reviewId: 7 },
    { waivers: [] },
    { reviewWaiver: 'other' },
    { policy: 'autonomy-core-only-0.8.0' },
  ])
    assert.throws(() => verify({ ...request, ...change }));
  const missing = acceptanceIssues(request, request, now);
  assert.ok(missing.includes('missing-evidence manual.json'));
  assert.ok(missing.includes('missing-evidence signed-in.json'));
  assert.ok(!missing.includes('missing-provenance'));
  data[key].push({ ...review, state: 'CHANGES_REQUESTED' });
  assert.throws(() => verify());
  data[key] = [];
  data[''] = { ...repo, owner: review.user };
  assert.throws(() => verify());
  data[''] = repo;
  data['commits/' + head].commit.tree.sha = prHead;
  assert.throws(() => verify());
});

test('a green workflow without the correct current attempt and actual jobs is insufficient', () => {
  const check = (r, list, url = a.ci, latest = r) =>
    verifyWorkflow(
      'ci',
      url,
      head,
      (k) =>
        k.includes('/jobs?')
          ? { jobs: list, total_count: list.length }
          : k.includes('workflows/')
            ? { workflow_runs: [latest] }
            : r,
      now,
    );
  assert.equal(check(run, jobs).id, 10);
  for (const change of [
    { id: 11 },
    { head_sha: prHead },
    { event: 'pull_request' },
    { conclusion: 'cancelled' },
    { updated_at: at(-1) },
    { path: '.github/workflows/codeql.yml' },
  ])
    assert.throws(() => check({ ...run, ...change }, jobs));
  for (const url of [
    a.ci + '?test',
    a.ci + '#forged',
    a.ci.replace('github.com', 'github.com.example'),
    a.review,
    a.codeql,
  ])
    assert.throws(() => check(run, jobs, url));
  for (const change of [
    { steps: [] },
    { run_attempt: 2 },
    { head_sha: prHead },
    { conclusion: 'skipped' },
    { conclusion: 'failure' },
  ])
    assert.throws(() => check(run, [{ ...jobs[0], ...change }, ...jobs.slice(1)]));
  assert.throws(() => check(run, jobs.slice(1)));
  const skipped = structuredClone(jobs);
  skipped[1].steps[1].conclusion = 'skipped';
  assert.throws(() => check(run, skipped));
  assert.throws(() => check(run, jobs, a.ci, { ...run, id: 12 }));
});
test('URL lists, expired declarations and incomplete observations cannot satisfy evidence requirements', () => {
  assert.ok(acceptanceIssues(a, a, now).length > 10);
  assert.deepEqual(acceptanceIssues({ ...a, measuredAt: at(604801) }, a, now), [
    'missing-current-build-acceptance',
  ]);
  assert.ok(acceptanceIssues({ ...a, buildSha256: 'b'.repeat(64) }, a, now).length);
  assert.throws(() =>
    inspectBrowser(
      { channel: 'chrome', browser: 'test', buildSha256: hash, results: [] },
      [],
      'chrome',
      a,
      now,
    ),
  );
  assert.throws(() =>
    inspectCases(
      { ...a, cases: [{ site: 'zhihu', outcome: 'PASS' }] },
      ['zhihu'],
      true,
      a,
      'test-fixture',
    ),
  );
  assert.throws(() => paired({ parallel: [], quiet: [] }, hash, now));
  assert.throws(() =>
    verifiedArtifact(
      run,
      'chrome-mv3',
      () => {},
      () => ({ artifacts: [], total_count: 0 }),
    ),
  );
});
test('the entire published set must match release digests, tag and Latest', () => {
  const version = '0.8.0',
    digests = Object.fromEntries(assetNames(version).map((n) => [n, hash]));
  const release = {
    id: 22,
    tag_name: 'v' + version,
    draft: false,
    prerelease: false,
    assets: Object.keys(digests).map((name) => ({
      name,
      state: 'uploaded',
      size: 32,
      digest: 'sha256:' + hash,
    })),
  };
  const get =
    (patch = {}, latest = 22, sha = head) =>
    (path) =>
      path === 'releases/latest'
        ? { id: latest }
        : path.startsWith('commits/')
          ? { sha }
          : { ...release, ...patch };
  const check = (get, d = digests) => verifyAssets(version, d, get, head);
  assert.equal(check(get()), 22);
  for (const change of [
    { draft: true },
    { prerelease: true },
    { assets: [] },
    { assets: release.assets.slice(1) },
    { assets: [...release.assets, ...release.assets] },
  ])
    assert.throws(() => check(get(change)));
  assert.throws(() => check(get(), {}));
  assert.throws(() => check(get({}, 21)));
  assert.throws(() => check(get({}, 22, prHead)));
  assert.throws(() => check(get(), { ...digests, SHA256SUMS: 'b'.repeat(64) }));
});

test('a fresh wrapper cannot renew old samples or attest to a future merge', () => {
  const check = (name, report) => checkEvidenceTime(name, report, now, at(500));
  const cases = { measuredAt: at(80), cases: [{ measuredAt: at(100) }] };
  check('manual.json', cases);
  for (const file of ['manual.json', 'signed-in.json']) {
    for (const seconds of [501, 604801, -1])
      assert.throws(() => check(file, { ...cases, cases: [{ measuredAt: at(seconds) }] }));
  }
  assert.throws(() => check('verification-quarantine.json', { generatedAt: at(501) }));
  assert.throws(() => check('updates-firefox.json', [{ measuredAt: at(604801) }]));
  for (const file of ['paired-candidate-1440.json', 'comparison-quiet/sample-1.json']) {
    check(file, { startedAt: at(604800) });
    assert.throws(() => check(file, { startedAt: at(604801), measuredAt: at(120) }));
  }
  assert.throws(() =>
    checkEvidenceTime(
      'health.json',
      { measuredAt: '2026-02-31T12:00:00Z' },
      Date.parse('2026-03-04T10:00:00Z'),
    ),
  );
});
test('Firefox requires observed preferences before and after actual version changes', () => {
  const u = {
    prior: { version: '0.6.0.1' },
    storage: { seed: firefoxSettings, readback: firefoxSettings },
    steps: ['install', 'upgrade', 'rollback'].map((stage, i) => ({
      stage,
      version: i === 1 ? a.version : '0.6.0.1',
      sameId: true,
      injected: 1,
      credentialVisible: i === 1,
      passiveHidden: true,
      paused: true,
      immersive: 'false',
      danmaku: 'true',
    })),
  };
  assert.ok(firefoxTransition(u, a));
  const upgraded = structuredClone(u);
  upgraded.prior = {
    version: '0.8.0',
    buildSha256: 'c67d0c24a36441fc74cd5bf6b748c9f10ef65df7ae647b6837ab1fd7b5c949f3',
  };
  const next = { version: '0.9.0' };
  upgraded.steps.forEach((s, i) =>
    Object.assign(s, {
      version: i === 1 ? next.version : upgraded.prior.version,
      credentialVisible: true,
      paginationVisible: i === 1,
    }),
  );
  assert.ok(firefoxTransition(upgraded, next));
  for (const i of [0, 1, 2]) {
    const copy = structuredClone(upgraded);
    copy.steps[i].credentialVisible = false;
    assert.equal(firefoxTransition(copy, next), false);
    copy.steps[i].credentialVisible = true;
    copy.steps[i].paginationVisible = i !== 1;
    assert.equal(firefoxTransition(copy, next), false);
  }
  upgraded.prior.buildSha256 = 'a'.repeat(64);
  assert.equal(firefoxTransition(upgraded, next), false);
  for (const alter of [
    (r) => (r.storage = 'unobserved'),
    (r) => delete r.storage.readback,
    (r) => (r.storage.readback.sites.douyin.features.player = true),
    (r) => (r.steps[1].paused = false),
    (r) => (r.steps[2].immersive = 'true'),
    (r) => (r.steps[1].version = r.steps[0].version),
  ]) {
    const changed = structuredClone(u);
    alter(changed);
    assert.equal(firefoxTransition(changed, a), false);
  }
});

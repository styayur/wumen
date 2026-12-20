import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyMain, verifyAssets } from '../scripts/release-provenance.mjs';

const commit = '1'.repeat(40),
  firefoxSha256 = 'a'.repeat(64),
  prHead = '2'.repeat(40);
const root = 'https://github.com/styayur/wumen/';
const evidence = {
  commit,
  firefoxSha256,
  review: root + 'pull/6',
  ci: root + 'actions/runs/10',
  codeql: root + 'actions/runs/11',
};
const run = {
  head_sha: commit,
  head_branch: 'main',
  event: 'push',
  status: 'completed',
  conclusion: 'success',
};
const key = 'pulls/6/reviews?per_page=100&page=1';
const approval = {
  state: 'APPROVED',
  commit_id: prHead,
  user: { type: 'User', login: 'reviewer' },
  author_association: 'COLLABORATOR',
};
const responses = {
  '': { default_branch: 'main' },
  'commits/main': { sha: commit },
  'pulls/6': {
    merged: true,
    base: { ref: 'main' },
    head: { sha: prHead },
    merge_commit_sha: commit,
    user: { login: 'author' },
  },
  [key]: [approval],
  'actions/runs/10': { ...run, path: '.github/workflows/ci.yml' },
  'actions/runs/11': { ...run, path: '.github/workflows/codeql.yml' },
};
const check = (data = responses, links = evidence) =>
  verifyMain(links, commit, firefoxSha256, (path) => data[path]);

test('binds the approved PR and both successful push workflows to the release commit', () => {
  assert.doesNotThrow(() => check());
  for (const mutate of [
    (d) => (d['commits/main'].sha = prHead),
    (d) => (d['pulls/6'].merged = false),
    (d) => (d['pulls/6'].merge_commit_sha = prHead),
    (d) => (d[key] = []),
    (d) => (d[key][0].user.login = 'author'),
    (d) => (d[key][0].user.type = 'Bot'),
    (d) => (d[key][0].commit_id = commit),
    (d) => d[key].push({ ...approval, state: 'DISMISSED' }),
    (d) => d[key].push({ ...approval, state: 'CHANGES_REQUESTED' }),
    (d) => (d['actions/runs/10'].event = 'pull_request'),
    (d) => (d['actions/runs/11'].head_sha = prHead),
    (d) => (d['actions/runs/11'].conclusion = 'cancelled'),
  ]) {
    const data = structuredClone(responses);
    mutate(data);
    assert.throws(() => check(data), String(mutate));
  }
  for (const change of [
    { commit: prHead },
    { firefoxSha256: 'b'.repeat(64) },
    { codeql: evidence.ci },
    { review: 'https://example.com/pull/6' },
    { ci: evidence.ci + '?test' },
  ])
    assert.throws(() => check(responses, { ...evidence, ...change }));
});

test('published assets require GitHub byte digests and stable Latest status', () => {
  const digests = { SHA256SUMS: firefoxSha256 };
  const release = {
    id: 22,
    tag_name: 'v0.6.0',
    draft: false,
    prerelease: false,
    assets: [{ name: 'SHA256SUMS', state: 'uploaded', digest: 'sha256:' + firefoxSha256 }],
  };
  const get =
    (overrides = {}, latestId = 22) =>
    (path) =>
      path === 'releases/latest' ? { id: latestId } : { ...release, ...overrides };
  assert.equal(verifyAssets('0.6.0', digests, get()), 22);
  for (const change of [
    { draft: true },
    { prerelease: true },
    { assets: [] },
    { assets: [...release.assets, ...release.assets] },
  ])
    assert.throws(() => verifyAssets('0.6.0', digests, get(change)));
  assert.throws(() => verifyAssets('0.6.0', digests, get({}, 21)));
  assert.throws(() => verifyAssets('0.6.0', { SHA256SUMS: 'b'.repeat(64) }, get()));
});

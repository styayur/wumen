import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  corePolicy,
  coreScope,
  exceptions,
  verifyCoreSource,
  verifyCoreRecord,
  coreRecord,
} from '../scripts/core-0.8.0.mjs';
import { acceptanceIssues, automatedFiles } from '../scripts/acceptance-evidence.mjs';
import { assetNames } from '../scripts/release-provenance.mjs';
import { support } from '../scripts/release-readiness.mjs';

// Parser inputs only. They grant no approval and never leave this test process.
const owner = 324560549,
  now = Date.parse('2026-12-22T06:30:00Z');
const at = (s) => new Date(now - s * 1000).toISOString();
const hash = 'e'.repeat(64),
  head = '1'.repeat(40),
  prHead = '2'.repeat(40),
  tree = '3'.repeat(40);
const a = {
  version: '0.8.0',
  policy: corePolicy,
  waivers: exceptions,
  scope: [],
  commit: head,
  buildSha256: '8bab593d77b62f36f35d2b563bb6a725413c52e89fb16b73afc1d5807bb0a501',
  firefoxSha256: 'c67d0c24a36441fc74cd5bf6b748c9f10ef65df7ae647b6837ab1fd7b5c949f3',
  measuredAt: at(75),
  ci: 'ci',
  codeql: 'codeql',
  assets: Object.fromEntries(assetNames('0.8.0').map((n) => [n, hash])),
  files: Object.fromEntries(automatedFiles.map((n) => [n, hash])),
};
test('one core release has no site claims, no simulated approval and no exemption for any automated report', () => {
  assert.ok(coreScope(a, support));
  assert.deepEqual(acceptanceIssues(a, a, now, support), []);
  assert.equal(automatedFiles.length, 28);
  for (const file of automatedFiles) {
    const d = structuredClone(a);
    delete d.files[file];
    assert.ok(acceptanceIssues(d, a, now, support).includes('missing-evidence ' + file));
  }
  for (const change of [
    { version: '0.8.1' },
    { policy: 'waive' },
    { reviewId: 1 },
    { reviewer: 'test' },
    { buildSha256: hash },
    { firefoxSha256: hash },
    { scope: ['threads'] },
    { waivers: [...exceptions, 'performance'] },
  ])
    assert.equal(coreScope({ ...a, ...change }, support), false);
  assert.equal(coreScope(a, { ...support, threads: 'stable' }), false);
  assert.equal(coreScope(a, { ...support, zhihu: 'experimental' }), false);
  assert.ok(
    acceptanceIssues({ ...a, policy: undefined }, a, now, support).includes('missing-provenance'),
  );
  assert.ok(
    acceptanceIssues({ ...a, policy: undefined }, a, now, support).includes(
      'missing-evidence signed-in.json',
    ),
  );
});
const parent = '206afe546e65d86d5391bbe9cb32b951daf21064';
const pull = {
  number: 14,
  merged: true,
  merged_at: at(300),
  user: { id: owner, login: 'styayur' },
  merged_by: { id: owner },
  merge_commit_sha: head,
  head: { repo: { id: 1490898098 }, ref: 'codex/core-release-refresh', sha: prHead },
  base: { repo: { id: 1490898098, full_name: 'styayur/wumen' }, ref: 'main', sha: parent },
};
const commit = {
  sha: head,
  parents: [{ sha: parent }],
  commit: { tree: { sha: tree }, verification: { verified: true } },
};
test('the core authorization cannot apply to any other PR or main update', () => {
  const verify = (p, c) =>
    verifyCoreSource(
      head,
      (k) =>
        k === 'pulls/14'
          ? p
          : k === 'commits/' + head
            ? c
            : k === 'commits/' + prHead
              ? commit
              : undefined,
      now,
    );
  assert.equal(verify(pull, commit).number, 14);
  for (const alter of [
    (p) => (p.number = 12),
    (p) => p.number++,
    (p) => p.merged_by.id++,
    (p) => p.user.id++,
    (p) => (p.head.ref = 'other'),
    (p) => (p.base.sha = head),
    (p) => p.head.repo.id++,
    (p) => p.base.repo.id++,
  ]) {
    const p = structuredClone(pull);
    alter(p);
    assert.throws(() => verify(p, commit));
  }
  for (const alter of [
    (c) => (c.parents[0].sha = head),
    (c) => (c.commit.verification.verified = false),
    (c) => c.parents.push({ sha: head }),
    (c) => (c.sha = prHead),
  ]) {
    const c = structuredClone(commit);
    alter(c);
    assert.throws(() => verify(pull, c));
  }
});
test('a release record must be unedited, owner-published and bound to the exact post-check manifest', () => {
  const proof = { pull, ci: { updated_at: at(100) }, codeql: { updated_at: at(110) }, now };
  const c = {
    user: { id: owner, type: 'User' },
    author_association: 'OWNER',
    issue_url: 'https://api.github.com/repos/styayur/wumen/issues/14',
    created_at: at(60),
    updated_at: at(60),
    body: coreRecord(head, hash),
  };
  const verify = (patch, data = a) => verifyCoreRecord({ ...c, ...patch }, hash, data, proof);
  verify({});
  for (const change of [
    { body: 'approved' },
    { body: coreRecord(head, 'f'.repeat(64)) },
    { body: coreRecord(prHead, hash) },
    { updated_at: at(59) },
    { created_at: at(80), updated_at: at(80) },
    { user: { id: owner + 1, type: 'User' } },
    { author_association: 'MEMBER' },
    { issue_url: c.issue_url + '1' },
  ])
    assert.throws(() => verify(change));
  assert.throws(() => verify({}, { ...a, measuredAt: at(101) }));
});

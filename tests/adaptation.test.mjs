import { test } from 'node:test';
import assert from 'node:assert/strict';
import { corpus, summarize } from '../scripts/lab/mutations.mjs';
import { discover } from '../scripts/lab/fingerprint.mjs';
import { validate, identity } from '../scripts/replay.mjs';
import { readdirSync, readFileSync } from 'node:fs';

test('seed changes development mutations while leaving the full holdout unchanged', () => {
  const a = corpus(42),
    b = corpus(33);
  assert.deepEqual(a, corpus(42));
  assert.notDeepEqual(a, b);
  const hold = (r) => r.partition === 'holdout';
  assert.deepEqual(a.filter(hold), b.filter(hold));
  assert.equal(a.length, 75);
  assert.equal(a.filter(hold).length, 11);
  assert.throws(() => corpus(Infinity));
  const result = summarize(
    a.map((c) => ({ ...c, hidden: true, restored: false, discovery: { status: 'unknown' } })),
  );
  assert.equal(result.falseHides, result.protected);
  assert.equal(result.restored, 0);
});
test('candidate similarity never overrides a protected interaction or grants an operation', () => {
  const f = {
    version: 1,
    role: 'aside',
    shape: '1',
    intent: 'invite',
    kinds: ['auth', 'dismiss'],
    dismiss: true,
    restricted: false,
    content: true,
    bounded: true,
    topology: { independent: false, occludes: true },
  };
  assert.equal(discover(f, f).status, 'exact-candidate');
  const similar = discover({ ...f, shape: '2' }, f);
  assert.deepEqual(similar.drift, ['shape']);
  assert.equal(similar.status, 'fuzzy-candidate');
  assert.equal('operation' in similar, false);
  for (const fields of [
    { restricted: true },
    { bounded: false },
    { content: false },
    { topology: { independent: true } },
    { kinds: ['unknown'] },
  ]) {
    assert.equal(discover({ ...f, ...fields }, f).status, 'protected');
  }
  assert.equal(discover({ ...f, intent: 'unknown', kinds: [] }, f).status, 'unknown');
  assert.throws(() => discover({ ...f, version: 2 }));
});
test('all recorded traces validate and retain the reviewed identity', () => {
  const files = readdirSync('tests/replay');
  assert.ok(files.length);
  for (const file of files) {
    const sample = validate(JSON.parse(readFileSync('tests/replay/' + file, 'utf8')));
    assert.equal(identity(sample) + '.json', file);
  }
});

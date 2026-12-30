import test from 'node:test';
import assert from 'node:assert/strict';
import { identity, validate, drift, project } from '../scripts/replay.mjs';
import { JSDOM } from 'jsdom';
import { matrix } from '../scripts/acceptance-matrix.mjs';

test('keeps missing browser, language, page and build evidence separate', () => {
  const result = matrix(
    [
      {
        buildSha256: 'a',
        browser: '159',
        viewport: { width: 1280, height: 850 },
        locale: 'en-US',
        results: [{ site: 'threads', host: 'www.threads.com/', status: 'BLOCKED' }],
      },
    ],
    { buildSha256: 'a' },
  );
  assert.equal(result.rows.length, 17 * 4 * 4 * 2 * 2);
  assert.equal(result.rows.filter((r) => r.status === 'SAMPLED').length, 1);
  assert.equal(result.rows.find((r) => r.status === 'SAMPLED').evidence[0].status, 'BLOCKED');
});
test('an entry observation cannot attest a detail visit, another browser or a different package', () => {
  const base = {
    browser: '159',
    channel: 'firefox',
    kind: 'entry-only',
    viewport: { width: 820, height: 900 },
    locale: 'ja-JP',
    results: [
      { site: 'threads', host: 'www.threads.com/', status: 'OBSERVED', detail: { content: 1 } },
    ],
  };
  const data = matrix(
    [
      { ...base, buildSha256: 'ff' },
      { ...base, buildSha256: 'chrome' },
    ],
    { buildSha256: 'chrome' },
    { buildSha256: 'ff' },
  );
  const hits = data.rows.filter((r) => r.evidence.length);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].evidence.length, 1);
  assert.equal(hits[0].browser, 'firefox');
  assert.equal(hits[0].page, 'entry');
});
const box = [0, 8, 40, 16];
const sample = {
  format: 'wumen-replay/1',
  collector: 1,
  site: 'threads',
  source: 'www.threads.com/',
  browser: 'chromium 159.0.8154.6',
  time: '2026-12-20T12:00:00.000Z',
  locale: 'en-US',
  viewport: 'desktop',
  frames: [
    {
      ms: 10,
      content: box,
      nodes: [
        [-1, 'dialog', 'join', box],
        [0, 'button', 'signup', box],
      ],
    },
  ],
};
test('closed projection cannot carry page fields or unsafe tree instructions', () => {
  assert.equal(validate(sample), sample);
  for (const patch of [
    { url: 'about:blank' },
    { source: 'www.threads.com/?x=1' },
    { locale: 'anything' },
    { format: 'v2' },
    { frames: [] },
    { time: 'invalid' },
    { collector: 0 },
  ]) {
    assert.throws(() => validate({ ...sample, ...patch }));
  }
  for (const node of [
    [2, 'button', 'close', box],
    [-1, 'script', 'join', box],
    [-1, 'dialog', 'secret', box],
    [-1, 'dialog', 'join', [0, 0, 0, 900]],
  ]) {
    const bad = structuredClone(sample);
    bad.frames[0].nodes.push(node);
    assert.throws(() => validate(bad));
  }
});
test('identity ignores time and distinguishes geometry from semantic drift', () => {
  const old = structuredClone(sample);
  old.frames[0].ms = 30;
  assert.equal(identity(old), identity(sample));
  old.frames[0].content[0]++;
  assert.deepEqual(drift(old, sample), {
    changed: true,
    semantic: false,
    frames: [1, 1],
    nodes: [2, 2],
  });
  old.frames[0].nodes[0][2] = 'app';
  assert.equal(drift(old, sample).semantic, true);
});
test('collector excludes forms, private routes, labels, URLs, IDs and free text', () => {
  const dom = new JSDOM(
    '<article>SECRET</article><aside id="SECRET">Join Threads SECRET<button>Sign up</button></aside><aside>Join Threads<form><input value="SECRET"></form><button>Sign up</button></aside>',
    { url: 'https://www.threads.com/?token=SECRET' },
  );
  const w = dom.window;
  w.Element.prototype.getClientRects = () => [{}];
  const keys = [
    'location',
    'document',
    'NodeFilter',
    'getComputedStyle',
    'innerWidth',
    'innerHeight',
  ];
  try {
    for (const key of keys) globalThis[key] = w[key];
    const read = () => project({ source: sample.source, selector: 'article' });
    const data = read();
    assert.equal(data.nodes.length, 2);
    assert.ok(!JSON.stringify(data).includes('SECRET'));
    w.document.body.insertAdjacentHTML(
      'beforeend',
      '<section role="dialog">Log in to TikTok SECRET<button>Continue with Google</button><button>Close</button></section>',
    );
    assert.deepEqual(
      read()
        .nodes.slice(-3)
        .map((n) => n[2]),
      ['chooser', 'provider', 'close'],
    );
    assert.ok(!JSON.stringify(read()).includes('SECRET'));
    w.history.replaceState(null, '', '/messages');
    assert.equal(read(), null);
  } finally {
    for (const key of keys) delete globalThis[key];
    w.close();
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  diagnostics,
  findings,
  publicPage,
  routes,
  states,
  stopReason,
} from '../scripts/closure-observations.mjs';

test('the three anonymous modes accept only the reviewed public route families', () => {
  assert.deepEqual(states, ['off', 'default', 'continuity']);
  for (const [site, entries] of Object.entries(routes))
    for (const [kind, value] of Object.entries(entries))
      if (value) assert.equal(publicPage(site, kind, value), true, site + ' ' + kind);
  const ok = (route) => publicPage('douyin', 'profile', route);
  assert.equal(ok('https://www.douyin.com/user/public-example'), true);
  for (const address of [
    'https://www.douyin.com/user/self',
    'https://www.douyin.com/user/me',
    'https://www.douyin.com/login',
    'https://www.douyin.com/user/passport/signin',
    'https://www.douyin.com/user/public?modal_id=12',
    'https://www.douyin.com.evil.invalid/user/public',
    'http://www.douyin.com/user/public',
    'https://www.douyin.com:444/user/public',
    'https://invalid@www.douyin.com/user/public',
    'https://live.douyin.com/user/public',
  ])
    assert.equal(ok(address), false, address);
  assert.equal(
    publicPage('douyin', 'detail', 'https://www.douyin.com/search/public?modal_id=12'),
    true,
  );
  assert.equal(
    publicPage('douyin', 'search', 'https://www.douyin.com/search/public?modal_id=12'),
    false,
  );
  assert.equal(publicPage('bilibili', 'detail', 'https://passport.bilibili.com/login'), false);
  assert.equal(publicPage('zhihu', 'home', 'https://www.zhihu.com/signin'), false);
});

test('a redirect, challenge, login, edit or protected node always stops automated actions', () => {
  const runtime = { running: true, status: 'running', errors: 0, gate: 'none' };
  const native = { foreground: true };
  for (const mode of states) {
    assert.equal(stopReason({ native, runtime }, mode), null);
    assert.equal(stopReason({ http: 403, native, runtime }, mode), 'http');
    assert.equal(stopReason({ runtime }, mode), 'route');
    for (const flag of ['challenge', 'auth', 'overlay', 'editing', 'hiddenProtected'])
      assert.ok(stopReason({ runtime, native: { ...native, [flag]: true } }, mode));
    assert.equal(stopReason({ runtime, native: { foreground: false } }, mode), 'focus');
  }
  assert.equal(stopReason({ native: { ...native, marked: 1 } }, 'off'), 'unexpected-extension');
  assert.equal(stopReason({ native }, 'continuity'), 'runtime');
  for (const gate of [
    'captcha',
    'auth-required',
    'paywall',
    'geo-restriction',
    'risk-control',
    'unknown',
  ])
    assert.equal(stopReason({ native, runtime: { ...runtime, gate } }, 'default'), 'gate');
});

test('diagnostic projection drops URLs, unreviewed labels, identifiers and free text', () => {
  const hidden = 'do-not-export';
  const projected = diagnostics({
    running: true,
    status: 'running',
    url: hidden,
    errors: [hidden],
    gate: { gateType: hidden, evidence: [hidden] },
    availability: {
      state: 'PARTIAL',
      regions: { author: 'AVAILABLE', body: hidden, [hidden]: 'UNKNOWN' },
    },
    resourceCounters: { timers: hidden },
    corePerformance: { pageType: hidden, generation: 2 },
  });
  assert.equal(JSON.stringify(projected).includes(hidden), false);
  assert.deepEqual(projected.regions, { author: 'AVAILABLE' });
  assert.equal(projected.errors, 1);
  assert.equal(projected.generation, 2);
  assert.equal(projected.resources.timers, null);
});

test('sanitized Bilibili observation captures independently loaded comments and recommendations', () => {
  // 2026-12-30 anonymous visit. The first frame had a spinner, then two
  // visible threads in the open comments root and twenty related cards.
  const runtime = {
    running: true,
    errors: 0,
    gate: 'none',
    regions: { comments: 'UNKNOWN', feed: 'UNKNOWN' },
  };
  const native = { shadowThreads: 0, related: 20 };
  assert.deepEqual(findings({ runtime, native }), ['related-not-recognized']);
  native.shadowThreads = 2;
  assert.deepEqual(findings({ runtime, native }), [
    'comments-not-recognized',
    'related-not-recognized',
  ]);
  runtime.regions = { comments: 'AVAILABLE', feed: 'AVAILABLE' };
  assert.deepEqual(findings({ runtime, native }), []);
});

test('a Douyin verification shell is blocked even if the runtime misses it', () => {
  const runtime = {
    running: true,
    status: 'running',
    gate: 'none',
    errors: 0,
    regions: { feed: 'UNKNOWN' },
  };
  const native = { challenge: true, foreground: true, links: 0 };
  assert.deepEqual(findings({ native, runtime }), ['challenge-not-recognized']);
  assert.equal(stopReason({ http: 200, native, runtime }, 'default'), 'challenge');
  runtime.gate = 'captcha';
  assert.deepEqual(findings({ native, runtime }), []);
  assert.equal(stopReason({ http: 200, native, runtime }, 'default'), 'challenge');
});

test('a readable Douyin comment list can coexist with a protected parent page', () => {
  const runtime = {
    running: true,
    status: 'restricted',
    gate: 'auth-required',
    errors: 0,
    availability: 'PARTIAL',
    regions: { comments: 'AVAILABLE', pagination: 'UNKNOWN' },
  };
  const native = { auth: true, comments: 5 };
  assert.deepEqual(findings({ native, runtime }), []);
  assert.equal(stopReason({ native, runtime }, 'continuity'), 'protected');
  assert.deepEqual(findings({ native: { ...native, hiddenProtected: 1 }, runtime }), [
    'protected-node-marked',
  ]);
});

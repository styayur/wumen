// A fresh repository with no remote. The local review request is deliberately
// not a GitHub object and is never input to production repair or release gates.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { decision, file, safeRollback } from '../maintenance.mjs';
import { buildEvidence } from '../build-evidence.mjs';
import { mutations } from './mutations.mjs';
import { hitTest } from '../hit-test.mjs';

const out = path.resolve(process.argv[2]);
mkdirSync(out);
mkdirSync('.cache', { recursive: true });
const lab = mkdtempSync(path.resolve('.cache', 'drill-'));
const git = (...args) => execFileSync('git', args, { cwd: lab, encoding: 'utf8' }).trim();
const command = (cmd, args) => execFileSync(cmd, args, { cwd: lab, stdio: 'inherit' });
const pnpm = (...args) =>
  process.platform === 'win32'
    ? command('pwsh', ['-NoProfile', '-Command', 'pnpm ' + args.join(' ')])
    : command('pnpm', args);
const save = (name, data) =>
  writeFileSync(path.join(out, name + '.json'), JSON.stringify(data, null, 2) + '\n', {
    flag: 'wx',
  });
const source = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
assert.equal(execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim(), '');
execFileSync('git', [
  '-c',
  'core.autocrlf=false',
  'checkout-index',
  '--all',
  '--prefix=' + lab.replaceAll('\\', '/') + '/',
]);
git('init', '-q', '-b', 'main');
git('config', 'core.autocrlf', 'false');
assert.equal(git('remote'), '');
const commit = (message) => {
  git(
    '-c',
    'user.name=Offline validation',
    '-c',
    'user.email=local@example.invalid',
    'commit',
    '-qm',
    message,
  );
  return git('rev-parse', 'HEAD');
};
git('-c', 'core.autocrlf=false', 'add', '.');
const baseline = commit('Isolated regression baseline');
const titleFile = path.join(lab, file);
const original = JSON.parse(readFileSync(titleFile));
const changed = original.slice(1);
const ext = path.join(lab, '.output', 'chrome-mv3');
const html = readFileSync(path.join(lab, 'tests/fixtures/threads-sidebar.html'), 'utf8');
async function probe(name, expectedFault) {
  const profile = mkdtempSync(path.resolve('.cache', 'trial-'));
  const ctx = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    viewport: { width: 1280, height: 850 },
    args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext],
  });
  const evidence = {
    stage: name,
    fixture: 'threads-sidebar',
    build: buildEvidence(ext),
    at: new Date().toISOString(),
    profile: path.basename(profile),
    frames: [],
  };
  try {
    const worker =
      ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker', { timeout: 15000 }));
    await ctx.route('**/*', (r) =>
      r.request().url() === 'https://www.threads.com/'
        ? r.fulfill({ body: html, contentType: 'text/html' })
        : r.abort(),
    );
    const p = await ctx.newPage();
    await p.goto('https://www.threads.com/');
    for (const enabled of [true, false, true]) {
      await worker.evaluate(
        (enabled) =>
          globalThis.chrome.storage.local.set({
            'wumen.settings.v2': { schemaVersion: 2, globallyEnabled: enabled },
          }),
        enabled,
      );
      await p.waitForTimeout(1600);
      const loginHit = await hitTest(p.locator('#account'));
      const postHit = await hitTest(p.locator('#item'));
      const title = await p.locator('#title').isVisible();
      const width = await p.locator('#right').evaluate((el) => el.getBoundingClientRect().width);
      evidence.frames.push({ enabled, title, width, loginHit, postHit });
      assert.ok(loginHit && postHit);
      assert.equal(title, !enabled || expectedFault);
      assert.equal(width > 0, title);
    }
    return evidence;
  } finally {
    save(name, evidence);
    await ctx.close();
  }
}
pnpm('install', '--frozen-lockfile', '--offline');
pnpm('build');
const start = await probe('baseline', false);
writeFileSync(titleFile, JSON.stringify(changed, null, 2) + '\n');
git('-c', 'core.autocrlf=false', 'add', file);
const base = commit('Test fault by omitting one reviewed title');
pnpm('build');
const first = await probe('detected', true);
const repeat = await probe('independent-profile', true);
assert.notEqual(first.profile, repeat.profile);
assert.deepEqual(first.build, repeat.build);
assert.notDeepEqual(first.build, start.build);
const prior = execFileSync(process.execPath, ['scripts/maintenance.mjs', 'candidate'], {
  cwd: lab,
  encoding: 'utf8',
}).trim();
assert.equal(prior, baseline);
const branch = 'codex/threads-repair-' + git('rev-parse', 'HEAD:' + file);
const plan = { regression: true, previous: prior };
assert.equal(decision(plan), 'request-independent-reproduction');
const negatives = [
  ['unknown-rule', !safeRollback(changed, [...changed, 'unapproved'])],
  ['multiple-titles', !safeRollback(original.slice(2), original)],
  ['paused', decision({ ...plan, paused: true }) === 'paused'],
  ['missing-history', decision({ ...plan, previous: null }) === 'reject-no-safe-title-revision'],
  ['not-reproduced', decision({ ...plan, regression: false }) === 'no-confirmed-signal'],
];
assert.ok(negatives.every((x) => x[1]));
git('switch', '-qc', branch);
git('restore', '--source=' + prior, '--worktree', '--', file);
assert.equal(git('diff', '--name-only'), file);
assert.ok(safeRollback(changed, JSON.parse(readFileSync(titleFile))));
pnpm('format:check');
pnpm('check');
pnpm('build:firefox');
const repaired = await probe('repaired', false);
assert.deepEqual(repaired.build, start.build);
const replay = await mutations(20261220, ext);
save('mutations', replay);
for (const m of [replay.all, replay.holdout]) {
  assert.ok(
    m.positive > 0 && m.hits / m.positive >= 0.95 && m.falseHides === 0 && m.restored === m.total,
  );
}
git('-c', 'core.autocrlf=false', 'add', file);
const head = commit('Restore exactly one previously reviewed title');
assert.equal(git('diff', '--name-only', base, head), file);
assert.equal(git('rev-parse', head + '^{tree}'), git('rev-parse', baseline + '^{tree}'));
assert.equal(git('rev-parse', 'main'), base);
assert.equal(git('remote'), '');
const draft = {
  kind: 'local-only-draft',
  draft: true,
  source,
  baseline,
  base,
  head,
  branch,
  file,
  review: 'required',
  merged: false,
  hosted: false,
  generatedAt: new Date().toISOString(),
};
save('draft', draft);
writeFileSync(path.join(out, 'candidate.patch'), git('diff', base, head) + '\n', { flag: 'wx' });
negatives.push([
  'duplicate',
  decision({ ...plan, duplicate: !!git('branch', '--list', branch) }) === 'reject-duplicate',
]);
assert.ok(negatives.every((x) => x[1]));
save('decisions', { negatives, remotes: 0, build: repaired.build, productionRepair: false });
console.info(JSON.stringify(draft));

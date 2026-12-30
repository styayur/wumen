import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, lstatSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  files,
  acceptanceIssues,
  inspectBrowser,
  browsers,
  checkEvidenceTime,
  verifyPack,
} from '../acceptance-evidence.mjs';
import { buildEvidence } from '../build-evidence.mjs';
import { readiness, support } from '../release-readiness.mjs';
import { analyze } from '../paired-analysis.mjs';
import { assetNames, verifyMain, verifyReceipt } from '../release-provenance.mjs';
import { sha256, api } from '../github-artifact.mjs';
import { owner, scopeFor, report, modes } from './model.mjs';

export const chromeDir = path.resolve('.output/chrome-mv3');
export const firefoxDir = path.resolve('.output/firefox-mv3');
export const root = path.resolve(process.env.HEALTH_OUT || '.cache/health');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', windowsHide: true }).trim();
const buffer = (dir, name) => {
  const p = path.join(dir, name);
  const s = lstatSync(p);
  if (!s.isFile() || s.size > 64 * 1024 * 1024 || !s.size) throw Error('invalid');
  return readFileSync(p);
};
const base = 'https://github.com/styayur/wumen/';
export const json = (obj) => JSON.stringify(obj, null, 2) + '\n';
export function identify() {
  const chrome = buildEvidence(chromeDir),
    ff = buildEvidence(firefoxDir);
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
  const numeric = version === '0.9.0-alpha.1' ? '0.8.0.1' : version;
  if (
    chrome.version !== numeric ||
    ff.version !== numeric ||
    chrome.displayVersion !== version ||
    ff.displayVersion !== numeric
  )
    throw Error('build');
  return {
    version,
    commit: git('rev-parse', 'HEAD'),
    buildSha256: chrome.buildSha256,
    firefoxSha256: ff.buildSha256,
    scope: scopeFor(support),
  };
}
export function isMain(id) {
  return (
    git('branch', '--show-current') === 'main' &&
    git('rev-parse', 'origin/main') === id.commit &&
    git('rev-parse', 'HEAD') === id.commit &&
    !git('status', '--porcelain')
  );
}
export function inventory(id, dir = root, now = Date.now()) {
  const issues = [];
  if (!isMain(id)) issues.push('main');
  if (!Object.values(support).includes('stable')) issues.push('stable');
  const sealed = path.resolve('.cache', 'release-' + id.version, 'quarantine');
  if (!assetNames(id.version).every((name) => existsSync(path.join(sealed, name))))
    issues.push('archive');
  for (const f of files) {
    if (f === 'manual.json' || f === 'signed-in.json') continue;
    try {
      const r = JSON.parse(buffer(dir, f));
      checkEvidenceTime(f, r, now, 0);
      if (r.complete === false) issues.push('pending ' + f);
      if (
        (r.commit && r.commit !== id.commit) ||
        ((r.buildSha256 ||
          r.build?.buildSha256 ||
          r[0]?.build?.buildSha256 ||
          r.builds?.[3]?.buildSha256) &&
          (r.buildSha256 ||
            r.build?.buildSha256 ||
            r[0]?.build?.buildSha256 ||
            r.builds?.[3]?.buildSha256) !==
            (f.includes('firefox') ? id.firefoxSha256 : id.buildSha256))
      )
        issues.push('mismatch ' + f);
    } catch {
      issues.push((existsSync(path.join(dir, f)) ? 'invalid ' : 'missing ') + f);
    }
  }
  if (!existsSync(path.join(dir, 'acceptance.json'))) {
    try {
      const gate = readiness(dir, chromeDir, firefoxDir);
      if (gate.siteGate !== 'PASS') issues.push('sites');
    } catch {
      issues.push('sites');
    }
  }
  return issues;
}
export function immutable(dir, name, data) {
  const p = path.join(dir, name);
  if (existsSync(p)) {
    if (!buffer(dir, name).equals(Buffer.from(data))) throw Error('conflict');
  } else writeFileSync(p, data, { flag: 'wx' });
}
function get(endpoint, binary = false) {
  for (let i = 0; i < 3; i++) {
    try {
      return api(endpoint, binary);
    } catch {
      if (i === 2) throw Error('network');
    }
  }
}
function provenance(id) {
  const prs = get('commits/' + id.commit + '/pulls');
  const pr = prs.find(
    (p) => p.merged_at && p.merge_commit_sha === id.commit && p.base.ref === 'main',
  );
  if (!pr) throw Error('main');
  const workflow = (name) => {
    const r = get(
      'actions/workflows/' +
        name +
        '.yml/runs?event=push&branch=main&head_sha=' +
        id.commit +
        '&per_page=1',
    ).workflow_runs[0];
    if (!r || r.conclusion !== 'success') throw Error('ci');
    return base + 'actions/runs/' + r.id;
  };
  return {
    reviewWaiver: 'owner-maintained',
    review: base + 'pull/' + pr.number,
    ci: workflow('ci'),
    codeql: workflow('codeql'),
  };
}
export function receiptText(commit, bytes) {
  return 'Wumen owner acceptance ' + commit + ' sha256:' + sha256(bytes);
}
export function prepare(id, state) {
  if (id.version.includes('-')) throw Error('blocked');
  if (JSON.stringify(identify()) !== JSON.stringify(id) || inventory(id).length)
    throw Error('blocked');
  const reports = Object.fromEntries(modes.map((m) => [m + '.json', json(report(id, state, m))]));
  const a = {
    ...id,
    ...provenance(id),
    measuredAt: new Date().toISOString(),
    files: {},
    assets: {},
  };
  const build = buildEvidence(chromeDir),
    ff = buildEvidence(firefoxDir);
  const proof = verifyMain(a, id.commit, id.firefoxSha256, get);
  if (
    !Object.values(support).includes('stable') ||
    readiness(root, chromeDir, firefoxDir).siteGate !== 'PASS'
  )
    throw Error('sites');
  for (const r of Object.values(state.rows))
    if (r.outcome === 'PASS' && Date.parse(r.startedAt) < Date.parse(proof.pull.merged_at))
      throw Error('expired');
  const data = new Map();
  for (const name of files) {
    const raw = reports[name] || buffer(root, name);
    const parsed = JSON.parse(raw);
    checkEvidenceTime(name, parsed, Date.now(), proof.pull.merged_at);
    data.set(name, parsed);
    a.files[name] = sha256(raw);
  }
  const end = Date.parse(a.measuredAt);
  for (const b of browsers)
    inspectBrowser(
      data.get('native-' + b + '.json'),
      data.get('updates-' + b + '.json'),
      b,
      b === 'firefox' ? ff : build,
      end,
    );
  const { soaks } = analyze((n) => data.get(n), build, end);
  if (
    soaks.some(
      (s) =>
        s.candidate.scriptSha256 !== data.get('health.json').hash ||
        s.control.alerts.length ||
        s.candidate.alerts.length,
    )
  )
    throw Error('soak');
  const dir = path.resolve('.cache', 'release-' + id.version, 'quarantine');
  for (const name of assetNames(id.version)) a.assets[name] = sha256(buffer(dir, name));
  verifyPack(
    dir,
    a,
    { chrome: build, msedge: build, firefox: ff },
    data.get('verification-quarantine.json'),
  );
  if (acceptanceIssues(a, build, Date.now(), support).length || !isMain(id)) throw Error('blocked');
  for (const [name, bytes] of Object.entries(reports)) immutable(root, name, bytes);
  const previous = path.join(root, 'acceptance.json');
  if (existsSync(previous)) a.measuredAt = JSON.parse(buffer(root, 'acceptance.json')).measuredAt;
  if (acceptanceIssues(a, build, Date.now(), support).length) throw Error('expired');
  immutable(root, 'acceptance.json', json(a));
  return { text: receiptText(id.commit, buffer(root, 'acceptance.json')), url: a.review };
}
export function findReceipt(id) {
  const bytes = buffer(root, 'acceptance.json'),
    a = JSON.parse(bytes);
  if (
    !isMain(id) ||
    a.commit !== id.commit ||
    a.buildSha256 !== id.buildSha256 ||
    a.firefoxSha256 !== id.firefoxSha256 ||
    !Object.values(support).includes('stable') ||
    acceptanceIssues(a, buildEvidence(chromeDir), Date.now(), support).length
  )
    throw Error('blocked');
  const pr = a.review.match(/^https:\/\/github\.com\/styayur\/wumen\/pull\/(\d+)$/)?.[1];
  if (!pr) throw Error('invalid');
  const expected = receiptText(id.commit, bytes);
  for (let page = 1; page <= 100; page++) {
    const comments = get('issues/' + pr + '/comments?per_page=100&page=' + page);
    for (const c of comments) {
      if (c.body !== expected || c.user?.login !== owner || c.updated_at !== c.created_at) continue;
      const proof = verifyMain(a, id.commit, id.firefoxSha256, get);
      if (verifyReceipt(proof, c.id, sha256(bytes), a, get) !== owner) throw Error('invalid');
      immutable(root, 'receipt.txt', String(c.id) + '\n');
      const gate = readiness(root, chromeDir, firefoxDir);
      if (gate.releaseGate !== 'PASS') throw Error('blocked');
      return true;
    }
    if (comments.length < 100) break;
  }
  return false;
}

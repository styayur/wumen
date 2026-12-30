import { execFileSync } from 'node:child_process';
import { readFileSync, lstatSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { sha256, withArchive } from './github-artifact.mjs';
import { buildEvidence } from './build-evidence.mjs';
import {
  fresh,
  assetNames,
  verifyMain,
  verifyReceipt,
  ownerReview,
} from './release-provenance.mjs';
import { analyze, measurements } from './paired-analysis.mjs';
import { firefoxSettings, publicFirefox080 } from './browser-session.mjs';
import { corePolicy, coreScope, verifyCore } from './core-0.8.0.mjs';
import { targets } from './public-targets.mjs';

export const originalSites = ['zhihu', 'xiaohongshu', 'douyin', 'bilibili', 'weibo', 'rednote'];
export const browsers = ['chromium', 'chrome', 'msedge', 'firefox'];
export const actions = [
  'enabled',
  'wheel',
  'search',
  'keyboardLogin',
  'account',
  'navigation',
  'history',
  'recycle',
  'playback',
  'swap',
  'fullscreen',
  'restriction',
  'restore',
  'uninstalled',
];
export const reports = [
  'health.json',
  'zh-CN/health.json',
  'zh-TW/health.json',
  'ja-JP/health.json',
  'isolated/health.json',
];
export const files = [
  ...reports,
  'manual.json',
  'signed-in.json',
  'verification-quarantine.json',
  ...browsers.flatMap((b) => ['native-' + b + '.json', 'updates-' + b + '.json']),
  ...measurements,
];
export const automatedFiles = files.filter((f) => f !== 'manual.json' && f !== 'signed-in.json');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const check = (ok, message) => {
  if (!ok) throw Error(message);
};
const digest = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const scope = (support) => [
  ...new Set([...originalSites, ...Object.keys(support).filter((id) => support[id] === 'stable')]),
];
const local = (root, file) => {
  const p = path.join(root, file);
  const stat = lstatSync(p);
  check(
    stat.isFile() && stat.size > 0 && stat.size < 64 * 1024 * 1024,
    'Invalid evidence file ' + file,
  );
  return readFileSync(p);
};
export function acceptanceIssues(a, build, now = Date.now(), support = {}) {
  if (
    !a ||
    !digest(build?.buildSha256) ||
    a.buildSha256 !== build.buildSha256 ||
    a.version !== build.version ||
    !fresh(a.measuredAt, now)
  )
    return ['missing-current-build-acceptance'];
  const core = coreScope(a, support);
  if ('reviewWaiver' in a && !ownerReview(a)) return ['invalid-review-waiver'];
  if (a.policy !== undefined && !core) return ['invalid-core-scope'];
  const issues = (core ? automatedFiles : files)
    .filter((file) => !digest(a.files?.[file]))
    .map((file) => 'missing-evidence ' + file);
  if (
    !digest(a.firefoxSha256) ||
    (!core && ((!ownerReview(a) && !Number.isSafeInteger(a.reviewId)) || !a.review)) ||
    !a.ci ||
    !a.codeql ||
    !a.commit
  )
    issues.push('missing-provenance');
  if (
    !/^\d+\.\d+\.\d+$/.test(a.version) ||
    !assetNames(a.version).every((name) => digest(a.assets?.[name]))
  )
    issues.push('missing-asset-digests');
  if (!core && !isDeepStrictEqual(a.scope, scope(support))) issues.push('missing-reviewed-scope');
  // This function only checks completeness. An empty list grants no permission.
  return issues;
}

export function inspectCases(report, sites, signed, a, reviewer) {
  const required = signed
    ? ['authorized', 'sessionRetained', 'nativeLogin', 'noCredentialAccess', 'logout']
    : [
        'anonymous',
        'nativeLogin',
        'scroll',
        'search',
        'detail',
        'keyboard',
        'restore',
        'restriction',
      ];
  check(
    report?.commit === a.commit &&
      report.buildSha256 === a.buildSha256 &&
      report.reviewer === reviewer &&
      report.cases?.length === sites.length &&
      fresh(report.measuredAt, Date.parse(a.measuredAt)),
    'Incomplete manual evidence',
  );
  for (const site of sites) {
    const r = report.cases.find((x) => x.site === site);
    check(
      r &&
        r.outcome === 'PASS' &&
        r.host === targets[site][0] &&
        typeof r.browser === 'string' &&
        r.browser.trim() &&
        fresh(r.measuredAt, Date.parse(report.measuredAt)) &&
        required.every((k) => r[k] === true) &&
        (signed ||
          !['douyin', 'bilibili'].includes(site) ||
          ['playback', 'swap', 'fullscreen', 'preferences'].every((k) => r[k] === true)),
      'Incomplete ' + (signed ? 'authorized ' : 'manual ') + site,
    );
  }
}
export function firefoxTransition(u, build) {
  const current = build.version === '0.9.0' || build.version === '0.8.0.1';
  return (
    (!current || (u.prior?.version === '0.8.0' && u.prior.buildSha256 === publicFirefox080)) &&
    isDeepStrictEqual(u.storage?.seed, firefoxSettings) &&
    isDeepStrictEqual(u.storage?.readback, firefoxSettings) &&
    u.steps?.length === 3 &&
    ['install', 'upgrade', 'rollback'].every((stage, i) => {
      const step = u.steps[i];
      return (
        step?.stage === stage &&
        step.sameId === true &&
        step.version === (i === 1 ? build.version : u.prior.version) &&
        step.injected === 1 &&
        step.credentialVisible === (current || i === 1) &&
        (!current || step.paginationVisible === (i === 1)) &&
        step.passiveHidden === true &&
        step.paused === true &&
        step.immersive === 'false' &&
        step.danmaku === 'true'
      );
    })
  );
}
export function inspectBrowser(r, updates, channel, build, now) {
  check(
    r.channel === channel &&
      r.browser &&
      r.kind === 'offline-browser-interactions' &&
      r.buildSha256 === build.buildSha256 &&
      fresh(r.measuredAt, now) &&
      r.results?.length === Object.keys(targets).length,
    'Incomplete browser ' + channel,
  );
  for (const site of Object.keys(targets)) {
    const row = r.results.find((x) => x.site === site);
    check(
      row &&
        !row.failure &&
        row.errors === 0 &&
        row.pixels > 150 &&
        actions.every((k) => row[k] === true) &&
        (channel === 'firefox' || (row.paused === true && row.resumed === true)),
      'Native interaction failure ' + channel + ' ' + site,
    );
  }
  const u = updates[0];
  check(
    updates.length === 1 &&
      u.channel === channel &&
      u.browser === r.browser &&
      fresh(u.measuredAt, now) &&
      u.status === 'PASS' &&
      u.build?.buildSha256 === build.buildSha256 &&
      digest(u.prior?.buildSha256) &&
      u.prior.buildSha256 !== build.buildSha256 &&
      u.uninstalled === true &&
      u.sameId === true &&
      u.rollback === 'PASS' &&
      (channel === 'firefox'
        ? firefoxTransition(u, build)
        : u.from === u.prior.version &&
          u.to === build.version &&
          u.paused === true &&
          u.copy === false &&
          u.player === false &&
          u.running === true &&
          u.errors === 0),
    'Unverified browser transition ' + channel,
  );
}
export function verifyPack(dir, a, builds, verification) {
  const names = assetNames(a.version);
  check(
    isDeepStrictEqual(readdirSync(dir).sort(), [...names].sort()) &&
      isDeepStrictEqual(Object.keys(a.assets).sort(), [...names].sort()),
    'Wrong asset inventory',
  );
  const sums = [];
  for (const name of names) {
    const data = local(dir, name),
      hash = sha256(data);
    check(hash === a.assets[name], 'Unbound package ' + name);
    if (name === 'SHA256SUMS') continue;
    sums.push(hash + '  ' + name);
    if (name.endsWith('-source.zip')) {
      const source = execFileSync('git', ['archive', '--format=zip', a.commit], {
        maxBuffer: 64 * 1024 * 1024,
      });
      check(hash === sha256(source), 'Different source archive');
    } else {
      const key = name.split('-').at(-2);
      const build = withArchive(data, buildEvidence);
      check(isDeepStrictEqual(build, builds[key]), 'Wrong unpacked build ' + key);
    }
  }
  check(local(dir, 'SHA256SUMS').toString() === sums.join('\n') + '\n', 'Incorrect checksums');
  const v = verification;
  check(
    v.assetOrigin === 'quarantine' &&
      v.commit === a.commit &&
      v.release === 'v' + a.version &&
      fresh(v.generatedAt, Date.parse(a.measuredAt)) &&
      isDeepStrictEqual(v.digests, a.assets) &&
      isDeepStrictEqual(v.builds, builds) &&
      v.summary?.failed === 0 &&
      v.summary.total === v.checks?.length &&
      v.summary.passed === v.summary.total &&
      v.checks.every((c) => c.passed === true) &&
      [
        'version-chrome',
        'version-msedge',
        'version-firefox',
        'edge-chrome-parity',
        'manifest-version',
        'seed-written-before-upgrade',
        'rednote-zh-login-focus-and-scroll-lock-preserved',
        'custom-feature-preserved-zhihu-login-wall',
      ].every((id) => v.checks.some((c) => c.id === id)),
    'Incomplete archive verification',
  );
}

// Child timestamps must precede their parent and still be fresh at release.
// Nested reports must never restart the seven-day clock.
export function checkEvidenceTime(name, data, now, mergedAt) {
  const manual = name === 'manual.json' || name === 'signed-in.json';
  const archive = name === 'verification-quarantine.json';
  const times = measurements.includes(name)
    ? [data.startedAt]
    : archive
      ? [data.generatedAt]
      : name.startsWith('updates-')
        ? [data[0]?.measuredAt]
        : [data.measuredAt, ...(manual ? data.cases.map((r) => r.measuredAt) : [])];
  check(
    times.every(
      (t) => fresh(t, now) && (!(manual || archive) || Date.parse(t) >= Date.parse(mergedAt)),
    ),
    'Stale or pre-merge evidence ' + name,
  );
}

// Hash the same bytes that are parsed. The separately authenticated receipt
// signs the manifest, including all report hashes and every archive digest.
export function verifyAcceptance(root, build, firefoxDir, support, now = Date.now(), observations) {
  const raw = local(root, 'acceptance.json'),
    a = JSON.parse(raw);
  const issues = acceptanceIssues(a, build, now, support);
  check(!issues.length, issues.join(', '));
  const head = git('rev-parse', 'HEAD');
  check(
    !git('status', '--porcelain') &&
      a.commit === head &&
      a.version === build.displayVersion &&
      JSON.parse(local('.', 'package.json')).version === a.version &&
      !a.version.includes('-'),
    'Acceptance requires clean main and matching version',
  );
  const firefox = buildEvidence(firefoxDir);
  const core = coreScope(a, support);
  const proof = core
    ? verifyCore(
        a,
        head,
        firefox.buildSha256,
        Number(local(root, 'core-record.txt').toString().trim()),
        sha256(raw),
        support,
        now,
      )
    : verifyMain(a, head, firefox.buildSha256, undefined, now);
  const user = core
    ? null
    : verifyReceipt(
        proof,
        Number(local(root, 'receipt.txt').toString().trim()),
        sha256(raw),
        a,
        undefined,
        now,
      );
  const end = Date.parse(a.measuredAt);
  const verified = new Map();
  for (const name of core ? automatedFiles : files) {
    const blob = local(root, name);
    check(sha256(blob) === a.files[name], 'Damaged report ' + name);
    const data = JSON.parse(blob);
    checkEvidenceTime(name, data, now, proof.pull.merged_at);
    verified.set(name, data);
  }
  const load = (name) => verified.get(name);
  for (const [index, name] of reports.entries()) {
    check(fresh(load(name).measuredAt, end), 'Stale health report ' + name);
    if (observations)
      check(
        isDeepStrictEqual(load(name), observations[index]),
        'Health report changed during review ' + name,
      );
  }
  if (!core) {
    inspectCases(load('manual.json'), a.scope, false, a, user);
    inspectCases(load('signed-in.json'), a.scope, true, a, user);
  }
  for (const b of browsers)
    inspectBrowser(
      load('native-' + b + '.json'),
      load('updates-' + b + '.json'),
      b,
      b === 'firefox' ? firefox : build,
      end,
    );
  const { soaks } = analyze(load, build, end);
  check(
    soaks.every(
      (s) =>
        s.candidate.scriptSha256 === load('health.json').hash &&
        !s.control.alerts.length &&
        !s.candidate.alerts.length,
    ),
    'Incomplete or failed soak',
  );
  verifyPack(
    path.resolve('.cache', 'release-' + a.version, 'quarantine'),
    a,
    { chrome: build, msedge: build, firefox },
    load('verification-quarantine.json'),
  );
  if (core)
    return {
      commit: head,
      policy: corePolicy,
      waivers: a.waivers,
      recordId: proof.recordId,
      assets: a.assets,
    };
  if (ownerReview(a))
    return { commit: head, reviewWaiver: a.reviewWaiver, acceptedBy: user, assets: a.assets };
  return { commit: head, reviewId: a.reviewId, reviewer: user, assets: a.assets };
}

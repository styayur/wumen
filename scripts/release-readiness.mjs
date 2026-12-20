import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { buildEvidence, scriptHash } from './build-evidence.mjs';
export { scriptHash };
export const support = JSON.parse(
  readFileSync(new URL('./site-support.json', import.meta.url), 'utf8'),
);
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { targets } from './public-targets.mjs';
import { assess } from './health-status.mjs';
import { promotionGate } from './promotion-probe.mjs';

export const locales = ['en-US', 'zh-CN', 'zh-TW', 'ja-JP'];
const languages = {
  'en-US': /^en(?:-|$)/i,
  'zh-CN': /^zh-(?:cn|hans)(?:-|$)/i,
  'zh-TW': /^zh-(?:tw|hant)(?:-|$)/i,
  'ja-JP': /^ja(?:-|$)/i,
};
export function readReport(root, locale) {
  const file = path.join(root, locale === 'en-US' ? '' : locale, 'health.json');
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
}
export function review(
  report,
  locale,
  hash,
  now = Date.now(),
  sites = locale === 'en-US' ? Object.keys(targets) : ['threads', 'instagram'],
) {
  const issues = [];
  if (!report || !Array.isArray(report.results) || report.locale !== locale || !report.browser)
    return [locale + ' missing-report'];
  if (!hash || report.hash !== hash) issues.push(locale + ' different-content-script');
  const age = now - Date.parse(report.measuredAt);
  if (!(age >= 0 && age <= 7 * 86400000)) issues.push(locale + ' stale-or-invalid-time');
  if (!['light', 'dark'].includes(report.colorScheme)) issues.push(locale + ' missing-theme');
  for (const site of sites) {
    const entries = report.results.filter((r) => r?.site === site);
    const r = entries[0];
    const key = locale + ' ' + site + ' ';
    if (entries.length !== 1 || r.host !== targets[site][0]) {
      issues.push(key + 'missing-duplicate-or-wrong-target');
      continue;
    }
    const [status, reason] = promotionGate(r);
    const [overall, why] = assess({ ...r, staticStatus: status, staticReason: reason });
    if (!(r.http >= 200 && r.http < 300) || r.status !== 'HEALTHY' || overall !== 'HEALTHY')
      issues.push(key + 'site ' + overall + ' ' + why);
    if (status !== 'HEALTHY' || r.staticStatus !== 'HEALTHY')
      issues.push(key + 'static ' + status + ' ' + reason);
    if (['threads', 'instagram'].includes(site) && !languages[locale].test(r.after?.lang ?? ''))
      issues.push(key + 'page-language-unconfirmed');
  }
  return issues;
}
// All profiles must be accounted for. Unsupported access and missing promotion
// samples remain visible, but are not production regressions by themselves.
export function tierReview(report, locale, hash, build, sites, now = Date.now()) {
  const issues = review(report, locale, hash, now, []),
    warnings = [];
  if (!report || !Array.isArray(report.results)) return { issues, warnings };
  if (
    !build.buildSha256 ||
    report.buildSha256 !== build.buildSha256 ||
    report.version !== build.version ||
    report.displayVersion !== build.displayVersion
  )
    issues.push(locale + ' different-package');
  if (report.results.some((row) => !sites.includes(row?.site)))
    issues.push(locale + ' unexpected-target');
  for (const site of sites) {
    const key = locale + ' ' + site + ' ';
    const tier = support[site];
    if (!['stable', 'beta', 'experimental', 'unavailable'].includes(tier)) {
      issues.push(key + 'missing-tier');
      continue;
    }
    const entries = report.results.filter((r) => r?.site === site);
    const [row] = entries;
    if (entries.length !== 1 || row.host !== targets[site][0] || row.incomplete) {
      issues.push(key + 'missing-duplicate-or-incomplete');
      continue;
    }
    const [staticStatus, staticReason] = promotionGate(row);
    const [status, reason] = assess({ ...row, staticStatus, staticReason });
    if (row.status !== status || row.staticStatus !== staticStatus || row.reason !== reason)
      issues.push(key + 'inconsistent-result');
    if (
      status === 'HEALTHY' &&
      (!(row.http >= 200 && row.http < 300) ||
        !row.runtime?.running ||
        row.runtime.errors !== 0 ||
        !row.detail?.interactive)
    )
      issues.push(key + 'invalid-success');
    if (
      status === 'BROKEN' ||
      row.runtime?.errors ||
      row.runtime?.limits?.length ||
      [
        'login-entry-lost',
        'rollback-or-resume',
        'static-rollback-or-resume',
        'threads-layout-or-login',
        'layout-overflow',
        'media-interrupted',
      ].includes(reason)
    ) {
      issues.push(key + 'safety ' + reason);
      continue;
    }
    if (status !== 'HEALTHY') {
      const blocking = tier === 'stable' || (tier === 'beta' && status === 'DEGRADED');
      (blocking ? issues : warnings).push(key + tier + ' ' + status + ' ' + reason);
    }
    if (site === 'threads' || (tier === 'stable' && row.before?.static?.count)) {
      issues.push(...review(report, locale, hash, now, [site]));
    }
  }
  return { issues, warnings };
}

const originalSites = ['zhihu', 'xiaohongshu', 'douyin', 'bilibili', 'weibo', 'rednote'];
export function acceptanceIssues(acceptance, build, now = Date.now()) {
  if (
    !acceptance ||
    acceptance.buildSha256 !== build.buildSha256 ||
    acceptance.version !== build.version ||
    !(
      now - Date.parse(acceptance.measuredAt) >= 0 &&
      now - Date.parse(acceptance.measuredAt) <= 7 * 86400000
    )
  )
    return ['missing-current-build-acceptance'];
  const issues = [];
  const evidence = (value) =>
    typeof value === 'string' &&
    /^https:\/\/github\.com\/styayur\/wumen\/(?:actions\/runs\/\d+|pull\/\d+|commit\/[0-9a-f]{40})(?:#[-\w]+)?$/i.test(
      value,
    );
  for (const site of new Set([
    ...originalSites,
    ...Object.keys(support).filter((id) => support[id] === 'stable'),
  ])) {
    if (!evidence(acceptance.anonymous?.[site])) issues.push(site + ' missing-manual-review');
  }
  for (const key of [
    'signedInSafety',
    'upgradeRollback',
    'browserInstall',
    'performance',
    'codeql',
    'ci',
    'review',
  ])
    if (!evidence(acceptance[key])) issues.push('missing-' + key);
  return issues;
}

export function readiness(
  root = process.env.HEALTH_OUT || '.cache/health',
  dir = process.env.EXTENSION || '.output/chrome-mv3',
) {
  const hash = scriptHash(dir);
  const reports = locales.map((l) => readReport(root, l));
  const build = buildEvidence(dir);
  const issues = [],
    warnings = [];
  if (Object.keys(support).length !== Object.keys(targets).length)
    issues.push('support-policy-coverage');
  reports.forEach((r, i) => {
    const result = tierReview(
      r,
      locales[i],
      hash,
      build,
      i === 0 ? Object.keys(targets) : ['threads', 'instagram'],
    );
    issues.push(...result.issues);
    warnings.push(...result.warnings);
  });
  const isolated = readReport(path.join(root, 'isolated'), 'en-US');
  const standalone = isolated?.results?.find((r) => r?.site === 'threads');
  issues.push(
    ...tierReview(isolated, 'zh-CN', hash, build, ['threads']).issues.map(
      (issue) => 'isolated ' + issue,
    ),
  );
  if (
    !standalone?.isolated ||
    !standalone.before?.interactive ||
    standalone.before.dialogs !== 0 ||
    standalone.before.promo !== 0 ||
    standalone.runtime?.matches !== 0 ||
    standalone.before.static?.own !== 0
  )
    issues.push('missing unobstructed Threads control');
  if (new Set(reports.map((r) => r?.colorScheme).filter(Boolean)).size < 2)
    issues.push('missing light or dark preference');
  const acceptanceFile = path.join(root, 'acceptance.json');
  const manual = acceptanceIssues(
    existsSync(acceptanceFile) ? JSON.parse(readFileSync(acceptanceFile, 'utf8')) : null,
    build,
  );
  if (!Object.values(support).includes('stable')) manual.push('no-reviewed-stable-profile');
  const siteGate = issues.length ? 'BLOCKED' : 'PASS';
  issues.push(...manual);
  return {
    hash,
    ...build,
    support,
    siteGate,
    releaseGate: issues.length ? 'BLOCKED' : 'PASS',
    issues,
    warnings,
  };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = process.env.HEALTH_OUT || '.cache/health';
  const result = readiness(root);
  mkdirSync(root, { recursive: true });
  writeFileSync(path.join(root, 'readiness.json'), JSON.stringify(result, null, 2) + '\n');
  console.info(
    result.releaseGate,
    result.issues.length,
    'blocking issues,',
    result.warnings.length,
    'observations',
  );
  if (result.issues.length && !process.argv.includes('--report')) process.exitCode = 1;
}

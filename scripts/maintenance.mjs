import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { readReport, locales } from './release-readiness.mjs';
import { targets } from './public-targets.mjs';
import { buildEvidence, scriptHash } from './build-evidence.mjs';
import { eligible } from './repair-plan.mjs';

// Only a previously committed title list is eligible. A change to the rule
// engine, a permission, a gate, or this allowlist requires manual review.
export const file = 'src/core/rule-spec/threads-titles.json';
const approved = new Set([
  'log in or sign up for threads',
  'log in or sign up to threads',
  '登录或注册 threads',
  '登录或注册threads',
  '登入或註冊 threads',
  '登入或註冊threads',
  'threadsにログインするかサインアップ',
]);
export function safeRollback(current, prior) {
  function valid(list) {
    return (
      Array.isArray(list) &&
      list.length > 0 &&
      list.length <= approved.size &&
      list.every((title) => approved.has(title)) &&
      new Set(list).size === list.length
    );
  }
  return (
    valid(current) &&
    valid(prior) &&
    prior.length === current.length + 1 &&
    current.every((v) => prior.includes(v))
  );
}
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
function history() {
  return git('log', '-12', '--format=%H', '--', file)
    .split('\n')
    .filter((x) => /^[a-f0-9]{40}$/.test(x));
}
function candidate(revisions) {
  const previous = revisions[1];
  if (!previous) return null;
  const read = (revision) => JSON.parse(git('show', revision + ':' + file));
  return safeRollback(read('HEAD'), read(previous)) ? previous : null;
}
const statuses = ['BLOCKED', 'BROKEN', 'DEGRADED', 'HEALTHY', 'UNVERIFIED'];
const count = (x) => (Number.isSafeInteger(x) && x >= 0 && x <= 100000 ? x : null);
function shape(row) {
  const s = row.before;
  return {
    hasContent: !!s?.content,
    dialogs: count(s?.dialogs),
    forms: !!s?.focusedForm,
    login: count(s?.loginEntries),
    card: !!s?.static?.card,
    rail: !!s?.static?.rail,
    media: !!s?.videos,
  };
}

export function observation(row, previous) {
  if (!Object.hasOwn(targets, row.site) || typeof row.site !== 'string')
    throw Error('Unknown target');
  const status = statuses.includes(row.status) ? row.status : 'UNVERIFIED';
  const current = shape(row),
    prior = previous && shape(previous);
  const failure =
    row.runtime?.errors || row.runtime?.limits?.length || status === 'BROKEN'
      ? 'runtime'
      : row.incomplete
        ? 'harness'
        : status === 'BLOCKED'
          ? row.blocked === 'network-or-timeout'
            ? 'network'
            : 'access'
          : status === 'DEGRADED'
            ? row.reason === 'static-promotion-remains'
              ? 'static-residual'
              : 'review'
            : row.reason === 'media-interrupted'
              ? 'media-review'
              : status === 'HEALTHY'
                ? 'none'
                : 'insufficient-evidence';
  return {
    site: row.site,
    status,
    failure,
    ...(row.firstAttempt === 'network-or-timeout' ? { firstAttempt: 'network-or-timeout' } : {}),
    shape: current,
    changed: prior ? Object.keys(current).filter((k) => prior[k] !== current[k]) : null,
    features: {
      prompt: count(row.runtime?.matches),
      static: count(row.runtime?.staticMatches),
      login: count(row.runtime?.features?.['login-wall']),
      app: count(row.runtime?.features?.['app-prompt']),
      ads: count(row.runtime?.features?.ads),
    },
    suggestion:
      failure === 'static-residual'
        ? 'compare-approved-rail-titles'
        : failure === 'runtime' || failure === 'media-review'
          ? 'reproduce-with-control'
          : failure === 'network' || failure === 'harness'
            ? 'retry-probe'
            : 'no-automatic-change',
  };
}
export function decision({ paused, regression, previous, duplicate }) {
  if (paused) return 'paused';
  if (!regression) return 'no-confirmed-signal';
  if (!previous) return 'reject-no-safe-title-revision';
  if (duplicate) return 'reject-duplicate';
  return 'request-independent-reproduction';
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const op = process.argv[2];
  const revisions = history(),
    previous = candidate(revisions);
  if (op === 'candidate') {
    if (previous) console.info(previous);
  } else if (op === 'observe') {
    const root = process.env.HEALTH_OUT || '.cache/health',
      dir = process.env.EXTENSION || '.output/chrome-mv3';
    const hash = scriptHash(dir);
    const output = {
      schema: 1,
      measuredAt: new Date().toISOString(),
      commit: git('rev-parse', 'HEAD'),
      build: buildEvidence(dir),
      rule: { file, revisions, previous, blob: git('rev-parse', 'HEAD:' + file) },
      samples: [],
    };
    const data = JSON.parse(readFileSync(file, 'utf8'));
    if (!Array.isArray(data) || !data.length || !data.every((v) => approved.has(v)))
      throw Error('Unreviewed titles');
    let regression = false;
    for (const locale of locales) {
      const current = readReport(root, locale);
      if (
        !current ||
        current.locale !== locale ||
        current.hash !== hash ||
        current.buildSha256 !== output.build.buildSha256
      ) {
        output.samples.push({ locale, status: 'missing-or-mismatched' });
        continue;
      }
      const old = readReport(process.env.HEALTH_HISTORY || '.cache/prior-health', locale);
      const prior =
        old?.locale === locale &&
        old.colorScheme === current.colorScheme &&
        old.viewport?.width === current.viewport?.width &&
        old.viewport?.height === current.viewport?.height
          ? old
          : null;
      if (locale === 'en-US') regression = !!prior && eligible(prior, current, hash);
      for (const row of current.results) {
        const before = prior?.results?.find((r) => r.site === row.site);
        output.samples.push({ locale, ...observation(row, before) });
      }
    }
    output.action = decision({
      paused: process.env.PAUSE_REPAIRS === 'true',
      regression,
      previous,
    });
    mkdirSync(root, { recursive: true });
    writeFileSync(root + '/maintenance.json', JSON.stringify(output, null, 2) + '\n');
    console.info(output.action);
  } else throw Error('Expected observe or candidate');
}

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { sha256, repo, verifiedArtifact } from './github-artifact.mjs';
import { assess } from './health-status.mjs';
import { promotionGate } from './promotion-probe.mjs';
import { targets } from './public-targets.mjs';
import { reports } from './acceptance-evidence.mjs';
import { observation } from './maintenance.mjs';

const primary = '17 19 * * 0,3',
  recovery = '43 4 * * 1,4';
const hour = 3600000;
const check = (ok, why) => {
  if (!ok) throw Error(why);
};
export function cycle(cron, time) {
  if (![primary, recovery].includes(cron) || !Number.isFinite(time)) return null;
  const date = new Date(time);
  const backup = cron === recovery;
  date.setUTCHours(backup ? 4 : 19, backup ? 43 : 17, 0, 0);
  if (time < +date) date.setUTCDate(date.getUTCDate() - 1);
  if (!(backup ? [1, 4] : [0, 3]).includes(date.getUTCDay())) return null;
  const anchor = +date - (backup ? 566 * 60000 : 0);
  if (time - anchor >= 16 * hour) return null;
  return {
    id: new Date(anchor).toISOString(),
    cron,
    delaySeconds: Math.floor((time - date) / 1000),
  };
}
export function previous(id) {
  const date = new Date(id);
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() === 0 ? 4 : 3));
  return date.toISOString();
}
const load = (root, file) => JSON.parse(readFileSync(path.join(root, file)));
const digest = (root, file) => sha256(readFileSync(path.join(root, file)));
const all = [...reports, 'maintenance.json'];
const actions = [
  'paused',
  'no-confirmed-signal',
  'reject-no-safe-title-revision',
  'reject-duplicate',
  'request-independent-reproduction',
];

export function verifyObservation(root, run, meta, end) {
  const clock = Date.parse(run.created_at);
  const actual = cycle(meta.cron, clock);
  check(
    run.repository?.full_name?.toLowerCase() === repo &&
      run.event === 'schedule' &&
      run.head_branch === 'main' &&
      run.path === '.github/workflows/site-health.yml' &&
      actual &&
      meta.id === actual.id &&
      meta.delaySeconds === actual.delaySeconds &&
      meta.run === run.id &&
      meta.attempt === run.run_attempt &&
      meta.commit === run.head_sha &&
      /^[a-f0-9]{40}$/.test(run.head_sha) &&
      end >= clock &&
      end - clock < 16 * hour,
    'Invalid cycle origin',
  );
  for (const file of all) check(meta.files?.[file] === digest(root, file), 'Damaged ' + file);
  const m = load(root, 'maintenance.json');
  const inside = (time) => Date.parse(time) >= clock && Date.parse(time) <= end + 1000;
  check(
    m.schema === 1 &&
      m.commit === run.head_sha &&
      inside(m.measuredAt) &&
      actions.includes(m.action) &&
      m.samples?.length === 23 &&
      /^[0-9a-f]{64}$/.test(m.build?.buildSha256),
    'Invalid maintenance decision',
  );
  const states = {},
    data = {};
  let hash;
  for (const file of reports) {
    const r = load(root, file),
      isolated = file.startsWith('isolated/');
    const locale = isolated ? 'zh-CN' : file === 'health.json' ? 'en-US' : file.split('/')[0];
    const sites = isolated
      ? ['threads']
      : locale === 'en-US'
        ? Object.keys(targets)
        : ['threads', 'instagram'];
    hash ??= r.hash;
    check(
      inside(r.measuredAt) &&
        Date.parse(r.measuredAt) <= Date.parse(m.measuredAt) &&
        r.workflow?.run === String(run.id) &&
        r.workflow.attempt === String(run.run_attempt) &&
        r.workflow.job === 'probe' &&
        r.workflow.commit === run.head_sha &&
        r.locale === locale &&
        r.viewport?.width === 1280 &&
        r.viewport.height === 850 &&
        r.browser &&
        r.colorScheme ===
          (isolated || locale === 'en-US' || locale === 'ja-JP' ? 'light' : 'dark') &&
        r.buildSha256 === m.build.buildSha256 &&
        r.version === m.build.version &&
        r.displayVersion === m.build.displayVersion &&
        r.hash === hash &&
        /^[a-f0-9]{64}$/.test(hash) &&
        r.results?.length === sites.length,
      'Incomplete ' + file,
    );
    for (const site of sites) {
      const row = r.results.find((x) => x.site === site);
      check(
        row?.host === targets[site][0] &&
          !row.incomplete &&
          r.profile === (isolated ? 'isolated' : 'standard') &&
          (row.status === 'BLOCKED' || !!row.isolated === isolated),
        'Invalid observation ' + site,
      );
      const [staticStatus, staticReason] = promotionGate(row);
      const [status, reason] = assess({ ...row, staticStatus, staticReason });
      check(
        row.status === status &&
          row.reason === reason &&
          row.staticStatus === (status === 'BLOCKED' ? status : staticStatus) &&
          row.staticReason === (status === 'BLOCKED' ? reason : staticReason),
        'Inconsistent ' + site,
      );
      if (status === 'HEALTHY')
        check(
          row.http >= 200 &&
            row.http < 300 &&
            row.runtime?.running &&
            row.runtime.errors === 0 &&
            row.detail?.interactive,
          'Missing active probes',
        );
      if (!isolated) {
        const sample = m.samples.find((x) => x.site === site && x.locale === locale);
        const expected = observation(row);
        check(
          sample &&
            ['site', 'status', 'failure', 'firstAttempt', 'shape', 'features', 'suggestion'].every(
              (k) => isDeepStrictEqual(sample[k], expected[k]),
            ),
          'Inconsistent observation summary',
        );
        states[locale + '/' + site] = status;
      }
    }
    data[file] = r;
  }
  return {
    data,
    summary: {
      cycle: actual.id,
      run: run.id,
      commit: run.head_sha,
      build: m.build.buildSha256,
      task: run.status === 'completed' ? run.conclusion : 'pending',
      observation: 'complete',
      states,
      decision: m.action,
      repair: 'unconfirmed',
    },
  };
}
export function fetchObservation(run, active = false, get) {
  if (!active)
    check(run.status === 'completed' && run.conclusion === 'success', 'Unsuccessful run');
  const end = active ? Date.now() : Date.parse(run.updated_at);
  return verifiedArtifact(
    active ? { ...run, updated_at: new Date(end).toISOString() } : run,
    'site-health',
    (dir) => {
      const meta = load(dir, 'cycle.json');
      const entry = verifyObservation(dir, run, meta, end);
      return { ...entry, meta };
    },
    get,
  );
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const e = process.env,
    root = '.cache/health';
  const run = {
    id: Number(e.GITHUB_RUN_ID),
    run_attempt: Number(e.GITHUB_RUN_ATTEMPT),
    head_sha: e.GITHUB_SHA,
    head_branch: e.GITHUB_REF_NAME,
    repository: { full_name: e.GITHUB_REPOSITORY },
    event: e.GITHUB_EVENT_NAME,
    path: '.github/workflows/site-health.yml',
    created_at: e.RUN_CREATED,
  };
  const meta = {
    ...cycle(e.CRON, Date.parse(run.created_at)),
    run: run.id,
    attempt: run.run_attempt,
    commit: run.head_sha,
    files: Object.fromEntries(all.map((file) => [file, digest(root, file)])),
  };
  const { summary } = verifyObservation(root, run, meta, Date.now());
  check(meta.id === e.CYCLE, 'Cycle changed');
  const history = existsSync('.cache/verified-trend.json')
    ? load('.cache', 'verified-trend.json')
    : [];
  writeFileSync(path.join(root, 'cycle.json'), JSON.stringify(meta, null, 2) + '\n');
  writeFileSync(
    path.join(root, 'trend.json'),
    JSON.stringify([...history, summary], null, 2) + '\n',
  );
}

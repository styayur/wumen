// Look up scheduled evidence only. A successful skipped window has no artifact
// and must not replace the last usable observation for drift analysis.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const fresh = 16 * 60 * 60 * 1000;

export function chooseWindow({ runs, branch, current, scheduled, now, hasArtifact }) {
  const recent = runs
    .filter(
      (r) =>
        r.event === 'schedule' &&
        r.headBranch === branch &&
        Number.isSafeInteger(r.databaseId) &&
        r.databaseId > 0 &&
        String(r.databaseId) !== String(current) &&
        Number.isFinite(Date.parse(r.createdAt)) &&
        Date.parse(r.createdAt) <= now,
    )
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const active = recent.some(
    (r) => r.status === 'in_progress' && now - Date.parse(r.createdAt) < fresh,
  );
  const last = recent.find(
    (r) => r.status === 'completed' && r.conclusion === 'success' && hasArtifact(r.databaseId),
  );
  const covered = !!last && now - Date.parse(last.createdAt) < fresh;
  const reason = !scheduled
    ? 'manual'
    : active
      ? 'already-running'
      : covered
        ? 'already-observed'
        : 'observation-due';
  return { probe: !scheduled || (!active && !covered), prior: last?.databaseId ?? '', reason };
}
const gh = (...args) => JSON.parse(execFileSync('gh', args, { encoding: 'utf8' }));

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const {
    GITHUB_REPOSITORY: repo,
    GITHUB_REF_NAME: branch,
    GITHUB_EVENT_NAME: event,
    GITHUB_RUN_ID: current,
  } = process.env;
  if (
    !/^[\w.-]+\/[\w.-]+$/.test(repo ?? '') ||
    !branch ||
    !/^\d+$/.test(current ?? '') ||
    !['workflow_dispatch', 'schedule'].includes(event)
  )
    throw Error('Expected workflow context');
  const runs = gh(
    'run',
    'list',
    '-R',
    repo,
    '-w',
    'site-health.yml',
    '-b',
    branch,
    '-e',
    'schedule',
    '-L',
    '16',
    '--json',
    'event,headBranch,status,conclusion,databaseId,createdAt',
  );
  const { probe, prior, reason } = chooseWindow({
    runs,
    branch,
    current,
    scheduled: event === 'schedule',
    now: Date.now(),
    hasArtifact: (id) =>
      gh('api', 'repos/' + repo + '/actions/runs/' + id + '/artifacts').artifacts.some(
        (a) => a.name === 'site-health' && !a.expired && a.size_in_bytes > 0,
      ),
  });
  appendFileSync(process.env.GITHUB_OUTPUT, 'probe=' + probe + '\nprior=' + prior + '\n');
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    'Scheduled evidence check — ' +
      reason +
      '. Previous report run ' +
      (prior || 'unavailable') +
      '.\n',
  );
  console.info(JSON.stringify({ probe, prior, reason }));
}

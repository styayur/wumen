// Resolve the scheduled event once from GitHub's run clock. Delayed runner
// startup, manual dispatches and green skip-only jobs cannot create a cycle.
import { appendFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { api, repo } from './github-artifact.mjs';
import { cycle, previous, fetchObservation } from './health-cycle.mjs';

export function chooseWindow({ runs, current, cron, now, read }) {
  const created = Date.parse(current.created_at);
  const slot = cycle(cron, created);
  const result = { probe: false, reason: 'invalid-event', prior: '', history: [], rejected: [] };
  if (current.event === 'workflow_dispatch') return { ...result, probe: true, reason: 'manual' };
  if (
    current.event !== 'schedule' ||
    current.head_branch !== 'main' ||
    !slot ||
    created > now ||
    now - Date.parse(slot.id) >= 16 * 3600000
  )
    return result;
  result.cycle = slot.id;
  const ids = new Set();
  let active = false;
  for (const r of [...runs].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))) {
    if (
      r.event !== 'schedule' ||
      r.head_branch !== 'main' ||
      r.id === current.id ||
      !Number.isSafeInteger(r.id) ||
      r.id <= 0 ||
      !(Date.parse(r.created_at) <= created)
    )
      continue;
    if (r.status !== 'completed') {
      if (
        ['queued', 'in_progress'].includes(r.status) &&
        Date.parse(r.created_at) >= Date.parse(slot.id) &&
        r.id < current.id
      )
        active = true;
      continue;
    }
    if (r.conclusion !== 'success') continue;
    try {
      const row = read(r).summary;
      if (
        row.run !== r.id ||
        row.task !== 'success' ||
        row.observation !== 'complete' ||
        !(Date.parse(row.cycle) <= Date.parse(slot.id))
      )
        throw Error('Wrong cycle');
      if (ids.has(row.cycle)) continue;
      ids.add(row.cycle);
      result.history.unshift(row);
      if (row.cycle === previous(slot.id)) result.prior = r.id;
    } catch {
      result.rejected.push(r.id);
    }
  }
  result.probe = !active && !ids.has(slot.id);
  result.reason = active
    ? 'already-running'
    : result.probe
      ? 'observation-due'
      : 'already-observed';
  return result;
}
function restore(id, dir, expected, active = false) {
  if (!/^[1-9]\d*$/.test(id)) throw Error('Invalid reference');
  const run = api('actions/runs/' + id);
  if (
    String(run.id) !== id ||
    (active && (run.head_sha !== process.env.GITHUB_SHA || id !== process.env.GITHUB_RUN_ID))
  )
    throw Error('Wrong run');
  const { summary, data } = fetchObservation(run, active);
  if (summary.cycle !== expected) throw Error('Wrong observation cycle');
  for (const [file, body] of Object.entries(data)) {
    const dest = path.join(dir, file);
    mkdirSync(path.dirname(dest), { recursive: true });
    writeFileSync(dest, JSON.stringify(body) + '\n', { flag: 'wx' });
  }
  return summary;
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const e = process.env,
    id = e.GITHUB_RUN_ID;
  if (e.GITHUB_REPOSITORY?.toLowerCase() !== repo || !/^[1-9]\d*$/.test(id))
    throw Error('Wrong workflow context');
  const current = api('actions/runs/' + id);
  if (
    String(current.id) !== id ||
    current.head_sha !== e.GITHUB_SHA ||
    current.event !== e.GITHUB_EVENT_NAME ||
    current.path !== '.github/workflows/site-health.yml' ||
    String(current.run_attempt) !== e.GITHUB_RUN_ATTEMPT
  )
    throw Error('Wrong workflow run');
  if (process.argv[2] === 'restore') {
    const slot = cycle(e.CRON, Date.parse(current.created_at));
    if (
      current.event !== 'schedule' ||
      current.head_branch !== 'main' ||
      slot?.id !== e.CYCLE ||
      !slot
    )
      throw Error('Invalid restoration');
    if (e.PRIOR) restore(e.PRIOR, '.cache/prior-health', previous(slot.id));
    if (e.GITHUB_JOB === 'reproduce') restore(id, '.cache/health', slot.id, true);
    else {
      // Rebuild the compact trend from independently verified archives. Never
      // trust transitive history included in a prior report.
      const selection = chooseWindow({
        runs: recent(),
        current,
        cron: e.CRON,
        now: Date.now(),
        read: fetchObservation,
      });
      if (!selection.probe || String(selection.prior) !== (e.PRIOR || ''))
        throw Error('Observation window changed');
      mkdirSync('.cache', { recursive: true });
      writeFileSync('.cache/verified-trend.json', JSON.stringify(selection.history));
    }
  } else {
    const r = chooseWindow({
      runs: current.event === 'schedule' ? recent() : [],
      current,
      cron: e.CRON,
      now: Date.now(),
      read: fetchObservation,
    });
    const values = {
      probe: r.probe,
      prior: r.prior,
      cycle: r.cycle ?? '',
      created: current.created_at,
    };
    for (const [key, value] of Object.entries(values))
      appendFileSync(e.GITHUB_OUTPUT, key + '=' + value + '\n');
    appendFileSync(
      e.GITHUB_STEP_SUMMARY,
      'Scheduled observation ' +
        r.reason +
        ' · ' +
        (r.cycle || 'no cycle') +
        ' · verified previous run ' +
        (r.prior || 'unavailable') +
        ' · excluded ' +
        r.rejected.length +
        '\n',
    );
    console.info(JSON.stringify({ ...values, reason: r.reason, rejected: r.rejected }));
  }
}
function recent() {
  return api('actions/workflows/site-health.yml/runs?branch=main&event=schedule&per_page=16')
    .workflow_runs;
}

// One paired effect per counterbalanced run, not twelve independent repeats.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { summarize } from './soak-summary.mjs';
import { fresh } from './release-provenance.mjs';

const metrics = [
  'first',
  'dynamic',
  'insertMs',
  'domContentLoaded',
  'TaskDuration',
  'JSHeapUsedSize',
];
const number = (n) => Number.isFinite(n) && n >= 0;
const sorted = (values) => [...values].sort((a, b) => a - b);
const median = (values) => {
  const v = sorted(values);
  return (v[Math.floor(v.length / 2)] + v[Math.floor((v.length - 1) / 2)]) / 2;
};
export function distribution(values) {
  if (!values.length) return null;
  if (!values.every(Number.isFinite)) throw Error('Missing measurement');
  const v = sorted(values),
    q = (p) => v[Math.ceil(p * v.length) - 1];
  return { n: v.length, p50: q(0.5), p95: q(0.95), p99: q(0.99), max: v.at(-1) };
}
const read = (s, k) => s[k] ?? s.metrics?.[k];
function pairs(groups, from, k) {
  const effects = groups.map((rows) => {
    const typical = (lane) => median(rows.filter((s) => s.lane === lane).map((s) => read(s, k)));
    return typical(3) - typical(from);
  });
  return {
    pairedRunMedians: effects,
    medianDifference: median(effects),
    dominance: effects.reduce((sum, v) => sum + Math.sign(v), 0) / effects.length,
  };
}
export function paired(reports, expected, now = Date.now()) {
  const all = [...reports.parallel, ...reports.quiet];
  const builds = all[0]?.builds;
  if (
    reports.parallel.length !== 5 ||
    reports.quiet.length !== 5 ||
    !expected ||
    builds?.length !== 4 ||
    builds[0] !== null ||
    builds[3]?.buildSha256 !== expected ||
    builds[1]?.displayVersion !== '0.6.0-dev.4' ||
    builds[2]?.displayVersion !== '0.7.0-dev.1' ||
    new Set(builds.slice(1).map((b) => b.buildSha256)).size !== 3
  )
    throw Error('Incomplete regimes or different builds');
  const browser = all[0].samples?.[0]?.browser;
  let previous = 0;
  for (const run of all) {
    if (
      !browser ||
      !fresh(run.startedAt, now) ||
      Date.parse(run.startedAt) <= previous ||
      run.type !== 'local-zhihu-synthetic' ||
      run.complete !== true ||
      JSON.stringify(run.builds) !== JSON.stringify(builds) ||
      run.samples?.length !== 48
    )
      throw Error('Incomplete or repeated run');
    previous = Date.parse(run.startedAt);
    for (const [i, s] of run.samples.entries()) {
      const lane = i < 24 ? Math.floor(i / 6) : 7 - Math.floor(i / 6);
      if (
        s.pass !== Number(i >= 24) ||
        s.index !== i % 6 ||
        s.lane !== lane ||
        s.browser !== browser ||
        s.failure ||
        !s.content ||
        s.hidden !== (lane ? 10 : 0) ||
        !Array.isArray(s.tasks) ||
        !s.tasks.every(number) ||
        !(Date.parse(s.time) >= previous && Date.parse(s.time) <= now) ||
        metrics.some((k) =>
          lane === 0 && (k === 'first' || k === 'dynamic') ? s[k] !== null : !number(read(s, k)),
        )
      )
        throw Error('Incomplete paired observation ' + run.startedAt + ' #' + i);
      previous = Date.parse(s.time);
    }
  }
  const summarizeGroup = (runs) => {
    const blocks = runs.map((run) => run.samples);
    return {
      perLane: builds.map((_, lane) => {
        const samples = blocks.flat().filter((s) => s.lane === lane);
        return {
          lane,
          longTasks: samples.flatMap((s) => s.tasks).length,
          ...Object.fromEntries(
            metrics.map((k) => [
              k,
              distribution(samples.map((s) => read(s, k)).filter(Number.isFinite)),
            ]),
          ),
        };
      }),
      differences: [0, 1, 2].map((from) => ({
        from,
        ...Object.fromEntries(
          metrics.map((k) => [
            k,
            from === 0 && ['first', 'dynamic'].includes(k) ? null : pairs(blocks, from, k),
          ]),
        ),
      })),
    };
  };
  return {
    builds,
    browser,
    parallel: summarizeGroup(reports.parallel),
    quiet: summarizeGroup(reports.quiet),
    all: summarizeGroup(all),
  };
}
function trend(samples, get) {
  const rows = samples.map((p) => [p.elapsedMinutes, get(p)]);
  if (rows.some((r) => !number(r[1]))) throw Error('Missing resource counter');
  const mean = (i) => rows.reduce((n, r) => n + r[i], 0) / rows.length;
  const x = mean(0),
    y = mean(1);
  const slope =
    rows.reduce((n, [a, b]) => n + (a - x) * (b - y), 0) /
    rows.reduce((n, [a]) => n + (a - x) ** 2, 0);
  return {
    first: rows[0][1],
    last: rows.at(-1)[1],
    perHour: slope * 60,
    ...distribution(rows.map((r) => r[1])),
  };
}
export function inspectSoak(run, minutes, build, now = Date.now(), historical = false) {
  const summary = summarize(run);
  const elapsed = (Date.parse(run.measuredAt) - Date.parse(run.startedAt)) / 60000;
  if (
    !fresh(run.measuredAt, now) ||
    !fresh(run.startedAt, now) ||
    !(elapsed >= minutes && Math.abs(elapsed - run.actualMinutes) < 0.02) ||
    run.plannedMinutes !== minutes ||
    run.build?.buildSha256 !== build?.buildSha256 ||
    (build
      ? !run.scriptSha256 || run.build.version !== build.version
      : run.build !== null || run.scriptSha256 !== null) ||
    (!historical &&
      (run.sampleIntervalMs !== 30000 ||
        run.longTaskSupported !== true ||
        JSON.stringify(run.endBuild) !== JSON.stringify(run.build)))
  )
    throw Error('Wrong duration, clock, build or missing instrumentation');
  const gaps = [],
    samples = run.samples;
  let last = Date.parse(run.startedAt);
  for (const [i, p] of samples.entries()) {
    const time = Date.parse(p.at);
    const seconds = (time - last) / 1000;
    if (
      !(
        seconds >= 0 &&
        seconds <= 90 &&
        Math.abs((time - Date.parse(run.startedAt)) / 60000 - p.elapsedMinutes) < 0.011
      ) ||
      (i > 0 && i < samples.length - 1 && seconds < 29) ||
      (i !== samples.length - 1 && p.phase === 'final')
    )
      throw Error('Discontinuous sample ' + i);
    if (i > 0) gaps.push(seconds);
    last = time;
  }
  if (!(Date.parse(run.measuredAt) >= last && Date.parse(run.measuredAt) - last < 90000))
    throw Error('Incomplete final sample');
  const warm = samples.filter((p) => p.elapsedMinutes >= 10);
  const trends = Object.fromEntries(
    ['nodes', 'documents', 'jsEventListeners'].map((k) => [k, trend(warm, (p) => p.dom[k])]),
  );
  if (build)
    for (const k of [
      'ledgerEntries',
      'mutationObservers',
      'eventListeners',
      'observerSubscriptions',
      'timers',
      'pendingTasks',
      'pageContexts',
      'domResources',
    ])
      trends[k] = trend(warm, (p) => p.content?.[k]);
  const alerts = [];
  if (!historical) {
    for (const k of ['pageErrors', 'crashes', 'disconnected'])
      if (run.events?.[k] !== 0 || samples.some((p) => p.events?.[k] !== 0)) alerts.push(k);
    if (build && samples.some((p) => p.content?.errorCount !== 0))
      alerts.push('missing-diagnostics-or-error');
  }
  if (
    !number(run.longTasks.totalMs) ||
    !number(run.longTasks.maxMs) ||
    run.longTasks.count !== samples.at(-1).longTasks
  )
    alerts.push('long-task-accounting');
  return {
    ...summary,
    build: run.build,
    startedAt: run.startedAt,
    measuredAt: run.measuredAt,
    wallMinutes: elapsed,
    events: run.events ?? null,
    intervalsSeconds: distribution(gaps),
    trends,
    alerts,
  };
}
export function soakPair(control, candidate, minutes, build, now = Date.now()) {
  const a = inspectSoak(control, minutes, null, now),
    b = inspectSoak(candidate, minutes, build, now);
  if (
    !build ||
    a.browser !== b.browser ||
    Math.abs(Date.parse(a.startedAt) - Date.parse(b.startedAt)) > 60000
  )
    throw Error('Unpaired baseline');
  const difference = {
    cpuPoints: b.observedCpuPercentOfOneCore - a.observedCpuPercentOfOneCore,
    cpuSecondsPerRound: b.observedCpuSeconds / b.rounds - a.observedCpuSeconds / a.rounds,
    postGCBytesPerMinute:
      b.postGCBytesPerMinute.afterTenMinutes - a.postGCBytesPerMinute.afterTenMinutes,
    last20BytesPerMinute:
      b.postGCBytesPerMinute.lastTwentyMinutes - a.postGCBytesPerMinute.lastTwentyMinutes,
    longTasks: b.longTasks.count - a.longTasks.count,
  };
  return { control: a, candidate: b, difference };
}
export const trialFiles = (regime) =>
  Array.from({ length: 5 }, (_, i) => 'comparison-' + regime + '/sample-' + (i + 1) + '.json');
export const measurements = [
  ...trialFiles('parallel'),
  ...trialFiles('quiet'),
  ...[480, 1440].flatMap((m) =>
    ['none', 'candidate'].map((b) => 'paired-' + b + '-' + m + '.json'),
  ),
];
export function analyze(load, build, now = Date.now()) {
  const performance = paired(
    { parallel: trialFiles('parallel').map(load), quiet: trialFiles('quiet').map(load) },
    build.buildSha256,
    now,
  );
  const soaks = [480, 1440].map((m) =>
    soakPair(
      load('paired-none-' + m + '.json'),
      load('paired-candidate-' + m + '.json'),
      m,
      build,
      now,
    ),
  );
  return { performance, soaks };
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [root, buildSha256, version = '0.8.0'] = process.argv.slice(2);
  console.info(
    JSON.stringify(
      analyze((file) => JSON.parse(readFileSync(path.join(root, file))), { buildSha256, version }),
      null,
      2,
    ),
  );
}

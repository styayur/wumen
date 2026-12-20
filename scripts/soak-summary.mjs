// Summarize raw CDP observations without assigning a pass/fail verdict.
// Usage: node scripts/soak-summary.mjs control.json baseline.json candidate.json
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const i = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[i] : (sorted[i - 1] + sorted[i]) / 2;
}

function slope(points) {
  const mean = (key) => points.reduce((n, p) => n + p[key], 0) / points.length;
  const x = mean('elapsedMinutes'),
    y = mean('postGC');
  let xy = 0,
    xx = 0;
  for (const p of points) {
    const dx = p.elapsedMinutes - x;
    xy += dx * (p.postGC - y);
    xx += dx * dx;
  }
  return Math.round(xy / xx);
}

export function summarize(run) {
  const { samples, browser, scriptSha256, label, rounds, actualMinutes, longTasks } = run;
  const first = samples?.[0],
    last = samples?.at(-1);
  if (
    !run.complete ||
    !browser ||
    !(actualMinutes >= 60) ||
    (run.plannedMinutes !== undefined && !(actualMinutes >= run.plannedMinutes)) ||
    !(rounds > 0) ||
    !Array.isArray(samples) ||
    samples.length < 90 ||
    last.phase !== 'final' ||
    first.elapsedMinutes > 1 ||
    Math.abs(last.elapsedMinutes - actualMinutes) > 0.1 ||
    !(Number.isInteger(longTasks?.count) && longTasks.count >= 0) ||
    (scriptSha256 !== null && !/^[a-f0-9]{64}$/.test(scriptSha256))
  )
    throw new Error('Expected a complete 60+ minute soak');
  for (const [i, p] of samples.entries()) {
    const prev = samples[i - 1];
    if (
      ![
        p.elapsedMinutes,
        p.postGC,
        p.heap,
        p.processCpuSeconds,
        p.dom?.nodes,
        p.dom?.jsEventListeners,
        p.dom?.documents,
        p.pages,
      ].every((n) => Number.isFinite(n) && n >= 0) ||
      (prev &&
        (prev.elapsedMinutes > p.elapsedMinutes ||
          p.elapsedMinutes - prev.elapsedMinutes > 1.5 ||
          prev.processCpuSeconds > p.processCpuSeconds))
    )
      throw new Error('Invalid sample at ' + i);
  }
  const warm = samples.filter((p) => p.elapsedMinutes >= 10);
  const tail = warm.filter((p) => p.elapsedMinutes >= actualMinutes - 20);
  const range = (get) => {
    const values = warm.map(get).filter(Number.isFinite);
    return values.length
      ? { min: Math.min(...values), max: Math.max(...values), samples: values.length }
      : null;
  };
  const content = Object.fromEntries(
    [
      'mutationObservers',
      'eventListeners',
      'observerSubscriptions',
      'pageContexts',
      'ledgerEntries',
      'pendingTasks',
      'timers',
      'released',
      'errorCount',
    ].map((key) => [key, range((p) => p.content?.[key])]),
  );
  const cpuDelta = last.processCpuSeconds - first.processCpuSeconds;
  return {
    label,
    browser,
    scriptSha256,
    actualMinutes,
    rounds,
    samples: samples.length,
    longTasks,
    observedCpuSeconds: +cpuDelta.toFixed(2),
    observedCpuPercentOfOneCore: +(
      (100 * cpuDelta) /
      ((last.elapsedMinutes - first.elapsedMinutes) * 60)
    ).toFixed(2),
    postGCMedianBytesByThird: [0, 1, 2].map((i) =>
      median(
        samples
          .filter(
            (p) =>
              p.elapsedMinutes >= (actualMinutes * i) / 3 &&
              (i === 2 || p.elapsedMinutes < (actualMinutes * (i + 1)) / 3),
          )
          .map((p) => p.postGC),
      ),
    ),
    postGCBytesPerMinute: { afterTenMinutes: slope(warm), lastTwentyMinutes: slope(tail) },
    afterTenMinutes: {
      heap: range((p) => p.heap),
      postGC: range((p) => p.postGC),
      pages: range((p) => p.pages),
      documents: range((p) => p.dom.documents),
      nodes: range((p) => p.dom.nodes),
      listeners: range((p) => p.dom.jsEventListeners),
      diagnosticsMissing: scriptSha256 ? warm.filter((p) => !p.content).length : null,
      content,
    },
    samplesWithErrors: samples.filter((p) => p.content?.errorCount > 0).length,
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const files = process.argv.slice(2);
  if (!files.length) throw new Error('Provide one or more completed soak reports');
  const data = files.map((f) => summarize(JSON.parse(readFileSync(f, 'utf8'))));
  console.info(JSON.stringify(data, null, 2));
}

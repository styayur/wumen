// Offline only. Inputs are closed, label-free DOM feature records plus
// independent fixture expectations. No model is imported by the extension.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const names = [
  'pitch',
  'authOrApp',
  'dismiss',
  'unknownControl',
  'panel',
  'inViewport',
  'separate',
  'bounded',
  'unrestricted',
  'occupancy',
  'overlap',
  'globalChallenge',
];
function vector(r) {
  const f = r.features,
    t = f.topology;
  return [
    f.intent !== 'unknown',
    f.kinds.includes(f.intent === 'invite' ? 'auth' : 'app'),
    f.dismiss,
    f.kinds.includes('unknown'),
    ['dialog', 'aside'].includes(f.role),
    f.content,
    !t.independent && !t.containsMain,
    f.bounded,
    !f.restricted,
    t.fraction / 100,
    t.coverage / 100,
    f.challenge,
  ].map(Number);
}
const sigmoid = (x) => 1 / (1 + Math.exp(-x));
const dot = (weights, x) => x.reduce((total, v, i) => total + v * weights[i], weights.at(-1));
function logistic(data) {
  const weights = Array(names.length + 1).fill(0);
  for (let iteration = 0; iteration < 600; iteration++) {
    const gradient = weights.map(() => 0);
    for (const { x, y } of data) {
      const diff = y - sigmoid(dot(weights, x));
      x.forEach((v, i) => (gradient[i] += v * diff));
      gradient[x.length] += diff;
    }
    for (let i = 0; i < weights.length; i++) weights[i] += (0.5 * gradient[i]) / data.length;
  }
  return weights;
}
const mean = (rows) => rows.reduce((a, b) => a + b.y, 0) / rows.length;
const loss = (rows) => {
  const center = mean(rows);
  return rows.reduce((n, r) => n + (r.y - center) ** 2, 0);
};
function tree(rows, depth) {
  let best = null,
    min = loss(rows);
  if (depth && min > 0)
    for (let i = 0; i < names.length; i++) {
      for (const threshold of new Set(rows.map((r) => r.x[i]))) {
        const left = rows.filter((r) => r.x[i] <= threshold),
          right = rows.filter((r) => r.x[i] > threshold);
        if (!left.length || !right.length) continue;
        const score = loss(left) + loss(right);
        if (score < min - 1e-9) {
          min = score;
          best = { i, threshold, left, right };
        }
      }
    }
  if (!best) return mean(rows);
  return {
    i: best.i,
    threshold: best.threshold,
    left: tree(best.left, depth - 1),
    right: tree(best.right, depth - 1),
  };
}
function predict(node, x) {
  while (typeof node !== 'number') node = x[node.i] <= node.threshold ? node.left : node.right;
  return node;
}
function boost(data) {
  const initial = Math.log(mean(data) / (1 - mean(data)));
  const scores = data.map(() => initial),
    trees = [];
  const rate = 0.7;
  for (let i = 0; i < 32; i++) {
    const t = tree(
      data.map(({ x, y }, j) => ({ x, y: y - sigmoid(scores[j]) })),
      2,
    );
    trees.push(t);
    data.forEach(({ x }, j) => (scores[j] += rate * predict(t, x)));
  }
  return { initial, rate, trees };
}
function metrics(data, model, decision) {
  let tp = 0,
    fp = 0,
    tn = 0,
    fn = 0;
  for (const { x, y } of data) {
    const on = decision(x);
    if (on) {
      if (y) tp++;
      else fp++;
    } else if (y) fn++;
    else tn++;
  }
  let checksum = 0;
  const batches = [];
  for (let n = 0; n < 31; n++) {
    const start = performance.now();
    for (let i = 0; i < 50; i++) for (const r of data) checksum += Number(decision(r.x));
    if (n) batches.push(((performance.now() - start) * 1e6) / (50 * data.length));
  }
  batches.sort((a, b) => a - b);
  return {
    n: data.length,
    tp,
    fp,
    tn,
    fn,
    accuracy: (tp + tn) / data.length,
    recall: tp / (tp + fn),
    falsePositiveRate: fp / (fp + tn),
    modelBytes: model ? Buffer.byteLength(JSON.stringify(model)) : null,
    nsPerItemP50: batches[14],
    nsPerItemP95: batches[28],
    checksum,
    model,
  };
}
export function compare(input) {
  if (input.type !== 'offline-synthetic' || !Array.isArray(input.rows) || input.rows.length !== 580)
    throw Error('Expected complete paired fixture data');
  const selected = input.rows.filter((r) => r.round === 0 && r.width === 1280);
  const keys = new Set(input.rows.map((r) => [r.width, r.round, r.challenge, r.id].join('/')));
  if (
    keys.size !== input.rows.length ||
    input.rows.some(
      (r) =>
        typeof r.positive !== 'boolean' ||
        typeof r.hidden !== 'boolean' ||
        r.features?.version !== 1 ||
        r.features.challenge !== r.challenge,
    )
  )
    throw Error('Duplicate or inconsistent feature record');
  const holdout = selected.filter((r) => r.partition === 'holdout');
  const convert = (r) => ({ x: vector(r), y: Number(r.positive) });
  const train = selected.filter((r) => r.partition === 'development').map(convert);
  const test = selected.filter((r) => r.partition === 'holdout').map(convert);
  if (
    train.length !== 124 ||
    test.length !== 21 ||
    !test.some((r) => r.y) ||
    !test.some((r) => !r.y)
  )
    throw Error('Invalid partitions');
  if ([...train, ...test].some((r) => r.x.some((v) => !Number.isFinite(v))))
    throw Error('Invalid features');
  const deterministic = (x) =>
    !!(x[0] && x[1] && x[2] && !x[3] && x[4] && x[5] && x[6] && x[7] && x[8] && !x[11]);
  const weights = [2, 2, 1, -5, 1, 0, 5, 5, 5, 0, 0, -10, -20];
  const linear = logistic(train),
    decisionTree = tree(train, 6),
    ensemble = boost(train);
  return {
    type: 'offline-synthetic-holdout',
    build: input.build,
    seed: input.seed,
    node: process.version,
    measuredAt: new Date().toISOString(),
    names,
    train: train.length,
    test: test.length,
    observedRuntime: {
      hits: holdout.filter((r) => r.positive && r.hidden).length,
      falseHides: holdout.filter((r) => !r.positive && r.hidden).length,
    },
    models: {
      deterministic: metrics(test, null, deterministic),
      weighted: metrics(test, weights, (x) => dot(weights, x) >= 0),
      logistic: metrics(test, linear, (x) => sigmoid(dot(linear, x)) >= 0.5),
      tree: metrics(test, decisionTree, (x) => predict(decisionTree, x) >= 0.5),
      boosted: metrics(
        test,
        ensemble,
        (x) =>
          ensemble.trees.reduce((s, t) => s + ensemble.rate * predict(t, x), ensemble.initial) >= 0,
      ),
    },
  };
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.info(JSON.stringify(compare(JSON.parse(readFileSync(process.argv[2], 'utf8'))), null, 2));
}

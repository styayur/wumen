import type { EnginePerformance, RuleTiming } from '@/shared/types';

const SAMPLE_LIMIT = 120;

export function percentile(samples: readonly number[], ratio: number): number {
  if (samples.length === 0) {
    return 0;
  }
  const sorted = [...samples].sort((left, right) => left - right);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(ratio * sorted.length) - 1));
  return sorted[index] ?? 0;
}

interface RuleMetric {
  samples: number[];
  runs: number;
  lastMatched: number;
}

export class EngineMetrics {
  private totalRuns = 0;
  private selectorScans = 0;
  private fullPageScans = 0;
  private incrementalNodes = 0;
  private uniqueIncrementalNodes = 0;
  private matchChecks = 0;
  private closestChecks = 0;
  private candidateChecks = 0;
  private protectChecks = 0;
  private subtreeSnapshots = 0;
  private subtreeSnapshotNodes = 0;
  private subtreeSnapshotReused = 0;
  private readonly visited = new WeakSet<Element>();
  private readonly fallbacks = new Map<string, { runs: number; durationMs: number }>();
  private legacyFallbackRuns = 0;
  private legacyFallbackMs = 0;
  private initialRuns = 0;
  private incrementalRuns = 0;
  private refreshRuns = 0;
  private readonly totalSamples: number[] = [];
  private readonly rules = new Map<string, RuleMetric>();
  private lastRunMs = 0;

  recordRun(durationMs: number): void {
    this.totalRuns += 1;
    this.lastRunMs = durationMs;
    this.push(this.totalSamples, durationMs);
  }

  recordRule(ruleId: string, durationMs: number, matched: number): void {
    let metric = this.rules.get(ruleId);
    if (!metric) {
      metric = { samples: [], runs: 0, lastMatched: 0 };
      this.rules.set(ruleId, metric);
    }
    metric.runs += 1;
    metric.lastMatched = matched;
    this.push(metric.samples, durationMs);
  }

  countScan(scope?: Element): void {
    this.selectorScans += 1;
    if (
      !scope ||
      scope === scope.ownerDocument.documentElement ||
      scope === scope.ownerDocument.body
    ) {
      this.fullPageScans += 1;
    }
  }

  countIncrementalNode(node: Element): void {
    this.incrementalNodes += 1;
    if (!this.visited.has(node)) {
      this.visited.add(node);
      this.uniqueIncrementalNodes += 1;
    }
  }

  countMatch(): void {
    this.matchChecks += 1;
  }

  countClosest(): void {
    this.closestChecks += 1;
  }

  countCandidate(count = 1): void {
    this.candidateChecks += count;
  }

  countProtect(): void {
    this.protectChecks += 1;
  }

  recordSubtreeSnapshot(nodes: number): void {
    this.subtreeSnapshots += 1;
    this.subtreeSnapshotNodes += nodes;
  }

  recordSubtreeReuse(nodes: number): void {
    this.subtreeSnapshotReused += 1;
    this.subtreeSnapshotNodes += nodes;
  }

  /** Test-only counters: raw DOM API work the engine performs per surface. */
  work() {
    return {
      selectorScans: this.selectorScans,
      fullPageScans: this.fullPageScans,
      matchChecks: this.matchChecks,
      closestChecks: this.closestChecks,
      candidateChecks: this.candidateChecks,
      protectChecks: this.protectChecks,
      subtreeSnapshots: this.subtreeSnapshots,
      subtreeSnapshotNodes: this.subtreeSnapshotNodes,
      subtreeSnapshotReused: this.subtreeSnapshotReused,
      incrementalNodes: this.incrementalNodes,
      uniqueIncrementalNodes: this.uniqueIncrementalNodes,
    };
  }

  begin(incremental: boolean): void {
    if (!this.initialRuns) this.initialRuns += 1;
    else if (incremental) this.incrementalRuns += 1;
    else this.refreshRuns += 1;
  }

  recordFallback(reason: string, durationMs: number, firstInBatch: boolean): void {
    if (firstInBatch) this.legacyFallbackRuns += 1;
    this.legacyFallbackMs += durationMs;
    const entry = this.fallbacks.get(reason) ?? { runs: 0, durationMs: 0 };
    entry.runs += 1;
    entry.durationMs += durationMs;
    this.fallbacks.set(reason, entry);
  }

  execution() {
    return {
      legacyFallbackRuns: this.legacyFallbackRuns,
      legacyFallbackMs: round(this.legacyFallbackMs),
      ruleExecution: {
        initialRuns: this.initialRuns,
        refreshRuns: this.refreshRuns,
        incrementalRuns: this.incrementalRuns,
        fullPageScans: this.fullPageScans,
        subtreeQueries: this.selectorScans - this.fullPageScans,
        incrementalNodes: this.incrementalNodes,
        uniqueIncrementalNodes: this.uniqueIncrementalNodes,
        fallbacks: [...this.fallbacks].map(([reason, { runs, durationMs }]) => ({
          reason,
          runs,
          durationMs: round(durationMs),
        })),
      },
    };
  }

  snapshot(): EnginePerformance {
    const ruleTimings: RuleTiming[] = [...this.rules.entries()]
      .map(([ruleId, metric]) => ({
        ruleId,
        runs: metric.runs,
        lastMatched: metric.lastMatched,
        lastMs: round(metric.samples[metric.samples.length - 1] ?? 0),
        p50Ms: round(percentile(metric.samples, 0.5)),
        p95Ms: round(percentile(metric.samples, 0.95)),
        maxMs: round(Math.max(0, ...metric.samples)),
      }))
      .sort((left, right) => right.p95Ms - left.p95Ms);

    return {
      totalRuns: this.totalRuns,
      selectorScans: this.selectorScans,
      lastRunMs: round(this.lastRunMs),
      p50Ms: round(percentile(this.totalSamples, 0.5)),
      p95Ms: round(percentile(this.totalSamples, 0.95)),
      maxMs: round(Math.max(0, ...this.totalSamples)),
      ruleTimings,
    };
  }

  private push(samples: number[], value: number): void {
    samples.push(value);
    if (samples.length > SAMPLE_LIMIT) {
      samples.shift();
    }
  }
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

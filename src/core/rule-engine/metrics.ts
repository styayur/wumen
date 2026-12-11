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

  countScan(): void {
    this.selectorScans += 1;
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

import type { RuleDegradation } from '@/shared/types';

/** Page-local circuit breaker. Wall time is charged only after a complete pass.
 * Candidate caps stop large inputs inside a pass without leaving partial writes.
 */
export class SafetyLimit extends Error {
  constructor(
    readonly reason: 'candidate-limit' | 'structure-drift' | 'verification-failed' | 'time-limit',
  ) {
    super(reason);
  }
}

export class FeatureBudget {
  private failure?: RuleDegradation;
  private overRuns = 0;

  constructor(
    private id: string,
    private limitMs = 16,
  ) {}

  run(work: () => boolean, rollback: () => void, report: RuleDegradation[], onError: () => void) {
    if (!this.failure) {
      const start = performance.now();
      try {
        const result = work();
        this.overRuns = performance.now() - start > this.limitMs ? this.overRuns + 1 : 0;
        if (this.overRuns < 3) return result;
        throw new SafetyLimit('time-limit');
      } catch (error) {
        const reason = error instanceof SafetyLimit ? error.reason : 'rule-error';
        this.failure = {
          ruleId: this.id,
          kind: reason.endsWith('-limit') ? 'limit' : 'safety',
          reason,
        };
        if (reason === 'rule-error') onError();
        rollback();
      }
    }
    report.push(this.failure);
    return false;
  }
}

export function boundedAdd(set: Set<Element>, node: Element) {
  set.add(node);
  if (set.size > 128) throw new SafetyLimit('candidate-limit');
}

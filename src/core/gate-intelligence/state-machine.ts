import type { GatePhase, GateTransition } from './types';

const MAX_TRANSITIONS = 24;

export class GateStateMachine {
  private current: GatePhase = 'idle';
  private readonly log: GateTransition[] = [];
  private total = 0;

  get phase(): GatePhase {
    return this.current;
  }

  get transitions(): number {
    return this.total;
  }

  get lastTransition(): string | null {
    const last = this.log[this.log.length - 1];
    return last ? `${last.from}->${last.to}` : null;
  }

  move(to: GatePhase): void {
    if (to === this.current) {
      return;
    }
    this.log.push({ from: this.current, to, at: Date.now() });
    if (this.log.length > MAX_TRANSITIONS) {
      this.log.shift();
    }
    this.total += 1;
    this.current = to;
  }

  reset(): void {
    this.current = 'idle';
    this.log.length = 0;
    this.total = 0;
  }
}

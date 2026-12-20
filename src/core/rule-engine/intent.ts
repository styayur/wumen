type Action = 'login' | 'window' | 'navigation' | 'share' | 'unknown';
type State = Action | 'automatic' | 'protected';

// Never persist targets, labels, credentials, or URLs across SPA generations.
export class PageIntent {
  private last?: { kind: Action; until: number };
  interacted = false;
  constructor(private session?: Map<string, unknown>) {
    const recent = session?.get('recent-intent') as typeof this.last;
    if (recent) this.last = recent;
  }
  record(target: Element, now: number, login = false) {
    this.interacted = true;
    const control = target.closest('a,button,[role=button],[aria-haspopup],[aria-controls]');
    const text =
      control?.getAttribute('aria-label') ?? control?.textContent?.trim().slice(0, 60) ?? '';
    const kind = login
      ? 'login'
      : /^(?:share|分享|轉發|シェア|共有)/i.test(text)
        ? 'share'
        : control?.matches('[aria-haspopup],[aria-controls]')
          ? 'window'
          : control?.matches('a[href]')
            ? 'navigation'
            : 'unknown';
    // A pointerdown followed by a synthetic click on a different node must
    // not shorten an explicit request to open a dialog.
    if (kind === 'unknown' && this.last && this.last.until > now && this.last.kind !== 'unknown')
      return;
    this.last = {
      kind,
      until:
        now +
        (kind === 'login'
          ? 15000
          : kind === 'unknown'
            ? 1400
            : kind === 'navigation'
              ? 1000
              : 5000),
    };
    this.session?.set('recent-intent', this.last);
  }
  state(now: number, restricted = false): State {
    if (restricted) return 'protected';
    if (this.last && this.last.until > now) return this.last.kind;
    return 'automatic';
  }
  protectDialog(now: number) {
    const kind = this.state(now);
    return kind !== 'automatic' && kind !== 'navigation';
  }
}

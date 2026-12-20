import { SafetyLimit } from './budget';
import type { DomLedger } from './ledger';

export type Change = readonly [element: Element, attribute: string, value: string];

const hidden = 'data-wumen-hidden';
const controls = 'header a[href],nav a[href],main video,main audio,[role="search"]';
function rendered(el: Element) {
  return el.isConnected && el.getClientRects().length > 0 && !el.closest('[inert],[hidden]');
}

// Each operation is synchronous and feature-scoped. The caller owns the
// feature budget, including disposal of any prior committed state on failure.
export function commitSurface(
  ledger: DomLedger,
  rule: string,
  content: Element,
  changes: readonly Change[],
  verify?: () => boolean,
  autoFocus?: Element | null,
) {
  if (!changes.length) return;
  const doc = content.ownerDocument;
  const win = doc.defaultView;
  const focus = doc.activeElement;
  const transient =
    !!focus &&
    focus === autoFocus &&
    focus.matches('[role="dialog"],div[role="button"]') &&
    !focus.closest('[contenteditable],form') &&
    changes.some(([el, attr]) => attr === hidden && el.contains(focus));
  const location = doc.URL;
  const invalid = () => {
    throw new SafetyLimit('verification-failed');
  };
  if (!win || !rendered(content)) invalid();
  const prepared = changes.map(([target, attr, value]) => {
    if (
      !target.isConnected ||
      target.ownerDocument !== doc ||
      (attr === hidden &&
        (target.contains(content) || (focus && target.contains(focus) && !transient))) ||
      (attr.startsWith('data-wumen-') &&
        target.hasAttribute(attr) &&
        !ledger.owns(target, attr, rule))
    )
      invalid();
    return {
      target,
      attr,
      value,
      parent: target.parentElement,
      count: target.childElementCount,
      prior: target.getAttribute(attr),
    };
  });
  // Don't force extra layout on unchanged mutation batches.
  if (prepared.every((c) => c.prior === c.value && ledger.owns(c.target, c.attr, rule))) {
    if (verify && !verify()) invalid();
    return;
  }
  const witnesses = [...doc.querySelectorAll(controls)].slice(0, 24).filter(rendered);
  const media = witnesses.filter(
    (el): el is HTMLMediaElement =>
      (el.localName === 'video' || el.localName === 'audio') && !(el as HTMLMediaElement).paused,
  );
  const root = doc.scrollingElement;
  const wasScrollable = root && root.scrollHeight > root.clientHeight;
  try {
    for (const { target, attr, value, prior } of prepared) {
      if (target.getAttribute(attr) !== prior) invalid();
      const entry = ledger.write(target, attr, value, rule);
      if (!entry) throw new SafetyLimit('verification-failed');
      if (transient && attr === hidden && target.contains(focus))
        entry.autoFocus = new WeakRef(focus);
    }
    if (
      doc.URL !== location ||
      (doc.activeElement !== focus && !(transient && doc.activeElement === doc.body)) ||
      !rendered(content) ||
      witnesses.some((el) => !rendered(el)) ||
      media.some((el) => el.paused) ||
      (wasScrollable && (!root.isConnected || root.scrollHeight <= root.clientHeight)) ||
      prepared.some(
        ({ target, attr, value, parent, count }) =>
          !target.isConnected ||
          target.parentElement !== parent ||
          target.childElementCount !== count ||
          target.getAttribute(attr) !== value ||
          !ledger.owns(target, attr, rule) ||
          (attr === hidden && win?.getComputedStyle(target).display !== 'none'),
      ) ||
      (verify && !verify())
    )
      invalid();
  } catch (error) {
    ledger.releaseRule(rule);
    throw error;
  }
}

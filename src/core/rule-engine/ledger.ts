/**
 * Explicit ownership record for every attribute Wumen writes. Restore only
 * touches attributes whose current value still equals the value Wumen wrote;
 * if the site changed them in the meantime, the site wins.
 */
export interface LedgerEntry {
  element: Element;
  attribute: string;
  ruleId: string;
  hadAttribute: boolean;
  previousValue: string | null;
  writtenValue: string;
  autoFocus?: WeakRef<Element>;
}

export interface LedgerReleaseReport {
  restored: number;
  relinquished: number;
}

export class DomLedger {
  private readonly byElement = new Map<Element, Map<string, LedgerEntry>>();
  private size = 0;

  /**
   * Writes an attribute on behalf of a rule. Returns null when the attribute is
   * already owned by someone else (the site changed it after we wrote it), in
   * which case Wumen must not clobber the new site state.
   */
  write(element: Element, attribute: string, value: string, ruleId: string): LedgerEntry | null {
    const attributes = this.byElement.get(element);
    const existing = attributes?.get(attribute);

    if (existing) {
      if (element.getAttribute(attribute) === existing.writtenValue) {
        return existing;
      }
      // The site modified the attribute while Wumen owned it. Drop ownership
      // without restoring the old value and let the site keep its new state.
      attributes?.delete(attribute);
      this.size -= 1;
      this.pruneElement(element);
      return null;
    }

    const entry: LedgerEntry = {
      element,
      attribute,
      ruleId,
      hadAttribute: element.hasAttribute(attribute),
      previousValue: element.getAttribute(attribute),
      writtenValue: value,
    };
    if (!attributes) {
      this.byElement.set(element, new Map([[attribute, entry]]));
    } else {
      attributes.set(attribute, entry);
    }
    this.size += 1;
    // Record ownership before synchronous custom element callbacks.
    try {
      element.setAttribute(attribute, value);
    } catch (error) {
      this.release(element, attribute, ruleId);
      throw error;
    }
    return entry;
  }

  owns(element: Element, attribute: string, ruleId: string): boolean {
    const entry = this.byElement.get(element)?.get(attribute);
    return entry !== undefined && entry.ruleId === ruleId;
  }

  release(element: Element, attribute: string, ruleId?: string): LedgerReleaseReport {
    const attributes = this.byElement.get(element);
    const entry = attributes?.get(attribute);
    if (!attributes || !entry) {
      return { restored: 0, relinquished: 0 };
    }
    if (ruleId !== undefined && entry.ruleId !== ruleId) {
      return { restored: 0, relinquished: 0 };
    }
    const report = this.revert(entry);
    attributes.delete(attribute);
    this.size -= 1;
    this.pruneElement(element);
    return report;
  }

  releaseElement(element: Element, ruleId?: string): LedgerReleaseReport {
    const attributes = this.byElement.get(element);
    if (!attributes) {
      return { restored: 0, relinquished: 0 };
    }
    const report: LedgerReleaseReport = { restored: 0, relinquished: 0 };
    for (const [attribute, entry] of [...attributes]) {
      if (ruleId !== undefined && entry.ruleId !== ruleId) {
        continue;
      }
      const result = this.revert(entry);
      report.restored += result.restored;
      report.relinquished += result.relinquished;
      attributes.delete(attribute);
      this.size -= 1;
    }
    this.pruneElement(element);
    return report;
  }

  releaseRule(ruleId: string): LedgerReleaseReport {
    const report: LedgerReleaseReport = { restored: 0, relinquished: 0 };
    for (const [element, attributes] of [...this.byElement]) {
      for (const [attribute, entry] of [...attributes]) {
        if (entry.ruleId !== ruleId) {
          continue;
        }
        const result = this.revert(entry);
        report.restored += result.restored;
        report.relinquished += result.relinquished;
        attributes.delete(attribute);
        this.size -= 1;
      }
      this.pruneElement(element);
    }
    return report;
  }

  releaseAll(): LedgerReleaseReport {
    const report: LedgerReleaseReport = { restored: 0, relinquished: 0 };
    for (const element of [...this.byElement.keys()]) {
      const result = this.releaseElement(element);
      report.restored += result.restored;
      report.relinquished += result.relinquished;
    }
    return report;
  }

  /**
   * Drops records for nodes that are no longer connected. Their attributes are
   * restored first so a detached node cannot return to the document with a
   * stale Wumen marker (a common SPA / virtual-list leftover).
   */
  pruneDisconnected(): void {
    for (const [element, attributes] of [...this.byElement]) {
      if (element.isConnected) {
        continue;
      }
      for (const [attribute, entry] of attributes) {
        if (element.getAttribute(attribute) !== entry.writtenValue) {
          continue;
        }
        if (entry.hadAttribute) {
          element.setAttribute(attribute, entry.previousValue ?? '');
        } else {
          element.removeAttribute(attribute);
        }
      }
      this.size -= attributes.size;
      this.byElement.delete(element);
    }
  }

  get ownedAttributes(): number {
    return this.size;
  }

  private revert(entry: LedgerEntry): LedgerReleaseReport {
    const { element, attribute } = entry;
    // A detached SPA node can be reused after this engine is disposed.
    if (element.getAttribute(attribute) !== entry.writtenValue) {
      // Another actor changed the attribute after Wumen; never overwrite it.
      return { restored: 0, relinquished: 1 };
    }
    if (entry.hadAttribute) {
      element.setAttribute(attribute, entry.previousValue ?? '');
    } else {
      element.removeAttribute(attribute);
    }
    const previousFocus = entry.autoFocus?.deref();
    const doc = entry.element.ownerDocument;
    if (
      previousFocus &&
      previousFocus.isConnected &&
      entry.element.contains(previousFocus) &&
      doc.activeElement === doc.body &&
      previousFocus instanceof HTMLElement
    ) {
      previousFocus.focus({ preventScroll: true });
    }
    return { restored: 1, relinquished: 0 };
  }

  private pruneElement(element: Element): void {
    const attributes = this.byElement.get(element);
    if (attributes && attributes.size === 0) {
      this.byElement.delete(element);
    }
  }
}

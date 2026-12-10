import { pushError, sanitizeError } from '@/core/diagnostics';
import type { FeatureFlags, Rule, RuleAction } from '@/shared/types';

const STYLE_ID = 'wumen-style';

const BASE_CSS = [
  '[data-wumen-hidden]{display:none !important}',
  '[data-wumen-copy]{-webkit-user-select:text !important;user-select:text !important}',
  'html[data-wumen-scroll],body[data-wumen-scroll]{overflow-y:auto !important}',
].join('\n');

const COPY_EVENTS = ['copy', 'cut', 'selectstart', 'dragstart'] as const;

const HIDE_ACTIONS: ReadonlySet<RuleAction> = new Set<RuleAction>([
  'hide',
  'hideBanner',
  'removeOverlay',
  'filterSponsoredContent',
]);

export interface RuleEngineOptions {
  document: Document;
  rules: readonly Rule[];
  features: FeatureFlags;
}

export interface RuleRunReport {
  ruleId: string;
  matched: number;
}

export interface ApplyReport {
  applied: number;
  matchedByRule: RuleRunReport[];
  errors: string[];
}

interface AppliedEntry {
  rule: Rule;
  elements: Set<Element>;
}

function isElement(node: unknown): node is Element {
  return Boolean(node) && (node as Node).nodeType === 1;
}

export class RuleEngine {
  private readonly doc: Document;
  private readonly rules: readonly Rule[];
  private readonly features: FeatureFlags;
  private readonly applied = new Map<string, AppliedEntry>();
  private readonly errors: string[] = [];
  private styleEl: HTMLStyleElement | null = null;
  private copyCleanup: (() => void) | null = null;
  private copySelector = '';
  private applying = false;
  private disposed = false;

  constructor(options: RuleEngineOptions) {
    this.doc = options.document;
    this.rules = options.rules;
    this.features = options.features;
  }

  isApplying(): boolean {
    return this.applying;
  }

  apply(): ApplyReport {
    if (this.disposed) {
      return { applied: 0, matchedByRule: [], errors: [] };
    }

    this.applying = true;
    let newApplied = 0;
    try {
      this.ensureStyle();
      this.pruneDetached();

      const activeRules = this.activeRules();
      this.refreshCopyGuard(activeRules);

      for (const rule of activeRules) {
        let elements: Element[];
        try {
          elements = Array.from(this.doc.querySelectorAll(rule.selector));
        } catch (error) {
          pushError(this.errors, `规则 ${rule.id} 选择器无效: ${sanitizeError(error)}`);
          continue;
        }

        for (const element of elements) {
          if (this.shouldSkip(element, rule)) {
            continue;
          }
          if (this.applyRule(element, rule)) {
            newApplied += 1;
          }
        }
      }
    } finally {
      this.applying = false;
    }

    return {
      applied: newApplied,
      matchedByRule: this.getRuleStats(),
      errors: [...this.errors],
    };
  }

  restore(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    for (const entry of this.applied.values()) {
      for (const element of entry.elements) {
        if (!isElement(element)) {
          continue;
        }
        if (HIDE_ACTIONS.has(entry.rule.action)) {
          if (element.getAttribute('data-wumen-hidden') === entry.rule.id) {
            element.removeAttribute('data-wumen-hidden');
          }
        } else if (
          entry.rule.action === 'restoreCopy' ||
          entry.rule.action === 'restoreSelection' ||
          entry.rule.action === 'restoreScroll'
        ) {
          element.removeAttribute('data-wumen-copy');
          element.removeAttribute('data-wumen-scroll');
        }
      }
    }

    // Scroll attributes are shared across rules, so clear whatever remains.
    for (const element of this.doc.querySelectorAll('[data-wumen-scroll]')) {
      element.removeAttribute('data-wumen-scroll');
    }
    for (const element of this.doc.querySelectorAll('[data-wumen-hidden]')) {
      element.removeAttribute('data-wumen-hidden');
    }
    for (const element of this.doc.querySelectorAll('[data-wumen-copy]')) {
      element.removeAttribute('data-wumen-copy');
    }

    this.copyCleanup?.();
    this.copyCleanup = null;
    this.styleEl?.remove();
    this.styleEl = null;
    this.applied.clear();
    this.errors.length = 0;
  }

  getRuleStats(): RuleRunReport[] {
    return [...this.applied.entries()]
      .map(([ruleId, entry]) => ({ ruleId, matched: entry.elements.size }))
      .filter((stat) => stat.matched > 0);
  }

  getErrors(): string[] {
    return [...this.errors];
  }

  private activeRules(): Rule[] {
    return this.rules
      .filter((rule) => this.features[rule.feature] === true && rule.confidence !== 'low')
      .sort((left, right) => right.priority - left.priority);
  }

  private ensureStyle(): void {
    const existing = this.doc.getElementById(STYLE_ID);
    if (existing) {
      this.styleEl = existing as HTMLStyleElement;
    } else {
      const style = this.doc.createElement('style');
      style.id = STYLE_ID;
      this.styleEl = style;
      const parent = this.doc.head ?? this.doc.documentElement;
      parent.appendChild(style);
    }
    this.styleEl.textContent = BASE_CSS;
  }

  private pruneDetached(): void {
    for (const entry of this.applied.values()) {
      for (const element of entry.elements) {
        if (!element.isConnected) {
          entry.elements.delete(element);
        }
      }
    }
    for (const [ruleId, entry] of this.applied) {
      if (entry.elements.size === 0) {
        this.applied.delete(ruleId);
      }
    }
  }

  private shouldSkip(element: Element, rule: Rule): boolean {
    if (element === this.doc.documentElement || element === this.doc.body) {
      return true;
    }

    for (const exception of rule.exceptions ?? []) {
      try {
        if (element.matches(exception)) {
          return true;
        }
      } catch (error) {
        pushError(this.errors, `规则 ${rule.id} 例外选择器无效: ${sanitizeError(error)}`);
      }
    }

    const entry = this.applied.get(rule.id);
    if (entry?.elements.has(element)) {
      return true;
    }

    return element.hasAttribute('data-wumen-hidden') && HIDE_ACTIONS.has(rule.action);
  }

  private applyRule(element: Element, rule: Rule): boolean {
    if (rule.action === 'filterSponsoredContent') {
      const patterns = rule.textPatterns ?? [];
      if (patterns.length > 0) {
        const text = (element.textContent ?? '').toLowerCase();
        const matched = patterns.some((pattern) => text.includes(pattern.toLowerCase()));
        if (!matched) {
          return false;
        }
      }
    }

    if (HIDE_ACTIONS.has(rule.action)) {
      element.setAttribute('data-wumen-hidden', rule.id);
      if (rule.action === 'removeOverlay' || rule.unlockScroll) {
        this.unlockScroll();
      }
    } else if (rule.action === 'restoreCopy' || rule.action === 'restoreSelection') {
      element.setAttribute('data-wumen-copy', '');
    } else if (rule.action === 'restoreScroll') {
      this.unlockScroll();
    }

    let entry = this.applied.get(rule.id);
    if (!entry) {
      entry = { rule, elements: new Set() };
      this.applied.set(rule.id, entry);
    }
    entry.elements.add(element);
    return true;
  }

  private unlockScroll(): void {
    const targets = [this.doc.documentElement, this.doc.body].filter(
      (element): element is HTMLElement => Boolean(element),
    );
    for (const element of targets) {
      element.setAttribute('data-wumen-scroll', '');
    }
  }

  private refreshCopyGuard(rules: Rule[]): void {
    const selectors = rules
      .filter((rule) => rule.action === 'restoreCopy' || rule.action === 'restoreSelection')
      .map((rule) => rule.selector);

    const selector = selectors.join(',');
    if (selector === this.copySelector) {
      return;
    }

    this.copyCleanup?.();
    this.copyCleanup = null;
    this.copySelector = selector;

    if (!selector) {
      return;
    }

    const view = this.doc.defaultView;
    if (!view) {
      return;
    }

    const handler = (event: Event): void => {
      const target = event.target;
      if (!isElement(target)) {
        return;
      }
      try {
        if (target.closest(this.copySelector)) {
          event.stopImmediatePropagation();
        }
      } catch {
        // Invalid selectors are reported during apply and simply ignored here.
      }
    };

    for (const type of COPY_EVENTS) {
      view.addEventListener(type, handler, true);
    }

    this.copyCleanup = () => {
      for (const type of COPY_EVENTS) {
        view.removeEventListener(type, handler, true);
      }
    };
  }
}

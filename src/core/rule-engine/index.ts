import { protectsNative, nativeLogin } from '../native-controls';
import { CompanyInvitations } from './invitations';
import { PageIntent } from './intent';
import { rail } from '../rule-spec/rail';
import { FeatureBudget } from './budget';
import type { MutationBatch } from '@/core/observation';
import { adaptLegacyRule, isBilibiliProceduralHideRule, type RuleSpec } from '@/core/rule-spec';
import { compilePlan, matchesPredicate, MutationTargets, type DomPlan } from './plan';
import { pushError, sanitizeError } from '@/core/diagnostics';
import type { ResourceScope } from '@/core/runtime';
import type {
  EnginePerformance,
  FeatureFlags,
  Rule,
  RuleAction,
  RuleDegradation,
  SiteDefinition,
} from '@/shared/types';
import { StaticPromotions, staticCss } from './static-promotions';
import { AUTH_ACTION, SocialPrompts } from './prompts';
import { DomLedger } from './ledger';
import { EngineMetrics } from './metrics';

const STYLE_ID = 'wumen-style';
const OWNER_ATTR = 'data-wumen-owner';
const SCROLL_RULE_ID = 'wumen-scroll-lock';
const LOGIN_INTENT_MS = 15_000;
const MAX_DEGRADATIONS = 8;

/**
 * Styles are scoped to one engine instance through the attribute VALUES it
 * writes: the instance id lives inside `data-wumen-hidden`/`data-wumen-copy`/
 * `data-wumen-scroll` values, so a site (or another Wumen instance) using the
 * same attribute names is never affected by this stylesheet.
 */
function scopedBaseCss(instanceId: string): string {
  return [
    staticCss(instanceId),
    `[data-wumen-hidden^="${instanceId}:"]{display:none !important}`,
    `[data-wumen-copy="${instanceId}"]{-webkit-user-select:text !important;user-select:text !important}`,
    `html[data-wumen-scroll="${instanceId}"],body[data-wumen-scroll="${instanceId}"]{overflow-y:auto !important}`,
  ].join('\n');
}

const COPY_EVENTS = ['copy', 'cut', 'selectstart', 'dragstart'] as const;

const HIDE_ACTIONS: ReadonlySet<RuleAction> = new Set<RuleAction>([
  'hide',
  'hideBanner',
  'removeOverlay',
  'filterSponsoredContent',
]);

const LOGIN_CLASS = /login|signin|sign-in|passport|signflow|auth/i;
const LOGIN_TEXT = /登录|登入|注册|扫码|密码|手机号|sign\s?in|log\s?in/i;
const MASK_CLASS = /mask|backdrop|overlay|shade|cover|layer/i;
const LOGIN_TRIGGER_TEXT = /登录|登入|注册|扫码|log\s?in|sign\s?in/i;
const LOGIN_TRIGGER_SELECTOR = 'button, a, [role="button"], [class*="login"], [class*="signin"]';
/**
 * Ancestor containers that mark a focused input as part of a login interface.
 * Deliberately excludes generic text matching: a header that merely contains a
 * 登录 button must not turn its search box into a login context. `auth` alone
 * is excluded too, or `.AuthorInfo` would qualify.
 */
const LOGIN_CONTAINER_CLASS = /login|sign[-_]?in|signflow|passport/i;
/** How many ancestors above a focused input the class heuristic inspects. */
const LOGIN_CONTEXT_DEPTH = 4;
const EPHEMERAL_ATTRS = new Set(['class', 'id', 'hidden', 'aria-hidden']);

interface LoginIntent {
  until: number;
  /** null = the user deliberately opened login, protect every login surface. */
  root: Element | null;
}

let instanceCounter = 0;

export interface RuleEngineOptions {
  document: Document;
  rules?: readonly Rule[];
  specs?: readonly RuleSpec[];
  url?: string;
  session?: Map<string, unknown>;
  scheduleContinuation?: () => void;
  intentChanged?: () => void;
  features: FeatureFlags;
  site?: SiteDefinition;
  scope?: ResourceScope;
  allows?: (feature: Rule['feature']) => boolean;
  protects?: (element: Element) => boolean;
}

export interface RuleRunReport {
  ruleId: string;
  matched: number;
}

export interface ApplyReport {
  applied: number;
  matchedByRule: RuleRunReport[];
  errors: string[];
  degradations: RuleDegradation[];
}

interface AppliedEntry {
  rule: DomPlan;
  elements: Set<Element>;
}

function isElement(node: unknown): node is Element {
  return Boolean(node) && (node as Node).nodeType === 1;
}

export class RuleEngine {
  readonly instanceId: string;
  private readonly doc: Document;
  private readonly rules: readonly DomPlan[];
  readonly observedAttributes: string[];
  private readonly scheduleContinuation?: () => void;
  private readonly intentChanged?: () => void;
  private readonly deferred = new Map<DomPlan, Element[]>();
  private readonly enabled = new Set<DomPlan>();
  private readonly features: FeatureFlags;
  private readonly site: SiteDefinition | null;
  private readonly scope: ResourceScope | undefined;
  private readonly allows: NonNullable<RuleEngineOptions['allows']>;
  private readonly protects: NonNullable<RuleEngineOptions['protects']>;
  private readonly ledger = new DomLedger();
  private readonly metrics = new EngineMetrics();
  private readonly applied = new Map<DomPlan, AppliedEntry>();
  private readonly errors: string[] = [];
  private readonly errorSet = new Set<string>();
  private degradations: RuleDegradation[] = [];
  private styleEl: HTMLStyleElement | null = null;
  private copyCleanup: (() => void) | null = null;
  private intentCleanup: (() => void) | null = null;
  private readonly intent: PageIntent;
  private copySelector = '';
  private applying = false;
  private disposed = false;
  private loginIntent: LoginIntent | null = null;
  private loginModalPresent: boolean | null = null;
  private unlockRequested = false;
  private forceUnlock = false;
  private readonly company?: CompanyInvitations;
  private readonly socialBudget = new FeatureBudget('social-prompt');
  private readonly staticBudget = new FeatureBudget('static-promotion', rail.budgetMs);
  private readonly prompts?: SocialPrompts;
  private readonly promotions?: StaticPromotions;
  private readonly session?: Map<string, unknown>;
  private readonly url: string;
  private readonly baseCss: string;

  constructor(options: RuleEngineOptions) {
    this.doc = options.document;
    const specs = [...(options.specs ?? [])];
    // Older direct callers can still submit Rules. The adapter already
    // validated its registry, so production execution uses those specs as-is.
    for (const rule of options.rules ?? []) {
      try {
        specs.push(adaptLegacyRule(rule, { document: this.doc }));
      } catch (error) {
        this.reportError(`规则 ${rule.id} 选择器无效: ${sanitizeError(error)}`);
      }
    }
    this.rules = specs.flatMap((spec) =>
      isBilibiliProceduralHideRule(spec) ? [] : [compilePlan(spec)],
    );
    this.observedAttributes = [...new Set(this.rules.flatMap((rule) => rule.attributes))];
    this.scheduleContinuation = options.scheduleContinuation;
    this.intentChanged = options.intentChanged;
    this.features = options.features;
    this.site = options.site ?? null;
    this.scope = options.scope;
    this.allows = options.allows ?? (() => true);
    this.protects = options.protects ?? (() => false);
    instanceCounter += 1;
    this.instanceId = `w${instanceCounter.toString(36)}-${Date.now().toString(36)}`;
    this.baseCss = scopedBaseCss(this.instanceId);
    this.url = options.url ?? this.doc.URL;
    this.session = options.session;
    this.intent = new PageIntent(this.session);
    const until = this.session?.get('login-until');
    if (typeof until === 'number' && this.now() < until) this.loginIntent = { until, root: null };
    if (this.site) {
      this.promotions = new StaticPromotions(
        this.doc,
        this.site,
        this.ledger,
        this.instanceId,
        this.features,
        this.allows,
        this.protects,
      );
      this.observedAttributes.push(
        'href',
        'role',
        'tabindex',
        'aria-haspopup',
        'aria-controls',
        'type',
        'src',
        'aria-label',
        'data-testid',
        'data-test-id',
        'data-promoted',
        'data-sitekey',
        'inert',
        'contenteditable',
        'lang',
      );
    }
    if (this.site?.id === 'linkedin') {
      this.company = new CompanyInvitations();
      this.observedAttributes.push('title', 'autocomplete');
    }
    if (this.site?.semanticPrompts) {
      this.prompts = new SocialPrompts(
        this.doc,
        this.site,
        this.ledger,
        this.instanceId,
        this.features,
      );
      this.observedAttributes.push('aria-modal', 'open', 'bundlename');
    }
    // Intent listeners attach at construction: a user can start typing into a
    // login form, or click a login trigger, before the first apply() runs, and
    // that signal must still protect the surface.
    this.ensureIntentListeners();
  }

  isApplying(): boolean {
    return this.applying;
  }

  getInstanceId(): string {
    return this.instanceId;
  }

  getOwnedAttributeCount(): number {
    return this.ledger.ownedAttributes + (this.company?.entries ?? 0);
  }

  /** Registered event listeners (copy guard + login intent), for diagnostics. */
  getListenerCount(): number {
    return (this.copyCleanup ? COPY_EVENTS.length : 0) + (this.intentCleanup ? 4 : 0);
  }

  getExecutionMetrics() {
    return this.metrics.execution();
  }

  /** Test-only work counters for the W-26 performance audit. */
  getWorkCounters() {
    return this.metrics.work();
  }

  apply(batch?: MutationBatch, gateChanged = false): ApplyReport {
    if (this.disposed) {
      return { applied: 0, matchedByRule: [], errors: [], degradations: [] };
    }

    const startedAt = this.now();
    this.metrics.begin(!!batch);
    const changes = batch ? new MutationTargets(batch) : null;
    let firstFallback = true;
    this.applying = true;
    this.loginModalPresent = null;
    this.unlockRequested = false;
    this.forceUnlock = false;
    let newApplied = 0;
    const runDegradations: RuleDegradation[] = [];

    try {
      this.ensureIntentListeners();
      this.ensureStyle();
      if (!batch || batch.removed.length) this.ledger.pruneDisconnected();
      const activeRules = this.activeRules();
      for (const previous of this.enabled) {
        if (activeRules.includes(previous)) continue;
        this.enabled.delete(previous);
        this.deferred.delete(previous);
        this.revalidate(previous, null, false);
      }
      this.refreshCopyGuard(activeRules);

      // Release obsolete ownership before applying by priority. A recycled card
      // can change from one rule to another in the same mutation batch.
      const prepared = activeRules.map((rule) => {
        const started = this.now();
        const fallback =
          changes &&
          (rule.fallback ??
            (gateChanged ? 'gate-transition' : !this.enabled.has(rule) ? 'feature-enabled' : null));
        const targets = fallback ? null : changes;
        this.enabled.add(rule);
        const eligible = this.guardContextPresent(rule);
        this.revalidate(rule, targets, eligible);
        return { rule, fallback, targets, eligible, validationMs: this.now() - started };
      });
      for (const { rule, fallback, targets, eligible, validationMs } of prepared) {
        const ruleStartedAt = this.now();
        let matched = 0;
        try {
          if (eligible) matched = this.applyRule(rule, runDegradations, targets);
          else this.deferred.delete(rule);
          newApplied += matched;
        } finally {
          const duration = validationMs + this.now() - ruleStartedAt;
          if (fallback) {
            this.metrics.recordFallback(fallback, duration, firstFallback);
            firstFallback = false;
          }
          this.metrics.recordRule(rule.id, duration, matched);
        }
      }

      // Derive scroll ownership from surviving overlays on every pass. An
      // unrelated feed append must not relock the page or prolong a stale lock.
      for (const { rule, elements } of this.applied.values()) {
        if (!elements.size) continue;
        if (rule.action.action === 'restoreScroll' || rule.action.unlockScroll) {
          this.unlockRequested = true;
          this.forceUnlock ||=
            rule.action.action === 'removeOverlay' || rule.action.action === 'restoreScroll';
        }
      }
      if (this.deferred.size) this.scheduleContinuation?.();

      const intent = this.hasActiveLoginIntent();
      const explicitDialog = intent || this.intent.protectDialog(this.now());
      const { prompts, promotions } = this;
      const login = nativeLogin(this.doc);
      if (
        prompts &&
        this.socialBudget.run(
          () => prompts.apply(batch, explicitDialog, this.url, this.intent.interacted, login),
          () => prompts.dispose(),
          runDegradations,
          () => this.reportError('social-prompt: rule-error'),
        )
      )
        this.forceUnlock = this.unlockRequested = true;
      if (promotions)
        this.staticBudget.run(
          () => {
            promotions.apply(batch, intent, this.url, login);
            return false;
          },
          () => promotions.dispose(),
          runDegradations,
          () => this.reportError('static-promotion: rule-error'),
        );

      if (
        this.company?.apply(
          this.doc,
          this.instanceId,
          this.url,
          this.features,
          this.allows,
          explicitDialog,
          runDegradations,
          () => this.reportError('company-invitation: rule-error'),
        )
      )
        this.forceUnlock = this.unlockRequested = true;
      this.syncScroll();
    } finally {
      this.applying = false;
    }

    this.degradations = runDegradations.slice(0, MAX_DEGRADATIONS);
    this.metrics.recordRun(this.now() - startedAt);

    return {
      applied: newApplied,
      matchedByRule: this.ruleStats(false),
      errors: [...this.errors],
      degradations: [...this.degradations],
    };
  }

  restore(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    this.ledger.releaseAll();
    this.promotions?.dispose();
    this.prompts?.dispose();
    this.company?.dispose();
    this.applied.clear();
    this.deferred.clear();
    this.enabled.clear();

    this.copyCleanup?.();
    this.copyCleanup = null;
    this.copySelector = '';
    this.intentCleanup?.();
    this.intentCleanup = null;
    this.loginIntent = null;

    if (this.styleEl && this.styleEl.getAttribute(OWNER_ATTR) === this.instanceId) {
      this.styleEl.remove();
    }
    this.styleEl = null;
    this.errors.length = 0;
    this.errorSet.clear();
    this.degradations = [];
  }

  getRuleStats(): RuleRunReport[] {
    return this.disposed
      ? []
      : [
          ...this.ruleStats(true),
          ...(this.company?.getStats() ?? []),
          ...(this.prompts?.getStats() ?? []),
          ...(this.promotions?.getStats() ?? []),
        ];
  }

  private ruleStats(verify: boolean): RuleRunReport[] {
    return [...this.applied.values()]
      .map(({ rule, elements }) => ({
        ruleId: rule.id,
        matched: verify
          ? [...elements].filter((element) => element.isConnected && this.ownsAction(element, rule))
              .length
          : elements.size,
      }))
      .filter((stat) => stat.matched > 0);
  }

  getErrors(): string[] {
    return [...this.errors];
  }

  getDegradations(): RuleDegradation[] {
    return [...this.degradations];
  }

  /** A deliberate login interaction is active; gate actions must stand down. */
  hasActiveLoginIntent(): boolean {
    const intent = this.loginIntent;
    return (
      intent !== null &&
      (intent.root === null || intent.root.isConnected) &&
      this.now() < intent.until
    );
  }

  getPerformance(): EnginePerformance {
    return this.metrics.snapshot();
  }

  private now(): number {
    return this.doc.defaultView?.performance?.now() ?? Date.now();
  }

  private activeRules(): DomPlan[] {
    return this.rules
      .filter(
        (rule) =>
          this.features[rule.featureId] === true &&
          rule.confidence !== 'low' &&
          this.allows(rule.featureId),
      )
      .sort((left, right) => right.priority - left.priority);
  }

  private applyRule(
    rule: DomPlan,
    degradations: RuleDegradation[],
    changes: MutationTargets | null,
  ): number {
    const deferred = this.deferred.get(rule) ?? [];
    this.deferred.delete(rule);
    let elements: Element[];
    try {
      if (changes) elements = changes.candidates(rule, this.metrics, deferred);
      else {
        this.metrics.countScan();
        elements = Array.from(this.doc.querySelectorAll(rule.match.selector));
        this.metrics.countCandidate(elements.length);
      }
    } catch (error) {
      this.reportError(`规则 ${rule.id} 选择器无效: ${sanitizeError(error)}`);
      return 0;
    }

    if (elements.length === 0) {
      return 0;
    }

    // Count only candidates this rule may actually touch this run. Elements
    // that are protected, excluded, already processed or owned elsewhere are
    // not anomalies.
    const pending = elements.filter((element) => !this.shouldSkip(element, rule));
    if (pending.length === 0) {
      return 0;
    }

    const maxMatches = rule.guard?.maxMatches;
    let batch = pending;
    if (maxMatches !== undefined && pending.length > maxMatches) {
      // Process a bounded batch and let later observer runs continue. A rare
      // page-wide match is a safety downgrade, not a runtime error.
      batch = pending.slice(0, maxMatches);
      this.deferred.set(rule, pending.slice(maxMatches));
      degradations.push({
        ruleId: rule.id,
        kind: 'limit',
        reason: `matched-too-many: ${pending.length} effective > ${maxMatches}, processed ${maxMatches}`,
      });
    }

    let applied = 0;
    for (const element of batch) {
      if (this.applyToElement(element, rule)) {
        applied += 1;
      }
    }
    return applied;
  }

  private guardContextPresent(rule: DomPlan): boolean {
    const requireAny = rule.guard?.requireAny;
    if (!requireAny || requireAny.length === 0) {
      return true;
    }
    for (const selector of requireAny) {
      try {
        this.metrics.countScan();
        if (this.doc.querySelector(selector)) {
          return true;
        }
      } catch (error) {
        this.reportError(`规则 ${rule.id} 证据选择器无效: ${sanitizeError(error)}`);
      }
    }
    // Evidence is absent: skip silently. A clean page is not a failure.
    return false;
  }

  private shouldSkip(element: Element, rule: DomPlan): boolean {
    if (element === this.doc.documentElement || element === this.doc.body) {
      return true;
    }

    if (
      this.applied.get(rule)?.elements.has(element) ||
      !matchesPredicate(element, rule, this.metrics)
    )
      return true;
    for (const exception of rule.match.exceptions ?? []) {
      try {
        this.metrics.countMatch();
        if (element.matches(exception)) {
          return true;
        }
      } catch (error) {
        this.reportError(`规则 ${rule.id} 例外选择器无效: ${sanitizeError(error)}`);
      }
    }

    if (HIDE_ACTIONS.has(rule.action.action) && this.isProtected(element, rule)) {
      return true;
    }

    if (
      rule.featureId === 'login-wall' &&
      (this.hasLoginIntentFor(element) || this.hasFocusedInput(element))
    ) {
      return true;
    }

    if (
      rule.featureId === 'login-wall' &&
      this.isMaskLike(element) &&
      !this.documentHasLoginModal()
    )
      return true;
    if (rule.guard?.requireLoginSignal && !this.hasLoginEvidence(element)) {
      return true;
    }

    if (HIDE_ACTIONS.has(rule.action.action)) {
      // Never touch a hidden marker we do not own; it may belong to the site
      // or to another Wumen instance.
      const owned = this.ledger.owns(element, 'data-wumen-hidden', rule.id);
      if (element.hasAttribute('data-wumen-hidden') && !owned) {
        return true;
      }
    }

    if (rule.action.action === 'restoreCopy' || rule.action.action === 'restoreSelection') {
      const owned = this.ledger.owns(element, 'data-wumen-copy', rule.id);
      if (element.hasAttribute('data-wumen-copy') && !owned) {
        return true;
      }
    }

    return false;
  }

  private isProtected(element: Element, rule: DomPlan): boolean {
    this.metrics.countProtect();
    this.metrics.countScan(element);
    if (this.protects(element) || protectsNative(element, rule.featureId === 'login-wall')) {
      return true;
    }

    const protect = rule.guard?.protect;
    if (!protect || protect.length === 0) {
      return false;
    }
    const selector = protect.join(',');
    try {
      this.metrics.countMatch();
      if (element.matches(selector)) return true;
      this.metrics.countScan(element);
      return element.querySelector(selector) !== null;
    } catch (error) {
      this.reportError(`规则 ${rule.id} 保护选择器无效: ${sanitizeError(error)}`);
      return true;
    }
  }

  private hasLoginEvidence(element: Element): boolean {
    if (this.looksLikeLogin(element) || this.containsLoginModal(element)) {
      return true;
    }
    if (this.isMaskLike(element) && this.documentHasLoginModal()) {
      return true;
    }
    return false;
  }

  /**
   * A generic wrapper is only login evidence when the login dialog is inside
   * it. A page-wide login modal must not taint unrelated image/comment modals.
   */
  private containsLoginModal(element: Element): boolean {
    if (!this.site) {
      return false;
    }
    return this.site.loginSelectors.some((selector) => {
      try {
        this.metrics.countScan(element);
        return Array.from(element.querySelectorAll(selector)).some((candidate) =>
          this.looksLikeLogin(candidate),
        );
      } catch {
        return false;
      }
    });
  }

  private looksLikeLogin(element: Element): boolean {
    const identity = `${element.id} ${element.getAttribute('class') ?? ''}`;
    if (LOGIN_CLASS.test(identity)) {
      return true;
    }
    const text = (element.textContent ?? '').replace(/\s+/g, ' ').slice(0, 400);
    return text.length > 1 && LOGIN_TEXT.test(text);
  }

  private isMaskLike(element: Element): boolean {
    const identity = `${element.id} ${element.getAttribute('class') ?? ''}`;
    return MASK_CLASS.test(identity);
  }

  private documentHasLoginModal(): boolean {
    if (this.loginModalPresent !== null) {
      return this.loginModalPresent;
    }
    // Only a login surface handled by a removeOverlay rule proves a modal is
    // present. Banners (.LoginGuide) also appear in loginSelectors because the
    // intent window must protect them, but a banner alone must not keep a
    // page-wide mask hidden.
    this.loginModalPresent = this.activeRules().some((rule) => {
      if (rule.featureId !== 'login-wall' || rule.action.action !== 'removeOverlay') {
        return false;
      }
      try {
        this.metrics.countScan();
        return Array.from(this.doc.querySelectorAll(rule.match.selector)).some(
          (candidate) =>
            this.looksLikeLogin(candidate) &&
            !this.isProtected(candidate, rule) &&
            !this.isMaskLike(candidate),
        );
      } catch {
        return false;
      }
    });
    return this.loginModalPresent;
  }

  private hasFocusedInput(element: Element): boolean {
    const active = this.doc.activeElement;
    if (!active || active === this.doc.body || !element.contains(active)) {
      return false;
    }
    return this.isLoginInputElement(active);
  }

  private isLoginInputElement(node: Node): boolean {
    if (node.nodeType !== 1) {
      return false;
    }
    const element = node as Element;
    return (
      element.tagName === 'INPUT' ||
      element.tagName === 'TEXTAREA' ||
      (element as HTMLElement).isContentEditable === true
    );
  }

  /**
   * Typing only arms the login window when the input belongs to a login
   * interface (site-declared container, login-looking form, or a password
   * field). Search boxes and comment fields never arm it.
   */
  private loginContextAncestor(input: Element): Element | null {
    for (const selector of this.site?.loginSelectors ?? []) {
      try {
        this.metrics.countClosest();
        const hit = input.closest(selector);
        if (hit) {
          return hit;
        }
      } catch {
        // Invalid selectors are reported when rules run.
      }
    }

    this.metrics.countClosest();
    const form = input.closest('form');
    if (form && this.looksLikeLogin(form)) {
      return form;
    }

    let node: Element | null = input.parentElement;
    for (
      let depth = 0;
      node && depth < LOGIN_CONTEXT_DEPTH;
      node = node.parentElement, depth += 1
    ) {
      const identity = `${node.id} ${node.getAttribute('class') ?? ''}`;
      if (LOGIN_CONTAINER_CLASS.test(identity)) {
        return node;
      }
    }
    return null;
  }

  private extendPageLevelIntent(): boolean {
    const intent = this.loginIntent;
    if (intent && intent.root === null && this.now() < intent.until) {
      intent.until = this.now() + LOGIN_INTENT_MS;
      return true;
    }
    return false;
  }

  /**
   * True when an active login window covers this element: a deliberate click
   * protects every login surface, while a typing window only protects the
   * login interface the user is actually interacting with.
   */
  private hasLoginIntentFor(element: Element): boolean {
    const intent = this.loginIntent;
    if (!intent || this.now() >= intent.until) {
      return false;
    }
    if (intent.root === null) {
      return true;
    }
    return (
      intent.root.isConnected && (intent.root.contains(element) || element.contains(intent.root))
    );
  }

  private applyToElement(element: Element, rule: DomPlan): boolean {
    let entry = this.applied.get(rule);
    if (!entry) {
      entry = { rule, elements: new Set() };
      this.applied.set(rule, entry);
    }
    if (entry.elements.has(element)) {
      return false;
    }

    if (HIDE_ACTIONS.has(rule.action.action)) {
      const ledgerEntry = this.ledger.write(
        element,
        'data-wumen-hidden',
        `${this.instanceId}:${rule.id}`,
        rule.id,
      );
      if (!ledgerEntry) {
        return false;
      }
    } else if (rule.action.action === 'restoreCopy' || rule.action.action === 'restoreSelection') {
      const ledgerEntry = this.ledger.write(element, 'data-wumen-copy', this.instanceId, rule.id);
      if (!ledgerEntry) {
        return false;
      }
    }

    entry.elements.add(element);
    return true;
  }

  private revalidate(rule: DomPlan, changes: MutationTargets | null, eligible: boolean): void {
    const entry = this.applied.get(rule);
    if (!entry) return;
    const affected =
      changes && eligible ? changes.affected(rule, entry.elements, this.metrics) : entry.elements;
    for (const element of affected) {
      if (eligible && element.isConnected && this.elementStillMatches(element, rule)) continue;
      this.ledger.releaseElement(element, rule.id);
      entry.elements.delete(element);
    }
    if (!entry.elements.size) this.applied.delete(rule);
  }

  private ownsAction(element: Element, rule: DomPlan): boolean {
    if (HIDE_ACTIONS.has(rule.action.action))
      return element.getAttribute('data-wumen-hidden') === `${this.instanceId}:${rule.id}`;
    if (rule.action.action === 'restoreCopy' || rule.action.action === 'restoreSelection')
      return element.getAttribute('data-wumen-copy') === this.instanceId;
    return true;
  }

  private elementStillMatches(element: Element, rule: DomPlan): boolean {
    if (!this.ownsAction(element, rule)) return false;
    try {
      if (!element.matches(rule.match.selector)) {
        return false;
      }
    } catch {
      return false;
    }

    for (const exception of rule.match.exceptions ?? []) {
      try {
        if (element.matches(exception)) {
          return false;
        }
      } catch {
        return false;
      }
    }

    if (HIDE_ACTIONS.has(rule.action.action) && this.isProtected(element, rule)) {
      return false;
    }

    if (
      rule.featureId === 'login-wall' &&
      (this.hasLoginIntentFor(element) || this.hasFocusedInput(element))
    ) {
      return false;
    }

    if (
      rule.featureId === 'login-wall' &&
      this.isMaskLike(element) &&
      !this.documentHasLoginModal()
    )
      return false;
    if (rule.guard?.requireLoginSignal && !this.hasLoginEvidence(element)) {
      return false;
    }

    return matchesPredicate(element, rule, this.metrics);
  }

  private syncScroll(): void {
    if (this.disposed) {
      return;
    }
    const targets = [this.doc.documentElement, this.doc.body].filter(
      (element): element is HTMLElement => Boolean(element),
    );

    const shouldUnlock = this.unlockRequested && (this.forceUnlock || this.scrollState() !== false);

    for (const element of targets) {
      if (shouldUnlock) {
        // A pre-existing site-owned marker is never overwritten; the unlock
        // simply does not apply to that element.
        const owned = this.ledger.owns(element, 'data-wumen-scroll', SCROLL_RULE_ID);
        if (element.hasAttribute('data-wumen-scroll') && !owned) {
          continue;
        }
        this.ledger.write(element, 'data-wumen-scroll', this.instanceId, SCROLL_RULE_ID);
      } else {
        this.ledger.release(element, 'data-wumen-scroll', SCROLL_RULE_ID);
      }
    }
  }

  /** true = locked, false = known not locked, null = cannot determine. */
  private scrollState(): boolean | null {
    const view = this.doc.defaultView;
    const targets = [this.doc.documentElement, this.doc.body].filter(
      (element): element is HTMLElement => Boolean(element),
    );
    let known = false;
    for (const element of targets) {
      const inline = `${element.style?.overflowY ?? ''} ${element.style?.overflow ?? ''}`.trim();
      if (inline) {
        known = true;
        if (inline.includes('hidden') || inline.includes('clip')) {
          return true;
        }
      }
      if (!view) {
        continue;
      }
      const computed = view.getComputedStyle(element);
      const value = `${computed.overflowY ?? ''} ${computed.overflow ?? ''}`.trim();
      if (!value) {
        continue;
      }
      known = true;
      if (value.includes('hidden') || value.includes('clip')) {
        return true;
      }
    }
    return known ? false : null;
  }

  private ensureStyle(): void {
    if (this.styleEl && this.styleEl.isConnected) {
      if (this.styleEl.textContent !== this.baseCss) {
        this.styleEl.textContent = this.baseCss;
      }
      return;
    }
    this.styleEl = null;

    const existing = this.doc.getElementById(STYLE_ID);
    if (existing && existing.getAttribute(OWNER_ATTR) === this.instanceId) {
      this.styleEl = existing as HTMLStyleElement;
      if (this.styleEl.textContent !== this.baseCss) {
        this.styleEl.textContent = this.baseCss;
      }
      return;
    }

    const style = this.doc.createElement('style');
    style.setAttribute(OWNER_ATTR, this.instanceId);
    // A foreign node already owns the canonical id: leave it alone and use a
    // private id so both stylesheets can coexist.
    style.id = existing ? `${STYLE_ID}-${this.instanceId}` : STYLE_ID;
    style.textContent = this.baseCss;
    const parent = this.doc.head ?? this.doc.documentElement;
    if (!parent) return;
    parent.appendChild(style);
    this.styleEl = style;
  }

  private refreshCopyGuard(rules: DomPlan[]): void {
    const selectors = rules
      .filter(
        (rule) => rule.action.action === 'restoreCopy' || rule.action.action === 'restoreSelection',
      )
      .map((rule) => rule.match.selector);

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
      // Only intercept events inside nodes this engine actually restored.
      // Site-owned data-wumen-copy markers and unrelated targets stay native.
      try {
        this.metrics.countClosest();
        if (!target.closest(`[data-wumen-copy="${this.instanceId}"]`)) {
          return;
        }
        event.stopImmediatePropagation();
      } catch {
        // The instance-scoped selector is always valid; ignore defensively.
      }
    };

    const releases = COPY_EVENTS.map((type) => this.listen(view, type, handler));
    this.copyCleanup = () => releases.forEach((release) => release());
  }

  private ensureIntentListeners(): void {
    if (this.intentCleanup) {
      return;
    }
    const view = this.doc.defaultView;
    if (!view) {
      return;
    }

    const markIntent = (event: Event): void => {
      const target = event.target;
      if (!isElement(target)) {
        return;
      }
      this.intent.record(target, this.now());
      let trigger: Element | null = null;
      try {
        this.metrics.countClosest();
        trigger = target.closest(LOGIN_TRIGGER_SELECTOR);
      } catch {
        trigger = null;
      }
      // A click on the close icon can bubble through a whole panel whose
      // text contains login prompts. It is not a request to open another one.
      this.metrics.countClosest();
      if (
        !trigger ||
        target.closest('[id^="login-full-panel-"]') ||
        (!trigger.matches('button,a,[role="button"]') && trigger.querySelector('form,input'))
      ) {
        return;
      }
      const text = (trigger.textContent ?? '').replace(/\s+/g, ' ').slice(0, 40);
      if (
        LOGIN_TRIGGER_TEXT.test(text) ||
        AUTH_ACTION.test(trigger.getAttribute('aria-label')?.trim() || text.trim()) ||
        trigger.matches('a[href*="/login"],a[href*="/signin"]')
      ) {
        // The user deliberately opened login: keep every login surface intact
        // for the window, including the one that is about to appear.
        this.loginIntent = { until: this.now() + LOGIN_INTENT_MS, root: null };
        this.intent.record(target, this.now(), true);
        this.session?.set('login-until', this.loginIntent.until);
        this.intentChanged?.();
      }
    };

    const markTyping = (event: Event): void => {
      const target = event.target;
      if (!isElement(target) || !this.isLoginInputElement(target)) {
        return;
      }
      if (this.extendPageLevelIntent()) {
        return;
      }
      const root = this.loginContextAncestor(target);
      if (!root) {
        // Ordinary inputs (search boxes, comment fields) never arm the window.
        return;
      }
      this.loginIntent = { until: this.now() + LOGIN_INTENT_MS, root };
      this.intentChanged?.();
    };

    const releases = [
      this.listen(view, 'pointerdown', markIntent),
      this.listen(view, 'keydown', () => {
        this.intent.interacted = true;
      }),
      this.listen(view, 'click', markIntent),
      this.listen(view, 'focusin', markTyping),
    ];
    this.intentCleanup = () => releases.forEach((release) => release());
  }

  private listen(view: Window, type: string, handler: EventListener): () => void {
    if (this.scope) return this.scope.listen(view, type, handler, true);
    view.addEventListener(type, handler, true);
    return () => view.removeEventListener(type, handler, true);
  }

  private reportError(message: string): void {
    if (this.errorSet.has(message)) {
      return;
    }
    this.errorSet.add(message);
    pushError(this.errors, message);
  }

  /** Exposed for tests and the adapter observer filter. */
  static isEphemeralAttribute(name: string | null): boolean {
    return name !== null && EPHEMERAL_ATTRS.has(name);
  }
}

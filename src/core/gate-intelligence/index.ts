import { LOCAL_BOUNDARY } from '../content';
import { protectsNative } from '../native-controls';
import type { MutationBatch } from '@/core/observation';
import { GateProbes } from './probes';
import type { PageContext } from '@/core/page-context';
import type { FeatureFlags, FeatureId } from '@/shared/types';
import { isElementRendered, nowStamp } from './content-verifier';
import { collectGateEvidence, type GateEvidenceCollection } from './evidence-collector';
import { classifyGate } from './gate-classifier';
import { decidePolicy } from './policy-engine';
import { attemptSoftClose } from './recovery';
import { RestrictedView } from './restricted-view';
import { GateStateMachine } from './state-machine';
import type {
  ContentAvailability,
  GateDiagnostics,
  GateObservation,
  GatePolicyDecision,
  GateProfile,
  GateType,
  RestrictedMessageKey,
} from './types';

const INITIAL_SETTLE_MS = 700;
const ROUTE_SETTLE_MS = 500;
const EVALUATE_DEBOUNCE_MS = 320;
const RECHECK_DELAY_MS = 450;
const MAX_RECOVERY_ATTEMPTS = 2;
const CACHE_WINDOW_MS = 250;
const MAX_EVIDENCE = 12;

export interface GateControllerOptions {
  document: Document;
  profile: GateProfile;
  getUrl: () => string;
  features: FeatureFlags;
  isUserInitiated?: () => boolean;
  beforeSoftDismiss?: () => (() => void) | undefined;
  language?: string;
  schedule?: (callback: () => void, delayMs: number) => () => void;
  getContext?: () => PageContext;
  write?: <T>(callback: () => T) => T;
}

let INSTANCE_SEQ = 0;

const SURFACE_CONTENT_GUARD =
  'main, article, video, audio, canvas, .RichText, .note-item, .note-content, .note-detail, .WB_text';
const LOGIN_FORM_FIELDS =
  'input[type="password"], input[type="tel"], input[autocomplete="username"], input[autocomplete="current-password"], input[type="text"][name*="login" i], input[type="text"][name*="user" i]';

function hasUsableLoginForm(doc: Document, probes: GateProbes): boolean {
  try {
    return Array.from(probes.read(doc, LOGIN_FORM_FIELDS)).some((el) => isElementRendered(el));
  } catch {
    return false;
  }
}

function isStructural(element: Element, doc: Document, login = true): boolean {
  if (
    element === doc.documentElement ||
    element === doc.body ||
    element.tagName === 'HTML' ||
    element.tagName === 'BODY'
  ) {
    return true;
  }
  try {
    return (
      protectsNative(element, login) ||
      element.matches(SURFACE_CONTENT_GUARD) ||
      element.querySelector(SURFACE_CONTENT_GUARD) !== null
    );
  } catch {
    return element.querySelector('main, article') !== null;
  }
}

function mergeBaseline(
  live: GateEvidenceCollection,
  baseline: GateEvidenceCollection,
): GateEvidenceCollection {
  const connected = new Set<Element>();
  for (const elements of Object.values(baseline.hits)) {
    for (const element of elements ?? []) {
      if (element.isConnected) {
        connected.add(element);
      }
    }
  }
  if (connected.size === 0) {
    return live;
  }

  const matched = [...live.matched];
  const seenSignals = new Set(matched.map((item) => `${item.group}:${item.id}`));
  for (const signal of baseline.matched) {
    if (!seenSignals.has(`${signal.group}:${signal.id}`)) {
      matched.push(signal);
    }
  }
  const evidence = [...live.evidence];
  const seenTokens = new Set(evidence.map((item) => item.value));
  for (const item of baseline.evidence) {
    if (!seenTokens.has(item.value)) {
      evidence.push(item);
    }
  }
  const hits: GateEvidenceCollection['hits'] = { ...live.hits };
  for (const [group, elements] of Object.entries(baseline.hits) as Array<
    [keyof GateEvidenceCollection['hits'], Element[] | undefined]
  >) {
    if (!elements) {
      continue;
    }
    const merged = [...(hits[group] ?? [])];
    for (const element of elements) {
      if (element.isConnected && !merged.includes(element)) {
        merged.push(element);
      }
    }
    hits[group] = merged;
  }

  return {
    evidence,
    matched,
    routeMatched: live.routeMatched || baseline.routeMatched,
    hits,
  };
}

export class GateController {
  readonly instanceId: string;

  private readonly doc: Document;
  private readonly profile: GateProfile;
  private readonly getUrl: () => string;
  private readonly isUserInitiated: () => boolean;
  private features: FeatureFlags;
  private readonly state = new GateStateMachine();
  private readonly view: RestrictedView;
  private cancelEvaluation: (() => void) | null = null;
  private readonly schedule: NonNullable<GateControllerOptions['schedule']>;
  private readonly getContext: GateControllerOptions['getContext'];
  private readonly write: NonNullable<GateControllerOptions['write']>;
  private nextEvaluationAt = 0;
  private running = false;
  private disposed = false;
  private settleUntil = 0;
  private currentUrl: string | null = null;
  private lastEvaluationAt = 0;
  private lastEvaluationUrl: string | null = null;
  private observation: GateObservation | null = null;
  private decision: GatePolicyDecision | null = null;
  private probeContent: ContentAvailability = 'unknown';
  private pageType = 'unknown';
  private recoveryAttempts = 0;
  private shownGateType: GateType | null = null;
  private emptyUnknownStreak = 0;
  private shownOnce = false;
  private promoStyle: HTMLStyleElement | null = null;
  private readonly markedPromos = new Set<Element>();
  private loginStyle: HTMLStyleElement | null = null;
  private readonly markedLogin = new Set<Element>();
  private readonly releasedScrollClasses = new Map<Element, Set<string>>();
  private readonly probes: GateProbes;
  private readonly beforeSoftDismiss: GateControllerOptions['beforeSoftDismiss'];
  private readonly tried = new WeakSet<Element>();
  private dirty = false;
  private pendingGate = false;
  private revision = 0;
  private baseline: GateEvidenceCollection | null = null;
  private protectedSurfaces: readonly Element[] = [];
  private restrictedRoute = false;

  constructor(options: GateControllerOptions) {
    this.doc = options.document;
    this.beforeSoftDismiss = options.beforeSoftDismiss;
    this.profile = options.profile;
    this.probes = new GateProbes(this.profile, LOGIN_FORM_FIELDS);
    this.getUrl = options.getUrl;
    this.features = options.features;
    this.isUserInitiated = options.isUserInitiated ?? (() => false);
    this.getContext = options.getContext;
    this.write = options.write ?? ((callback) => callback());
    this.schedule =
      options.schedule ??
      ((callback, delay) => {
        const timer = setTimeout(callback, delay);
        return () => clearTimeout(timer);
      });
    INSTANCE_SEQ += 1;
    this.instanceId = `g${INSTANCE_SEQ}`;
    this.view = new RestrictedView(this.doc, this.instanceId, options.language);
  }

  start(): void {
    if (this.running || this.disposed) {
      return;
    }
    this.running = true;
    this.state.move('observing');
    if (this.getContext) this.currentUrl = this.getUrl();
    this.settleUntil = nowStamp() + INITIAL_SETTLE_MS;
    // BaseAdapter takes a synchronous first reading before making any writes.
    // Standalone controllers still need the initial scheduled reading.
    if (!this.getContext) this.requestEvaluation(INITIAL_SETTLE_MS + 20);
  }

  /**
   * Captures gate evidence synchronously, before legacy rules hide a login
   * container. The snapshot is merged into the first evaluation so recovery can
   * still see what the page looked like.
   */
  captureBaseline(): void {
    if (this.disposed || !this.doc.body) {
      return;
    }
    this.baseline = collectGateEvidence(this.doc, this.getUrl(), this.profile, this.probes);
  }

  getPerformance() {
    return this.probes.snapshot();
  }

  get pending(): boolean {
    return this.pendingGate;
  }

  get policyRevision(): number {
    return this.revision;
  }

  invalidate(batch: MutationBatch): void {
    if (this.pendingGate) return;
    const change = this.probes.classify(batch, this.probeContent === 'ready');
    this.pendingGate =
      change === 'gate' ||
      !this.observation ||
      this.protectedSurfaces.some((node) => !node.isConnected) ||
      this.isUserInitiated() !== this.observation.userInitiated;
    this.dirty ||= this.pendingGate || change === 'content';
  }

  evaluateChanges(): void {
    if (this.dirty || this.isUserInitiated() !== this.observation?.userInitiated)
      this.evaluateNow(true);
  }

  setFeatures(features: FeatureFlags): void {
    this.features = features;
    this.requestEvaluation(0);
  }

  /** Debounced re-evaluation, called by the adapter on DOM changes. */
  requestEvaluation(delayMs = EVALUATE_DEBOUNCE_MS): void {
    if (this.disposed || !this.running) {
      return;
    }
    // Keep the earliest deadline. A busy page that mutates continuously must
    // not be able to postpone every evaluation forever; requests arriving
    // later than an already scheduled pass are coalesced into it.
    const due = nowStamp() + delayMs;
    if (this.cancelEvaluation && this.nextEvaluationAt <= due) return;
    this.cancelEvaluation?.();
    this.nextEvaluationAt = due;
    const wait = Math.max(0, due - nowStamp());
    this.cancelEvaluation = this.schedule(() => {
      this.cancelEvaluation = null;
      this.nextEvaluationAt = 0;
      this.evaluateNow(false);
    }, wait);
  }

  evaluateNow(force: boolean): void {
    if (this.disposed || !this.running) {
      return;
    }
    const url = this.getUrl();
    const now = nowStamp();

    if (url !== this.currentUrl) {
      this.currentUrl = url;
      this.resetEpisode();
      this.settleUntil = now + ROUTE_SETTLE_MS;
      this.requestEvaluation(ROUTE_SETTLE_MS + 20);
      return;
    }

    if (!force && now < this.settleUntil) {
      this.requestEvaluation(this.settleUntil - now + 10);
      return;
    }
    if (!this.doc.body) {
      // Document-start may have no body. Its insertion is a hub signal.
      this.dirty = true;
      this.pendingGate = true;
      return;
    }
    if (
      !force &&
      !this.dirty &&
      this.lastEvaluationUrl === url &&
      now - this.lastEvaluationAt < CACHE_WINDOW_MS
    ) {
      this.requestEvaluation(CACHE_WINDOW_MS - (now - this.lastEvaluationAt) + 1);
      return;
    }
    this.lastEvaluationAt = now;
    this.lastEvaluationUrl = url;
    const start = performance.now();
    this.probes.begin();
    try {
      this.evaluateEvidence(url, now);
      this.dirty = false;
      this.pendingGate = false;
    } finally {
      this.probes.record(performance.now() - start);
    }
  }

  private evaluateEvidence(url: string, now: number): void {
    if (this.state.phase === 'idle' || this.state.phase === 'recovered') {
      this.state.move('observing');
    }
    this.state.move('deciding');
    // The site may recycle a previously hidden login node as normal content.
    // Release obsolete ownership before collecting content availability.
    if (this.markedLogin.size) {
      const selectors = [
        ...this.profile.loginContainers,
        ...(this.profile.loginBackdrops ?? []),
      ].join(',');
      if (
        [...this.markedLogin].some(
          (el) => !el.isConnected || !el.matches(selectors) || isStructural(el, this.doc),
        )
      ) {
        this.write(() => this.clearLoginSurfaces());
      }
    }
    const context = this.getContext?.();
    const profileType = this.profile.contentProbe.detectPageType(this.doc, url);
    const pageType = context?.pageType === 'login' ? 'login' : profileType;
    const probe = this.profile.contentProbe.inspect(this.doc, url, pageType, this.probes);
    const liveCollection = collectGateEvidence(this.doc, url, this.profile, this.probes);
    const collected = this.baseline ? mergeBaseline(liveCollection, this.baseline) : liveCollection;
    this.baseline = null;
    const observation = classifyGate({
      siteId: this.profile.siteId,
      pageType,
      content: probe.availability,
      contentEvidence: probe.evidence,
      matched: collected.matched,
      routeMatched: collected.routeMatched,
      evidence: collected.evidence,
      userInitiated: this.isUserInitiated(),
      loginFormUsable: pageType === 'login' ? hasUsableLoginForm(this.doc, this.probes) : false,
    });
    const decision = decidePolicy(observation, { features: this.features });
    // An actionable native challenge or login always takes precedence.
    if (
      decision.showRestricted &&
      (observation.userInitiated ||
        hasUsableLoginForm(this.doc, this.probes) ||
        [
          ...(collected.hits.captcha ?? []),
          ...(collected.hits.risk ?? []),
          ...(collected.hits.login ?? []),
          ...(collected.hits.paywall ?? []),
          ...(collected.hits.geo ?? []),
        ].some(
          (el) =>
            el.closest(LOCAL_BOUNDARY) ||
            el.closest('form') ||
            el.matches('button,a[href],input,iframe,[tabindex]') ||
            el.querySelector('button,a[href],input,iframe,form,[tabindex],[role="button"]'),
        ))
    ) {
      decision.action = 'none';
      decision.showRestricted = false;
      decision.messageKey = null;
      decision.reason = 'native-remedy';
      if (this.view.isShown) this.hideView(false);
    }

    const previous = this.protectedSurfaces;
    const previousIntent = this.observation?.userInitiated;
    const previousRestricted = this.restrictedRoute;
    this.pageType = pageType;
    this.probeContent = probe.availability;
    this.observation = observation;
    this.decision = decision;
    this.restrictedRoute = collected.routeMatched;
    this.protectedSurfaces = [
      ...(collected.hits['blocking-login'] ?? []),
      ...(collected.hits.captcha ?? []),
      ...(collected.hits.risk ?? []),
      ...(collected.hits.paywall ?? []),
      ...(collected.hits.geo ?? []),
    ];
    if (
      previousIntent !== observation.userInitiated ||
      previousRestricted !== this.restrictedRoute ||
      previous.length !== this.protectedSurfaces.length ||
      previous.some((node, index) => this.protectedSurfaces[index] !== node)
    )
      this.revision++;
    if ([...this.markedLogin].some((node) => this.protects(node)))
      this.write(() => this.clearLoginSurfaces());
    if (this.getContext && decision.action === 'show-restricted' && now < this.settleUntil) {
      this.requestEvaluation(this.settleUntil - now + 10);
      return;
    }
    this.applyDecision(observation, decision, collected);
  }

  allowsFeature(feature: FeatureId): boolean {
    if (feature === 'player' && (this.pendingGate || !this.observation)) return false;
    if (feature !== 'login-wall' && feature !== 'app-prompt' && feature !== 'player') return true;
    if (this.isUserInitiated() || this.observation?.pageType === 'login') return false;
    if (
      this.restrictedRoute ||
      this.observation?.blockingLogin ||
      this.observation?.gateType === 'auth-required'
    )
      return false;
    return (
      feature !== 'player' || this.protectedSurfaces.every((el) => !!el.closest(LOCAL_BOUNDARY))
    );
  }

  protects(element: Element): boolean {
    return this.protectedSurfaces.some(
      (surface) => surface.isConnected && (element.contains(surface) || surface.contains(element)),
    );
  }

  getDiagnostics(): GateDiagnostics {
    const observation = this.observation;
    const decision = this.decision;
    return {
      phase: this.state.phase,
      gateType: observation?.gateType ?? 'none',
      content: observation?.content ?? this.probeContent,
      confidence: observation?.confidence ?? 'low',
      pageType: observation?.pageType ?? this.pageType,
      evidence: (observation?.evidence ?? []).slice(0, MAX_EVIDENCE).map((item) => ({
        source: item.source,
        value: item.value,
        confidence: item.confidence,
      })),
      policyAction: decision?.action ?? 'none',
      policyReason: decision?.reason ?? 'not-evaluated',
      restrictedViewShown: this.view.isShown,
      userInitiated: observation?.userInitiated ?? false,
      lastTransition: this.state.lastTransition,
      transitions: this.state.transitions,
      recoveryAttempts: this.recoveryAttempts,
    };
  }

  get isRestricted(): boolean {
    return !!this.observation?.blockingLogin || this.view.isShown;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.running = false;
    this.cancelEvaluation?.();
    this.cancelEvaluation = null;
    this.nextEvaluationAt = 0;
    this.clearPromos();
    this.clearLoginSurfaces();
    this.baseline = null;
    this.protectedSurfaces = [];
    this.view.dispose();
    this.state.reset();
  }

  private applyDecision(
    observation: GateObservation,
    decision: GatePolicyDecision,
    collected: GateEvidenceCollection,
  ): void {
    if (decision.action !== 'hide-app-promo') this.write(() => this.hidePromos([]));
    if (observation.userInitiated) this.write(() => this.clearLoginSurfaces());
    switch (decision.action) {
      case 'hide-app-promo':
        this.write(() => this.hidePromos(collected.hits['app-promo'] ?? []));
        this.maybeHideView(observation);
        return;

      case 'recover-soft-login':
      case 'recheck':
        this.attemptRecovery(observation);
        return;

      case 'show-restricted': {
        const key: RestrictedMessageKey = decision.messageKey ?? 'restricted.guest';
        this.write(() => this.view.show(key));
        this.shownGateType = observation.gateType;
        this.shownOnce = true;
        this.emptyUnknownStreak = 0;
        this.state.move('restricted');
        return;
      }

      case 'none':
        this.maybeHideView(observation);
        return;
    }
  }

  private attemptRecovery(observation: GateObservation): void {
    this.maybeHideView(observation);
    if (this.recoveryAttempts >= MAX_RECOVERY_ATTEMPTS) {
      return;
    }
    // Do not close a neighbouring surface or release its mask when a live
    // login form, navigation, challenge or focused control is present.
    for (const selector of this.profile.loginContainers) {
      for (const el of this.probes.read(this.doc, selector))
        if (this.tried.has(el) || isStructural(el, this.doc) || this.protects(el)) return;
    }
    const afterDismiss = this.beforeSoftDismiss?.();
    const outcome = attemptSoftClose(
      this.doc,
      this.profile,
      (node) => this.tried.has(node) || isStructural(node, this.doc) || this.protects(node),
    );
    if (outcome.container) {
      this.tried.add(outcome.container);
      if (!outcome.container.isConnected || !isElementRendered(outcome.container)) afterDismiss?.();
    }
    if (this.disposed) return;
    const dismissed = outcome.attempted ? false : this.write(() => this.hideLoginSurfaces());
    if (!outcome.attempted && !dismissed) {
      return;
    }
    this.recoveryAttempts += 1;
    this.state.move('recovering');
    this.requestEvaluation(RECHECK_DELAY_MS);
  }

  /**
   * Reversible fallback when the site ships no close control: hide the login
   * container and its backdrop through an instance-owned marker and release the
   * site's scroll-lock class. Everything is restored on pause or navigation.
   */
  private hideLoginSurfaces(): boolean {
    if (!this.doc.body) {
      return false;
    }
    const surfaces = new Set<Element>();
    for (const selector of [
      ...this.profile.loginContainers,
      ...(this.profile.loginBackdrops ?? []),
    ]) {
      let found: Element[] = [];
      try {
        found = Array.from(this.doc.querySelectorAll(selector));
      } catch {
        continue;
      }
      for (const element of found) {
        if (!this.tried.has(element) && !isStructural(element, this.doc) && !this.protects(element))
          surfaces.add(element);
      }
    }

    let newlyHidden = false;
    if (surfaces.size > 0) {
      this.ensureLoginStyle();
      for (const element of surfaces) {
        const owner = element.getAttribute('data-wumen-gate-login');
        if (owner !== null && owner !== this.instanceId) {
          continue;
        }
        if (owner === null) {
          element.setAttribute('data-wumen-gate-login', this.instanceId);
          this.markedLogin.add(element);
          newlyHidden = true;
        }
      }
      for (const className of this.profile.scrollLockClasses ?? []) {
        for (const target of [this.doc.documentElement, this.doc.body]) {
          if (target?.classList.contains(className)) {
            target.classList.remove(className);
            const released = this.releasedScrollClasses.get(target) ?? new Set<string>();
            released.add(className);
            this.releasedScrollClasses.set(target, released);
          }
        }
      }
    }
    return newlyHidden;
  }

  private ensureLoginStyle(): void {
    if (this.loginStyle?.isConnected) {
      return;
    }
    const style = this.doc.createElement('style');
    style.setAttribute('data-wumen-gate-login-style', this.instanceId);
    style.textContent = `[data-wumen-gate-login="${this.instanceId}"]{display:none!important}`;
    (this.doc.head ?? this.doc.documentElement).append(style);
    this.loginStyle = style;
  }

  private clearLoginSurfaces(): void {
    for (const element of this.markedLogin) {
      if (element.getAttribute('data-wumen-gate-login') === this.instanceId) {
        element.removeAttribute('data-wumen-gate-login');
      }
    }
    this.markedLogin.clear();
    this.loginStyle?.remove();
    this.loginStyle = null;

    if (this.releasedScrollClasses.size === 0) {
      return;
    }
    // Only restore the lock while a login surface is still on the page;
    // re-locking a page whose dialog already went away would freeze scrolling.
    const loginStillPresent = this.profile.loginContainers.some((selector) => {
      try {
        return this.doc.querySelector(selector) !== null;
      } catch {
        return false;
      }
    });
    if (loginStillPresent) {
      for (const [target, names] of this.releasedScrollClasses) {
        if (target.isConnected) target.classList.add(...names);
      }
    }
    this.releasedScrollClasses.clear();
  }

  private maybeHideView(observation: GateObservation): void {
    if (!this.view.isShown) {
      if (
        this.recoveryAttempts > 0 &&
        (observation.content === 'ready' || observation.content === 'partial')
      ) {
        this.state.move('recovered');
        this.recoveryAttempts = 0;
      }
      this.emptyUnknownStreak = 0;
      return;
    }
    if (
      observation.userInitiated ||
      observation.blockingLogin ||
      observation.loginFormUsable ||
      observation.content === 'ready' ||
      observation.content === 'partial'
    ) {
      this.hideView(true);
      return;
    }
    if (observation.gateType === 'none' || observation.gateType === 'unknown') {
      this.emptyUnknownStreak += 1;
      if (this.emptyUnknownStreak >= 2) {
        this.hideView(false);
      } else this.requestEvaluation(RECHECK_DELAY_MS);
      return;
    }
    if (this.shownGateType !== null && observation.gateType !== this.shownGateType) {
      this.hideView(false);
      return;
    }
    this.emptyUnknownStreak = 0;
  }

  private hideView(recovered: boolean): void {
    this.write(() => this.view.hide());
    this.shownGateType = null;
    this.emptyUnknownStreak = 0;
    if (recovered && this.shownOnce) {
      this.state.move('recovered');
    } else {
      this.state.move('observing');
    }
    this.shownOnce = false;
  }

  private resetEpisode(): void {
    this.view.hide();
    this.clearLoginSurfaces();
    this.recoveryAttempts = 0;
    this.emptyUnknownStreak = 0;
    this.shownGateType = null;
    this.shownOnce = false;
    this.observation = null;
    this.decision = null;
    this.restrictedRoute = false;
    this.protectedSurfaces = [];
    this.probeContent = 'unknown';
    this.pageType = 'unknown';
    this.lastEvaluationAt = 0;
    this.lastEvaluationUrl = null;
  }

  private hidePromos(elements: readonly Element[]): void {
    if (!elements.length && !this.markedPromos.size && !this.promoStyle) return;
    const active = new Set<Element>();
    for (const element of elements) {
      if (isStructural(element, this.doc, false)) {
        continue;
      }
      const owner = element.getAttribute('data-wumen-gate-promo');
      if (owner !== null && owner !== this.instanceId) {
        continue;
      }
      active.add(element);
    }

    for (const element of [...this.markedPromos]) {
      if (!active.has(element)) {
        if (element.getAttribute('data-wumen-gate-promo') === this.instanceId)
          element.removeAttribute('data-wumen-gate-promo');
        this.markedPromos.delete(element);
      }
    }
    if (active.size === 0) {
      this.promoStyle?.remove();
      this.promoStyle = null;
      return;
    }

    this.ensurePromoStyle();
    for (const element of active) {
      if (element.getAttribute('data-wumen-gate-promo') !== this.instanceId)
        element.setAttribute('data-wumen-gate-promo', this.instanceId);
      this.markedPromos.add(element);
    }
  }

  private ensurePromoStyle(): void {
    if (this.promoStyle?.isConnected) {
      return;
    }
    const style = this.doc.createElement('style');
    style.setAttribute('data-wumen-gate-style', this.instanceId);
    style.textContent = `[data-wumen-gate-promo="${this.instanceId}"]{display:none!important}`;
    (this.doc.head ?? this.doc.documentElement).append(style);
    this.promoStyle = style;
  }

  private clearPromos(): void {
    for (const element of this.markedPromos) {
      if (element.getAttribute('data-wumen-gate-promo') === this.instanceId)
        element.removeAttribute('data-wumen-gate-promo');
    }
    this.markedPromos.clear();
    this.promoStyle?.remove();
    this.promoStyle = null;
  }
}

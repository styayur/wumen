import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { getRulesForSite } from '@/adapters';
import {
  DEFAULT_FEATURE_FLAGS,
  EXTENSION_VERSION,
  FEATURE_LABELS,
  FEATURE_ORDER,
  ISSUES_URL,
  PROJECT_URL,
} from '@/shared/constants';
import { detectLocale, getMessages } from '@/shared/i18n';
import { UPSTREAM_REFERENCES } from '@/shared/upstream';
import type {
  AdapterDiagnostics,
  Confidence,
  FeatureFlags,
  FeatureId,
  Rule,
  SiteDefinition,
} from '@/shared/types';
import {
  clearLocalData,
  copyToClipboard,
  diagnosticsToText,
  enableSite,
  fetchDiagnostics,
  pauseSite,
  readSnapshot,
  requestSiteAccess,
  updateFeature,
  toggleGlobal,
} from './api';
import { diagnosticLabels } from '@/core/diagnostics/labels';
import { planFor } from '@/core/page-context/capabilities';
import { englishRuleText } from './rule-labels';

const messages = getMessages();
const locale = detectLocale(globalThis.navigator?.language);
const labels = diagnosticLabels(locale);

type StatusKind =
  | 'unsupported'
  | 'permission-missing'
  | 'paused'
  | 'running'
  | 'restricted'
  | 'adapter-error'
  | 'not-running';

interface ViewState {
  loading: boolean;
  globallyEnabled: boolean;
  site: SiteDefinition | null;
  granted: boolean;
  enabled: boolean;
  features: FeatureFlags;
  tabId: number | null;
  diagnostics: AdapterDiagnostics | null;
}

const INITIAL_STATE: ViewState = {
  loading: true,
  globallyEnabled: true,
  site: null,
  granted: false,
  enabled: false,
  features: { ...DEFAULT_FEATURE_FLAGS },
  tabId: null,
  diagnostics: null,
};

function featureLabel(feature: FeatureId): string {
  return FEATURE_LABELS[feature][locale];
}

function confidenceLabel(confidence: Confidence): string {
  switch (confidence) {
    case 'high':
      return messages.ruleHigh;
    case 'medium':
      return messages.ruleMedium;
    default:
      return messages.ruleLow;
  }
}

function deriveStatus(state: ViewState): StatusKind {
  if (!state.site) {
    return 'unsupported';
  }
  if (!state.granted) {
    return 'permission-missing';
  }
  if (!state.globallyEnabled || !state.enabled) {
    return 'paused';
  }
  if (!state.diagnostics) {
    return 'not-running';
  }
  if (state.diagnostics.status === 'error' || state.diagnostics.errors.length > 0) {
    return 'adapter-error';
  }
  if (state.diagnostics.status === 'restricted') {
    return 'restricted';
  }
  if (!state.diagnostics.running) {
    return 'not-running';
  }
  return 'running';
}

function statusText(kind: StatusKind): string {
  switch (kind) {
    case 'unsupported':
      return messages.unsupported;
    case 'permission-missing':
      return messages.statusNeedsPermission;
    case 'paused':
      return messages.statusPaused;
    case 'running':
      return messages.statusRunning;
    case 'restricted':
      return messages.statusRestricted;
    case 'adapter-error':
      return messages.statusAdapterError;
    default:
      return messages.statusNotRunning;
  }
}

function statusHint(kind: StatusKind): string {
  switch (kind) {
    case 'restricted':
      return messages.restrictedHint;
    case 'adapter-error':
      return messages.adapterErrorHint;
    case 'not-running':
      return messages.browserRestrictedHint;
    case 'permission-missing':
      return messages.permissionDenied;
    default:
      return '';
  }
}

function localTime(iso: string | null) {
  if (!iso || !Number.isFinite(Date.parse(iso))) return messages.none;
  return new Date(iso).toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-GB', {
    dateStyle: 'short',
    timeStyle: 'medium',
  });
}

function effectHint(state: ViewState): string {
  const d = state.diagnostics;
  if (!d?.running) return '';
  const core = d.corePerformance;
  if (d.gate?.userInitiated) return messages.userLogin;
  switch (d.availability?.state) {
    case 'PARTIAL':
      return messages.partial;
    case 'LAYOUT_CHANGED':
      return messages.layoutChanged;
    case 'LOADING':
    case 'LOGIN_REQUIRED':
    case 'EMPTY':
    case 'LOAD_FAILED':
    case 'UNKNOWN':
      return labels.state(d.availability.state);
  }
  if (
    state.site &&
    d.player &&
    (!core?.pageType || planFor(state.site, core.pageType).features.includes('player'))
  ) {
    if (!state.features.player || !d.player.enabled) return messages.playerOff;
    if (
      core?.gateAllowed === false ||
      d.player.immersive === 'blocked' ||
      d.player.danmaku === 'blocked'
    )
      return messages.playerBlocked;
    if (core?.pageState === 'pending') return messages.checking;
    const verified = [d.player.immersive, d.player.danmaku].every((s) =>
      ['matched', 'applied', 'user'].includes(s),
    );
    return verified ? messages.playerOK : messages.playerPending;
  }
  if (core?.pageState === 'pending') return messages.checking;
  if (d.ruleStats.some((rule) => rule.matched > 0)) return messages.applied;
  return core?.pageState === 'ready' ? messages.noEffect : messages.runtimeReady;
}

export function App() {
  const [state, setState] = useState<ViewState>(INITIAL_STATE);
  const [showInfo, setShowInfo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const pendingControl = useRef<HTMLElement | null>(null);
  const [notice, setNotice] = useState('');
  const infoButton = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const returning = useRef(false);

  useLayoutEffect(() => {
    if (showInfo) {
      backButton.current?.focus();
      returning.current = true;
    } else if (returning.current) {
      infoButton.current?.focus();
      returning.current = false;
    }
  }, [showInfo]);

  // Native disabled controls lose focus during asynchronous storage writes.
  // Restore it only when the user has not moved to a different control.
  function beginAction() {
    pendingControl.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setBusy(true);
    setNotice('');
  }

  useLayoutEffect(() => {
    if (busy) return;
    const target = pendingControl.current;
    pendingControl.current = null;
    if (target?.isConnected && document.activeElement === document.body) {
      target.focus({ preventScroll: true });
    }
  }, [busy]);

  const refresh = useCallback(async () => {
    const snapshot = await readSnapshot();
    setLoadFailed(false);
    setState({
      loading: false,
      site: snapshot.site,
      granted: snapshot.granted,
      enabled: snapshot.settings.enabled,
      globallyEnabled: snapshot.globallyEnabled,
      features: snapshot.settings.features,
      tabId: snapshot.tabId,
      diagnostics: snapshot.diagnostics,
    });
    return snapshot.diagnostics;
  }, []);

  const load = useCallback(async () => {
    try {
      await refresh();
    } catch {
      setState((current) => ({ ...current, loading: false }));
      setLoadFailed(true);
    }
  }, [refresh]);
  useEffect(() => {
    void load();
  }, [load]);

  const handleGlobal = async () => {
    beginAction();
    try {
      await toggleGlobal(!state.globallyEnabled);
      await refresh();
    } catch {
      setNotice(messages.actionFailed);
    } finally {
      setBusy(false);
    }
  };
  const handleEnable = async () => {
    const site = state.site;
    if (!site || busy) {
      return;
    }
    beginAction();
    try {
      if (!state.granted) {
        const granted = await requestSiteAccess(site);
        if (!granted) {
          setNotice(messages.permissionDenied);
          return;
        }
      }
      const ok = await enableSite(site, state.tabId);
      if (!ok) {
        setNotice(messages.actionFailed);
      }
      await refresh();
    } catch {
      setNotice(messages.actionFailed);
    } finally {
      setBusy(false);
    }
  };

  const handlePause = async () => {
    const site = state.site;
    if (!site || busy) {
      return;
    }
    beginAction();
    try {
      await pauseSite(site, state.tabId);
      await refresh();
    } catch {
      setNotice(messages.actionFailed);
    } finally {
      setBusy(false);
    }
  };

  const handleFeature = async (feature: FeatureId, enabled: boolean) => {
    const site = state.site;
    if (!site || busy) {
      return;
    }
    beginAction();
    setState((current) => ({
      ...current,
      features: { ...current.features, [feature]: enabled },
    }));
    try {
      await updateFeature(site, feature, enabled);
      // A late diagnostics failure must not undo the switch after storage committed.
      await refresh().catch(() => setNotice(messages.settingsSaved));
    } catch {
      setNotice(messages.actionFailed);
      setState(state);
    } finally {
      setBusy(false);
    }
  };

  const handleRefresh = async (clear = false) => {
    if (busy) return;
    beginAction();
    try {
      if (clear) await clearLocalData();
      const diagnostics = await refresh();
      setNotice(
        clear ? messages.clearDone : diagnostics ? messages.refreshed : messages.diagnosticsEmpty,
      );
    } catch {
      setNotice(messages.actionFailed);
    } finally {
      setBusy(false);
    }
  };

  const handleCopyDiagnostics = async () => {
    if (state.tabId === null || busy || !state.diagnostics) {
      return;
    }
    beginAction();
    try {
      const diagnostics = await fetchDiagnostics(state.tabId);
      if (!diagnostics || diagnostics.siteId !== state.site?.id) {
        setState((current) => ({ ...current, diagnostics: null }));
        setNotice(messages.diagnosticsEmpty);
        return;
      }
      setState((current) => ({ ...current, diagnostics }));
      const copied = await copyToClipboard(diagnosticsToText(diagnostics));
      setNotice(copied ? messages.diagnosticsCopied : messages.actionFailed);
    } catch {
      setNotice(messages.actionFailed);
    } finally {
      setBusy(false);
    }
  };

  const site = state.site;
  const status = deriveStatus(state);
  const hint = !state.globallyEnabled
    ? messages.globalHint
    : status === 'running'
      ? effectHint(state)
      : statusHint(status);
  const checked = state.globallyEnabled && state.granted && state.enabled;
  const regions = state.diagnostics?.availability?.regions;
  const limit =
    hint !== messages.partial
      ? ''
      : regions?.pagination === 'LOGIN_REQUIRED'
        ? messages.moreLogin
        : regions?.comments === 'LOGIN_REQUIRED'
          ? messages.commentLogin
          : '';

  return (
    <div class={showInfo ? 'app app-info' : 'app'}>
      <header class="header" inert={showInfo}>
        <div class="brand">
          <Logo size={18} />
          <span class="brand-name">{messages.appName}</span>
        </div>
        <button
          ref={infoButton}
          type="button"
          class="info-button"
          aria-label={messages.info}
          title={messages.info}
          aria-expanded={showInfo}
          aria-controls={showInfo ? 'site-info' : undefined}
          disabled={loadFailed || state.loading}
          onClick={() => {
            setShowInfo(true);
            setNotice('');
          }}
        >
          i
        </button>
      </header>

      {state.loading ? (
        <main class="main" inert={showInfo}>
          <p class="status">{messages.loading}</p>
        </main>
      ) : loadFailed ? (
        <main class="main">
          <p class="status" role="alert">
            {messages.loadError}
          </p>
          <button
            type="button"
            class="secondary retry"
            disabled={busy}
            onClick={async () => {
              beginAction();
              await load();
              setBusy(false);
            }}
          >
            {messages.retry}
          </button>
        </main>
      ) : !site ? (
        <main class="main" inert={showInfo}>
          <p class="site-name">{messages.unsupported}</p>
          <p class="status">{messages.unsupportedHint}</p>
        </main>
      ) : (
        <main class="main" inert={showInfo}>
          <div class="site-row">
            <h1 class="site-name">{labels.site(site)}</h1>
            <button
              type="button"
              class={checked ? 'switch switch-on' : 'switch'}
              role="switch"
              aria-checked={checked}
              aria-label={checked ? messages.toggleOff : messages.toggleOn}
              disabled={busy || !state.globallyEnabled}
              aria-describedby={hint ? 'site-hint' : undefined}
              onClick={() => {
                void (checked ? handlePause() : handleEnable());
              }}
            >
              <span class="switch-thumb" aria-hidden="true" />
            </button>
          </div>
          <p class="status" data-state={status} role="status">
            <span class="dot" aria-hidden="true" />
            {statusText(status)}
          </p>
          {hint && (
            <p id="site-hint" class="site-hint">
              <span class="hint">{hint}</span>
              {limit && <span class="limit">{limit}</span>}
            </p>
          )}
        </main>
      )}

      {!showInfo && notice && (
        <p class="notice" role="status">
          {notice}
        </p>
      )}
      {!state.loading && !loadFailed && (
        <div class="global-row" inert={showInfo}>
          <button
            class="global-toggle"
            type="button"
            role="switch"
            aria-checked={state.globallyEnabled}
            disabled={busy}
            onClick={() => void handleGlobal()}
          >
            <span aria-hidden="true" class="global-check">
              {state.globallyEnabled ? '✓' : ''}
            </span>
            {messages.global}
          </button>
          <a href={ISSUES_URL} target="_blank" rel="noreferrer">
            {messages.feedback}
          </a>
        </div>
      )}
      {showInfo ? (
        <InfoPanel
          backButton={backButton}
          state={state}
          status={status}
          onBack={() => {
            setShowInfo(false);
            setNotice('');
          }}
          onFeature={handleFeature}
          onClear={() => void handleRefresh(true)}
          onRefresh={() => void handleRefresh()}
          onCopyDiagnostics={handleCopyDiagnostics}
          busy={busy}
          notice={notice}
        />
      ) : null}
    </div>
  );
}

interface InfoPanelProps {
  backButton: { current: HTMLButtonElement | null };
  state: ViewState;
  status: StatusKind;
  busy: boolean;
  notice: string;
  onBack: () => void;
  onFeature: (feature: FeatureId, enabled: boolean) => void;
  onClear: () => void;
  onRefresh: () => void;
  onCopyDiagnostics: () => void;
}

function InfoPanel(props: InfoPanelProps) {
  const { state, busy, notice } = props;
  const [confirmClear, setConfirmClear] = useState(false);
  const site = state.site;
  const diagnostics = state.diagnostics;
  const rules = site ? getRulesForSite(site.id) : [];
  // Legacy opt-in filters are declared on rules, outside the default capability list.
  const features = FEATURE_ORDER.filter(
    (feature) =>
      site?.capabilities.includes(feature) || rules.some((rule) => rule.feature === feature),
  );
  const content = diagnostics?.availability;
  const core = diagnostics?.corePerformance;
  const pageFeatures = site && core?.pageType ? planFor(site, core.pageType).features : undefined;
  const other = features.filter(
    (feature) =>
      pageFeatures && site?.capabilities.includes(feature) && !pageFeatures.includes(feature),
  );
  const here = features.filter((feature) => !other.includes(feature));
  const toggle = (feature: FeatureId) => (
    <label class="toggle" key={feature}>
      <span>
        {featureLabel(feature)}
        {feature === 'continuity' && (
          <small id="continuity-description">{messages.continuityHint}</small>
        )}
      </span>
      <input
        type="checkbox"
        aria-label={featureLabel(feature)}
        aria-describedby={feature === 'continuity' ? 'continuity-description' : undefined}
        checked={state.features[feature] === true}
        disabled={busy || !site}
        onChange={(event) => props.onFeature(feature, event.currentTarget.checked)}
      />
    </label>
  );

  return (
    <section
      class="info"
      id="site-info"
      aria-label={messages.info}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        if (confirmClear) setConfirmClear(false);
        else props.onBack();
      }}
    >
      <header class="info-header">
        <button type="button" class="back-button" ref={props.backButton} onClick={props.onBack}>
          {'\u2190'} {messages.back}
        </button>
        <span class="info-title">{messages.info}</span>
      </header>

      <div class="info-body">
        <details open>
          <summary>{messages.sectionSite}</summary>
          <div class="rows">
            <Row label={messages.siteName} value={site ? labels.site(site) : messages.none} />
            <Row label={messages.currentStatus} value={statusText(props.status)} />
            {core?.pageType && <Row label={messages.pageType} value={labels.page(core.pageType)} />}
            {content && <Row label={messages.pageContent} value={labels.state(content.state)} />}
            <Row
              label={messages.adapterVersion}
              value={site ? site.adapterVersion : messages.none}
            />
            {site && (
              <Row label={messages.supportTier} value={messages.supportTiers[site.status]} />
            )}
            {diagnostics?.player && (
              <>
                <Row
                  label={messages.screen}
                  value={messages.playerStates[diagnostics.player.immersive]}
                />
                <Row
                  label={messages.barrage}
                  value={messages.playerStates[diagnostics.player.danmaku]}
                />
              </>
            )}
          </div>
        </details>

        <details>
          <summary>{messages.sectionFeatures}</summary>
          <p class="body-text">
            {site ? labels.site(site) + ' · ' + messages.featureScope : messages.unsupportedHint}
          </p>
          <div class="toggles">
            {here.map(toggle)}
            {other.length > 0 && <p class="body-text other-pages">{messages.otherPages}</p>}
            {other.map(toggle)}
          </div>
        </details>

        <details>
          <summary>{messages.sectionPermissions}</summary>
          <p class="body-text">{messages.permissionExplainer}</p>
          <div class="rows">
            <Row
              label={messages.currentStatus}
              value={state.granted ? messages.permissionGranted : messages.permissionMissing}
            />
          </div>
          <p class="body-text">{messages.permissionManageHow}</p>
        </details>

        <details>
          <summary>{messages.sectionRules}</summary>
          {rules.length === 0 ? (
            <p class="body-text">{messages.none}</p>
          ) : (
            <ul class="rules">
              {rules.map((rule) => (
                <RuleItem key={rule.id} rule={rule} />
              ))}
            </ul>
          )}
        </details>

        <details>
          <summary>{messages.sectionUpstream}</summary>
          <p class="body-text">{messages.upstreamExplainer}</p>
          <ul class="upstream">
            {UPSTREAM_REFERENCES.map((reference) => (
              <li class="upstream-item" key={reference.name}>
                <a href={reference.url} target="_blank" rel="noreferrer">
                  {reference.name}
                </a>
                <div class="rule-meta">
                  {messages.upstreamLicense}: {reference.license} · {messages.upstreamRevision}:{' '}
                  {reference.revision.slice(0, 10)}
                </div>
                <div class="rule-meta">
                  {locale === 'zh' ? reference.usageZh : reference.usageEn}
                </div>
              </li>
            ))}
          </ul>
        </details>

        <details
          onToggle={(event) => {
            if (!event.currentTarget.open) setConfirmClear(false);
          }}
        >
          <summary>{messages.sectionPrivacy}</summary>
          <p class="body-text">{messages.privacyExplainer}</p>
          <p class="body-text">{messages.privacyStorage}</p>
          <p class="body-text">{messages.privacyNetwork}</p>
          <p class="body-text">{messages.privacyClearHint}</p>
          <div class="actions">
            <button
              type="button"
              class={confirmClear ? 'secondary danger' : 'secondary'}
              disabled={busy}
              onClick={() => {
                if (confirmClear) props.onClear();
                setConfirmClear(!confirmClear);
              }}
            >
              {confirmClear ? messages.confirmClear : messages.clearData}
            </button>
            {confirmClear && (
              <button type="button" class="secondary" onClick={() => setConfirmClear(false)}>
                {messages.cancel}
              </button>
            )}
          </div>
        </details>

        <details>
          <summary>{messages.sectionDiagnostics}</summary>
          {diagnostics ? (
            <>
              {content && (
                <div class="rows regions">
                  <Row label={messages.pageContent} value={labels.state(content.state)} />
                  {labels.regions(content).map(({ key, label, value }) => (
                    <Row key={key} label={label} value={value} />
                  ))}
                </div>
              )}
              <div class="rows">
                <Row label={messages.currentStatus} value={statusText(props.status)} />
                <Row label={messages.hostMatch} value={site ? messages.yes : messages.no} />
                <Row
                  label={messages.scriptResponds}
                  value={diagnostics ? messages.yes : messages.no}
                />
                <Row
                  label={messages.contextState}
                  value={core?.pageState ? labels.context(core.pageState) : messages.none}
                />
                <Row
                  label={messages.gateAllows}
                  value={
                    diagnostics?.corePerformance
                      ? diagnostics.corePerformance.gateAllowed
                        ? messages.yes
                        : messages.no
                      : messages.none
                  }
                />

                <Row label={messages.localTime} value={localTime(diagnostics.lastRunAt)} />
                <Row
                  label={messages.diagnosticsDetected}
                  value={diagnostics.page.contentDetected ? messages.yes : messages.no}
                />
                <Row
                  label={messages.diagnosticsGate}
                  value={
                    diagnostics.gate
                      ? `${labels.gate(diagnostics.gate.gateType)} · ${confidenceLabel(
                          diagnostics.gate.confidence,
                        )}`
                      : messages.none
                  }
                />
                <Row
                  label={messages.diagnosticsGatePhase}
                  value={diagnostics.gate ? labels.phase(diagnostics.gate.phase) : messages.none}
                />
                <Row
                  label={messages.diagnosticsGateReason}
                  value={
                    diagnostics.gate ? labels.action(diagnostics.gate.policyAction) : messages.none
                  }
                />
                <Row
                  label={messages.diagnosticsGateView}
                  value={
                    diagnostics.gate
                      ? diagnostics.gate.restrictedViewShown
                        ? messages.yes
                        : messages.no
                      : messages.no
                  }
                />
                <Row
                  label={messages.diagnosticsRunning}
                  value={diagnostics.running ? messages.yes : messages.no}
                />
                <Row
                  label={messages.diagnosticsObserver}
                  value={diagnostics.observerActive ? messages.running : messages.no}
                />
                <Row label={messages.diagnosticsErrors} value={String(diagnostics.errors.length)} />
                <Row
                  label={messages.diagnosticsDegradations}
                  value={String(diagnostics.degradations.length)}
                />
                <Row
                  label={messages.diagnosticsPerf}
                  value={`${diagnostics.performance.p50Ms}ms / ${diagnostics.performance.p95Ms}ms`}
                />
              </div>
              <p class="body-text">{messages.copyHint}</p>
            </>
          ) : (
            <p class="body-text">{messages.diagnosticsEmpty}</p>
          )}
          <div class="actions">
            <button
              type="button"
              class="secondary"
              disabled={busy || !site}
              onClick={props.onRefresh}
            >
              {messages.refresh}
            </button>
            <button
              type="button"
              class="secondary"
              disabled={busy || state.tabId === null || !diagnostics}
              onClick={props.onCopyDiagnostics}
            >
              {messages.diagnosticsCopy}
            </button>
          </div>
        </details>

        <details>
          <summary>{messages.sectionProject}</summary>
          <p class="body-text">{messages.projectDescription}</p>
          <div class="rows">
            <Row label={messages.version} value={EXTENSION_VERSION} />
            <Row label={messages.license} value="AGPL-3.0-only" />
          </div>
          <p class="body-text">
            <a href={PROJECT_URL} target="_blank" rel="noreferrer">
              GitHub
            </a>
            {' · '}
            <a href={`${PROJECT_URL}/blob/main/CHANGELOG.md`} target="_blank" rel="noreferrer">
              {messages.changelog}
            </a>
            {' · '}
            <a href={ISSUES_URL} target="_blank" rel="noreferrer">
              {messages.feedback}
            </a>
          </p>
        </details>

        <details>
          <summary>{messages.sectionChangelog}</summary>
          <p class="body-text">{messages.currentRelease}</p>
          <p class="body-text">{messages.previousRelease}</p>
          <p class="body-text">{messages.releaseNotes}</p>
          <p class="body-text">{messages.releaseNotesPrev}</p>
        </details>
      </div>
      {notice ? (
        <p class="notice" role="status">
          {notice}
        </p>
      ) : null}
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div class="row">
      <span class="row-label">{label}</span>
      <span class="row-value">{value}</span>
    </div>
  );
}

function RuleItem({ rule }: { rule: Rule }) {
  const [title, impact] =
    locale === 'zh' ? [rule.description, rule.sideEffects] : englishRuleText(rule);
  return (
    <li class="rule">
      <div class="rule-title">{title}</div>
      <div class="rule-meta">
        {messages.ruleConfidence}: {confidenceLabel(rule.confidence)} · v{rule.version}
      </div>
      <div class="rule-meta">
        {messages.ruleSource}: {rule.source}
      </div>
      {rule.guard ? (
        <div class="rule-meta">
          {messages.ruleGuard}:{' '}
          {[
            rule.guard.requireAny ? `evidence(${rule.guard.requireAny.length})` : null,
            rule.guard.requireLoginSignal ? 'login-semantics' : null,
            rule.guard.maxMatches !== undefined ? `max=${rule.guard.maxMatches}` : null,
            rule.guard.protect ? `protect(${rule.guard.protect.length})` : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
      ) : null}
      {impact && impact !== messages.none ? (
        <div class="rule-meta">
          {messages.ruleSideEffects}: {impact}
        </div>
      ) : null}
    </li>
  );
}

function Logo({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      aria-hidden="true"
    >
      <path d="M5 3v18" />
      <path d="M5 3h14v13" />
    </svg>
  );
}

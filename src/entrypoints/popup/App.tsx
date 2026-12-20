import { useCallback, useEffect, useState } from 'preact/hooks';
import { getRulesForSite } from '@/adapters';
import {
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

const messages = getMessages();
const locale = detectLocale(globalThis.navigator?.language);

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
  features: {
    'login-wall': true,
    ads: true,
    'app-prompt': true,
    copy: true,
    video: true,
    recommend: false,
    live: true,
    player: true,
  },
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

function effectHint(state: ViewState): string {
  const d = state.diagnostics;
  if (!d?.running) return '';
  const core = d.corePerformance;
  if (state.site?.id === 'douyin') {
    if (!state.features.player || d.player?.enabled === false) return messages.playerOff;
    if (core?.gateAllowed === false || d.player?.immersive === 'blocked')
      return messages.playerBlocked;
    if (core?.pageState === 'pending') return messages.checking;
    const verified =
      d.player &&
      [d.player.immersive, d.player.danmaku].every((s) =>
        ['matched', 'applied', 'user'].includes(s),
      );
    return verified ? messages.playerOK : messages.playerPending;
  }
  if (core?.pageState === 'pending') return messages.checking;
  if (d.ruleStats.some((rule) => rule.matched > 0)) return messages.applied;
  return core?.pageState === 'ready' ? messages.noEffect : messages.runtimeReady;
}

function statusTone(kind: StatusKind): string {
  if (kind === 'running') {
    return 'dot dot-on';
  }
  if (kind === 'restricted') {
    return 'dot dot-warn';
  }
  if (kind === 'adapter-error') {
    return 'dot dot-error';
  }
  return 'dot';
}

export function App() {
  const [state, setState] = useState<ViewState>(INITIAL_STATE);
  const [showInfo, setShowInfo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const refresh = useCallback(async () => {
    const snapshot = await readSnapshot();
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
  }, []);

  useEffect(() => {
    refresh().catch(() => {
      setState((current) => ({ ...current, loading: false }));
    });
  }, [refresh]);

  const handleGlobal = async () => {
    setBusy(true);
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
    setBusy(true);
    setNotice('');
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
    setBusy(true);
    setNotice('');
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
    if (!site) {
      return;
    }
    setState((current) => ({
      ...current,
      features: { ...current.features, [feature]: enabled },
    }));
    try {
      await updateFeature(site, feature, enabled);
      await refresh();
    } catch {
      setNotice(messages.actionFailed);
      await refresh();
    }
  };

  const handleClear = async () => {
    try {
      await clearLocalData();
      setNotice(messages.clearDone);
      await refresh();
    } catch {
      setNotice(messages.actionFailed);
    }
  };

  const handleCopyDiagnostics = async () => {
    if (state.tabId === null) {
      return;
    }
    const diagnostics = (await fetchDiagnostics(state.tabId)) ?? state.diagnostics;
    if (!diagnostics) {
      return;
    }
    const copied = await copyToClipboard(diagnosticsToText(diagnostics));
    setNotice(copied ? messages.diagnosticsCopied : messages.actionFailed);
  };

  const site = state.site;
  const status = deriveStatus(state);
  const hint = status === 'running' ? effectHint(state) : statusHint(status);
  const checked = status !== 'unsupported' && state.granted && state.enabled;

  return (
    <div class="app">
      <header class="header" inert={showInfo}>
        <div class="brand">
          <Logo size={18} />
          <span class="brand-name">{messages.appName}</span>
        </div>
        <button
          type="button"
          class="info-button"
          aria-label={messages.info}
          title={messages.info}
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
      ) : !site ? (
        <main class="main" inert={showInfo}>
          <p class="site-name">{messages.unsupported}</p>
          <p class="status">{messages.unsupportedHint}</p>
        </main>
      ) : (
        <main class="main" inert={showInfo}>
          <div class="site-row">
            <h1 class="site-name">{site.name}</h1>
            <button
              type="button"
              class={checked ? 'switch switch-on' : 'switch'}
              role="switch"
              aria-checked={checked}
              aria-label={checked ? messages.toggleOff : messages.toggleOn}
              disabled={busy || !state.globallyEnabled}
              onClick={() => {
                void (checked ? handlePause() : handleEnable());
              }}
            >
              <span class="switch-thumb" aria-hidden="true" />
            </button>
          </div>
          <p class="status" role="status">
            <span class={statusTone(status)} aria-hidden="true" />
            {statusText(status)}
          </p>
          {hint ? <p class="hint">{hint}</p> : null}
          {notice ? <p class="notice">{notice}</p> : null}
        </main>
      )}

      {!state.loading && (
        <div class="global-row" inert={showInfo}>
          <button
            class="global-toggle"
            type="button"
            role="switch"
            aria-checked={state.globallyEnabled}
            disabled={busy}
            onClick={() => void handleGlobal()}
          >
            <span aria-hidden="true" class={state.globallyEnabled ? 'dot dot-on' : 'dot'} />
            {locale === 'zh' ? '全局启用' : 'Enable globally'}
          </button>
          <a href={ISSUES_URL} target="_blank" rel="noreferrer">
            {messages.feedback}
          </a>
        </div>
      )}
      {showInfo ? (
        <InfoPanel
          state={state}
          status={status}
          onBack={() => {
            setShowInfo(false);
            setNotice('');
          }}
          onFeature={handleFeature}
          onClear={handleClear}
          onCopyDiagnostics={handleCopyDiagnostics}
          busy={busy}
          notice={notice}
        />
      ) : null}
    </div>
  );
}

interface InfoPanelProps {
  state: ViewState;
  status: StatusKind;
  busy: boolean;
  notice: string;
  onBack: () => void;
  onFeature: (feature: FeatureId, enabled: boolean) => void;
  onClear: () => void;
  onCopyDiagnostics: () => void;
}

function InfoPanel(props: InfoPanelProps) {
  const { state, busy, notice } = props;
  const site = state.site;
  const diagnostics = state.diagnostics;
  const rules = site ? getRulesForSite(site.id) : [];

  return (
    <section class="info" aria-label={messages.info}>
      <header class="info-header">
        <button type="button" class="back-button" onClick={props.onBack}>
          {'\u2190'} {messages.back}
        </button>
        <span class="info-title">{messages.appName}</span>
      </header>

      <div class="info-body">
        <details open>
          <summary>{messages.sectionSite}</summary>
          <div class="rows">
            <Row label={messages.siteName} value={site ? site.name : messages.none} />
            <Row
              label={messages.adapterVersion}
              value={site ? site.adapterVersion : messages.none}
            />
            {site && (
              <Row label={messages.supportTier} value={messages.supportTiers[site.status]} />
            )}
            <Row label={messages.currentStatus} value={statusText(props.status)} />
            <Row label={messages.hostMatch} value={site ? messages.yes : messages.no} />
            <Row label={messages.scriptResponds} value={diagnostics ? messages.yes : messages.no} />
            <Row
              label={messages.contextState}
              value={diagnostics?.corePerformance?.pageState ?? messages.none}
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
            <Row label={messages.lastRun} value={diagnostics?.lastRunAt ?? messages.none} />
            <Row
              label={messages.capabilities}
              value={
                site
                  ? site.capabilities.map((feature) => featureLabel(feature)).join(' · ')
                  : messages.none
              }
            />
          </div>
        </details>

        <details>
          <summary>{messages.sectionFeatures}</summary>
          <div class="toggles">
            {FEATURE_ORDER.map((feature) => (
              <label class="toggle" key={feature}>
                <input
                  type="checkbox"
                  checked={state.features[feature]}
                  disabled={busy || !site}
                  onChange={(event) =>
                    props.onFeature(feature, (event.currentTarget as HTMLInputElement).checked)
                  }
                />
                <span>{featureLabel(feature)}</span>
              </label>
            ))}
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

        <details>
          <summary>{messages.sectionPrivacy}</summary>
          <p class="body-text">{messages.privacyExplainer}</p>
          <p class="body-text">{messages.privacyStorage}</p>
          <p class="body-text">{messages.privacyNetwork}</p>
          <p class="body-text">{messages.privacyClearHint}</p>
          <button type="button" class="secondary" onClick={props.onClear}>
            {messages.clearData}
          </button>
        </details>

        <details>
          <summary>{messages.sectionDiagnostics}</summary>
          {diagnostics ? (
            <div class="rows">
              <Row label={messages.currentStatus} value={statusText(props.status)} />
              <Row
                label={messages.diagnosticsDetected}
                value={diagnostics.page.contentDetected ? messages.yes : messages.no}
              />
              <Row
                label={messages.diagnosticsGate}
                value={
                  diagnostics.gate
                    ? `${diagnostics.gate.gateType} · ${diagnostics.gate.content} · ${confidenceLabel(
                        diagnostics.gate.confidence,
                      )}`
                    : messages.none
                }
              />
              <Row
                label={messages.diagnosticsGatePhase}
                value={
                  diagnostics.gate
                    ? `${diagnostics.gate.phase} · ${diagnostics.gate.policyAction}`
                    : messages.none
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
          ) : (
            <p class="body-text">{messages.diagnosticsEmpty}</p>
          )}
          <button
            type="button"
            class="secondary"
            disabled={state.tabId === null}
            onClick={props.onCopyDiagnostics}
          >
            {messages.diagnosticsCopy}
          </button>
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
          <p class="body-text">{messages.releaseNotes}</p>
          <p class="body-text">{messages.releaseNotesPrev}</p>
        </details>

        {notice ? <p class="notice">{notice}</p> : null}
      </div>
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
  return (
    <li class="rule">
      <div class="rule-title">{rule.description}</div>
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
      {rule.sideEffects ? (
        <div class="rule-meta">
          {messages.ruleSideEffects}: {rule.sideEffects}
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

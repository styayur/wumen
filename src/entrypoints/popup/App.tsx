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
  revokeSiteAccess,
  updateFeature,
} from './api';

const messages = getMessages();
const locale = detectLocale(globalThis.navigator?.language);

interface ViewState {
  loading: boolean;
  site: SiteDefinition | null;
  granted: boolean;
  enabled: boolean;
  features: FeatureFlags;
  tabId: number | null;
  diagnostics: AdapterDiagnostics | null;
}

const INITIAL_STATE: ViewState = {
  loading: true,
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

  const handlePrimary = async () => {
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
    } catch {
      setNotice(messages.actionFailed);
      await refresh();
    }
  };

  const handleRevoke = async () => {
    const site = state.site;
    if (!site) {
      return;
    }
    setBusy(true);
    try {
      await revokeSiteAccess(site, state.tabId);
      setNotice(messages.revokeDone);
      await refresh();
    } catch {
      setNotice(messages.actionFailed);
    } finally {
      setBusy(false);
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
  const statusText = !site
    ? ''
    : !state.granted
      ? messages.needsPermission
      : state.enabled
        ? messages.enabled
        : messages.paused;
  const actionLabel = !state.granted
    ? messages.enable
    : state.enabled
      ? messages.pause
      : messages.resume;
  const showNotRunning =
    Boolean(site) &&
    state.granted &&
    state.enabled &&
    state.diagnostics !== null &&
    !state.diagnostics.running;

  return (
    <div class="app">
      <header class="header">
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
        <main class="main">
          <p class="status">{messages.loading}</p>
        </main>
      ) : !site ? (
        <main class="main">
          <p class="site-name">{messages.unsupported}</p>
          <p class="status">{messages.unsupportedHint}</p>
        </main>
      ) : (
        <main class="main">
          <p class="site-name">{site.name}</p>
          <p class="status">
            <span
              class={state.granted && state.enabled ? 'dot dot-on' : 'dot'}
              aria-hidden="true"
            />
            {statusText}
          </p>
          {showNotRunning ? <p class="hint">{messages.notRunning}</p> : null}
          <button
            type="button"
            class={state.granted && state.enabled ? 'primary primary-pause' : 'primary'}
            disabled={busy}
            onClick={() => {
              void (state.granted && state.enabled ? handlePause() : handlePrimary());
            }}
          >
            {actionLabel}
          </button>
          {notice ? <p class="notice">{notice}</p> : null}
        </main>
      )}

      <footer class="footer">{messages.footer}</footer>

      {showInfo ? (
        <InfoPanel
          state={state}
          onBack={() => {
            setShowInfo(false);
            setNotice('');
          }}
          onFeature={handleFeature}
          onRevoke={handleRevoke}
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
  busy: boolean;
  notice: string;
  onBack: () => void;
  onFeature: (feature: FeatureId, enabled: boolean) => void;
  onRevoke: () => void;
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
            <Row
              label={messages.currentStatus}
              value={
                diagnostics
                  ? diagnostics.running
                    ? messages.running
                    : messages.notRunning
                  : messages.none
              }
            />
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
          <p class="body-text">{messages.permissionWhy}</p>
          <p class="body-text">{messages.permissionWhyNotAll}</p>
          <p class="body-text">{messages.permissionRevokeHow}</p>
          {site && state.granted ? (
            <button type="button" class="secondary" disabled={busy} onClick={props.onRevoke}>
              {messages.revokePermission}
            </button>
          ) : null}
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
              <Row label={messages.diagnosticsDetected} value={site ? site.name : messages.no} />
              <Row
                label={messages.diagnosticsRunning}
                value={diagnostics.running ? messages.yes : messages.no}
              />
              <Row
                label={messages.diagnosticsObserver}
                value={diagnostics.observerActive ? messages.running : messages.no}
              />
              <Row label={messages.diagnosticsErrors} value={String(diagnostics.errors.length)} />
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

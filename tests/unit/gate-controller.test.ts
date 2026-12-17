import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GateController } from '@/core/gate-intelligence';
import type {
  ContentAvailability,
  ContentProbe,
  GateProfile,
  GateSelectorSignal,
} from '@/core/gate-intelligence/types';
import { allFeatures } from '../helpers';

const URL = 'https://www.rednote.com/explore/abc123';

function probe(state: { availability: ContentAvailability }): ContentProbe {
  return {
    detectPageType: () => 'note',
    inspect: () => ({
      availability: state.availability,
      confidence: state.availability === 'empty' ? 'high' : 'high',
      evidence: [
        {
          source: 'content',
          value: `content:test:${state.availability}`,
          confidence: 'high',
          timestamp: 0,
        },
      ],
    }),
  };
}

function selector(
  id: string,
  selectors: string[],
  confidence: GateSelectorSignal['confidence'] = 'high',
): GateSelectorSignal {
  return { id, selectors, confidence };
}

function profile(
  overrides: Partial<GateProfile>,
  state: { availability: ContentAvailability },
): GateProfile {
  return {
    siteId: 'rednote',
    loginSignals: [],
    captchaSignals: [],
    riskSignals: [],
    paywallSignals: [],
    geoSignals: [],
    appPromoSignals: [],
    restrictedRoutes: [],
    loginContainers: [],
    softGateCloseSelectors: [],
    loginTriggerSelectors: [],
    contentProbe: probe(state),
    ...overrides,
  };
}

function controller(
  gateProfile: GateProfile,
  options: { userInitiated?: () => boolean } = {},
): GateController {
  const instance = new GateController({
    document,
    profile: gateProfile,
    getUrl: () => URL,
    features: allFeatures(),
    language: 'zh-CN',
    isUserInitiated: options.userInitiated,
  });
  instance.start();
  // The first forced pass binds the URL; the second performs the evaluation.
  instance.evaluateNow(true);
  instance.evaluateNow(true);
  return instance;
}

describe('GateController', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
    document.querySelectorAll('[data-wumen-restricted]').forEach((node) => node.remove());
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the restricted view for a high-confidence captcha with no content', () => {
    document.body.innerHTML = '<div class="geetest_panel">安全验证</div>';
    const gate = controller(
      profile(
        { captchaSignals: [selector('captcha', ['.geetest_panel'])] },
        { availability: 'empty' },
      ),
    );

    const diagnostics = gate.getDiagnostics();
    expect(diagnostics.gateType).toBe('captcha');
    expect(diagnostics.content).toBe('empty');
    expect(diagnostics.restrictedViewShown).toBe(true);
    expect(diagnostics.phase).toBe('restricted');
    expect(gate.isRestricted).toBe(true);
    const paragraph = document
      .querySelector('[data-wumen-restricted]')
      ?.shadowRoot?.querySelector('p');
    expect(paragraph?.textContent).toContain('安全验证');

    gate.dispose();
    expect(document.querySelectorAll('[data-wumen-restricted]')).toHaveLength(0);
  });

  it('does not show a prompt on an unattributed empty page', () => {
    const gate = controller(profile({}, { availability: 'empty' }), {});
    expect(gate.getDiagnostics().gateType).toBe('none');
    expect(gate.getDiagnostics().restrictedViewShown).toBe(false);
    gate.dispose();
  });

  it('closes a native soft login and recovers usable content', () => {
    document.body.innerHTML =
      '<div class="note-content">正文</div>' +
      '<div class="login-container"><button class="close-button" id="close">×</button></div>';
    let clicked = false;
    document.getElementById('close')?.addEventListener('click', () => {
      clicked = true;
      document.querySelector('.login-container')?.remove();
    });

    const gate = controller(
      profile(
        {
          loginSignals: [selector('login', ['.login-container'])],
          loginContainers: ['.login-container'],
          softGateCloseSelectors: ['.close-button'],
        },
        { availability: 'ready' },
      ),
    );

    expect(clicked).toBe(true);
    expect(gate.getDiagnostics().restrictedViewShown).toBe(false);
    expect(gate.getDiagnostics().recoveryAttempts).toBe(1);

    vi.advanceTimersByTime(600);
    expect(gate.getDiagnostics().phase).toBe('recovered');
    expect(gate.getDiagnostics().recoveryAttempts).toBe(0);
    gate.dispose();
  });

  it('keeps a user-opened login surface untouched', () => {
    document.body.innerHTML =
      '<div class="login-container"><button class="close-button" id="close">×</button></div>';
    let clicked = false;
    document.getElementById('close')?.addEventListener('click', () => {
      clicked = true;
    });

    const gate = controller(
      profile(
        {
          loginSignals: [selector('login', ['.login-container'])],
          loginContainers: ['.login-container'],
          softGateCloseSelectors: ['.close-button'],
        },
        { availability: 'empty' },
      ),
      { userInitiated: () => true },
    );

    expect(clicked).toBe(false);
    expect(gate.getDiagnostics().restrictedViewShown).toBe(false);
    expect(gate.getDiagnostics().userInitiated).toBe(true);
    gate.dispose();
  });

  it('hides and restores an app promotion reversibly', () => {
    document.body.innerHTML = '<button class="open-app-btn">打开 App</button>';
    const gate = controller(
      profile(
        { appPromoSignals: [selector('open-app', ['.open-app-btn'])] },
        { availability: 'ready' },
      ),
    );

    const promo = document.querySelector('.open-app-btn');
    expect(promo?.getAttribute('data-wumen-gate-promo')).toBe(gate.instanceId);
    expect(document.querySelector('[data-wumen-gate-style]')).not.toBeNull();

    promo?.remove();
    gate.evaluateNow(true);
    expect(document.querySelector('[data-wumen-gate-style]')).toBeNull();
    gate.dispose();
  });

  it('removes the restricted view when content becomes available', () => {
    document.body.innerHTML = '<div class="geetest_panel">安全验证</div>';
    const state: { availability: ContentAvailability } = { availability: 'empty' };
    const gate = controller(
      profile({ captchaSignals: [selector('captcha', ['.geetest_panel'])] }, state),
    );
    expect(gate.getDiagnostics().restrictedViewShown).toBe(true);

    state.availability = 'ready';
    gate.evaluateNow(true);
    expect(gate.getDiagnostics().restrictedViewShown).toBe(false);
    expect(gate.getDiagnostics().phase).toBe('recovered');
    expect(document.querySelectorAll('[data-wumen-restricted]')).toHaveLength(0);
    gate.dispose();
  });

  it('updates the sentence when the gate type changes while restricted', () => {
    document.body.innerHTML =
      '<div class="geetest_panel">安全验证</div><div class="paywall">会员专享</div>';
    const gate = controller(
      profile(
        {
          captchaSignals: [selector('captcha', ['.geetest_panel'])],
          paywallSignals: [selector('paywall', ['.paywall'])],
        },
        { availability: 'empty' },
      ),
    );
    const paragraph = (): Element | null | undefined =>
      document.querySelector('[data-wumen-restricted]')?.shadowRoot?.querySelector('p');
    expect(paragraph()?.textContent).toContain('安全验证');

    document.querySelector('.geetest_panel')?.remove();
    gate.evaluateNow(true);
    expect(paragraph()?.textContent).toContain('会员');
    expect(document.querySelectorAll('[data-wumen-restricted]')).toHaveLength(1);
    gate.dispose();
  });

  it('keeps evidence captured before legacy rules hide the login container', () => {
    document.body.innerHTML =
      '<div class="note-content">正文</div>' +
      '<div class="login-container" id="login"><button class="close-button">×</button></div>';
    const gate = new GateController({
      document,
      profile: profile(
        {
          loginSignals: [selector('login', ['.login-container'])],
          loginContainers: ['.login-container'],
          softGateCloseSelectors: ['.close-button'],
        },
        { availability: 'ready' },
      ),
      getUrl: () => URL,
      features: allFeatures(),
    });
    gate.captureBaseline();

    // Legacy rule hides the container in the same tick as initialization.
    const login = document.getElementById('login')!;
    login.setAttribute('data-wumen-hidden', 'old:login');
    login.style.display = 'none';

    gate.start();
    gate.evaluateNow(true);
    gate.evaluateNow(true);

    const diagnostics = gate.getDiagnostics();
    expect(diagnostics.gateType).toBe('soft-login');
    expect(diagnostics.content).toBe('ready');
    expect(diagnostics.restrictedViewShown).toBe(false);
    gate.dispose();
  });

  it('hides a closeless login modal reversibly and releases the scroll lock', () => {
    document.documentElement.className = 'reds-lock-scroll';
    document.body.innerHTML =
      '<main id="main">正文</main>' +
      '<div class="xhs-login-modal" id="modal"><section class="xhs-login-card">登录</section></div>' +
      '<div class="xhs-login-backdrop" id="backdrop"></div>';
    const gate = controller(
      profile(
        {
          loginSignals: [selector('modal', ['.xhs-login-modal'])],
          loginContainers: ['.xhs-login-modal'],
          loginBackdrops: ['.xhs-login-backdrop'],
          scrollLockClasses: ['reds-lock-scroll'],
        },
        { availability: 'ready' },
      ),
    );

    expect(document.getElementById('modal')?.getAttribute('data-wumen-gate-login')).toBe(
      gate.instanceId,
    );
    expect(document.getElementById('backdrop')?.getAttribute('data-wumen-gate-login')).toBe(
      gate.instanceId,
    );
    expect(document.querySelector('[data-wumen-gate-login-style]')).not.toBeNull();
    expect(document.documentElement.classList.contains('reds-lock-scroll')).toBe(false);
    expect(gate.getDiagnostics().restrictedViewShown).toBe(false);
    expect(document.getElementById('main')).not.toBeNull();

    gate.dispose();
    expect(document.querySelector('[data-wumen-gate-login]')).toBeNull();
    expect(document.querySelector('[data-wumen-gate-login-style]')).toBeNull();
    // The surface itself stays in the DOM, so the site lock is restored.
    expect(document.documentElement.classList.contains('reds-lock-scroll')).toBe(true);
    document.documentElement.className = '';
  });

  it('matches the seven-row gate state matrix for real-state transitions', () => {
    const rows: Array<{
      name: string;
      overrides: Partial<GateProfile>;
      html: string;
      availability: ContentAvailability;
      userInitiated?: boolean;
      gateType: string;
      action: string;
      playerAllowed: boolean;
      restricted: boolean;
    }> = [
      {
        name: 'none/ready',
        overrides: {},
        html: '<div class="note-content">正文</div>',
        availability: 'ready',
        gateType: 'none',
        action: 'none',
        playerAllowed: true,
        restricted: false,
      },
      {
        name: 'app-promo/ready',
        overrides: { appPromoSignals: [selector('open-app', ['.open-app-btn'])] },
        html: '<div class="note-content">正文</div><button class="open-app-btn">打开 App</button>',
        availability: 'ready',
        gateType: 'app-promo',
        action: 'hide-app-promo',
        playerAllowed: true,
        restricted: false,
      },
      {
        name: 'soft-login/ready',
        overrides: {
          loginSignals: [selector('login', ['.login-container'])],
          loginContainers: ['.login-container'],
        },
        html: '<div class="note-content">正文</div><div class="login-container">登录</div>',
        availability: 'ready',
        gateType: 'soft-login',
        action: 'recover-soft-login',
        playerAllowed: true,
        restricted: false,
      },
      {
        name: 'soft-login/empty',
        overrides: {
          loginSignals: [selector('login', ['.login-container'])],
          loginContainers: ['.login-container'],
        },
        html: '<div class="login-container">登录</div>',
        availability: 'empty',
        gateType: 'soft-login',
        action: 'recheck',
        playerAllowed: true,
        restricted: false,
      },
      {
        name: 'auth-required/empty',
        overrides: {
          blockingLoginSignals: [selector('blocking-login', ['[id^="login-full-panel-"] > *'])],
        },
        html: '<div id="login-full-panel-x"><div>请登录</div></div>',
        availability: 'empty',
        gateType: 'auth-required',
        // A native blocking login panel is protected, never covered: the adapter
        // reports restricted but Wumen performs no policy action on it.
        action: 'none',
        playerAllowed: false,
        restricted: true,
      },
      {
        name: 'captcha/empty',
        overrides: { captchaSignals: [selector('captcha', ['.geetest_panel'])] },
        html: '<div class="geetest_panel">安全验证</div>',
        availability: 'empty',
        gateType: 'captcha',
        action: 'show-restricted',
        playerAllowed: false,
        restricted: true,
      },
      {
        name: 'user-login-intent',
        overrides: {
          loginSignals: [selector('login', ['.login-container'])],
          loginContainers: ['.login-container'],
        },
        html: '<div class="login-container">登录</div>',
        availability: 'empty',
        userInitiated: true,
        gateType: 'soft-login',
        action: 'none',
        playerAllowed: false,
        restricted: false,
      },
    ];

    for (const row of rows) {
      document.body.innerHTML = row.html;
      const gate = controller(profile(row.overrides, { availability: row.availability }), {
        userInitiated: row.userInitiated ? () => true : undefined,
      });
      const diagnostics = gate.getDiagnostics();
      expect(diagnostics.gateType, row.name).toBe(row.gateType);
      expect(diagnostics.policyAction, row.name).toBe(row.action);
      expect(gate.allowsFeature('player'), row.name).toBe(row.playerAllowed);
      expect(gate.isRestricted, row.name).toBe(row.restricted);
      gate.dispose();
    }
  });

  it('evaluates even when mutations keep requesting a debounced pass', () => {
    let inspections = 0;
    const counting: ContentProbe = {
      detectPageType: () => 'note',
      inspect: () => {
        inspections += 1;
        return {
          availability: 'ready',
          confidence: 'high',
          evidence: [
            {
              source: 'content',
              value: 'content:test:ready',
              confidence: 'high',
              timestamp: Date.now(),
            },
          ],
        };
      },
    };
    const gate = new GateController({
      document,
      profile: profile({ contentProbe: counting }, { availability: 'ready' }),
      getUrl: () => URL,
      features: allFeatures(),
    });
    gate.start();
    for (let tick = 0; tick < 30; tick += 1) {
      gate.requestEvaluation();
      vi.advanceTimersByTime(100);
    }
    expect(inspections).toBeGreaterThan(0);
    gate.dispose();
  });
});

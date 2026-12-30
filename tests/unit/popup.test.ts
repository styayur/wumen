import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getRulesForSite } from '@/adapters';
import { createEmptyDiagnostics } from '@/core/diagnostics';
import { createDefaultSiteSettings } from '@/core/settings';
import { App } from '@/entrypoints/popup/App';
import { englishRuleText } from '@/entrypoints/popup/rule-labels';
import { clearLocalData, readSnapshot, updateFeature } from '@/entrypoints/popup/api';
import { requireSiteById, SITE_DEFINITIONS } from '@/shared/sites';
import { getMessages } from '@/shared/i18n';

vi.mock('@/entrypoints/popup/api', () => ({
  readSnapshot: vi.fn(),
  clearLocalData: vi.fn(),
  updateFeature: vi.fn(),
}));

const messages = getMessages();
const root = document.createElement('div');
function query<T extends HTMLElement = HTMLButtonElement>(selector: string): T {
  const result = root.querySelector<T>(selector);
  if (!result) throw new Error('Missing ' + selector);
  return result;
}

async function open() {
  const diagnostics = createEmptyDiagnostics('douyin', '0.9.0', 'https://www.douyin.com/user/demo');
  diagnostics.running = true;
  diagnostics.availability = {
    state: 'PARTIAL',
    regions: { works: 'AVAILABLE', pagination: 'LOGIN_REQUIRED' },
  };
  const settings = createDefaultSiteSettings();
  vi.mocked(readSnapshot).mockResolvedValue({
    diagnostics,
    settings,
    site: requireSiteById('douyin'),
    url: diagnostics.url,
    granted: true,
    globallyEnabled: true,
    tabId: 5,
  });
  document.body.append(root);
  await act(async () => {
    render(h(App, {}), root);
  });
  await vi.waitFor(() => expect(root.querySelector('.site-name, .retry')).not.toBeNull());
  await act(async () => {
    query('.info-button').click();
  });
}

afterEach(() => {
  render(null, root);
  root.remove();
  vi.resetAllMocks();
});

describe('popup', () => {
  it('has English labels and impact descriptions for every bundled rule', () => {
    for (const site of SITE_DEFINITIONS) {
      for (const rule of getRulesForSite(site.id)) {
        const [title, impact] = englishRuleText(rule);
        expect(title).not.toBe(rule.id);
        expect(title).not.toMatch(/[\u4e00-\u9fff]/);
        if (rule.sideEffects && rule.sideEffects !== '无') expect(impact).toBeTruthy();
      }
    }
  });

  it('keeps partial access local, focuses Back, and returns to the info button on Escape', async () => {
    await open();
    expect(query('.hint').textContent).toBe(messages.partial);
    expect(query('.limit').textContent).toBe(messages.moreLogin);
    expect(query('.switch').getAttribute('aria-describedby')).toBe('site-hint');
    expect(query('.info-button').getAttribute('aria-expanded')).toBe('true');
    expect(query('.status').textContent).toBe(messages.statusRunning);
    expect(query('.regions').textContent).toMatch(/分页需要登录|More resultsSign-in required/);
    expect(document.activeElement).toBe(query('.back-button'));
    await act(async () => {
      query('.back-button').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });
    expect(root.querySelector('.info')).toBeNull();
    expect(document.activeElement).toBe(query('.info-button'));
  });

  it('keeps continuity opt-in and restores the old setting if saving fails', async () => {
    await open();
    const check = query<HTMLInputElement>('.toggle:has(small) input');
    expect(check.checked).toBe(false);
    vi.mocked(updateFeature).mockRejectedValueOnce(new Error('denied'));
    await act(async () => {
      check.click();
    });
    expect(updateFeature).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'douyin' }),
      'continuity',
      true,
    );
    expect(check.checked).toBe(false);
    expect(query('.notice').textContent).toBe(messages.actionFailed);
  });

  it('keeps an explicit choice if only the follow-up status read failed', async () => {
    await open();
    const check = query<HTMLInputElement>('.toggle:has(small) input');
    expect(check.getAttribute('aria-describedby')).toBe('continuity-description');
    vi.mocked(readSnapshot).mockRejectedValueOnce(new Error('offline'));
    await act(async () => {
      check.click();
    });
    await vi.waitFor(() => expect(query('.notice').textContent).toBe(messages.settingsSaved));
    expect(check.checked).toBe(true);
  });

  it('offers retry on initial read failure without claiming site support or global state', async () => {
    vi.mocked(readSnapshot).mockRejectedValueOnce(new Error('unavailable'));
    await open();
    expect(query('[role=alert]').textContent).toBe(messages.loadError);
    expect(root.querySelector('.global-toggle, .site-name')).toBeNull();
    await act(async () => {
      query('.retry').click();
    });
    await vi.waitFor(() => expect(query('.status').textContent).toBe(messages.statusRunning));
    expect(query('.switch').getAttribute('aria-checked')).toBe('true');
  });

  it('does not report a successful refresh when the site stopped responding', async () => {
    await open();
    const snapshot = await readSnapshot();
    vi.mocked(readSnapshot).mockResolvedValueOnce({ ...snapshot, diagnostics: null });
    await act(async () => {
      query('details:nth-of-type(7) button').click();
    });
    await vi.waitFor(() => expect(query('.notice').textContent).toBe(messages.diagnosticsEmpty));
    expect(query('details:nth-of-type(7) button:last-child').disabled).toBe(true);
    expect(root.querySelector('.regions')).toBeNull();
  });

  it('requires explicit confirmation before clearing all site settings', async () => {
    await open();
    const clear = query('details:nth-of-type(6) button');
    await act(async () => {
      clear.click();
    });
    expect(clearLocalData).not.toHaveBeenCalled();
    expect(clear.textContent).toBe(messages.confirmClear);
    await act(async () => {
      clear.click();
    });
    expect(clearLocalData).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(query('.notice').textContent).toBe(messages.clearDone));
  });
});

import { createAdapterForSite } from '@/adapters';
import { allFeatures } from '../helpers';
import { afterEach, expect, it } from 'vitest';
import { inspectContent } from '@/core/content';
import { requireSiteById } from '@/shared/sites';
import { collectGateEvidence } from '@/core/gate-intelligence/evidence-collector';
import { GATE_PROFILES } from '@/adapters/gates';

afterEach(() => {
  document.title = '';
  document.body.replaceChildren();
});
it('recognizes rendered Bilibili public threads and scoped recommendations without reading private text', () => {
  document.body.innerHTML =
    '<bili-comments></bili-comments><div class="recommend-list-v1"><div class="video-page-card-small">Public work</div></div>';
  const host = document.querySelector('bili-comments')!;
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML =
    '<bili-comments-spinner></bili-comments-spinner><bili-comment-thread-renderer></bili-comment-thread-renderer>';
  const probe = () => inspectContent(document, requireSiteById('bilibili'), 'player').regions;
  expect(probe()).toMatchObject({ comments: 'AVAILABLE', feed: 'AVAILABLE' });
  root.querySelector('bili-comment-thread-renderer')!.setAttribute('hidden', '');
  expect(probe().comments).toBe('UNKNOWN');
  root.querySelector('bili-comment-thread-renderer')!.removeAttribute('hidden');
  host.setAttribute('aria-hidden', 'true');
  document.querySelector('.recommend-list-v1')!.className = '';
  expect(probe()).toMatchObject({ comments: 'UNKNOWN', feed: 'UNKNOWN' });
});
it('protects a Douyin search verification shell only with corroborating structure', () => {
  document.body.innerHTML = '<div id="root"></div><iframe></iframe>';
  const check = () =>
    collectGateEvidence(document, 'https://www.douyin.com/search/public', GATE_PROFILES.douyin);
  expect(check().hits.captcha).toEqual([]);
  document.title = '验证码';
  expect(check().hits.captcha).toEqual([document.querySelector('iframe')]);
  expect(JSON.stringify(check().evidence)).not.toContain(document.title);
  document.body.insertAdjacentHTML('beforeend', '<main><a href="/video/42">Work</a></main>');
  expect(check().hits.captcha).toEqual([]);
  document.querySelector('main')!.remove();
  document.querySelector('iframe')!.hidden = true;
  expect(check().hits.captcha).toEqual([]);
});

it('refreshes a delayed native Douyin verification frame on an otherwise empty search shell', async () => {
  document.title = '验证码';
  document.body.innerHTML = '<div id="root"></div>';
  const adapter = createAdapterForSite('douyin', {
    document,
    features: allFeatures(),
    getUrl: () => 'https://www.douyin.com/search/public',
  })!;
  await adapter.initialize();
  try {
    expect(adapter.getDiagnostics().gate?.gateType).toBe('none');
    const f = document.createElement('iframe');
    document.getElementById('root')!.append(f);
    await expect
      .poll(() => adapter.getDiagnostics().gate?.gateType, { timeout: 1500 })
      .toBe('captcha');
    expect(adapter.getDiagnostics().gate?.restrictedViewShown).toBe(false);
    expect(f.isConnected).toBe(true);
    f.remove();
    await expect
      .poll(() => adapter.getDiagnostics().gate?.gateType, { timeout: 1500 })
      .toBe('none');
  } finally {
    adapter.dispose();
  }
});

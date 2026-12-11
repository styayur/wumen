import { beforeEach, describe, expect, it } from 'vitest';
import {
  combineProbes,
  isElementRendered,
  probeCards,
  probeImages,
  probeText,
  probeVideo,
  sanitizePathname,
  textLength,
} from '@/core/gate-intelligence/content-verifier';

function loadedImage(): HTMLImageElement {
  const image = document.createElement('img');
  Object.defineProperty(image, 'naturalWidth', { value: 640 });
  Object.defineProperty(image, 'naturalHeight', { value: 480 });
  return image;
}

describe('content verifier', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('measures text without whitespace', () => {
    const element = document.createElement('div');
    element.textContent = ' a b\n\tc ';
    expect(textLength(element)).toBe(3);
  });

  it('treats hidden, aria-hidden and transparent elements as not rendered', () => {
    const plain = document.createElement('div');
    const hidden = document.createElement('div');
    hidden.hidden = true;
    const aria = document.createElement('div');
    aria.setAttribute('aria-hidden', 'true');
    const display = document.createElement('div');
    display.style.display = 'none';
    const invisible = document.createElement('div');
    invisible.style.visibility = 'hidden';
    const transparent = document.createElement('div');
    transparent.style.opacity = '0';
    document.body.append(plain, hidden, aria, display, invisible, transparent);

    expect(isElementRendered(plain)).toBe(true);
    expect(isElementRendered(hidden)).toBe(false);
    expect(isElementRendered(aria)).toBe(false);
    expect(isElementRendered(display)).toBe(false);
    expect(isElementRendered(invisible)).toBe(false);
    expect(isElementRendered(transparent)).toBe(false);
  });

  it('treats an element inside a hidden ancestor as not rendered', () => {
    document.body.innerHTML =
      '<div class="sheet" style="display:none"><div class="inner" id="nested">正文</div></div>' +
      '<div aria-hidden="true"><div class="inner" id="aria-nested">正文</div></div>';
    expect(isElementRendered(document.getElementById('nested')!)).toBe(false);
    expect(isElementRendered(document.getElementById('aria-nested')!)).toBe(false);
  });

  it('grades article text as ready, partial or empty', () => {
    document.body.innerHTML = `<div class="article">${'字'.repeat(80)}</div>`;
    expect(
      probeText(document, { selectors: ['.article'], minLength: 80 }, 'article').availability,
    ).toBe('ready');

    document.body.innerHTML = '<div class="article">短短的正文</div>';
    expect(
      probeText(document, { selectors: ['.article'], minLength: 80 }, 'article').availability,
    ).toBe('partial');

    document.body.innerHTML = '<div class="article"> </div>';
    expect(
      probeText(document, { selectors: ['.article'], minLength: 80 }, 'article').availability,
    ).toBe('empty');

    document.body.innerHTML = '';
    expect(
      probeText(document, { selectors: ['.article'], minLength: 80 }, 'article').availability,
    ).toBe('empty');
  });

  it('refuses to call an unloaded image note ready', () => {
    document.body.innerHTML = '<img class="photo" /><img class="photo" />';
    expect(
      probeImages(document, { selectors: ['.photo'], minLoaded: 1 }, 'note').availability,
    ).toBe('partial');

    document.body
      .querySelector('.photo')
      ?.replaceWith(Object.assign(loadedImage(), { className: 'photo' }));
    expect(
      probeImages(document, { selectors: ['.photo'], minLoaded: 1 }, 'note').availability,
    ).toBe('ready');
  });

  it('reports a video shell separately from a playable media element', () => {
    document.body.innerHTML = '<video class="player"></video>';
    expect(probeVideo(document, { selectors: ['.player'] }, 'video').availability).toBe('partial');

    const video = document.querySelector('video');
    Object.defineProperty(video, 'readyState', { value: 3 });
    expect(probeVideo(document, { selectors: ['.player'] }, 'video').availability).toBe('ready');

    document.body.innerHTML = '';
    expect(probeVideo(document, { selectors: ['.player'] }, 'video').availability).toBe('empty');
  });

  it('counts only non-empty cards as a usable feed', () => {
    document.body.innerHTML =
      '<div class="card">第一条笔记内容</div><div class="card">第二条笔记内容</div>';
    const check = { selectors: ['.card'], minText: 4, minCards: 2 };
    expect(probeCards(document, check, 'feed').availability).toBe('ready');

    document.body.innerHTML = '<div class="card">第一条笔记内容</div><div class="card"></div>';
    expect(probeCards(document, check, 'feed').availability).toBe('partial');

    document.body.innerHTML = '<div class="card"></div><div class="card"></div>';
    expect(probeCards(document, check, 'feed').availability).toBe('empty');

    document.body.innerHTML = '';
    expect(probeCards(document, check, 'feed').availability).toBe('empty');
  });

  it('lets the strongest probe win instead of masking ready content', () => {
    const empty = probeText(document, { selectors: ['.missing'], minLength: 10 }, 'x');
    document.body.innerHTML = `<div class="body">${'文'.repeat(20)}</div>`;
    const ready = probeText(document, { selectors: ['.body'], minLength: 10 }, 'y');
    const combined = combineProbes([empty, ready]);
    expect(combined.availability).toBe('ready');
    expect(combined.confidence).toBe('high');
  });

  it('falls back to medium when nothing could be probed', () => {
    const combined = combineProbes([]);
    expect(combined.availability).toBe('empty');
    expect(combined.confidence).toBe('medium');
  });

  it('strips query and hash through pathname sanitization', () => {
    expect(sanitizePathname('https://www.rednote.com/explore/abc?x=1#c')).toBe('/explore/abc');
    expect(sanitizePathname('not a url')).toBe('');
  });
});

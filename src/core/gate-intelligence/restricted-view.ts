import { restrictedMessage } from './messages';
import { detectLocale } from '@/shared/i18n';
import type { RestrictedMessageKey } from './types';

const HOST_ATTR = 'data-wumen-restricted';

/**
 * Minimal, single-sentence restricted page. Owned by one gate controller and
 * rendered inside a shadow root so page CSS cannot decorate it and the page DOM
 * is never removed.
 */
export class RestrictedView {
  private readonly doc: Document;
  private readonly id: string;
  private readonly language: string | undefined;
  private host: HTMLElement | null = null;
  private text: HTMLElement | null = null;
  private key: RestrictedMessageKey | null = null;
  private visible = false;

  constructor(doc: Document, instanceId: string, language?: string) {
    this.doc = doc;
    this.id = instanceId;
    this.language = language;
  }

  get isShown(): boolean {
    return this.visible;
  }

  get shownKey(): RestrictedMessageKey | null {
    return this.visible ? this.key : null;
  }

  get currentText(): string | null {
    return this.text?.textContent ?? null;
  }

  show(key: RestrictedMessageKey): void {
    if (!this.doc.documentElement) {
      return;
    }
    if (!this.host || !this.host.isConnected) {
      this.hide();
      this.create();
    }
    if (!this.host || !this.text) {
      return;
    }
    if (this.key !== key) {
      this.text.textContent = restrictedMessage(key, this.language);
      this.key = key;
    }
    if (!this.visible) {
      this.host.hidden = false;
      this.visible = true;
    }
  }

  hide(): void {
    if (this.host) {
      this.host.remove();
      this.host = null;
      this.text = null;
    }
    this.key = null;
    this.visible = false;
  }

  dispose(): void {
    this.hide();
  }

  private create(): void {
    const doc = this.doc;
    // A stale host with the same instance id can only come from a previous
    // render of this controller; drop it before creating the unique one.
    doc.querySelectorAll(`[${HOST_ATTR}="${this.id}"]`).forEach((node) => node.remove());

    const host = doc.createElement('div');
    host.lang =
      detectLocale(this.language ?? doc.defaultView?.navigator.language) === 'zh' ? 'zh-CN' : 'en';
    host.setAttribute(HOST_ATTR, this.id);
    host.id = `wumen-restricted-${this.id}`;
    host.hidden = true;

    const root = host.attachShadow({ mode: 'open' });
    const style = doc.createElement('style');
    style.textContent = [
      ':host { all: initial; position: fixed; inset: 0; z-index: 2147483646;',
      'display: flex; align-items: center; justify-content: center;',
      'background: #fafafa; color: #3f3f46; padding: 24px; text-align: center;',
      "font: 400 16px/1.7 -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC',",
      "'Hiragino Sans GB', 'Microsoft YaHei', sans-serif; }",
      ':host([hidden]) { display: none; }',
      'p { margin: 0; max-width: 32em; font: inherit; color: inherit; text-wrap: balance; overflow-wrap: anywhere; }',
    ].join(' ');
    const paragraph = doc.createElement('p');
    paragraph.setAttribute('role', 'status');
    paragraph.setAttribute('aria-live', 'polite');
    root.append(style, paragraph);

    doc.documentElement.append(host);
    this.host = host;
    this.text = paragraph;
  }
}

import { render } from 'preact';
import { detectLocale } from '@/shared/i18n';
import { App } from './App';
import './style.css';

document.documentElement.lang =
  detectLocale(globalThis.navigator?.language) === 'zh' ? 'zh-CN' : 'en';

const root = document.getElementById('root');
if (root) {
  render(<App />, root);
}

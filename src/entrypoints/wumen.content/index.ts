import { defineContentScript } from 'wxt/utils/define-content-script';
import { SITE_MATCH_PATTERNS } from '@/shared/sites';
import {
  clearRuntimeActive,
  ContentRuntime,
  getSiteForLocation,
  markRuntimeActive,
} from './runtime';

export default defineContentScript({
  matches: [...SITE_MATCH_PATTERNS],
  registration: 'runtime',
  runAt: 'document_start',
  allFrames: false,
  async main(ctx) {
    const site = getSiteForLocation();
    if (!site || !markRuntimeActive()) {
      return;
    }

    let runtime: ContentRuntime | null = null;
    try {
      runtime = new ContentRuntime(site, ctx);
      await runtime.start();
    } catch (error) {
      runtime?.dispose();
      clearRuntimeActive();
      console.warn('[Wumen] content runtime failed to start', error);
    }
  },
});

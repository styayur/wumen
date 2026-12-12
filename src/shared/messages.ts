import type { AdapterDiagnostics, SiteId } from './types';

export type RuntimeMessage =
  | { type: 'wumen:ping' }
  | { type: 'wumen:dispose' }
  | { type: 'wumen:pause'; siteId: SiteId }
  | { type: 'wumen:refresh' }
  | { type: 'wumen:get-diagnostics' }
  | { type: 'wumen:enable-site'; siteId: SiteId; tabId: number }
  | { type: 'wumen:disable-site'; siteId: SiteId; tabId: number }
  | { type: 'wumen:site-disabled'; siteId: SiteId }
  | { type: 'wumen:e2e-simulate-permission-removal'; siteId: SiteId }
  | { type: 'wumen:get-diagnostics-for-tab'; tabId: number };

export type DiagnosticsResponse =
  { ok: true; diagnostics: AdapterDiagnostics } | { ok: false; error: string };

export interface EnableSiteResponse {
  ok: boolean;
  error?: string;
}

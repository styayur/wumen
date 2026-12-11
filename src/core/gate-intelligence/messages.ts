import { getMessages } from '@/shared/i18n';
import type { GateType, RestrictedMessageKey } from './types';

const KEY_MAP: Record<RestrictedMessageKey, string> = {
  'restricted.guest': 'restrictedGuest',
  'restricted.authRequired': 'restrictedAuthRequired',
  'restricted.captcha': 'restrictedCaptcha',
  'restricted.riskControl': 'restrictedRiskControl',
  'restricted.paywall': 'restrictedPaywall',
  'restricted.geo': 'restrictedGeo',
};

export function messageKeyForGate(gateType: GateType): RestrictedMessageKey {
  switch (gateType) {
    case 'auth-required':
      return 'restricted.authRequired';
    case 'captcha':
      return 'restricted.captcha';
    case 'risk-control':
      return 'restricted.riskControl';
    case 'paywall':
      return 'restricted.paywall';
    case 'geo-restriction':
      return 'restricted.geo';
    default:
      return 'restricted.guest';
  }
}

export function restrictedMessage(key: RestrictedMessageKey, language?: string): string {
  const messages = getMessages(language);
  return (messages as unknown as Record<string, string>)[KEY_MAP[key]] ?? '';
}

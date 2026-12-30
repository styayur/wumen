import { isElementRendered } from './content-verifier';
import type { GateProfile } from './types';

export interface SoftCloseOutcome {
  attempted: boolean;
  container: Element | null;
}

function isActivatable(element: Element): element is HTMLElement {
  if (
    element.closest('form,[inert],[aria-disabled="true"],[disabled]') ||
    element.matches('[form],[formaction]')
  )
    return false;
  if (element.tagName === 'A') {
    const anchor = element as HTMLAnchorElement;
    // Close controls must not navigate away from the page.
    const href = anchor.getAttribute('href');
    if (href && !href.startsWith('#')) {
      return false;
    }
  }
  return typeof (element as HTMLElement).click === 'function';
}

/**
 * Uses only the platform's own close control inside a known login container.
 * Never removes the container, never touches captcha / risk / paywall UI and
 * never presses a login trigger.
 */
export function attemptSoftClose(
  doc: Document,
  profile: GateProfile,
  protect?: (element: Element) => boolean,
): SoftCloseOutcome {
  const containers = new Set<Element>();
  for (const selector of profile.loginContainers) {
    let found: Element[] = [];
    try {
      found = Array.from(doc.querySelectorAll(selector));
    } catch {
      continue;
    }
    for (const element of found) {
      containers.add(element);
    }
  }

  for (const container of containers) {
    if (protect?.(container) || !isElementRendered(container)) {
      continue;
    }
    for (const selector of profile.softGateCloseSelectors) {
      let control: Element | null = null;
      try {
        control = container.querySelector(selector);
      } catch {
        continue;
      }
      if (!control || !isElementRendered(control) || !isActivatable(control)) {
        continue;
      }
      control.click();
      return { attempted: true, container };
    }
  }

  return { attempted: false, container: null };
}

// In Chromium, even a trial click can be seen by an earlier capture listener.
// Checking the visible intersection leaves the page's intent state untouched.
export async function hitTest(locator, timeout = 3000) {
  return locator
    .evaluate(
      (el) => {
        if (el.closest('[hidden],[inert],:disabled,[aria-disabled=true]')) return false;
        const b = el.getBoundingClientRect();
        const left = Math.max(0, b.left),
          right = Math.min(innerWidth, b.right);
        const top = Math.max(0, b.top),
          bottom = Math.min(innerHeight, b.bottom);
        if (right <= left || bottom <= top) return false;
        const target = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
        return !!target && el.contains(target);
      },
      undefined,
      { timeout },
    )
    .catch(() => false);
}

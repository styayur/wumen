// Static workbench UI in a real Chromium browser. No owner actions are recorded.
import { start } from './index.mjs';
import { mkdirSync, mkdtempSync } from 'node:fs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
mkdirSync('.cache/workbench-ui', { recursive: true });
const out = mkdtempSync('.cache/workbench-ui/check-');
const { ui, page } = await start({ headless: true, preview: true });
const errors = [];
page.on('pageerror', (e) => errors.push(e.name));
try {
  await page.locator('nav button').first().waitFor();
  const session = await ui.newCDPSession(page);
  for (const [w, h, name] of [
    [1120, 790, 'desktop'],
    [390, 800, 'mobile'],
    [560, 395, 'reflow'],
  ]) {
    await page.setViewportSize({ width: w, height: h });
    for (const lang of ['zh-CN', 'en']) {
      if ((await page.getAttribute('html', 'lang')) !== lang) await page.click('#locale');
      await page.locator('nav button').nth(3).click();
      await page.click('#manual');
      assert(await page.isDisabled('#pass'));
      assert.equal(await page.locator('#checks input:checked').count(), 0);
      const fits = () =>
        page.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            [...document.querySelectorAll('dialog[open]')].every(
              (d) => d.scrollWidth <= d.clientWidth,
            ),
        );
      assert(await fits(), name + ' ' + lang);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: join(out, name + '-' + lang + '.png'), fullPage: true });
      await page.locator('#info').focus();
      await page.keyboard.press('Enter');
      await page.locator('dialog[open]').waitFor();
      assert(await page.isDisabled('#prepare'));
      assert(await fits());
      await page.keyboard.press('Escape');
      assert(await page.locator('#info').evaluate((el) => el === document.activeElement));
      await page.click('#signed-in');
      assert(await page.isDisabled('#open'));
      assert(await page.isHidden('#observation'));
      assert.equal(await page.locator('#authorized:checked').count(), 0);
      assert(await fits());
    }
  }
  await session.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  const b = await page.locator('#manual').boundingBox();
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: b.x + 5, y: b.y + 5 }],
  });
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.locator('#manual[aria-pressed=true]').waitFor({ timeout: 3000 });
  assert.deepEqual(errors, []);
  console.info('PASS', out);
} finally {
  await ui.close();
}

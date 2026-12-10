# Wumen

**Let the web be content again.**  
让网页回到内容本身。

Wumen is a local-first Chrome extension that removes login walls, ads and app prompts on supported sites, restores text copying and improves video pages. Every DOM change is reversible: pause Wumen and the original page returns.

> Current release: `v0.2.0-rc.1` (Release Candidate). The manifest version is `0.2.0`. This release focuses on permission revocation and runtime lifecycle. Anonymous manual acceptance on P0 sites is not complete, so this is not marked Stable.

![Popup](docs/testing/screenshots/automated-popup-main.png)

![Info center](docs/testing/screenshots/automated-popup.png)

> Screenshots come from Playwright E2E runs (340px viewport, test environment). See the [v0.2.0 acceptance record](docs/testing/acceptance-2026-12-10-v0.2.0.md).

## What it does

- Removes login overlays and restores page scrolling.
- Hides clearly labeled ads and filters promoted cards by explicit text.
- Hides app download and "open in app" prompts.
- Restores text selection and copy on article bodies.
- Hides app overlays around video players while keeping the player, danmaku and subtitles.
- Filters recommendations by explicit promotion labels. Off by default.

## What it never does

- Fakes identity, cookies or login state.
- Bypasses memberships, paywalls, DRM, CAPTCHAs, age or region restrictions.
- Modifies server requests or responses, or proxies traffic.
- Uploads browsing history, page content or analytics.

## Features and defaults

| Feature                         | Default |
| ------------------------------- | ------- |
| Login overlay removal           | On      |
| Ad and promotion filtering      | On      |
| Hide app download prompts       | On      |
| Restore text selection and copy | On      |
| Video experience enhancement    | On      |
| Recommendation filtering        | Off     |

## Supported sites

| Site        | Priority | Status       | Coverage                                         |
| ----------- | -------- | ------------ | ------------------------------------------------ |
| Zhihu       | P0       | beta         | Overlays, ads, app prompts, copy                 |
| Xiaohongshu | P0       | beta         | Overlays, ads, app prompts, copy                 |
| Douyin      | P1       | experimental | Overlays, ads, app prompts, video overlays       |
| Bilibili    | P1       | beta         | Overlays, ads, app prompts, copy, video overlays |
| Weibo       | P2       | experimental | Overlays, ads, app prompts, copy                 |

## Permissions

At install time Wumen requests only:

- `storage` — local settings.
- `scripting` — inject into sites you grant.
- `activeTab` — access the current tab when you click the extension.

Site access is optional and per-platform. Wumen never asks for `<all_urls>`. Access is requested only when you click "Enable" on a site and can be revoked from the info center at any time.

Revoking one site disables enhancement for that site globally and restores every open tab of that site; other sites are unaffected. Revocation from Chrome's extension manager is handled too. After re-granting, you must explicitly enable enhancement again.

## Privacy

- No server, accounts, analytics or remote code.
- Settings live only in `chrome.storage.local` under `wumen.settings.v1`.
- Diagnostics are generated locally; URLs keep only origin + pathname.

See [Privacy](docs/PRIVACY.md).

## Install

### From a release

1. Download `wumen-0.2.0-rc.1-chrome-mv3.zip` and `SHA256SUMS` from [Releases](https://github.com/styayur/wumen/releases).
2. Verify with `sha256sum -c SHA256SUMS`.
3. Unzip the archive.
4. Open `chrome://extensions`, enable Developer mode, choose "Load unpacked" and select the unzipped folder.
5. Open a supported site, click Wumen and choose "Enable".

### From source

```sh
pnpm install
pnpm build
```

Load `.output/chrome-mv3`.

## Development

```sh
pnpm install
pnpm dev
pnpm typecheck
pnpm lint
pnpm test
pnpm test:e2e
pnpm build
```

Install Playwright Chromium before running E2E:

```sh
pnpm exec playwright install chromium
```

E2E uses a `WUMEN_E2E=1` build that pre-grants host permissions and statically registers the content script, because the native permission prompt cannot be automated. This build is never shipped. See [Testing](docs/TESTING.md).

## Verification status

| Item                                    | Status                                                                       |
| --------------------------------------- | ---------------------------------------------------------------------------- |
| Typecheck / lint / format               | Passing                                                                      |
| Unit + integration                      | 63 passing                                                                   |
| Playwright E2E                          | 6 passing (multi-tab revocation, re-injection on resume, 20 pause/resume)    |
| Production manifest minimal permissions | Passing (no `host_permissions`, no static `content_scripts`, no E2E message) |
| Real-platform manual acceptance         | Not executed (P0 blocked by login/risk control)                              |

Acceptance uses four layers: `implementation`, `automated`, `live` and `manual`. Fixture tests count only as `automated`. On the real network, Zhihu returned HTTP 403, Xiaohongshu hit a security restriction, Douyin showed a CAPTCHA and Weibo redirected to login; all are recorded as `blocked`. Bilibili video, search and comment surfaces loaded anonymously with Wumen injected and are recorded as `live: observed`; no platform has `manual` acceptance. Full record: [v0.2.0 acceptance record](docs/testing/acceptance-2026-12-10-v0.2.0.md).

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Site support](docs/SITE_SUPPORT.md)
- [Testing](docs/TESTING.md)
- [Privacy](docs/PRIVACY.md)
- [Roadmap](docs/ROADMAP.md)
- [References](docs/REFERENCES.md)
- [Third-party licenses](docs/THIRD_PARTY_LICENSES.md)
- [Contributing](CONTRIBUTING.md)
- [Security](SECURITY.md)

## License

[AGPL-3.0-only](LICENSE). See [third-party licenses](docs/THIRD_PARTY_LICENSES.md).

All platform names and trademarks belong to their respective owners. This project is not affiliated with any platform.

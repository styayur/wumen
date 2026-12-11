# Wumen

**Let the web be content again.**  
让网页回到内容本身。

Wumen is a local-first Chrome extension that removes login walls, ads and app prompts on supported sites, restores text copying and improves video pages. Once installed and site access is granted, all five supported sites enhance automatically. Every DOM change is reversible: pause Wumen and the original page returns.

> Current release: `v0.3.0-rc.1` (Release Candidate). The manifest version is `0.3.0`. This release focuses on install-time enhancement, rule precision, DOM ownership and performance. Anonymous manual acceptance on P0 sites is not complete, so this is not marked Stable.

![Popup](docs/testing/screenshots/automated-popup-main.png)

![Info center](docs/testing/screenshots/automated-popup-info.png)

> Screenshots come from Playwright E2E runs (340px viewport, test environment). See the [v0.3.0 acceptance record](docs/testing/acceptance-2026-12-11-v0.3.0.md).

## What it does

- **Enhance on install**: after install and site access, all five supported sites run automatically with no per-site clicking, welcome page, onboarding or in-page overlay.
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

All five supported sites are enabled by default. Pausing a site persists. Revoking site access, including from Chrome's extension manager, keeps that site paused; re-granting access does not silently re-enable it.

## Supported sites

| Site        | Priority | Status       | Coverage                                         |
| ----------- | -------- | ------------ | ------------------------------------------------ |
| Zhihu       | P0       | beta         | Overlays, ads, app prompts, copy                 |
| Xiaohongshu | P0       | beta         | Overlays, ads, app prompts, copy                 |
| Douyin      | P1       | experimental | Overlays, ads, app prompts, video overlays       |
| Bilibili    | P1       | beta         | Overlays, ads, app prompts, copy, video overlays |
| Weibo       | P2       | experimental | Overlays, ads, app prompts, copy                 |

Rule scope, selectors, upstream sources and limitations: [Site support](docs/SITE_SUPPORT.md) and [upstream audit](docs/research/UPSTREAM_AUDIT.md).

Acceptance uses four layers: `implementation`, `automated`, `live` and `manual`. Fixture tests count only as `automated`. In the 2026-12-11 anonymous public-network run, only Bilibili reached `live: running`; Zhihu, Xiaohongshu, Douyin and Weibo were blocked by a login page, network-risk page, CAPTCHA and login route respectively. No platform has `manual` acceptance.

## Permissions

At install time Wumen requests:

- `storage` — local settings.
- `scripting` — on-demand re-injection into granted sites.
- `activeTab` — access the current tab when you click the extension.
- Host access for exactly five supported sites: `zhihu.com`, `xiaohongshu.com`, `douyin.com`, `bilibili.com`, `weibo.com`.

Wumen never asks for `<all_urls>`, `cookies`, `history`, `tabs` or unrelated permissions. A static content script runs at `document_start` on those five sites, so no per-site "Enable" click is needed after install and access approval.

Site access can still be revoked per site in Chrome, or paused with the Popup switch. Revoking one site disables enhancement for that site globally and restores every open tab of that site; other sites are unaffected. After re-granting, you must explicitly enable enhancement again.

## Privacy

- No server, accounts, analytics or remote code.
- Settings live only in `chrome.storage.local` under `wumen.settings.v2` (v1 is migrated).
- Diagnostics are generated locally; URLs keep only origin + pathname.

See [Privacy](docs/PRIVACY.md).

## Install

### From a release

1. Download `wumen-0.3.0-rc.1-chrome-mv3.zip` and `SHA256SUMS` from [Releases](https://github.com/styayur/wumen/releases).
2. Verify with `sha256sum -c SHA256SUMS`.
3. Unzip the archive.
4. Open `chrome://extensions`, enable Developer mode, choose "Load unpacked" and select the unzipped folder.
5. Allow access to the five supported sites in the install prompt. Open any supported site; Wumen enhances automatically. If access was revoked later, re-authorize and enable it from the Popup.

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
pnpm audit:manifest
```

Install Playwright Chromium before running E2E:

```sh
pnpm exec playwright install chromium
```

E2E uses a `WUMEN_E2E=1` build that pre-grants host permissions, because the native permission prompt cannot be automated. This build is never shipped. See [Testing](docs/TESTING.md).

## Verification status

| Item                                | Status                                                                             |
| ----------------------------------- | ---------------------------------------------------------------------------------- |
| Typecheck / lint / format           | Passing                                                                            |
| Unit + integration                  | 88 passing                                                                         |
| Playwright E2E                      | 13 passing (install-time enhancement, migration, revocation, ownership, 20 cycles) |
| Production manifest permission gate | Passing (exactly five sites; no `all_urls`, unrelated permissions or E2E messages) |
| Real-platform manual acceptance     | Not executed (four sites blocked by login, risk control or CAPTCHA)                |

Live observation: Zhihu redirected to `/signin` with a CAPTCHA; Xiaohongshu redirected to `/website-login/error` with a network-risk message; Douyin showed a CAPTCHA; Weibo redirected to `/newlogin`. All four are recorded as `restricted`, not as success. The Bilibili video page loaded anonymously with Wumen injected and four reviewed ad markers hidden, recorded as `live: running`. Full record: [v0.3.0 acceptance record](docs/testing/acceptance-2026-12-11-v0.3.0.md).

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Site support](docs/SITE_SUPPORT.md)
- [Upstream audit](docs/research/UPSTREAM_AUDIT.md)
- [Testing](docs/TESTING.md)
- [Privacy](docs/PRIVACY.md)
- [Roadmap](docs/ROADMAP.md)
- [References](docs/REFERENCES.md)
- [Third-party licenses](docs/THIRD_PARTY_LICENSES.md)
- [Contributing](CONTRIBUTING.md)
- [Security](SECURITY.md)

## License

[AGPL-3.0-only](LICENSE). See [third-party licenses](docs/THIRD_PARTY_LICENSES.md) for dependencies, references and converted rule sources.

All platform names and trademarks belong to their respective owners. This project is not affiliated with any platform.

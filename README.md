# Wumen

Wumen hides unsolicited login prompts, sign-up cards, bottom banners and app invitations around public content. On the tested Threads desktop layout it removes the promotional column while preserving the original login link and footer. Pause it globally or for one site to remove changes Wumen still controls. Pausing cannot undo a click the site has already handled.

**Browse freely, sign in by choice.**

[Try v0.9.0-alpha.1](https://github.com/styayur/wumen/releases/tag/v0.9.0-alpha.1) · [Stable v0.8.0](https://github.com/styayur/wumen/releases/tag/v0.8.0). The Alpha uses browser version 0.8.0.1. Manual, signed-in and full-duration endurance checks remain unverified.

[0.9.0 · Continuity](docs/CONTINUITY.md#user-guide) adds regional diagnostics and optional playback and reading recovery. In the Alpha, open **i → Features** on Zhihu, Douyin, Bilibili, TikTok or YouTube and turn on **Keep playback and reading position** for that site. It stays off on upgrade. The 17 profiles retain 4 Beta and 13 Experimental ratings. None has reached Stable. The 0.8.0 exception has expired. The [normal acceptance process](docs/ACCEPTANCE.md) applies.

On tested LinkedIn company and public post pages, Wumen hides optional invitations and keeps native sign-in available. Changed forms and unfamiliar layouts are left to the site. [Replay](docs/REPLAY.md), [adaptation experiments](docs/ADAPTATION.md) and [maintenance](docs/AUTONOMY.md) run outside the extension. Real hosted repair remains unconfirmed.

[Install](#install) · [简体中文](README.zh-CN.md)

![Popup](docs/testing/screenshots/alpha2-popup-main.png)

The screenshot shows the v0.5.0-alpha.2 test build. The current popup looks different.

## What it never does

- Fakes identity, cookies or login state.
- Bypasses memberships, paywalls, DRM, CAPTCHAs, age or region restrictions.
- Modifies server requests or responses, or proxies traffic.
- Uploads browsing history, page content or analytics.

## Features and defaults

| Feature                                         | Default |
| ----------------------------------------------- | ------- |
| Login overlay removal                           | On      |
| Ad and promotion filtering                      | On      |
| Hide app download prompts                       | On      |
| Restore text selection and copy                 | On      |
| Safe media enhancement                          | On      |
| Live recommendation filtering                   | On      |
| Player preferences (danmaku and clear screen)   | On      |
| Non-commercial recommendation filtering         | Off     |
| Keep playback and reading position (Alpha only) | Off     |

Open **i → Features** to see which settings apply to the current site.

Listed sites start enabled after browser approval. Global pause preserves individual site settings. Revoking site access pauses that site until you explicitly enable it again.

## Supported sites

| Site        | Priority | Status       | Coverage                                                     |
| ----------- | -------- | ------------ | ------------------------------------------------------------ |
| Zhihu       | P0       | beta         | Gate classification, overlays, ads, app prompts, copy        |
| Xiaohongshu | P0       | beta         | Gate classification, overlays, ads, app prompts, copy        |
| RedNote     | P0       | beta         | Independent adapter, gates, overlays, ads, app prompts, copy |
| Douyin      | P1       | experimental | Gate classification, overlays, ads, app prompts, video       |
| Bilibili    | P1       | beta         | Gate classification, overlays, ads, app prompts, copy, video |
| Weibo       | P2       | experimental | Gate classification, overlays, ads, app prompts, copy        |

Both releases also cover Threads, Instagram, Reddit, X, Facebook, Pinterest, Quora, TikTok, LinkedIn, YouTube and Medium. These experimental profiles target login and app prompts. The Alpha also offers optional playback recovery on TikTok and YouTube. They require independent evidence of public content and preserve account, payment and verification screens.

For rule scope and limitations see [Site support](docs/SITE_SUPPORT.md), [v0.4.0 upstream audit](docs/research/UPSTREAM_AUDIT_V0.4.0.md), [rc.2 upstream audit](docs/research/UPSTREAM_AUDIT_V0.4.0-RC.2.md) and [Gate Intelligence](docs/GATE_INTELLIGENCE.md).

Acceptance uses four layers: `implementation`, `automated`, `live` and `manual`. Fixture tests count only as `automated`. In the v0.3.0 anonymous public-network run, only Bilibili reached `live: running`; Zhihu, Xiaohongshu, Douyin and Weibo were blocked by a login page, network-risk page, CAPTCHA and login route respectively. rc.2 made only partial anonymous observations of RedNote, Douyin picked feed and the Bilibili home page; RedNote detail and Douyin `/video` were blocked server-side. No platform has `manual` acceptance.

## Permissions

At install time Wumen requests:

- `storage` — local settings.
- `scripting` — on-demand re-injection into granted sites.
- `activeTab` — access the current tab when you click the extension.
- Access to 17 sites through [24 host patterns](scripts/audit-manifest.mjs) in both v0.8.0 and v0.9.0-alpha.1. The 11 patterns for Zhihu, Xiaohongshu, Douyin, Bilibili and Weibo match HTTP and HTTPS. RedNote and the 11 additional sites use HTTPS only.

Wumen never asks for `<all_urls>`, `cookies`, `history`, `tabs` or unrelated permissions. RedNote is limited to `https://rednote.com/*` and `https://www.rednote.com/*` with no wildcard subdomains. A static content script runs at `document_start` on those sites, so no per-site "Enable" click is needed after install and access approval.

Site access can still be revoked per site in Chrome, or paused with the Popup switch. Revoking one site disables enhancement for that site globally and asks open tabs for that site to pause. It leaves other sites alone. After re-granting, you must explicitly enable enhancement again.

## Privacy

- No server, accounts, analytics or remote code.
- Settings live only in `chrome.storage.local` under `wumen.settings.v2` (v1 is migrated).
- Local diagnostics can include the site origin and a limited set of paths, including question IDs. Review copied reports before sharing them.

See [Privacy](docs/PRIVACY.md).

## Install

### From a release

1. Choose [v0.8.0](https://github.com/styayur/wumen/releases/tag/v0.8.0) for the stable build or [v0.9.0-alpha.1](https://github.com/styayur/wumen/releases/tag/v0.9.0-alpha.1) to try Continuity. Download `SHA256SUMS` and the ZIP ending in `-chrome-mv3.zip`, `-msedge-mv3.zip` or `-firefox-mv3.zip` from the same release. These unsigned packages are for sideloading. The source ZIP requires a build.
2. In the download folder, run `sha256sum wumen-0.8.0-chrome-mv3.zip` or, in PowerShell, `Get-FileHash wumen-0.8.0-chrome-mv3.zip -Algorithm SHA256`. Substitute your filename. Extract the ZIP only if its digest matches the line for that file.
3. In Chrome or Edge 116 or later, enable Developer mode in `chrome://extensions` or `edge://extensions`. Choose **Load unpacked** and select the folder containing `manifest.json`. In Firefox 140 or later, go to `about:debugging` → **This Firefox** → **Load Temporary Add-on** and select `manifest.json`. Firefox removes the temporary installation on restart.
4. Check the requested sites before granting access. If browser policy blocks installation, stop. To resume after revoking access, grant it again and turn the site switch back on.

### From source

Use Node.js 22.12 or later and the pnpm version in `package.json` (12.28.0 for v0.9.0-alpha.1). Run these commands in the project root.

```sh
pnpm install --frozen-lockfile
pnpm build
```

Load `.output/chrome-mv3` in Chrome or Edge. Run `pnpm build:firefox` for a temporary Firefox build and load `.output/firefox-mv3/manifest.json` from `about:debugging`. No signed Firefox release is available.

## Development

After installing dependencies, use `pnpm dev` for interactive development. Stop it before running these checks.

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm exec playwright install chromium
pnpm test:e2e
pnpm build
pnpm audit:manifest
```

The end-to-end test build (`WUMEN_E2E=1`) can simulate a site permission removal. It does not test the browser’s native permission dialog. Always rebuild with `pnpm build` before auditing or packaging the production extension. See [Testing](docs/TESTING.md).

## Release review

The [owner review workbench](docs/WORKBENCH.md#english) opens isolated Chromium profiles and keeps human decisions separate from anonymous checks. On a prepared Windows checkout, double-click `Wumen-Review.cmd`. The [three-mode site comparison](docs/testing/closure-continuity.md) and [startup investigation](docs/testing/startup-profile-v0.9.0.md) describe the evidence and its limits.

## Documentation

- [Gate Intelligence](docs/GATE_INTELLIGENCE.md)
- [Content availability](docs/CONTENT_AVAILABILITY.md)
- [Restricted view](docs/RESTRICTED_VIEW.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Site support](docs/SITE_SUPPORT.md)
- [v0.4.0-rc.2 upstream audit](docs/research/UPSTREAM_AUDIT_V0.4.0-RC.2.md)
- [v0.4.0 upstream audit](docs/research/UPSTREAM_AUDIT_V0.4.0.md)
- [v0.3.0 upstream audit](docs/research/UPSTREAM_AUDIT.md)
- [Gate Intelligence research](docs/research/GATE_INTELLIGENCE_RESEARCH.md)
- [Gate test matrix](docs/testing/GATE_TEST_MATRIX.md)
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

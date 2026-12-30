# Wumen

Wumen hides unsolicited login prompts, sign-up cards, bottom banners and app invitations around public content. On the tested Threads desktop layout it removes the promotional column while preserving the original login link and footer. Pause it globally or for one site to restore the page.

**Browse freely, sign in by choice.**

[Try v0.9.0-alpha.1](https://github.com/styayur/wumen/releases/tag/v0.9.0-alpha.1) · [Stable v0.8.0](https://github.com/styayur/wumen/releases/tag/v0.8.0). The Alpha uses browser version 0.8.0.1. Manual, signed-in and full-duration endurance checks remain unverified.

[0.9.0 · Continuity](docs/CONTINUITY.md#user-guide) adds regional diagnostics and optional playback and reading recovery. Enable it per site in **i → Feature settings**. It stays off on upgrade. The 17 profiles retain 4 Beta and 13 Experimental ratings. None has reached Stable. The 0.8.0 exception has expired. The [normal acceptance process](docs/ACCEPTANCE.md) applies.

On tested LinkedIn company and public post pages, Wumen hides optional invitations and keeps native sign-in available. Changed forms and unfamiliar layouts are left to the site. [Replay](docs/REPLAY.md), [adaptation experiments](docs/ADAPTATION.md) and [maintenance](docs/AUTONOMY.md) run outside the extension. Real hosted repair remains unconfirmed.

[Install](#install) · [简体中文](README.zh-CN.md)

![Popup](docs/testing/screenshots/alpha2-popup-main.png)

Playwright test screenshot from alpha.2.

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

Version 0.8.0 also tests Threads, Instagram, Reddit, X, Facebook, Pinterest, Quora, TikTok, LinkedIn, YouTube and Medium. These experimental profiles target login and app prompts only. They require independent evidence of public content and preserve account, payment and verification screens.

For rule scope and limitations see [Site support](docs/SITE_SUPPORT.md), [v0.4.0 upstream audit](docs/research/UPSTREAM_AUDIT_V0.4.0.md), [rc.2 upstream audit](docs/research/UPSTREAM_AUDIT_V0.4.0-RC.2.md) and [Gate Intelligence](docs/GATE_INTELLIGENCE.md).

Acceptance uses four layers: `implementation`, `automated`, `live` and `manual`. Fixture tests count only as `automated`. In the v0.3.0 anonymous public-network run, only Bilibili reached `live: running`; Zhihu, Xiaohongshu, Douyin and Weibo were blocked by a login page, network-risk page, CAPTCHA and login route respectively. rc.2 made only partial anonymous observations of RedNote, Douyin picked feed and the Bilibili home page; RedNote detail and Douyin `/video` were blocked server-side. No platform has `manual` acceptance.

## Permissions

At install time Wumen requests:

- `storage` — local settings.
- `scripting` — on-demand re-injection into granted sites.
- `activeTab` — access the current tab when you click the extension.
- The published alpha.3 uses thirteen host patterns across six sites including `www.zhihu.com`, `zhuanlan.zhihu.com`, `www.xiaohongshu.com`, `www.douyin.com`, the reviewed Bilibili subdomains, `weibo.com`, `s.weibo.com`, `rednote.com` and `www.rednote.com`.

- Version 0.8.0 adds HTTPS access to exactly these hosts for a total of 24 patterns. See [the reviewed list](scripts/audit-manifest.mjs) for all entries. The additional hosts are www.threads.com, www.instagram.com, www.reddit.com, x.com, www.facebook.com, www.pinterest.com, www.quora.com, www.tiktok.com, www.linkedin.com, www.youtube.com and medium.com.

Wumen never asks for `<all_urls>`, `cookies`, `history`, `tabs` or unrelated permissions. RedNote is limited to `https://rednote.com/*` and `https://www.rednote.com/*` with no wildcard subdomains. A static content script runs at `document_start` on those sites, so no per-site "Enable" click is needed after install and access approval.

Site access can still be revoked per site in Chrome, or paused with the Popup switch. Revoking one site disables enhancement for that site globally and restores every open tab of that site; other sites are unaffected. After re-granting, you must explicitly enable enhancement again.

## Privacy

- No server, accounts, analytics or remote code.
- Settings live only in `chrome.storage.local` under `wumen.settings.v2` (v1 is migrated).
- Diagnostics are generated locally; URLs keep only origin + pathname.

See [Privacy](docs/PRIVACY.md).

## Install

### From a release

1. Download the ZIP for your browser and `SHA256SUMS` from [the latest release](https://github.com/styayur/wumen/releases/latest). All archives are unsigned and intended for sideloading.
2. Compare the SHA-256 of your ZIP with the matching line using `Get-FileHash -Algorithm SHA256` or `sha256sum`, then extract it.
3. Enable Developer mode in `chrome://extensions` or `edge://extensions` and load the unpacked folder. For a temporary Firefox install, select its `manifest.json` in `about:debugging`.
4. Review the requested origins. You can pause each site. After revoking access, grant it again and explicitly re-enable the site.

### From source

```sh
pnpm install
pnpm build
```

Load `.output/chrome-mv3` in Chrome or Edge. Run `pnpm build:firefox` for a temporary Firefox build and load `.output/firefox-mv3/manifest.json` from `about:debugging`. No signed Firefox release is available.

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

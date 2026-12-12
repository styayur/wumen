# Wumen

**Let the web be content again.**  
让网页回到内容本身。

Wumen is a local-first Chrome extension that removes login walls, ads and app prompts on supported sites, restores text copying and improves video pages. v0.4.0 adds Gate Intelligence: it first determines what the site is blocking and whether content is actually available, then either recovers the page or explains the restriction truthfully. Once installed and site access is granted, all six supported sites enhance automatically. Every DOM change is reversible: pause Wumen and the original page returns.

> This branch targets `v0.5.0-alpha.3` (Chrome `0.5.0.3`). The switch shows the site preference. The line below it reports what the adapter actually observed. Douyin re-reads its native switches after every video switch and keeps manual choices. See the [Douyin evidence](docs/testing/douyin-next-video-v0.5.0-alpha.3.md) and [six-site matrix](docs/testing/PLATFORM_ACCEPTANCE_MATRIX.md).

![Popup](docs/testing/screenshots/alpha2-popup-main.png)

![Info center](docs/testing/screenshots/alpha2-popup-info.png)

> Screenshots come from Playwright E2E runs (340px viewport, test environment). Coverage and unexecuted items: [Gate test matrix](docs/testing/GATE_TEST_MATRIX.md).

## What it does

- **Enhance on install**: after install and site access, all six supported sites run automatically with no per-site clicking, welcome page, onboarding or in-page overlay.
- **Gate classification**: distinguishes soft login, auth-required, CAPTCHA, risk control, paywall, geo restriction and app promotion; stays silent when evidence is insufficient.
- **Content availability**: platform-specific text, image, video and card probes decide whether content is actually usable, never from a single DOM node.
- **Restricted view**: shown only for a high-confidence hard gate over empty content, with one neutral sentence and no bypass entry point.
- Removes login overlays and restores page scrolling; yields to deliberate user sign-in.
- Hides clearly labeled ads and filters promoted cards by explicit text.
- Hides app download and "open in app" prompts.
- Restores text selection and copy, intercepting only Wumen-owned article bodies.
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

All six supported sites are enabled by default. Pausing a site persists. Revoking site access, including from Chrome's extension manager, keeps that site paused; re-granting access does not silently re-enable it.

## Supported sites

| Site        | Priority | Status       | Coverage                                                     |
| ----------- | -------- | ------------ | ------------------------------------------------------------ |
| Zhihu       | P0       | beta         | Gate classification, overlays, ads, app prompts, copy        |
| Xiaohongshu | P0       | beta         | Gate classification, overlays, ads, app prompts, copy        |
| RedNote     | P0       | beta         | Independent adapter, gates, overlays, ads, app prompts, copy |
| Douyin      | P1       | experimental | Gate classification, overlays, ads, app prompts, video       |
| Bilibili    | P1       | beta         | Gate classification, overlays, ads, app prompts, copy, video |
| Weibo       | P2       | experimental | Gate classification, overlays, ads, app prompts, copy        |

Rule scope, selectors, upstream sources and limitations: [Site support](docs/SITE_SUPPORT.md), [v0.4.0 upstream audit](docs/research/UPSTREAM_AUDIT_V0.4.0.md), [rc.2 upstream audit](docs/research/UPSTREAM_AUDIT_V0.4.0-RC.2.md) and [Gate Intelligence](docs/GATE_INTELLIGENCE.md).

Acceptance uses four layers: `implementation`, `automated`, `live` and `manual`. Fixture tests count only as `automated`. In the v0.3.0 anonymous public-network run, only Bilibili reached `live: running`; Zhihu, Xiaohongshu, Douyin and Weibo were blocked by a login page, network-risk page, CAPTCHA and login route respectively. rc.2 made only partial anonymous observations of RedNote, Douyin picked feed and the Bilibili home page; RedNote detail and Douyin `/video` were blocked server-side. No platform has `manual` acceptance.

## Permissions

At install time Wumen requests:

- `storage` — local settings.
- `scripting` — on-demand re-injection into granted sites.
- `activeTab` — access the current tab when you click the extension.
- Host access for exactly thirteen origins across six supported sites: `www.zhihu.com`, `zhuanlan.zhihu.com`, `www.xiaohongshu.com`, `www.douyin.com`, the reviewed Bilibili subdomains, `weibo.com`, `s.weibo.com`, `rednote.com` and `www.rednote.com`.

Wumen never asks for `<all_urls>`, `cookies`, `history`, `tabs` or unrelated permissions. RedNote is limited to `https://rednote.com/*` and `https://www.rednote.com/*` with no wildcard subdomains. A static content script runs at `document_start` on those sites, so no per-site "Enable" click is needed after install and access approval.

Site access can still be revoked per site in Chrome, or paused with the Popup switch. Revoking one site disables enhancement for that site globally and restores every open tab of that site; other sites are unaffected. After re-granting, you must explicitly enable enhancement again.

## Privacy

- No server, accounts, analytics or remote code.
- Settings live only in `chrome.storage.local` under `wumen.settings.v2` (v1 is migrated).
- Diagnostics are generated locally; URLs keep only origin + pathname.

See [Privacy](docs/PRIVACY.md).

## Install

### From a release

1. Download `wumen-0.4.0-rc.2-chrome-mv3.zip` and `SHA256SUMS` from [Releases](https://github.com/styayur/wumen/releases).
2. Verify with `sha256sum -c SHA256SUMS`.
3. Unzip the archive.
4. Open `chrome://extensions`, enable Developer mode, choose "Load unpacked" and select the unzipped folder.
5. Allow access to the six supported sites in the install prompt. Open any supported site; Wumen enhances automatically. If access was revoked later, re-authorize and enable it from the Popup.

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

| Item                                | Status                                                                                                                                                 |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Typecheck / lint / format           | Passing                                                                                                                                                |
| Unit + integration                  | 323 passing                                                                                                                                            |
| Playwright E2E                      | 34 passing (RedNote `/zh` feed/detail, Douyin `/jingxuan`, Bilibili home live filter, gate classification, real copy, pause/resume, popup info center) |
| Performance comparison (5 pairs)    | Selector scans 5232→2352 (-55.0%) median, rule p50/p95 unchanged, 0 long tasks; see `docs/testing/performance-v0.5.0-alpha.3.json`                     |
| Stress test (30-minute soak)        | 831 rounds, 59 samples, 1228 long tasks (max 321 ms), JS heap +4,204,480 B; see `docs/testing/soak-v0.5.0-alpha.3.json`                                |
| Production manifest permission gate | Passing (exactly six sites, thirteen origins; no `all_urls`, unrelated or E2E messages)                                                                |
| Downloaded-asset verification       | Published archive SHA-256 matched; `release-verify` 44/44 (fresh install + v0.2.0-rc.1 upgrade)                                                        |
| Real-platform manual acceptance     | Not executed; rc.2 only made partial anonymous observations, and RedNote detail plus Douyin `/video` were blocked server-side                          |

v0.3.0 public-network observation: Zhihu redirected to `/signin` with a CAPTCHA; Xiaohongshu redirected to `/website-login/error` with a network-risk message; Douyin showed a CAPTCHA; Weibo redirected to `/newlogin`. All four are recorded as `restricted`, not as success. The Bilibili video page loaded anonymously with Wumen injected and four reviewed ad markers hidden, recorded as `live: running`. These are v0.3.0 results and must not be reported as v0.4.0 real-site success. rc.2 public observations and blocked items: [rc.2 acceptance](docs/testing/acceptance-2026-12-11-v0.4.0-rc.2.md).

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

# Flagchrome

A Chromium port of **[Flagfox](https://flagfox.net/) 6.1.98** by David Garrett, for Chrome, Edge, Brave, Opera, and other Chromium-based browsers.

Maintained by **Poli** — `support@polisystems.ch`.

> This is an **altered source version** of Flagfox, ported from Firefox WebExtension (Manifest V2) to Chromium Manifest V3. It is not affiliated with or endorsed by the original Flagfox project. The original software, including the name "Flagfox", remains the property of David Garrett.

## What it does

Shows the country flag of the server hosting the current page, next to the address bar. Clicking the flag opens a [Geotool](https://iplookup.flagfox.net) lookup by default. Right-clicking the flag (or any page element) opens a Flagchrome submenu with WHOIS, VirusTotal, Google Cache, Internet Archive, SSL Server Test, Copy IP, and other configurable actions.

The UI and tooltips are English-only in this build.

## Install

This extension is **not published to the Chrome Web Store** — see [Distribution](#distribution) below for why. Each release on the [Releases page](../../releases) ships two files:

* **`flagchrome-X.Y.Z.crx`** — single-file package, drag-drop install on browsers that allow it.
* **`flagchrome-X.Y.Z.zip`** — unpack-and-load-unpacked, works everywhere.

### Brave / Opera (drag-drop the `.crx`)

1. Download `flagchrome-X.Y.Z.crx`.
2. Open `brave://extensions/` (or `opera://extensions/`).
3. Enable **Developer mode** (top-right toggle).
4. Drag the `.crx` file onto the extensions page.
5. Confirm the install prompt.

### Chrome (zip + Load unpacked)

Modern Chrome (76+) blocks drag-drop `.crx` install. Use the zip:

1. Download `flagchrome-X.Y.Z.zip`.
2. Unzip to a folder you'll keep around (Chrome reads files from disk on startup; don't delete the folder afterwards).
3. Open `chrome://extensions/`, enable **Developer mode**, click **Load unpacked**, select the unzipped folder.

### Edge

Try the `.crx` first (`edge://extensions/` → Developer mode → drag-drop). If Edge refuses, fall back to the zip + Load unpacked.

### After installing

1. Pin the flag icon to the toolbar (puzzle-piece menu → pin Flagchrome).
2. Visit a website. The flag for that site's server country appears in the toolbar.

To configure hotkeys, open `chrome://extensions/shortcuts` (or the equivalent for your browser) and assign keys to the four `action-N` slots. Flagchrome maps these to the first four actions you mark with a hotkey slot in the options page.

## Distribution

**Flagchrome is packaged but not published to any browser extension store.**

The [Flagfox LICENSE](LICENSE.flagfox) prohibits distribution of derived works "through any other official service for any web browser" without prior permission from David Garrett. The Chrome Web Store, Edge Add-ons store, and similar fall under that clause, so we don't upload there. The IP-to-country database and localization files are also not covered by the source license and have their own redistribution constraints.

What this means in practice:

* CI **builds** a `.zip` for every tagged release and attaches it to a GitHub Release. Anyone can download it and sideload via "Load unpacked".
* CI does **not** push to the Chrome Web Store. There is no `publish-cws.yml` workflow in this repository on purpose.
* If you (or anyone) wants to publish this to the CWS, contact David Garrett first at `daveg.extensionfeedback@gmail.com` or [flagfox.net/forum](https://flagfox.net/forum).

## What's different from Firefox Flagfox

Chromium's extension API differs from Firefox's in several ways that affect Flagfox-style extensions:

| Feature | Flagfox (Firefox) | Flagchrome (Chromium) |
|---|---|---|
| Country lookup | DNS API resolves any hostname | Only the **observed IP** from page navigation is used (Chrome has no DNS API). The flag appears once the page actually loads. |
| Toolbar icon | Hidden on pages with no address | Always visible (Chromium has no per-tab hide). Shows the global icon when no flag applies. |
| Hotkeys | Up to 100 freely configurable | Limited to 4 by Chromium; assigned in `chrome://extensions/shortcuts`. |
| Context menu | Lazy generation on open | Pre-built when actions change (Chromium has no `onShown` event). |
| Modifier-click on menu items | Detectable | Always uses the default "open in" preference. |
| Clipboard writes | Direct content-script `execCommand` | Done via an MV3 offscreen document. |
| UI languages | 37 locales | English only (this build). |

The IP-to-country database and flag images are the originals shipped in the Flagfox `.xpi`.

## Licensing — important

Flagchrome bundles several components with different licenses. Read [LICENSE.flagfox](LICENSE.flagfox) carefully before redistributing:

* **Source code (this port and the original):** BSD-style with attribution requirements. Each modified `.js` file in `src/` carries a "FLAGCHROME — altered source version of Flagfox 6.1.98" header noting the date of changes.
* **Country/territory flag icons (`icons/flags/`):** Creative Commons BY-SA 4.0 — see [`icons/flags/FLAGS-LICENSE`](icons/flags/FLAGS-LICENSE).
* **IP-to-country database (`ipdb/`):** Not covered by the Flagfox source license. Derived from Maxmind GeoLite2 data, repackaged by Flagfox. Redistribution requires separate authorization.
* **English UI strings (`_locales/en/`, `locales/en/`):** Not covered by the Flagfox source license. Redistribution requires separate authorization.
* The Flagfox **logo** and the **geotool icon** are not bundled. Flagchrome uses a generic flag icon (`icons/default.png`) for its own branding.

## For developers / maintainers

See [BUILDING.md](BUILDING.md) for the GitHub Actions workflow that builds a release `.zip` and how to cut a new version.

For upstream feedback unrelated to this port, contact David Garrett directly.

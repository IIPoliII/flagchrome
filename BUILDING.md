# Building Flagchrome

Two ways to produce the `flagchrome-X.Y.Z.zip` + `flagchrome-X.Y.Z.crx`:

* **[Local build](#local-build-recommended)** — one command, output goes to `build/`. Recommended.
* **[GitHub Actions build](#github-actions-build)** — on `git push --tags`, attaches the files to a GitHub Release.

This repository deliberately does **not** publish to the Chrome Web Store. See the [Distribution section of the README](README.md#distribution) for the reason.

## Local build (recommended)

Run from PowerShell at the repo root:

```powershell
pwsh ./build.ps1
```

What it does:

1. Locates your local Chrome / Brave / Edge (whichever it finds first).
2. Stages runtime files into `build/flagchrome/`.
3. Zips them into `build/flagchrome-X.Y.Z.zip`.
4. Calls `chrome --pack-extension=...` to produce `build/flagchrome-X.Y.Z.crx`.
5. On first run, generates a signing key at `./flagchrome.pem` (gitignored). Reused on subsequent builds so the extension ID stays the same.

Output looks like:

```
Using browser: C:\Program Files\Google\Chrome\Application\chrome.exe
Building Flagchrome v6.1.98
  zip: 747,869 bytes
  crx: 753,502 bytes

Build artifacts in: C:\Users\raimu\Documents\GitHub\flagchrome\build
```

### Install the local build

* **Brave / Opera**: open `brave://extensions/` (or `opera://`), enable Developer mode, drag `build\flagchrome-X.Y.Z.crx` onto the page, confirm.
* **Chrome**: unzip `build\flagchrome-X.Y.Z.zip` to a permanent folder, then `chrome://extensions/` → Developer mode → **Load unpacked**.
* **Edge**: try the `.crx` drag-drop first; fall back to unzip + Load unpacked if it refuses.

### Updating

Bump `version` in `manifest.json`, rerun `pwsh ./build.ps1`. The `.pem` is reused so the extension upgrades in place rather than installing as a separate copy (Brave) or you reload the unpacked folder (Chrome).

### About the signing key

`flagchrome.pem` is a private key. It's listed in `.gitignore` — don't commit it. Anyone with the `.pem` can sign packages that pretend to be from this extension. If you lose it, the next build generates a new one but the extension ID changes, so installs need to be removed and reinstalled.

## GitHub Actions build

The workflow at [`.github/workflows/build.yml`](.github/workflows/build.yml) does essentially the same thing as `build.ps1`, but in CI:

* Triggers on tag push (`v*`) and manual `workflow_dispatch`.
* Installs Chrome stable in the Ubuntu runner.
* Produces both `.zip` and `.crx`.
* On tag push, creates a GitHub Release with both files attached.

For a stable extension ID across CI builds, save the `flagchrome.pem` contents (the entire file including `-----BEGIN…-----` / `-----END…-----` lines) as a repo secret named `CRX_PRIVATE_KEY`. The workflow picks it up automatically.

```bash
# Cut a release
git tag v6.1.99
git push origin v6.1.99

# Or build without releasing:
gh workflow run build.yml -f version=6.1.99-test
```

## What's in the package

Only the files the extension needs at runtime. Dev files (`.github/`, `.gitignore`, markdown docs, `build.ps1`, `*.pem`) are excluded.

```
flagchrome-X.Y.Z.{zip,crx}
├── manifest.json
├── background.js
├── content.js
├── offscreen.html
├── offscreen.js
├── defaultactions.json
├── src/*.js
├── options/*
├── icons/*
├── ipdb/*
├── _locales/en/*
├── locales/en/*
└── LICENSE.flagfox
```

# Building Flagchrome

This repository builds release artifacts for sideloading. It deliberately does **not** publish to the Chrome Web Store — see the [Distribution section of the README](README.md#distribution) for the reason.

The workflow that does the build is [`.github/workflows/build.yml`](.github/workflows/build.yml). It fires on every tag matching `v*` and on manual dispatch.

Each release produces **two artifacts**:

* **`flagchrome-X.Y.Z.crx`** — signed single-file package. Drag-drop install on Brave (and some older Edge/Chrome builds). Not accepted by modern Chrome's drag-drop install.
* **`flagchrome-X.Y.Z.zip`** — universal sideload format. Unzip and "Load unpacked" works on every Chromium browser.

## One-time GitHub setup

Push the repo to GitHub:

```bash
cd C:\Users\raimu\Documents\GitHub\flagchrome
git init
git add .
git commit -m "Initial commit: Flagchrome 6.1.98 port"
gh repo create flagchrome --private --source=. --remote=origin --push
```

Keep it `--private` unless you've cleared the upstream-license question.

The workflow uses the built-in `GITHUB_TOKEN`, so no additional secrets are required for the build itself. See [Stable extension ID](#stable-extension-id-optional) below if you want the `.crx` to have a consistent ID across releases.

## Cutting a release

Bump the version in `manifest.json`, tag, and push:

```bash
# Edit manifest.json: "version": "6.1.99"
git add manifest.json
git commit -m "Bump to 6.1.99"
git tag v6.1.99
git push origin main --tags
```

Within ~2 minutes (most of that is downloading Chrome in CI), GitHub Actions:

1. Validates `manifest.json` and `defaultactions.json`.
2. Runs `node --check` on every JS file.
3. Stages runtime files into `dist/`.
4. Builds `flagchrome-6.1.99.zip` from `dist/`.
5. Installs Chrome stable and runs `chrome --pack-extension=dist` to produce `flagchrome-6.1.99.crx`.
6. Creates a GitHub Release named `v6.1.99` with both files attached.

## Building without tagging

To produce both files without cutting a release (useful for testing):

```bash
gh workflow run build.yml -f version=6.1.99-test
```

The zip and crx appear as **30-day artifacts** on the Actions run page. No GitHub Release is created.

## Stable extension ID (optional)

By default, each build generates a fresh private key, which means each `.crx` has a different extension ID. Reinstalls show up as a separate extension instead of an update.

To make the ID stable across releases:

1. Run the workflow once (via `workflow_dispatch` or by pushing a tag). It will generate a `flagchrome.pem` file and upload it as the `flagchrome-X.Y.Z-PRIVATE-KEY` artifact (retained 7 days).
2. Download that `.pem` from the Actions run page.
3. Add the contents of the `.pem` (everything including the `-----BEGIN...-----` and `-----END...-----` lines) as a GitHub repository secret:

   ```
   Repo → Settings → Secrets and variables → Actions → New repository secret
   Name:  CRX_PRIVATE_KEY
   Value: <paste the entire .pem contents>
   ```

4. Future builds pick up the secret automatically and sign with that key, so the extension ID stays the same.

**Keep the `.pem` safe.** Anyone with it can sign packages that pretend to be from your extension. Delete the artifact after copying its contents.

## Installing the artifacts

### Brave (recommended for `.crx`)

1. Download `flagchrome-X.Y.Z.crx` from the GitHub Release.
2. Open `brave://extensions/`.
3. Enable **Developer mode** (top-right toggle).
4. Drag the `.crx` file from your file manager onto the extensions page.
5. Confirm the "Add extension" prompt.

This is the closest thing to "just press to install."

### Chrome (zip + Load unpacked)

Modern Chrome (76+) blocks drag-drop `.crx` install for anything not from the Chrome Web Store. You need to use the zip:

1. Download `flagchrome-X.Y.Z.zip` from the GitHub Release.
2. Unzip it to a folder you'll keep around (Chrome reads from disk on startup, so don't delete the folder).
3. Open `chrome://extensions/`, enable **Developer mode**, click **Load unpacked**, and select the unzipped folder.

Updates: download the new zip, replace the folder contents, then click the refresh icon on the Flagchrome card in `chrome://extensions/`.

### Edge

Try the `.crx` first (`edge://extensions/` → Developer mode → drag-drop). If Edge refuses, fall back to the zip + Load unpacked flow.

### Opera

Same as Brave — `.crx` drag-drop into `opera://extensions/` with Developer mode works.

## What's in the zip / crx

Only the files the extension needs at runtime. Dev files (`.github/`, `.gitignore`, markdown docs, the original `_flagfox_src/` extraction folder) are excluded.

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

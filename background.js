"use strict";
// Flagchrome — altered source version of Flagfox 6.1.98
// Modified for Chromium Manifest V3 (May 2026)
// Original: https://flagfox.net/  License: see LICENSE.flagfox
// This is an unofficial port for personal use on Chromium-based browsers.

// Compatibility shim so the original `browser.*` API references continue to work.
self.browser = self.browser || self.chrome;

importScripts(
  "src/util.js",
  "src/l10n.js",
  "src/ipdb.js",
  "src/location.js",
  "src/cache.js",
  "src/data.js",
  "src/ui.js",
  "src/main.js"
);

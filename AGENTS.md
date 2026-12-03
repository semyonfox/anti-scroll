attribution: on

# Anti Scroll

Plain JavaScript WebExtension (MV3) for Chromium and Firefox. There's no build step for the extension itself.

- `src/constants.js` holds presets, selectors and the pure matching rules. Edit presets here, then run `node scripts/generate-manifests.js`. The three `manifest*.json` files are generated and checked in.
- `src/background.js` is the service worker, `src/content.js` the content script, `src/page-lock.js` the main-world scroll lock, `popup/` the popup.
- `pnpm verify` runs syntax checks, the manifest freshness check and every `scripts/*-test.js`, including a real Chromium run through Playwright. CI runs it on every PR.
- `pnpm build` writes `dist/chromium` and `dist/firefox`.
- Selector changes follow `SELECTOR_MAINTENANCE.md`.
- An unmerged v2 rewrite lives on the `v2` branch. It's a different design (gate page, one short at a time), not a continuation of `main`.

# Anti Scroll

A no-build WebExtension that breaks distracting feeds on selected sites.

The first target is the browser layer: hide feed surfaces while keeping normal pages on the same sites usable.

## Load Locally

### Helium, Chrome, Brave, Edge

1. Open `chrome://extensions`.
2. Enable developer mode.
3. Choose "Load unpacked".
4. Select the cloned repository folder.

### Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Choose "Load Temporary Add-on".
3. Run `node scripts/build-extension.js firefox`.
4. Select `dist/firefox/manifest.json`.

## Checks and builds

Run the local checks from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm verify
```

Run `pnpm build` to package both browser targets in `dist/`. GitHub Actions
runs `pnpm verify` and `pnpm build` on every push to `main` and every pull
request. There are no per-browser branches.

`scripts/package.sh` makes the two store ZIPs and prints their SHA-256 sums. The
same commit always gives the same bytes. The "Release package" workflow does it
on GitHub and signs a record of where the ZIPs came from, which
`gh attestation verify <zip> -R semyonfox/anti-scroll` checks. It only runs when
started by hand and publishes nothing.

## What It Does

- Uses three clear modes: off, selected sites, or all sites.
- Lets you run blocking for a chosen number of minutes.
- Supports a searchable list of social presets plus custom domains.
- Uses HTTPS-only static access for presets; custom domains and all-sites mode request optional HTTP/HTTPS access when enabled.
- Lets you pause the current selected site for 15 minutes without turning the extension off.
- Hides the feed area on known feed routes such as X home, Instagram/Reels, YouTube Shorts, TikTok, Reddit feeds, LinkedIn feed, Facebook watch/feed, and Threads.
- Covers Bluesky from the start, with opt-in presets for Twitch, Substack, GitHub, and Hacker News.
- Hides common feed entry points and recommendation surfaces such as Shorts/Reels links, suggested sidebars, recent posts, and end-screen recommendations where selectors are known.
- Leaves normal scrolling alone on pages that are not shielded.
- Uses narrow feed selectors and fails open if a page changes, instead of hiding the whole page by accident.
- Leaves messages, single posts, long videos, profiles and connections alone.
- Tracks blocked attempts locally only, with a per-site and per-domain breakdown in the popup.
- Research notes and source links for comparable extensions are in `RESEARCH.md`.
- Selector update steps and review checklist are in `SELECTOR_MAINTENANCE.md`.

## Notes

This is intentionally plain JavaScript with no build step. That keeps early extension iteration fast and makes the shipped code easy to inspect.

## Preset metadata

Edit presets in `src/constants.js`, then run `node scripts/generate-manifests.js`.
The runtime and popup share `getDomainMatchPatterns()`. Manifest structure lives
in `scripts/manifest-template.json`, with Firefox overrides in
`scripts/manifest-firefox.json`. Verification rejects stale generated files.

## Browser checks

`pnpm verify` includes a real Chromium extension test with intercepted fixture pages.
It checks popup storage changes, timer controls, activity reset, feed hiding,
SPA navigation and full-page scroll locking. No social site requests are made.
Run it alone with `pnpm test:browser`.

For Firefox, load the temporary add-on and check YouTube feed hiding, a watch
page staying usable, Off/Selected/All mode changes, a five-minute timer,
custom-domain permission grant and removal, typing, and activity reset.
Firefox extension loading is checked manually for now.

## What each site hides

Open Sites in the popup and press Choose beside a site to switch its parts one
by one. The site you're on is already open. A ticked part is hidden.

| Site | Hidden unless you untick it | Shown unless you tick it |
|---|---|---|
| Reddit | Home and Popular, communities | Posts on profiles |
| YouTube | Home feed, Subscriptions, Shorts, recommendations beside videos | Search results |
| Instagram | Home feed, Following feed, Reels, Explore | Posts on profiles |
| TikTok | For You and Following, Explore | |
| X | For you, Following, Explore and trends, notifications | Posts on profiles |
| Facebook | Home feed, Feeds tab, Video and Reels, groups | Posts on profiles |
| LinkedIn | Home feed | |
| Threads | For you, Following | Posts on profiles |
| Bluesky | Discover and other feeds, Following | |
| Twitch | Front page, suggested channels | |
| Substack, GitHub, Hacker News | Home feed or story lists | |

Untick Following to keep the accounts you follow while the recommended feed
stays hidden. X ranks its Following tab by default, and has its own menu there
to sort by newest.

Every site also has The whole site, which blocks all of it except messages.
Messages, single posts, long videos, profiles and connections are never hidden
otherwise. All sites mode still blocks every page, and custom domains block the
whole site.

Parts are listed in `SITE_PARTS` in `src/constants.js`, and `pageParts()` says
which part an address belongs to.

## Recurring focus windows

Add up to 20 windows using local weekdays and start/end times. An end time
earlier than the start means the following day. Equal times are rejected.
Windows sync with your settings and use each browser's local time zone.

An explicit manual disable or site pause always wins. During a window, shields
are active for the configured sites even if a one-off timer has ended. Outside
windows normal settings apply unless Schedule only is checked. Schedule only
keeps shields off outside windows, including when no windows are configured.
It works with Selected sites and All sites. Starting a timer switches Schedule
only off so timed blocking can run outside windows.
An elapsed timer is retained while windows exist so the next window can resume
blocking. Removing all windows restores normal timer expiry unless Schedule
only is checked.

The badge shows SCH during a window and the popup shows whether a window is
active, overridden by Off, or when the next boundary occurs. Overnight windows
belong to their start day. Browser alarms update the badge at boundaries and
open pages refresh their shields without needing a reload.

## Licence

MIT. See [LICENSE](LICENSE).

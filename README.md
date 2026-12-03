# Anti Scroll

A no-build WebExtension that stops short-video feeds from scrolling you: one video at a time, and a calm gate before the feed.

v2 drops the v1 approach of locking scroll and hiding feed elements with hand-kept selectors. That fought every page it touched and broke on every redesign. v2 changes when you scroll, not how the page works. The reasoning and sources are in [docs/RESEARCH.md](docs/RESEARCH.md).

## How it works

It targets short-form video by default: YouTube Shorts, Instagram Reels, Facebook Reels and TikTok. Regular feeds (YouTube home, X, Reddit, LinkedIn and so on) are in the popup but start off.

**One at a time.** Opening a single short or reel, like a link someone sent you, just works. Scrolling, swiping or arrow-keying to the next one is blocked, and a card offers **Leave**, **Stay on this one** or **Scroll anyway**. Other scrollable parts of the page, like comments, keep working. If the feed moves on by itself (the next button, autoplay), the URL changes to a different short, and that goes to the gate too.

**Freeze or gate.** The popup picks what happens on a feed page (the Shorts/Reels tab, TikTok's For You, or any feed you turn on). **Freeze the feed** is the default: the app loads as normal and messages, search, profiles and single posts all work, but the feed itself won't scroll. Wheel, swipe, page keys and dragging the scrollbar all get undone with a card offering **Leave**, **Stay here** or **Take a pass**. Side scrollers like a chat list keep working. **Gate first** sends you to the gate page before the feed loads at all.

**Gate.** Taking a pass, scrolling anyway, or opening a feed in gate mode lands on a gate page. You wait a few seconds with a breathing orb, then type what you're there for and pick 5, 10 or 15 minutes. **Leave** is always the biggest button. Each visit that day doubles the wait, from 5 s up to a minute. With a pass, the feed scrolls normally until time runs out. Then the feed freezes again in place (or the tab goes back to the gate, in gate mode) and shows you what you said you came for.

Routes and shorts are matched on URL paths, so redesigns don't break them. Full page loads and in-app navigation (`pushState`) are both caught.

**Check-ins on other sites.** Short-video feeds turn up elsewhere too (X, Reddit and LinkedIn video players, clone sites). A small sensor notices big playing videos that keep changing as you swipe. Ordinary long pages are never tracked. Once a page counts as a video feed, check-ins escalate:

1. After 10 min of swiping (you can set this), a card asks if this is still on purpose: **I'm done** or **Keep going**.
2. Half that time later, you have to type what you're still after, and the page fades to grey.
3. Half that time again, the site closes for 30 minutes.

Leaving and coming back makes the next check-in arrive after 2 minutes. 30 minutes away from the site resets it. Reloading the page doesn't skip a check-in.

**Slow to loosen.** Anything that lets you scroll more waits 12 hours: turning it off, un-gating a site, a longer check-in time, or marking a site "not a video feed". Tightening applies straight away. Pending changes show in the popup and can be cancelled.

Everything stays in local extension storage. There are no remote calls.

## Pair it with a filter list

v2 doesn't hide feed elements itself. For that, use uBlock Origin (Helium ships it), go to Dashboard → Filter lists → Import, and add the maintained no-doomscroll list:

```
https://cdn.jsdelivr.net/gh/irbis-sh/filter-lists@master/no-doomscroll/main-zen.txt
```

## Load locally

There's no build step for Chromium browsers, and Firefox gets a generated copy.

**Helium, Chrome, Brave, Edge:** open `chrome://extensions`, enable developer mode, choose "Load unpacked" and select this folder.

**Firefox 142+:** run `node scripts/build-firefox.mjs`, then open `about:debugging#/runtime/this-firefox`, choose "Load Temporary Add-on" and select `dist/firefox/manifest.json`. The script copies the source and swaps in Firefox's background and add-on ID keys, which Chromium rejects. Firefox treats host access as optional in MV3, so grant "Access your data for all websites" in the add-on's permissions or nothing will run.

## Test

```sh
node --test
```

The unit tests cover route matching, loosening rules, check-in escalation and storage sanitising.

## Layout

```
manifest.json      chromium manifest, firefox's is generated from it
scripts/           build-firefox.mjs
src/shared.js      sites, settings and the pure rules (loaded everywhere)
src/background.js  navigation gating, passes, cooldowns, check-in state
src/content.js     one-at-a-time scroll block, video-feed sensor and cards
gate/              the page you land on before a feed
popup/             settings, open passes, pending changes
src/theme.css      shared look for gate and popup
fonts/             Fraunces and Atkinson Hyperlegible Next (OFL), bundled so nothing loads remotely
docs/archive/v1/   v1 docs, kept for reference
```

## Adding a gated site

Add an entry to `SITES` in `src/shared.js` with its hosts and feed path regexes, then add cases to `test/shared.test.js`. Gate only the routes that are the feed itself, not messages, profiles or single posts.

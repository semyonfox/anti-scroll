const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");

// both of x's web apps, reduced to their tabs and posts. layouts as described in
// github.com/namzo/x-default-list, since home needs an account
const X_HOME = {
  new: `<main><header><div role="tablist">
      <button role="tab" data-pinned-timeline="for-you" aria-selected="true">For you</button>
      <button role="tab" data-pinned-timeline="following" aria-selected="false">Following</button></div></header>
    <section><ul><li><article role="article" data-href="/a/status/1">Post</article></li></ul></section></main>`,
  old: `<main role="main"><div data-testid="primaryColumn"><nav><div role="tablist">
      <div role="presentation"><div role="tab" aria-selected="true">For you</div></div>
      <div role="presentation"><div role="tab" aria-selected="false">Following</div></div></div></nav>
    <section role="region"><article data-testid="tweet">Post</article></section></div></main>`,
};

async function followingOnX(context, popup) {
  await popup.locator("#parts-x").click();
  for (const [app, body] of Object.entries(X_HOME)) {
    await context.route("https://x.com/**", (route) => route.fulfill({ contentType: "text/html", body: `<!doctype html>${body}` }));
    const page = await context.newPage();
    // visible the moment a tab is picked, not once things have settled
    const pick = (index) => page.evaluate((chosen) => {
      document.querySelectorAll("[role=tab]").forEach((tab, i) => tab.setAttribute("aria-selected", String(i === chosen)));
      return new Promise((done) => requestAnimationFrame(() => done(document.querySelector("article").checkVisibility())));
    }, index);
    await page.goto("https://x.com/home");
    await page.locator("#anti-scroll-feed-placeholder").waitFor({ state: "visible" });
    assert.equal(await pick(1), false, `${app}: following is hidden until allowed`);
    await popup.locator("#part-x-following").uncheck();
    await page.locator("article").waitFor({ state: "visible" });
    assert.equal(await page.locator("#anti-scroll-feed-placeholder").count(), 0);
    assert.equal(await pick(0), false, `${app}: for you stays hidden`);
    assert.equal(await pick(1), true, `${app}: following is back`);
    await popup.locator("#part-x-following").check();
    await page.locator("article").waitFor({ state: "hidden" });
    await page.close();
  }
}

async function main() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "anti-scroll-browser-"));
  const extension = path.resolve(__dirname, "..");
  const context = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    const id = new URL(worker.url()).host;
    await context.route("https://www.youtube.com/**", (route) => route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><style>body {min-height:4000px} #nested {height:100px;overflow:auto}</style>
        <input aria-label="Message"><div id="nested"><div style="height:2000px">Nested content</div></div>
        <ytd-browse page-subtype="home"><ytd-rich-grid-renderer><div id="contents">Feed</div></ytd-rich-grid-renderer></ytd-browse>
        <div id="related">Recommendations</div><a id="watch" href="/watch?v=fixture">Watch</a>`,
    }));
    const page = await context.newPage();
    await page.goto("https://www.youtube.com/");
    await page.waitForFunction(() => document.documentElement.dataset.antiScrollFeedSurface === "true");
    assert.equal(await page.locator("ytd-rich-grid-renderer").isVisible(), false);
    await page.locator("#anti-scroll-feed-placeholder").waitFor({ state: "visible" });
    await page.evaluate(() => history.pushState({}, "", "/watch?v=fixture"));
    await page.waitForFunction(() => document.documentElement.dataset.antiScrollLinks?.includes("related"));
    assert.equal(await page.locator("ytd-rich-grid-renderer").isVisible(), true);
    assert.equal(await page.locator("#related").isVisible(), false);
    assert.equal(await page.locator("#anti-scroll-feed-placeholder").count(), 0);

    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${id}/popup/popup.html`);
    await popup.waitForFunction(() => document.querySelector("#attemptTotal").textContent === "1 blocked");
    await popup.locator("#modeDisabled").click();
    await popup.waitForFunction(async () => (await chrome.storage.sync.get("antiScrollSettings")).antiScrollSettings.mode === "disabled");
    await popup.locator("#modeSelected").click();
    await page.goto("https://www.youtube.com/");
    await page.waitForFunction(() => document.documentElement.dataset.antiScrollFeedSurface === "true");
    await page.evaluate(() => history.pushState({}, "", "/watch?v=fixture"));
    await popup.locator(".sites summary").click();
    // the test opens the popup in a tab of its own, so no site is expanded for it
    await popup.locator("#parts-youtube").click();
    await popup.locator("#part-youtube-whole").check();
    await page.waitForFunction(() => document.documentElement.dataset.antiScrollShield === "true");
    assert.equal(await popup.locator("#part-youtube-shorts").isDisabled(), true);
    await popup.locator("#part-youtube-whole").uncheck();
    await page.waitForFunction(() => document.documentElement.dataset.antiScrollShield !== "true");
    assert.equal(await page.locator("#related").isVisible(), false);
    await popup.locator("#part-youtube-related").uncheck();
    await page.locator("#related").waitFor({ state: "visible" });
    await page.evaluate(() => history.pushState({}, "", "/"));
    await page.locator("#anti-scroll-feed-placeholder").waitFor({ state: "visible" });
    await popup.locator("#part-youtube-home").uncheck();
    await page.locator("ytd-rich-grid-renderer").waitFor({ state: "visible" });
    assert.equal(await page.locator("#anti-scroll-feed-placeholder").count(), 0);
    await popup.locator("#part-youtube-home").check();
    await popup.locator("#part-youtube-related").check();
    await popup.waitForFunction(() => !document.querySelector("#part-youtube-related").disabled);
    await followingOnX(context, popup);
    await popup.locator(".sites summary").click();
    await popup.locator(".schedules summary").click();
    await popup.locator("#scheduleOnly").check();
    await popup.waitForFunction(async () => (await chrome.storage.sync.get("antiScrollSettings")).antiScrollSettings.scheduleOnly === true);
    await page.goto("https://www.youtube.com/");
    await page.waitForFunction(() => document.documentElement.dataset.antiScrollFeedSurface !== "true");
    assert.equal(await page.locator("ytd-rich-grid-renderer").isVisible(), true);
    await popup.waitForFunction(() => document.querySelector("#timerStatus").textContent.startsWith("Schedule only."));
    assert.equal(await worker.evaluate(() => chrome.action.getBadgeText({})), "OFF");
    for (const input of await popup.locator("#scheduleDays input").all()) await input.check();
    await popup.locator("#scheduleStart").fill("00:00");
    await popup.locator("#scheduleEnd").fill("12:00");
    await popup.locator("#addSchedule").click();
    await popup.waitForFunction(async () => (await chrome.storage.sync.get("antiScrollSettings")).antiScrollSettings.schedules.length === 1);
    await popup.locator("#scheduleStart").fill("12:00");
    await popup.locator("#scheduleEnd").fill("00:00");
    await popup.locator("#addSchedule").click();
    await popup.waitForFunction(async () => (await chrome.storage.sync.get("antiScrollSettings")).antiScrollSettings.schedules.length === 2);
    assert.equal(await worker.evaluate(async () => (await chrome.storage.sync.get("antiScrollSettings")).antiScrollSettings.activeUntil), null);
    await page.goto("https://www.youtube.com/");
    await page.waitForFunction(() => document.documentElement.dataset.antiScrollFeedSurface === "true");
    await popup.waitForFunction(() => document.querySelector("#scheduleStatus").textContent === "Focus window active");
    assert.equal(await worker.evaluate(() => chrome.action.getBadgeText({})), "SCH");
    await worker.evaluate(async () => {
      const { antiScrollSettings: settings } = await chrome.storage.sync.get("antiScrollSettings");
      await chrome.storage.sync.set({ antiScrollSettings: { ...settings, pausedUntilByHost: { "youtube.com": Date.now() + 60000 } } });
    });
    await page.waitForFunction(() => document.documentElement.dataset.antiScrollFeedSurface !== "true");
    await worker.evaluate(async () => {
      const { antiScrollSettings: settings } = await chrome.storage.sync.get("antiScrollSettings");
      await chrome.storage.sync.set({ antiScrollSettings: { ...settings, pausedUntilByHost: {} } });
    });
    await page.waitForFunction(() => document.documentElement.dataset.antiScrollFeedSurface === "true");
    await popup.locator("#modeDisabled").click();
    await page.waitForFunction(() => document.documentElement.dataset.antiScrollFeedSurface !== "true");
    await popup.waitForFunction(() => document.querySelector("#scheduleStatus").textContent === "Off overrides focus windows");
    await popup.locator("#modeSelected").click();
    for (const colourScheme of ["light", "dark"]) {
      await popup.emulateMedia({ colorScheme: colourScheme });
      await popup.setViewportSize({ width: 380, height: 850 });
      await popup.screenshot({ path: path.join(profile, `anti-scroll-modes-${colourScheme}.png`), fullPage: true });
    }
    await popup.locator("[data-remove-schedule='1']").click();
    await popup.waitForFunction(async () => (await chrome.storage.sync.get("antiScrollSettings")).antiScrollSettings.schedules.length === 1);
    await popup.locator("[data-remove-schedule='0']").click();
    await popup.waitForFunction(async () => (await chrome.storage.sync.get("antiScrollSettings")).antiScrollSettings.schedules.length === 0);
    await page.waitForFunction(() => document.documentElement.dataset.antiScrollFeedSurface !== "true");
    assert.equal(await page.locator("ytd-rich-grid-renderer").isVisible(), true);
    await popup.locator("#durationMinutes").fill("5");
    await popup.locator("#startTimer").click();
    await popup.waitForFunction(async () => (await chrome.storage.sync.get("antiScrollSettings")).antiScrollSettings.activeUntil > Date.now());
    assert.equal(await popup.locator("#scheduleOnly").isChecked(), false);
    await page.waitForFunction(() => document.documentElement.dataset.antiScrollFeedSurface === "true");
    const endTime = await worker.evaluate(async () => (await chrome.storage.sync.get("antiScrollSettings")).antiScrollSettings.activeUntil);
    await popup.locator("#extendTimer").focus();
    await popup.keyboard.press("Enter");
    await popup.waitForFunction(async (expected) => (await chrome.storage.sync.get("antiScrollSettings")).antiScrollSettings.activeUntil === expected, endTime + 600000);
    assert.equal(await popup.locator("#scheduleOnly").isChecked(), false);
    await popup.locator("#clearTimer").click();
    await popup.waitForFunction(async () => (await chrome.storage.sync.get("antiScrollSettings")).antiScrollSettings.activeUntil === null);
    await worker.evaluate(async () => {
      const { antiScrollSettings: settings } = await chrome.storage.sync.get("antiScrollSettings");
      await chrome.storage.sync.set({ antiScrollSettings: { ...settings, mode: "all" } });
    });
    await page.waitForFunction(() => document.documentElement.dataset.antiScrollShield === "true");
    const blocked = await popup.locator("#attemptTotal").textContent();
    await page.bringToFront();
    // attempts within 1.2 seconds of the last one count as the same one
    await page.waitForTimeout(1300);
    await page.mouse.move(300, 300);
    await page.mouse.wheel(0, 400);
    await popup.waitForFunction((before) => parseInt(document.querySelector("#attemptTotal").textContent) > parseInt(before), blocked);
    await page.evaluate(() => { window.scrollTo(0, 500); document.querySelector("#nested").scrollTop = 300; });
    await page.waitForFunction(() => window.scrollY === 0 && document.querySelector("#nested").scrollTop === 0);
    await popup.locator("#modeDisabled").click();
    await page.waitForFunction(() => document.documentElement.dataset.antiScrollShield !== "true");
    await page.evaluate(() => window.scrollTo(0, 500));
    assert.equal(await page.evaluate(() => window.scrollY), 500);
    await worker.evaluate(() => chrome.storage.local.set({ antiScrollAnalytics: { total: 4, bySite: {}, byDomain: {}, lastAt: Date.now() } }));
    await popup.locator(".analytics summary").click();
    await popup.locator("#resetStats").click();
    await popup.waitForFunction(async () => (await chrome.storage.local.get("antiScrollAnalytics")).antiScrollAnalytics.total === 0);
    console.log("browser extension behaviour ok");
  } finally {
    await context.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });

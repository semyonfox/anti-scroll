const test = require("node:test");
const assert = require("node:assert/strict");

require("../src/shared.js");
const AS = globalThis.AntiScroll;

const MINUTE = 60 * 1000;
const defaults = AS.sanitizeSettings(undefined);
const gated = (url, settings = defaults) => AS.gatedSiteForUrl(url, settings)?.id ?? null;

const short = (url, settings = defaults) => {
  const match = AS.shortItemForUrl(url, settings);
  return match ? `${match.site.id}:${match.item}` : null;
};

test("defaults to short video only", () => {
  assert.equal(gated("https://www.youtube.com/shorts/"), "youtube-shorts");
  assert.equal(gated("https://www.instagram.com/reels/"), "instagram-reels");
  assert.equal(gated("https://www.facebook.com/reels/"), "facebook-reels");
  assert.equal(gated("https://www.tiktok.com/foryou"), "tiktok");
  assert.equal(gated("https://www.tiktok.com/messages"), null);
  assert.equal(gated("https://www.tiktok.com/"), "tiktok");
  // the rest of tiktok stays usable
  assert.equal(gated("https://www.tiktok.com/@someone"), null);
  assert.equal(gated("https://www.tiktok.com/search?q=recipes"), null);

  // regular feeds are opt-in
  assert.equal(gated("https://www.youtube.com/"), null);
  assert.equal(gated("https://x.com/home"), null);
  assert.equal(gated("https://www.reddit.com/"), null);
  assert.equal(gated("https://www.linkedin.com/feed/"), null);
});

test("a single short is an item, not a gated route", () => {
  assert.equal(gated("https://m.youtube.com/shorts/abc123"), null);
  assert.equal(short("https://m.youtube.com/shorts/abc123"), "youtube-shorts:abc123");
  assert.equal(short("https://www.instagram.com/reel/xyz/"), "instagram-reels:xyz");
  assert.equal(short("https://www.instagram.com/reels/xyz/"), "instagram-reels:xyz");
  assert.equal(short("https://www.facebook.com/reel/123"), "facebook-reels:123");
  assert.equal(short("https://www.youtube.com/watch?v=abc"), null);
  assert.equal(short("https://www.instagram.com/p/abc/"), null);
  assert.equal(short("https://www.tiktok.com/@someone/video/7123"), "tiktok:7123");
  assert.equal(AS.passSiteForUrl("https://www.youtube.com/shorts/abc", defaults)?.id, "youtube-shorts");
});

test("opt-in feeds gate their feed routes and leave the rest open", () => {
  let settings = defaults;
  for (const id of ["youtube-home", "instagram-feed", "x", "reddit", "linkedin", "hackernews"]) {
    settings = AS.applyChange(settings, { type: "site", id, value: true });
  }
  assert.equal(gated("https://www.youtube.com/", settings), "youtube-home");
  assert.equal(gated("https://www.youtube.com/shorts/", settings), "youtube-shorts");
  assert.equal(gated("https://www.youtube.com/results?search_query=x", settings), null);
  assert.equal(gated("https://www.instagram.com/direct/inbox/", settings), null);
  assert.equal(gated("https://twitter.com/explore", settings), "x");
  assert.equal(gated("https://x.com/messages", settings), null);
  assert.equal(gated("https://x.com/someone/status/1", settings), null);
  assert.equal(gated("https://www.reddit.com/r/popular/", settings), "reddit");
  assert.equal(gated("https://www.reddit.com/r/javascript/", settings), null);
  assert.equal(gated("https://www.linkedin.com/messaging/", settings), null);
  assert.equal(gated("https://news.ycombinator.com/", settings), "hackernews");
  assert.equal(gated("https://news.ycombinator.com/item?id=1", settings), null);
});

test("the master switch and junk URLs turn everything off", () => {
  const off = AS.applyChange(defaults, { type: "enabled", value: false });
  assert.equal(gated("https://www.youtube.com/shorts/", off), null);
  assert.equal(short("https://www.youtube.com/shorts/abc", off), null);
  assert.equal(gated("chrome://extensions"), null);
  assert.equal(gated("https://notyoutube.com/shorts/"), null);
});

test("sanitizes stored settings and rejects bad changes", () => {
  const settings = AS.sanitizeSettings({
    enabled: "yes",
    sites: { "youtube-shorts": false, bogus: true },
    checkpointMinutes: 7,
    ignoredHosts: ["WWW.Example.com", "bad host", "example.com"],
  });
  assert.equal(settings.enabled, true);
  assert.equal(settings.sites["youtube-shorts"], false);
  assert.equal("bogus" in settings.sites, false);
  assert.equal(settings.checkpointMinutes, 10);
  assert.deepEqual(settings.ignoredHosts, ["example.com"]);

  assert.equal(AS.sanitizeChange({ type: "site", id: "nope", value: false }), null);
  assert.equal(AS.sanitizeChange({ type: "checkpointMinutes", value: 999 }), null);
  assert.equal(AS.sanitizeChange({ type: "enabled", value: "false" }), null);
});

test("loosening waits, tightening applies now", () => {
  const now = 1_000_000;

  const off = AS.queueChange(defaults, [], { type: "enabled", value: false }, now);
  assert.equal(off.settings.enabled, true);
  assert.equal(off.pending.length, 1);
  assert.equal(off.pending[0].applyAt, now + AS.LOOSEN_DELAY_MS);

  const longer = AS.queueChange(defaults, [], { type: "checkpointMinutes", value: 20 }, now);
  assert.equal(longer.settings.checkpointMinutes, 10);
  assert.equal(longer.pending.length, 1);

  const shorter = AS.queueChange(defaults, [], { type: "checkpointMinutes", value: 5 }, now);
  assert.equal(shorter.settings.checkpointMinutes, 5);
  assert.equal(shorter.pending.length, 0);

  const ignore = AS.queueChange(defaults, [], { type: "ignoreHost", host: "a.com", value: true }, now);
  assert.equal(ignore.pending.length, 1);
  const unignore = AS.queueChange(
    { ...defaults, ignoredHosts: ["a.com"] },
    [],
    { type: "ignoreHost", host: "a.com", value: false },
    now,
  );
  assert.deepEqual(unignore.settings.ignoredHosts, []);
});

test("re-requesting a setting replaces its pending change", () => {
  const now = 1_000_000;
  const queued = AS.queueChange(defaults, [], { type: "site", id: "youtube-shorts", value: false }, now);
  const cancelled = AS.queueChange(
    queued.settings,
    queued.pending,
    { type: "site", id: "youtube-shorts", value: true },
    now,
  );
  assert.equal(cancelled.pending.length, 0);
  assert.equal(cancelled.settings.sites["youtube-shorts"], true);
});

test("pending changes apply once their time comes", () => {
  const now = 1_000_000;
  const { settings, pending } = AS.queueChange(defaults, [], { type: "enabled", value: false }, now);
  assert.equal(AS.applyDuePending(settings, pending, now + MINUTE).settings.enabled, true);
  const applied = AS.applyDuePending(settings, pending, now + AS.LOOSEN_DELAY_MS);
  assert.equal(applied.settings.enabled, false);
  assert.equal(applied.pending.length, 0);
});

test("check-ins escalate, then end in a cooldown", () => {
  let now = 0;
  let state = null;
  const scroll = (ms) => {
    now += ms;
    let due = null;
    for (let left = ms; left > 0; left -= 15000) {
      ({ state, due } = AS.advanceCheckpoint(state, Math.min(15000, left), now, 10));
    }
    return due;
  };

  assert.equal(scroll(9 * MINUTE), null);
  assert.equal(scroll(MINUTE), 1);
  // time stops counting while a check-in is waiting
  assert.equal(scroll(5 * MINUTE), 1);
  assert.equal(state.feedMs, 10 * MINUTE);

  state = AS.resolveCheckpoint(state, "continue", 10);
  assert.equal(scroll(4 * MINUTE), null);
  assert.equal(scroll(MINUTE), 2);

  state = AS.resolveCheckpoint(state, "continue", 10);
  assert.equal(scroll(2.5 * MINUTE), AS.FINAL_LEVEL);
});

test("leaving makes the next check-in come sooner, quiet time resets it", () => {
  let { state } = AS.advanceCheckpoint(null, 15000, 0, 10);
  state = { ...state, feedMs: 10 * MINUTE, awaiting: 1 };
  state = AS.resolveCheckpoint(state, "leave", 10);
  assert.equal(state.nextAtMs, 12 * MINUTE);
  assert.equal(state.level, 1);

  const later = AS.advanceCheckpoint(state, 15000, 31 * MINUTE, 10);
  assert.equal(later.state.level, 0);
  assert.equal(later.state.feedMs, 15000);

  assert.deepEqual(AS.advanceCheckpoint(null, 0, 0, 10), { state: null, due: null });
});

test("gate wait grows with each visit and caps at a minute", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 9].map(AS.gateWaitSeconds), [5, 10, 20, 40, 60, 60]);
});

test("cooldowns cover subdomains and drop when expired", () => {
  const cooldowns = AS.sanitizeCooldowns({ "reddit.com": 500, "old.com": 50 }, 100);
  assert.deepEqual(cooldowns, { "reddit.com": 500 });
  assert.equal(AS.cooldownFor(cooldowns, "old.reddit.com"), 500);
  assert.equal(AS.cooldownFor(cooldowns, "notreddit.com"), null);
});

test("block style defaults to freeze and switches either way straight away", () => {
  assert.equal(defaults.blockStyle, "freeze");
  assert.equal(AS.sanitizeSettings({ blockStyle: "nope" }).blockStyle, "freeze");
  assert.equal(AS.sanitizeChange({ type: "blockStyle", value: "nope" }), null);

  const toGate = AS.queueChange(defaults, [], { type: "blockStyle", value: "gate" }, 0);
  assert.equal(toGate.settings.blockStyle, "gate");
  assert.equal(toGate.pending.length, 0);
  const back = AS.queueChange(toGate.settings, [], { type: "blockStyle", value: "freeze" }, 0);
  assert.equal(back.settings.blockStyle, "freeze");
  assert.equal(back.pending.length, 0);
});

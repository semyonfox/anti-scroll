// chrome loads this as a service worker, firefox loads shared.js first as a background script
if (typeof importScripts === "function") {
  importScripts("/src/shared.js");
}

(function startBackground(root) {
  "use strict";

  const api = root.browser ?? root.chrome;
  const AS = root.AntiScroll;
  const local = api.storage.local;
  const session = api.storage.session ?? api.storage.local;
  const GATE_URL = api.runtime.getURL("gate/gate.html");
  const EXTENSION_ORIGIN = api.runtime.getURL("");
  const PASS_ALARM_PREFIX = "pass:";
  const STATE_KEYS = ["settings", "pending", "stats", "passes", "cooldowns"];

  // every read-modify-write goes through one queue so tabs can't race each other
  let queue = Promise.resolve();
  function serialized(task) {
    const run = queue.then(task);
    queue = run.catch(() => {});
    return run;
  }

  async function loadState(now = Date.now()) {
    const stored = await local.get(STATE_KEYS);
    const pending = AS.sanitizePending(stored.pending);
    const applied = AS.applyDuePending(AS.sanitizeSettings(stored.settings), pending, now);
    const state = {
      settings: applied.settings,
      pending: applied.pending,
      stats: AS.sanitizeStats(stored.stats, now),
      passes: AS.sanitizePasses(stored.passes, now),
      cooldowns: AS.sanitizeCooldowns(stored.cooldowns, now),
    };

    if (applied.pending.length !== pending.length) {
      await local.set(state);
    }
    return state;
  }

  function publicState(state, now = Date.now()) {
    return { ...state, now, gateWaitSeconds: AS.gateWaitSeconds(state.stats.entered) };
  }

  async function sendToGate(tabId, params) {
    try {
      await api.tabs.update(tabId, { url: `${GATE_URL}?${new URLSearchParams(params)}` });
    } catch {
      // the tab closed before we got to it
    }
  }

  function tabKey(tabId) {
    return `tab:${tabId}`;
  }

  // moving from one short straight to another inside the app is the feed
  // advancing (swipe, next button or autoplay), so it needs a pass
  function isSwipe(previousUrl, url, settings) {
    const previous = previousUrl && AS.shortItemForUrl(previousUrl, settings);
    const next = AS.shortItemForUrl(url, settings);
    return Boolean(
      previous && next && previous.site.id === next.site.id && previous.item !== next.item,
    );
  }

  async function checkNavigation(details, inApp) {
    if (details.frameId !== 0 || details.tabId < 0) {
      return;
    }
    const url = AS.parseWebUrl(details.url);
    if (!url) {
      return;
    }

    const target = await serialized(async () => {
      const state = await loadState();
      const key = tabKey(details.tabId);
      const previousUrl = (await session.get(key))[key];
      await session.set({ [key]: url.href });
      if (!state.settings.enabled) {
        return null;
      }
      const host = AS.normalizeHost(url.hostname);
      if (AS.cooldownFor(state.cooldowns, host)) {
        return { reason: "cooldown", host, to: url.href };
      }
      // a frozen feed loads as normal and the page stops it scrolling instead
      const site = AS.gatedSiteForUrl(url.href, state.settings);
      if (site && !state.passes[site.id] && state.settings.blockStyle === "gate") {
        return { reason: "gate", site: site.id, to: url.href };
      }
      const short = AS.shortItemForUrl(url.href, state.settings);
      if (short && !state.passes[short.site.id] && inApp && isSwipe(previousUrl, url.href, state.settings)) {
        return { reason: "gate", site: short.site.id, to: url.href };
      }
      return null;
    });

    if (target) {
      await sendToGate(details.tabId, target);
    }
  }

  async function grantPass(siteId, minutes, rawIntent) {
    const site = AS.getSite(siteId);
    const intent = AS.sanitizeIntent(rawIntent);
    if (!site || !AS.PASS_MINUTES.includes(minutes) || !intent) {
      throw new Error("invalid pass request");
    }

    return serialized(async () => {
      const now = Date.now();
      const state = await loadState(now);
      if (site.hosts.some((host) => AS.cooldownFor(state.cooldowns, host))) {
        throw new Error(`${site.label} is in a cooldown`);
      }
      const until = now + minutes * 60 * 1000;
      state.passes[site.id] = { until, intent };
      state.stats.entered += 1;
      await local.set(state);
      await api.alarms.create(`${PASS_ALARM_PREFIX}${site.id}`, { when: until });
      return publicState(state, now);
    });
  }

  async function expirePass(siteId) {
    const { passes: storedPasses } = await local.get("passes");
    const intent = AS.sanitizeIntent(storedPasses?.[siteId]?.intent);
    const state = await serialized(() => loadState());
    if (state.passes[siteId]) {
      return;
    }

    const tabs = await api.tabs.query({});
    for (const tab of tabs) {
      if (tab.id === undefined || AS.passSiteForUrl(tab.url, state.settings)?.id !== siteId) {
        continue;
      }
      if (state.settings.blockStyle === "freeze") {
        // the page freezes the feed where it is, the gate is only a fallback
        // for tabs whose content script isn't there to answer
        const reply = await api.tabs
          .sendMessage(tab.id, { type: "pass-ended", intent })
          .catch(() => null);
        if (reply?.frozen) {
          continue;
        }
      }
      await sendToGate(tab.id, { reason: "expired", site: siteId, intent, to: tab.url });
    }
  }

  async function endPass(siteId) {
    await serialized(async () => {
      const { passes } = await local.get("passes");
      if (passes?.[siteId]) {
        passes[siteId].until = Date.now();
        await local.set({ passes });
      }
    });
    await api.alarms.clear(`${PASS_ALARM_PREFIX}${siteId}`);
    await expirePass(siteId);
  }

  function checkpointKey(host) {
    return `checkpoint:${host}`;
  }

  function detectionActive(settings, url, host) {
    return (
      settings.enabled &&
      settings.detectEverywhere &&
      !AS.isIgnored(settings, host) &&
      !AS.passSiteForUrl(url, settings)
    );
  }

  // what the page should stop scrolling: "short" holds you on the one short
  // you opened, "feed" freezes a whole feed while the rest of the app works
  function lockFor(url, state) {
    const feed =
      state.settings.blockStyle === "freeze" ? AS.gatedSiteForUrl(url, state.settings) : null;
    const site = feed ?? AS.shortItemForUrl(url, state.settings)?.site;
    if (!site || state.passes[site.id]) {
      return null;
    }
    return feed ? "feed" : "short";
  }

  async function reportFeedTime(tab, ms) {
    const url = AS.parseWebUrl(tab.url);
    if (!url || !Number.isFinite(ms)) {
      return { active: false };
    }
    const host = AS.normalizeHost(url.hostname);

    const result = await serialized(async () => {
      const now = Date.now();
      const state = await loadState(now);
      const lock = lockFor(url.href, state);
      if (!detectionActive(state.settings, url.href, host)) {
        return { active: false, lock };
      }

      const key = checkpointKey(host);
      const previous = AS.sanitizeCheckpoint((await session.get(key))[key]);
      const { state: next, due } = AS.advanceCheckpoint(
        previous,
        ms,
        now,
        state.settings.checkpointMinutes,
      );

      if (due === AS.FINAL_LEVEL) {
        state.cooldowns[host] = now + AS.COOLDOWN_MS;
        state.stats.checkpoints += 1;
        await local.set(state);
        await session.remove(key);
        return { active: true, cooldown: true };
      }

      if (next) {
        await session.set({ [key]: next });
      }
      return {
        active: true,
        lock,
        tracking: Boolean(next),
        due,
        level: next?.level ?? 0,
        feedMinutes: Math.max(1, Math.round((next?.feedMs ?? 0) / 60000)),
      };
    });

    if (result.cooldown) {
      await sendToGate(tab.id, { reason: "cooldown", host, to: url.href });
    }
    return result;
  }

  async function resolveCheckpoint(tab, outcome) {
    const url = AS.parseWebUrl(tab.url);
    if (!url || (outcome !== "continue" && outcome !== "leave")) {
      throw new Error("invalid check-in answer");
    }
    const host = AS.normalizeHost(url.hostname);

    const level = await serialized(async () => {
      const state = await loadState();
      const key = checkpointKey(host);
      const previous = AS.sanitizeCheckpoint((await session.get(key))[key]);
      if (!previous?.awaiting) {
        return previous?.level ?? 0;
      }
      const next = AS.resolveCheckpoint(previous, outcome, state.settings.checkpointMinutes);
      await session.set({ [key]: next });
      state.stats.checkpoints += 1;
      if (outcome === "leave") {
        state.stats.left += 1;
      }
      await local.set(state);
      return next.level;
    });

    if (outcome === "leave") {
      await sendToGate(tab.id, { reason: "left", host });
    }
    return { level };
  }

  // the card shown when you try to scroll a frozen feed or past a single short
  async function lockChoice(tab, choice) {
    const url = AS.parseWebUrl(tab.url);
    const result = await serialized(async () => {
      const state = await loadState();
      const site = url && AS.passSiteForUrl(url.href, state.settings);
      if (!site) {
        return null;
      }
      if (choice === "leave") {
        state.stats.left += 1;
        await local.set(state);
        return { reason: "left", host: AS.normalizeHost(url.hostname) };
      }
      if (choice === "gate") {
        return { reason: "gate", site: site.id, to: url.href };
      }
      return null;
    });
    if (result) {
      await sendToGate(tab.id, result);
    }
    return {};
  }

  async function recordLeft() {
    return serialized(async () => {
      const state = await loadState();
      state.stats.left += 1;
      await local.set(state);
      return publicState(state);
    });
  }

  async function requestChange(rawChange) {
    const change = AS.sanitizeChange(rawChange);
    if (!change) {
      throw new Error("invalid change");
    }
    return serialized(async () => {
      const now = Date.now();
      const state = await loadState(now);
      Object.assign(state, AS.queueChange(state.settings, state.pending, change, now));
      await local.set(state);
      return publicState(state, now);
    });
  }

  async function cancelPending(id) {
    return serialized(async () => {
      const state = await loadState();
      state.pending = state.pending.filter((item) => item.id !== id);
      await local.set(state);
      return publicState(state);
    });
  }

  function isExtensionPage(sender) {
    return sender.id === api.runtime.id && String(sender.url).startsWith(EXTENSION_ORIGIN);
  }

  async function handleMessage(message, sender) {
    const type = message?.type;

    // content scripts only get to report about the tab they live in
    if (!isExtensionPage(sender)) {
      if (!sender.tab?.id || sender.frameId !== 0) {
        throw new Error("unexpected sender");
      }
      if (type === "feed-time") {
        return reportFeedTime(sender.tab, message.ms);
      }
      if (type === "checkpoint-resolve") {
        return resolveCheckpoint(sender.tab, message.outcome);
      }
      if (type === "lock-choice") {
        return lockChoice(sender.tab, message.choice);
      }
      throw new Error("unknown message");
    }

    switch (type) {
      case "get-state":
        return publicState(await serialized(() => loadState()));
      case "grant-pass":
        return grantPass(message.site, message.minutes, message.intent);
      case "end-pass":
        await endPass(message.site);
        return publicState(await serialized(() => loadState()));
      case "left":
        return recordLeft();
      case "close-tab":
        if (sender.tab?.id !== undefined) {
          await api.tabs.remove(sender.tab.id);
        }
        return {};
      case "change":
        return requestChange(message.change);
      case "cancel-pending":
        return cancelPending(message.id);
      default:
        throw new Error("unknown message");
    }
  }

  api.runtime.onMessage.addListener((message, sender, sendResponse) => {
    handleMessage(message, sender).then(sendResponse, (error) =>
      sendResponse({ error: String(error?.message ?? error) }),
    );
    return true;
  });

  // full page loads and in-app route changes (pushState) both need the gate
  api.webNavigation.onBeforeNavigate.addListener((details) => void checkNavigation(details, false));
  api.webNavigation.onHistoryStateUpdated.addListener((details) => void checkNavigation(details, true));
  api.tabs.onRemoved.addListener((tabId) => void session.remove(tabKey(tabId)));

  api.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name.startsWith(PASS_ALARM_PREFIX)) {
      void expirePass(alarm.name.slice(PASS_ALARM_PREFIX.length));
    }
  });
})(globalThis);

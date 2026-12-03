(function attachAntiScroll(root) {
  "use strict";

  const MINUTE_MS = 60 * 1000;
  const LOOSEN_DELAY_MS = 12 * 60 * MINUTE_MS;
  const COOLDOWN_MS = 30 * MINUTE_MS;
  // a feed session ends after this much quiet, which resets check-in escalation
  const SESSION_GAP_MS = 30 * MINUTE_MS;
  // people often drift back within minutes of stopping, so check in sooner on return
  const RESUME_CHECK_MS = 2 * MINUTE_MS;
  const MIN_CHECKPOINT_GAP_MS = 2 * MINUTE_MS;
  const MAX_REPORT_MS = MINUTE_MS;
  const MAX_INTENT_LENGTH = 120;
  const PASS_MINUTES = [5, 10, 15];
  const CHECKPOINT_MINUTES = [5, 10, 15, 20];
  const DEFAULT_CHECKPOINT_MINUTES = 10;
  const FINAL_LEVEL = 3;
  // freeze keeps the app usable and stops only the feed from scrolling,
  // gate sends you to a pause page before the feed loads at all
  const BLOCK_STYLES = ["freeze", "gate"];

  // routes are URL paths, not DOM selectors, because paths survive redesigns.
  // `routes` are feed pages, gated or frozen depending on the block style.
  // `items` match a single short: opening one is fine, moving on to the next
  // one is the feed
  const SITES = [
    {
      id: "youtube-shorts",
      label: "YouTube Shorts",
      group: "short",
      hosts: ["youtube.com"],
      routes: [/^\/shorts\/?$/],
      items: /^\/shorts\/([^/]+)/,
    },
    {
      id: "instagram-reels",
      label: "Instagram Reels",
      group: "short",
      hosts: ["instagram.com"],
      routes: [/^\/reels\/?$/],
      items: /^\/reels?\/([^/]+)/,
    },
    {
      id: "facebook-reels",
      label: "Facebook Reels",
      group: "short",
      hosts: ["facebook.com"],
      routes: [/^\/reels\/?$/],
      items: /^\/reels?\/([^/]+)/,
    },
    {
      // the feed pages only, so messages, search and profiles stay usable
      id: "tiktok",
      label: "TikTok",
      group: "short",
      hosts: ["tiktok.com"],
      routes: [/^\/(foryou|following|friends|explore|live)?\/?$/],
      items: /^\/@[^/]+\/video\/(\d+)/,
    },
    {
      id: "youtube-home",
      label: "YouTube home",
      hosts: ["youtube.com"],
      routes: [/^\/$/, /^\/feed\/(trending|explore)(\/|$)/],
      defaultOn: false,
    },
    {
      id: "instagram-feed",
      label: "Instagram feed",
      hosts: ["instagram.com"],
      routes: [/^\/$/, /^\/explore(\/|$)/],
      defaultOn: false,
    },
    {
      id: "x",
      label: "X / Twitter",
      hosts: ["x.com", "twitter.com"],
      routes: [/^\/$/, /^\/home(\/|$)/, /^\/explore(\/|$)/],
      defaultOn: false,
    },
    {
      id: "reddit",
      label: "Reddit",
      hosts: ["reddit.com"],
      routes: [
        /^\/$/,
        /^\/(best|hot|new|top|rising)(\/|$)/,
        /^\/r\/(popular|all)(\/|$)/,
      ],
      defaultOn: false,
    },
    {
      id: "facebook-feed",
      label: "Facebook feed",
      hosts: ["facebook.com"],
      routes: [/^\/$/, /^\/(home\.php|watch)(\/|$)/],
      defaultOn: false,
    },
    {
      id: "linkedin",
      label: "LinkedIn",
      hosts: ["linkedin.com"],
      routes: [/^\/feed(\/|$)/],
      defaultOn: false,
    },
    {
      id: "threads",
      label: "Threads",
      hosts: ["threads.com", "threads.net"],
      routes: [/^\/$/],
      defaultOn: false,
    },
    {
      id: "bluesky",
      label: "Bluesky",
      hosts: ["bsky.app"],
      routes: [/^\/$/],
      defaultOn: false,
    },
    {
      id: "twitch",
      label: "Twitch",
      hosts: ["twitch.tv"],
      routes: [/^\/$/, /^\/directory(\/|$)/],
      defaultOn: false,
    },
    {
      id: "hackernews",
      label: "Hacker News",
      hosts: ["news.ycombinator.com"],
      routes: [/^\/(news|newest|front|best)?$/],
      defaultOn: false,
    },
  ];

  function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }

  function count(value) {
    return Number.isInteger(value) && value > 0 ? value : 0;
  }

  function normalizeHost(host) {
    return String(host || "")
      .trim()
      .toLowerCase()
      .replace(/\.$/, "")
      .replace(/^(www|m|mobile)\./, "");
  }

  function isValidHost(host) {
    return /^[a-z0-9.-]+$/.test(host) && !host.includes("..");
  }

  function hostMatches(host, domain) {
    const normalized = normalizeHost(host);
    return normalized === domain || normalized.endsWith(`.${domain}`);
  }

  function parseWebUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === "http:" || url.protocol === "https:" ? url : null;
    } catch {
      return null;
    }
  }

  function getSite(id) {
    return SITES.find((site) => site.id === id) ?? null;
  }

  function siteCoversHost(site, host) {
    return site.hosts.some((domain) => hostMatches(host, domain));
  }

  function enabledSitesForUrl(value, settings) {
    const url = settings.enabled ? parseWebUrl(value) : null;
    if (!url) {
      return { url: null, sites: [] };
    }
    const sites = SITES.filter(
      (site) => settings.sites[site.id] && siteCoversHost(site, url.hostname),
    );
    return { url, sites };
  }

  function gatedSiteForUrl(value, settings) {
    const { url, sites } = enabledSitesForUrl(value, settings);
    return sites.find((site) => site.routes.some((route) => route.test(url.pathname))) ?? null;
  }

  // a single short, as opposed to the feed of them
  function shortItemForUrl(value, settings) {
    const { url, sites } = enabledSitesForUrl(value, settings);
    for (const site of sites) {
      const match = site.items?.exec(url.pathname);
      if (match) {
        return { site, item: match[1] };
      }
    }
    return null;
  }

  // the site a pass covers on this page, whether a feed route or a short
  function passSiteForUrl(value, settings) {
    return gatedSiteForUrl(value, settings) ?? shortItemForUrl(value, settings)?.site ?? null;
  }

  function isIgnored(settings, host) {
    return settings.ignoredHosts.some((ignored) => hostMatches(host, ignored));
  }

  function dayKey(now) {
    const date = new Date(now);
    const pad = (value) => String(value).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function sanitizeSettings(value) {
    const input = isRecord(value) ? value : {};
    const storedSites = isRecord(input.sites) ? input.sites : {};
    const sites = {};
    for (const site of SITES) {
      const stored = storedSites[site.id];
      sites[site.id] = typeof stored === "boolean" ? stored : site.defaultOn !== false;
    }

    const ignoredHosts = Array.isArray(input.ignoredHosts)
      ? input.ignoredHosts.map(normalizeHost).filter(isValidHost)
      : [];

    return {
      enabled: typeof input.enabled === "boolean" ? input.enabled : true,
      sites,
      blockStyle: BLOCK_STYLES.includes(input.blockStyle) ? input.blockStyle : BLOCK_STYLES[0],
      detectEverywhere:
        typeof input.detectEverywhere === "boolean" ? input.detectEverywhere : true,
      checkpointMinutes: CHECKPOINT_MINUTES.includes(input.checkpointMinutes)
        ? input.checkpointMinutes
        : DEFAULT_CHECKPOINT_MINUTES,
      ignoredHosts: [...new Set(ignoredHosts)],
    };
  }

  function sanitizeChange(value) {
    if (!isRecord(value)) {
      return null;
    }

    switch (value.type) {
      case "enabled":
      case "detectEverywhere":
        return typeof value.value === "boolean"
          ? { type: value.type, value: value.value }
          : null;
      case "site":
        return getSite(value.id) && typeof value.value === "boolean"
          ? { type: "site", id: value.id, value: value.value }
          : null;
      case "blockStyle":
        return BLOCK_STYLES.includes(value.value) ? { type: "blockStyle", value: value.value } : null;
      case "checkpointMinutes":
        return CHECKPOINT_MINUTES.includes(value.value)
          ? { type: "checkpointMinutes", value: value.value }
          : null;
      case "ignoreHost": {
        const host = normalizeHost(value.host);
        return host && isValidHost(host) && typeof value.value === "boolean"
          ? { type: "ignoreHost", host, value: value.value }
          : null;
      }
      default:
        return null;
    }
  }

  function changeKey(change) {
    return `${change.type}:${change.id ?? change.host ?? ""}`;
  }

  // anything that lets you scroll more counts as loosening and has to wait
  function isLoosening(settings, change) {
    switch (change.type) {
      // both styles need a pass to scroll the feed, so switching is never looser
      case "blockStyle":
        return false;
      case "checkpointMinutes":
        return change.value > settings.checkpointMinutes;
      case "ignoreHost":
        return change.value && !settings.ignoredHosts.includes(change.host);
      case "site":
        return !change.value && settings.sites[change.id];
      default:
        return !change.value && settings[change.type];
    }
  }

  function applyChange(settings, change) {
    const next = {
      ...settings,
      sites: { ...settings.sites },
      ignoredHosts: settings.ignoredHosts.filter((host) => host !== change.host),
    };

    switch (change.type) {
      case "site":
        next.sites[change.id] = change.value;
        break;
      case "ignoreHost":
        if (change.value) {
          next.ignoredHosts.push(change.host);
        }
        break;
      default:
        next[change.type] = change.value;
    }

    return sanitizeSettings(next);
  }

  function sanitizePending(value) {
    if (!Array.isArray(value)) {
      return [];
    }

    return value.flatMap((item) => {
      const change = isRecord(item) ? sanitizeChange(item.change) : null;
      return change && typeof item.id === "string" && Number.isFinite(item.applyAt)
        ? [{ id: item.id, change, applyAt: item.applyAt }]
        : [];
    });
  }

  function queueChange(settings, pending, change, now) {
    // a new request for the same setting replaces whatever was waiting
    const key = changeKey(change);
    const remaining = pending.filter((item) => changeKey(item.change) !== key);

    if (isLoosening(settings, change)) {
      const id = `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      return {
        settings,
        pending: [...remaining, { id, change, applyAt: now + LOOSEN_DELAY_MS }],
      };
    }

    return { settings: applyChange(settings, change), pending: remaining };
  }

  function applyDuePending(settings, pending, now) {
    let next = settings;
    for (const item of pending) {
      if (item.applyAt <= now) {
        next = applyChange(next, item.change);
      }
    }
    return { settings: next, pending: pending.filter((item) => item.applyAt > now) };
  }

  function sanitizeStats(value, now) {
    const day = dayKey(now);
    if (!isRecord(value) || value.day !== day) {
      return { day, left: 0, entered: 0, checkpoints: 0 };
    }
    return {
      day,
      left: count(value.left),
      entered: count(value.entered),
      checkpoints: count(value.checkpoints),
    };
  }

  function sanitizeIntent(value) {
    return String(value ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_INTENT_LENGTH);
  }

  function sanitizePasses(value, now) {
    const passes = {};
    if (!isRecord(value)) {
      return passes;
    }
    for (const site of SITES) {
      const pass = value[site.id];
      if (isRecord(pass) && Number.isFinite(pass.until) && pass.until > now) {
        passes[site.id] = { until: pass.until, intent: sanitizeIntent(pass.intent) };
      }
    }
    return passes;
  }

  function sanitizeCooldowns(value, now) {
    const cooldowns = {};
    if (!isRecord(value)) {
      return cooldowns;
    }
    for (const [host, until] of Object.entries(value)) {
      const normalized = normalizeHost(host);
      if (isValidHost(normalized) && Number.isFinite(until) && until > now) {
        cooldowns[normalized] = until;
      }
    }
    return cooldowns;
  }

  function cooldownFor(cooldowns, host) {
    let latest = null;
    for (const [domain, until] of Object.entries(cooldowns)) {
      if (hostMatches(host, domain) && (latest === null || until > latest)) {
        latest = until;
      }
    }
    return latest;
  }

  // the wait at the gate doubles with each visit you've already made today
  function gateWaitSeconds(enteredToday) {
    return Math.min(60, 5 * 2 ** count(enteredToday));
  }

  function sanitizeCheckpoint(value) {
    if (
      !isRecord(value) ||
      !Number.isFinite(value.feedMs) ||
      !Number.isFinite(value.nextAtMs) ||
      !Number.isFinite(value.lastAt) ||
      !Number.isInteger(value.level)
    ) {
      return null;
    }
    const awaiting =
      Number.isInteger(value.awaiting) && value.awaiting > 0 && value.awaiting <= FINAL_LEVEL
        ? value.awaiting
        : null;
    return {
      feedMs: value.feedMs,
      nextAtMs: value.nextAtMs,
      lastAt: value.lastAt,
      level: Math.min(Math.max(value.level, 0), FINAL_LEVEL),
      awaiting,
    };
  }

  // feed time only counts while no check-in is waiting for an answer, so
  // reloading the page brings the same check-in straight back
  function advanceCheckpoint(state, reportedMs, now, checkpointMinutes) {
    const ms = Math.min(Math.max(0, reportedMs), MAX_REPORT_MS);
    let next = state && now - state.lastAt <= SESSION_GAP_MS ? { ...state } : null;

    if (!next) {
      if (ms === 0) {
        return { state: null, due: null };
      }
      next = {
        feedMs: 0,
        nextAtMs: checkpointMinutes * MINUTE_MS,
        lastAt: now,
        level: 0,
        awaiting: null,
      };
    }

    if (ms > 0) {
      next.lastAt = now;
      if (!next.awaiting) {
        next.feedMs += ms;
      }
    }

    if (!next.awaiting && next.feedMs >= next.nextAtMs) {
      next.awaiting = Math.min(next.level + 1, FINAL_LEVEL);
    }

    return { state: next, due: next.awaiting };
  }

  function resolveCheckpoint(state, outcome, checkpointMinutes) {
    if (!state?.awaiting) {
      return state;
    }

    const level = state.awaiting;
    const gap =
      outcome === "leave"
        ? RESUME_CHECK_MS
        : Math.max(MIN_CHECKPOINT_GAP_MS, (checkpointMinutes * MINUTE_MS) / 2 ** level);

    return { ...state, level, awaiting: null, nextAtMs: state.feedMs + gap };
  }

  root.AntiScroll = Object.freeze({
    BLOCK_STYLES,
    COOLDOWN_MS,
    FINAL_LEVEL,
    LOOSEN_DELAY_MS,
    PASS_MINUTES,
    CHECKPOINT_MINUTES,
    SITES,
    advanceCheckpoint,
    applyChange,
    applyDuePending,
    changeKey,
    cooldownFor,
    gateWaitSeconds,
    gatedSiteForUrl,
    getSite,
    isIgnored,
    isLoosening,
    normalizeHost,
    parseWebUrl,
    queueChange,
    resolveCheckpoint,
    sanitizeChange,
    sanitizeCheckpoint,
    sanitizeCooldowns,
    sanitizeIntent,
    sanitizePasses,
    sanitizePending,
    sanitizeSettings,
    sanitizeStats,
    passSiteForUrl,
    shortItemForUrl,
    siteCoversHost,
  });
})(globalThis);

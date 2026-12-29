(function attachAntiScrollConfig(root) {
  "use strict";

  const SETTINGS_KEY = "antiScrollSettings";
  const ANALYTICS_KEY = "antiScrollAnalytics";
  const REGISTRATION_STATUS_KEY = "antiScrollRegistrationStatus";
  const ACCESS_REQUEST_KEY = "antiScrollAccessRequest";
  const MODES = {
    DISABLED: "disabled",
    SELECTED: "selected",
    ALL: "all",
  };

  const PRESETS = [
    {
      id: "reddit",
      label: "Reddit",
      domains: ["reddit.com", "old.reddit.com"],
    },
    {
      id: "youtube",
      label: "YouTube",
      domains: ["youtube.com", "youtu.be"],
    },
    {
      id: "instagram",
      label: "Instagram",
      domains: ["instagram.com"],
    },
    {
      id: "tiktok",
      label: "TikTok",
      domains: ["tiktok.com"],
    },
    {
      id: "x",
      label: "X / Twitter",
      domains: ["x.com", "twitter.com"],
    },
    {
      id: "facebook",
      label: "Facebook",
      domains: ["facebook.com"],
    },
    {
      id: "linkedin",
      label: "LinkedIn",
      domains: ["linkedin.com"],
    },
    {
      id: "threads",
      label: "Threads",
      domains: ["threads.com", "threads.net"],
    },
    {
      id: "bluesky",
      label: "Bluesky",
      domains: ["bsky.app"],
    },
    {
      id: "twitch",
      label: "Twitch",
      domains: ["twitch.tv"],
      defaultEnabled: false,
    },
    {
      id: "substack",
      label: "Substack",
      domains: ["substack.com"],
      defaultEnabled: false,
    },
    {
      id: "github",
      label: "GitHub",
      domains: ["github.com"],
      defaultEnabled: false,
    },
    {
      id: "hackernews",
      label: "Hacker News",
      domains: ["news.ycombinator.com"],
      defaultEnabled: false,
    },
  ];

  const DEFAULT_PRESET_STATE = Object.fromEntries(
    PRESETS.map((preset) => [preset.id, preset.defaultEnabled !== false]),
  );

  const DEFAULT_SETTINGS = {
    anonymousTelemetryEnabled: false,
    mode: MODES.SELECTED,
    enabled: true,
    activeUntil: null,
    lockPage: true,
    strictFeeds: true,
    allowEditableFields: true,
    allowMessagingPages: true,
    presets: DEFAULT_PRESET_STATE,
    siteModes: {},
    schedules: [],
    scheduleOnly: false,
    customDomains: [],
    pausedUntilByHost: {},
  };

  const EMPTY_ANALYTICS = {
    total: 0,
    bySite: {},
    byDomain: {},
    lastAt: null,
  };
  const MAX_ANALYTICS_DOMAINS = 200;
  const ALL_SITE_MATCH_PATTERNS = ["http://*/*", "https://*/*"];

  const MESSAGING_PATHS = {
    facebook: [/^\/messages(\/|$)/i, /^\/messages\/t(\/|$)/i],
    instagram: [/^\/direct(\/|$)/i],
    linkedin: [/^\/messaging(\/|$)/i],
    x: [/^\/messages(\/|$)/i, /^\/i\/chat(\/|$)/i],
  };

  const FEED_SELECTORS = {
    reddit: [
      "shreddit-feed",
      "faceplate-batch",
      "main#main-content",
      "#subgrid-container",
      "[data-testid='post-container']",
      "shreddit-post",
      "article:has(a[href*='/comments/'])",
      "recent-posts",
      "reddit-recent-pages",
      "#right-sidebar-container",
    ],
    youtube: [
      "ytd-browse[page-subtype='home'] ytd-rich-grid-renderer #contents",
      "ytd-browse[page-subtype='home'] ytd-rich-grid-renderer",
      "ytd-browse[page-subtype='subscriptions'] ytd-section-list-renderer #contents",
      "ytd-shorts",
      "shorts-carousel",
      "ytd-search ytd-section-list-renderer",
      "ytd-two-column-search-results-renderer",
      "ytd-rich-shelf-renderer[is-shorts]",
      "ytd-rich-shelf-renderer[is-shorts='']",
      "ytd-rich-section-renderer:has(ytd-rich-shelf-renderer[is-shorts])",
      "ytd-reel-shelf-renderer",
      "ytd-video-renderer:has(a[href^='/shorts/'])",
      "ytd-rich-item-renderer:has(a[href^='/shorts/'])",
      "grid-shelf-view-model:has(a[href^='/shorts/'])",
      "ytm-rich-section-renderer:has(a[href^='/shorts/'])",
      "ytm-reel-shelf-renderer",
      "ytd-guide-entry-renderer:has(a[title='Shorts'])",
      "ytd-mini-guide-entry-renderer:has(a[title='Shorts'])",
      "ytm-pivot-bar-item-renderer:has(.pivot-shorts)",
      "#related",
      ".ytp-ce-element",
      ".html5-endscreen",
      ".ytp-suggestion-set",
    ],
    instagram: [
      // the login panel is an article too, but only posts have these
      "main article:has(time, header, video, a[href*='/p/'], a[href*='/reel/'])",
      "div:has(> [data-polaris-grid-row])",
      "main a[href*='/p/']",
      "main a[href*='/reel/']",
      "main div[role='presentation']:has(a[href^='/p/'])",
      "main div[role='presentation']:has(a[href^='/reel/'])",
      "main:has(a[href='/explore/people/'])",
      "div:has(> div > a[href='/explore/people/'])",
      "nav a[href='/reels/']",
      "nav a[href='/explore/']",
    ],
    tiktok: [
      "#main-content-homepage_hot",
      "#main-content-homepage_follow",
      "#main-content-explore_page",
      "main [data-e2e='recommend-list-item-container']",
      "main [data-e2e='feed-video']",
      "main [data-e2e='browse-video-list']",
      "main [data-e2e='user-post-item']",
      "main div[class*='DivVideoFeed']",
      // the mobile site
      "[data-e2e='video-card']",
      "h2:has(button[aria-label='For You'])",
      "h2:has(button[aria-label='Explore'])",
      "h2:has(button[aria-label='Following'])",
      "h2:has(.TUXTooltip-reference button[aria-label='For You'])",
      "h2:has(.TUXTooltip-reference button[aria-label='Explore'])",
      "h2:has(.TUXTooltip-reference button[aria-label='Following'])",
      ".TUXTooltip-reference:has(button[aria-label='For You'])",
      ".TUXTooltip-reference:has(button[aria-label='Explore'])",
      ".TUXTooltip-reference:has(button[aria-label='Following'])",
    ],
    x: [
      "main ul:has(> li > [role='article'][data-href*='/status/'])",
      "main [role='article'][data-href*='/status/']",
      "main[role='main'] div[data-testid='cellInnerDiv']",
      "main[role='main'] article[data-testid='tweet']",
      "main[role='main'] div[aria-label*='Timeline'] > div > div",
      "main[role='main'] div[data-testid='primaryColumn'] section",
      "div[data-testid='news_sidebar']",
      "div[data-testid='sidebarColumn'] a[href^='/i/connect_people']",
      "a[href='/explore/tabs/for-you']",
    ],
    facebook: [
      "div[role='feed']",
      "div[role='main'] div[role='article']",
      "div[data-pagelet='MainFeed']",
      "div[data-pagelet*='FeedUnit']",
      "div[data-pagelet^='VideoHome']",
      "div[role='main'] div[role='main']:has(a[href*='/watch/'])",
      "[role='region'][aria-label='Reels']",
      "[aria-label='Reels and short videos']",
      "a[href*='/reel/']",
      "a[href*='/reels/']",
      "[aria-label='Stories']",
      "[data-pagelet='Stories']",
    ],
    linkedin: [
      "main .feed-shared-update-v2",
      "div[data-testid='mainFeed']",
      "div[componentkey*='mainFeed']",
      "main div[data-view-tracking-scope*='FEED_UPDATE_SERVED'] > div",
      "main .scaffold-finite-scroll__content > div",
      ".feed-new-update-pill__new-update-button",
      ".feed-shared-news-module",
      ".feed-follows-module",
      ".scaffold-finite-scroll__load-button",
      ".feed-right-rail",
      "#feed-right-rail-tooltip-outlet",
      "[componentkey='newsAndGamesCard']",
      "section:has(.games-entrypoints-module__subheader)",
    ],
    threads: [
      "main [role='article']",
      "main div[aria-label*='Timeline'] [role='article']",
      "#barcelona-page-layout > div > div",
    ],
    bluesky: [
      "div[data-testid='customFeedPage-feed']",
      "div[data-testid='followingFeedPage']",
    ],
    twitch: [
      "main:has(#front-page-main-content)",
      // the mobile site
      "#page-main-content-wrapper [role='list']",
      "div.side-nav-section:has([data-test-selector='recommended-channel'])",
      "div.side-nav-section:has(a[href^='/directory/category/'])",
      "div.side-nav-section:has([data-test-selector='similarity-channel'])",
      ".find-me",
      ".tw-tower:has([data-test-selector='shelf-card-selector'])",
    ],
    substack: ["div[aria-label='Notes feed']", "div[aria-label='Activity']"],
    github: [
      "#dashboard",
      "#feed",
      "aside.feed-right-column",
      ".feed-right-sidebar",
    ],
    hackernews: ["tr#bigbox td table"],
  };

  const SITE_MODES = ["feed", "full-page", "entry-points", "off"];
  const ENTRY_POINT_SELECTORS = {
    youtube: ["ytm-pivot-bar-item-renderer:has(.pivot-shorts)", "ytd-guide-entry-renderer:has(a[title='Shorts'])", "ytd-mini-guide-entry-renderer:has(a[title='Shorts'])", "#related", ".related-items-container", ".ytp-ce-element", ".html5-endscreen", "ytd-reel-shelf-renderer", "ytd-rich-shelf-renderer[is-shorts]"],
    instagram: ["nav a[href='/reels/']", "nav a[href='/explore/']"],
    x: ["div[data-testid='news_sidebar']", "a[href='/explore/tabs/for-you']"],
    facebook: ["a[href*='/reel/']", "a[href*='/reels/']", "[data-pagelet='Stories']"],
    linkedin: [".feed-right-rail", ".feed-shared-news-module", ".feed-follows-module"],
    reddit: ["recent-posts", "reddit-recent-pages", "#right-sidebar-container"],
    twitch: [
      "div.side-nav-section:has([data-test-selector='recommended-channel'])",
      "div.side-nav-section:has(a[href^='/directory/category/'])",
      "div.side-nav-section:has([data-test-selector='similarity-channel'])",
    ],
    tiktok: [
      "h2:has(button[aria-label='For You'])",
      "h2:has(button[aria-label='Explore'])",
      "h2:has(button[aria-label='Following'])",
      ".TUXTooltip-reference:has(button[aria-label='For You'])",
      ".TUXTooltip-reference:has(button[aria-label='Explore'])",
      ".TUXTooltip-reference:has(button[aria-label='Following'])",
    ],
    github: ["aside.feed-right-column", ".feed-right-sidebar"],
  };

  function normalizeHost(host) {
    return String(host || "")
      .trim()
      .toLowerCase()
      .replace(/\.$/, "")
      // keep the label when it is the registrable name itself, e.g. mobile.de or m.me
      .replace(/^(www|m|mobile)\.(?=[^.]+\.)/, "");
  }

  function normalizeDomainInput(value) {
    const raw = String(value || "")
      .trim()
      .toLowerCase();
    if (!raw) {
      return "";
    }

    let candidate = raw;
    try {
      candidate = new URL(raw.includes("://") ? raw : `https://${raw}`)
        .hostname;
    } catch {
      candidate = raw.split(/[/?#]/)[0];
    }

    candidate = normalizeHost(candidate.replace(/^\*\./, ""));
    if (
      !/^[a-z0-9.-]+$/.test(candidate) ||
      candidate.includes("..") ||
      candidate.startsWith(".")
    ) {
      return "";
    }

    return candidate;
  }

  function parseDomainList(value) {
    return String(value || "")
      .split(/[\s,]+/)
      .map(normalizeDomainInput)
      .filter(Boolean);
  }

  function uniqueDomains(domains) {
    return Array.from(
      new Set(domains.map(normalizeDomainInput).filter(Boolean)),
    );
  }

  function createRecord() {
    return Object.create(null);
  }

  function domainMatches(host, domain) {
    const normalizedHost = normalizeHost(host);
    const normalizedDomain = normalizeDomainInput(domain);
    return (
      normalizedHost === normalizedDomain ||
      normalizedHost.endsWith(`.${normalizedDomain}`)
    );
  }

  function getDomainMatchPatterns(domain) {
    const normalizedDomain = normalizeDomainInput(domain);
    if (!normalizedDomain) {
      return [];
    }

    return [
      `http://${normalizedDomain}/*`,
      `https://${normalizedDomain}/*`,
      `http://*.${normalizedDomain}/*`,
      `https://*.${normalizedDomain}/*`,
    ];
  }

  function sanitizeSchedules(value) {
    if (!Array.isArray(value)) return [];
    return value.slice(0, 20).flatMap((window) => {
      if (!window || typeof window !== "object") return [];
      const validTime = (time) => typeof time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
      const days = Array.isArray(window.days)
        ? [...new Set(window.days.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))]
        : [];
      if (!days.length || !validTime(window.start) || !validTime(window.end) || window.start === window.end) return [];
      return [{ days, start: window.start, end: window.end }];
    });
  }

  function getScheduleState(settings, now = Date.now()) {
    let active = false;
    let nextChange = null;
    const date = new Date(now);
    for (const window of sanitizeSchedules(settings.schedules)) {
      for (let offset = -1; offset <= 7; offset += 1) {
        const start = new Date(date);
        start.setDate(date.getDate() + offset);
        if (!window.days.includes(start.getDay())) continue;
        const [startHour, startMinute] = window.start.split(":").map(Number);
        const [endHour, endMinute] = window.end.split(":").map(Number);
        start.setHours(startHour, startMinute, 0, 0);
        const end = new Date(start);
        if (window.end < window.start) end.setDate(end.getDate() + 1);
        end.setHours(endHour, endMinute, 0, 0);
        if (now >= start.getTime() && now < end.getTime()) active = true;
        for (const boundary of [start.getTime(), end.getTime()]) {
          if (boundary > now && (nextChange === null || boundary < nextChange)) nextChange = boundary;
        }
      }
    }
    return { active, nextChange };
  }

  function sanitizeSettings(value) {
    const incoming = value && typeof value === "object" ? value : {};
    const presetState = { ...DEFAULT_PRESET_STATE };
    const incomingMode =
      typeof incoming.mode === "string" ? incoming.mode : null;
    const mode = Object.values(MODES).includes(incomingMode)
      ? incomingMode
      : incoming.enabled === false
        ? MODES.DISABLED
        : DEFAULT_SETTINGS.mode;
    const activeUntil =
      typeof incoming.activeUntil === "number" && incoming.activeUntil > 0
        ? incoming.activeUntil
        : null;

    if (incoming.presets && typeof incoming.presets === "object") {
      for (const preset of PRESETS) {
        if (typeof incoming.presets[preset.id] === "boolean") {
          presetState[preset.id] = incoming.presets[preset.id];
        }
      }
    }

    const siteModes = createRecord();
    for (const preset of PRESETS) {
      const mode = incoming.siteModes?.[preset.id];
      if (SITE_MODES.includes(mode)) siteModes[preset.id] = mode;
    }

    const pausedUntilByHost = createRecord();
    if (
      incoming.pausedUntilByHost &&
      typeof incoming.pausedUntilByHost === "object"
    ) {
      for (const [host, until] of Object.entries(incoming.pausedUntilByHost)) {
        const normalizedHost = normalizeDomainInput(host);
        if (normalizedHost && typeof until === "number" && until > Date.now()) {
          pausedUntilByHost[normalizedHost] = until;
        }
      }
    }

    return {
      anonymousTelemetryEnabled: incoming.anonymousTelemetryEnabled === true,
      mode,
      enabled: mode !== MODES.DISABLED,
      activeUntil,
      lockPage:
        typeof incoming.lockPage === "boolean"
          ? incoming.lockPage
          : DEFAULT_SETTINGS.lockPage,
      strictFeeds:
        typeof incoming.strictFeeds === "boolean"
          ? incoming.strictFeeds
          : DEFAULT_SETTINGS.strictFeeds,
      allowEditableFields:
        typeof incoming.allowEditableFields === "boolean"
          ? incoming.allowEditableFields
          : DEFAULT_SETTINGS.allowEditableFields,
      allowMessagingPages:
        typeof incoming.allowMessagingPages === "boolean"
          ? incoming.allowMessagingPages
          : DEFAULT_SETTINGS.allowMessagingPages,
      presets: presetState,
      siteModes,
      schedules: sanitizeSchedules(incoming.schedules),
      scheduleOnly: incoming.scheduleOnly === true,
      customDomains: uniqueDomains(
        Array.isArray(incoming.customDomains) ? incoming.customDomains : [],
      ),
      pausedUntilByHost,
    };
  }

  function sanitizeAnalytics(value) {
    const incoming = value && typeof value === "object" ? value : {};
    const bySite = createRecord();
    const byDomain = createRecord();

    for (const siteKey of [
      ...PRESETS.map((preset) => preset.id),
      "custom",
      "all",
    ]) {
      const count = incoming.bySite?.[siteKey];
      if (Number.isFinite(count) && count > 0) {
        bySite[siteKey] = count;
      }
    }

    if (incoming.byDomain && typeof incoming.byDomain === "object") {
      for (const [domain, count] of Object.entries(incoming.byDomain)) {
        const normalizedDomain = normalizeDomainInput(domain);
        if (normalizedDomain && Number.isFinite(count) && count > 0) {
          byDomain[normalizedDomain] = count;
        }
      }
    }

    return {
      total:
        Number.isFinite(incoming.total) && incoming.total > 0
          ? incoming.total
          : 0,
      bySite,
      byDomain,
      lastAt: typeof incoming.lastAt === "number" ? incoming.lastAt : null,
    };
  }

  function isMessagingPage(url, presetId) {
    const patterns = MESSAGING_PATHS[presetId];
    if (!patterns) {
      return false;
    }

    try {
      const parsed = new URL(url);
      return patterns.some((pattern) => pattern.test(parsed.pathname));
    } catch {
      return false;
    }
  }

  function getPresetById(id) {
    return PRESETS.find((preset) => preset.id === id) || null;
  }

  function normalizedPathname(url) {
    try {
      const path = new URL(url).pathname.toLowerCase().replace(/\/+$/, "");
      return path || "/";
    } catch {
      return "/";
    }
  }

  function pathSegments(path) {
    return path.split("/").filter(Boolean);
  }

  function isSingleSegmentPath(path, excludedSegments = []) {
    const segments = pathSegments(path);
    if (segments.length !== 1) {
      return false;
    }

    return !excludedSegments.includes(segments[0].toLowerCase());
  }

  function isFeedLikePage(url, presetId) {
    const path = normalizedPathname(url);
    const segments = pathSegments(path);

    switch (presetId) {
      case "reddit":
        return (
          path === "/" ||
          /^\/(best|hot|new|top|rising|controversial)$/.test(path) ||
          // sort tabs are one click from a shielded feed
          /^\/r\/[^/]+(\/(best|hot|new|top|rising|controversial))?$/.test(path) ||
          /^\/(user|u)\/[^/]+$/.test(path)
        );

      case "youtube":
        return (
          path === "/" ||
          /^\/shorts(\/|$)/.test(path) ||
          /^\/feed(\/|$)/.test(path) ||
          path === "/results"
        );

      case "instagram":
        return (
          path === "/" ||
          /^\/(explore|reels)(\/|$)/.test(path) ||
          isSingleSegmentPath(path, [
            "accounts",
            "about",
            "direct",
            "developer",
            "legal",
            "p",
            "reel",
            "stories",
          ])
        );

      case "tiktok":
        return (
          path === "/" ||
          /^\/(foryou|following|live|explore)(\/|$)/.test(path) ||
          (/^\/@[^/]+$/.test(path) && segments.length === 1)
        );

      case "x":
        return (
          path === "/" ||
          /^\/(home|explore|search|notifications)(\/|$)/.test(path) ||
          /^\/i\/flow(\/|$)/.test(path) ||
          isSingleSegmentPath(path, [
            "about",
            "compose",
            "download",
            "explore",
            "home",
            "i",
            "jobs",
            "messages",
            "privacy",
            "search",
            "settings",
            "tos",
          ])
        );

      case "facebook":
        return (
          path === "/" ||
          /^\/(watch|reel|reels|groups|gaming|marketplace|friends)(\/|$)/.test(
            path,
          ) ||
          isSingleSegmentPath(path, [
            "about",
            "events",
            "help",
            "login",
            "messages",
            "privacy",
            "settings",
          ])
        );

      case "linkedin":
        return (
          path === "/" ||
          /^\/feed(\/|$)/.test(path) ||
          /^\/mynetwork(\/|$)/.test(path) ||
          /^\/in\/[^/]+\/recent-activity(\/|$)/.test(path)
        );

      case "threads":
        return (
          path === "/" ||
          isSingleSegmentPath(path, ["about", "privacy", "terms"])
        );

      case "bluesky":
        return path === "/";

      case "twitch":
        return path === "/" || /^\/directory\/following(\/|$)/.test(path);

      case "substack":
        return path === "/" || path === "/home";

      case "github":
        return path === "/" || path === "/feed";

      case "hackernews":
        return /^\/(news|front|newest|newcomments|ask|show)?$/.test(path);

      default:
        return false;
    }
  }

  function matchFeedShieldWithSettings(url, urlMatch, settings) {
    if (
      !settings.strictFeeds ||
      !urlMatch?.active ||
      urlMatch.type !== "preset" ||
      !urlMatch.presetId
    ) {
      return { active: false, reason: "not-feed-shielded" };
    }

    if (!isFeedLikePage(url, urlMatch.presetId)) {
      return {
        active: false,
        reason: "not-feed-like",
        presetId: urlMatch.presetId,
      };
    }

    return {
      active: true,
      type: "feed",
      presetId: urlMatch.presetId,
      label: urlMatch.label,
      host: urlMatch.host,
    };
  }

  function matchFeedShield(url, urlMatch, settingsValue) {
    return matchFeedShieldWithSettings(
      url,
      urlMatch,
      sanitizeSettings(settingsValue),
    );
  }

  function matchShield(url, settingsValue) {
    const settings = sanitizeSettings(settingsValue);
    const urlMatch = matchUrlWithSettings(url, settings);

    if (!urlMatch.active) {
      return urlMatch;
    }

    if (urlMatch.type === "all") {
      return {
        ...urlMatch,
        active: true,
        type: "all",
        reason: "all-sites",
      };
    }

    if (urlMatch.type === "custom") {
      return {
        ...urlMatch,
        active: true,
        type: "custom",
        reason: "custom-domain",
      };
    }

    const siteMode = settings.siteModes[urlMatch.presetId];
    if (siteMode === "off") return { ...urlMatch, active: false, reason: "site-off" };
    if (siteMode === "full-page") return { ...urlMatch, type: "full-page", reason: "full-page" };
    if (siteMode === "entry-points") return { ...urlMatch, type: "entry-points", reason: "entry-points" };

    const feedSettings = siteMode === "feed" ? { ...settings, strictFeeds: true } : settings;
    const feedShield = matchFeedShieldWithSettings(url, urlMatch, feedSettings);
    if (feedShield.active) {
      return {
        ...urlMatch,
        ...feedShield,
        active: true,
        reason: "feed",
      };
    }

    // a video isn't a feed, but the list of what to watch next is
    if (feedSettings.strictFeeds && urlMatch.presetId === "youtube" && normalizedPathname(url) === "/watch") {
      return { ...urlMatch, type: "entry-points", reason: "recommendations" };
    }

    return {
      ...urlMatch,
      active: false,
      reason: feedShield.reason,
      selected: true,
    };
  }

  function matchUrlWithSettings(url, settings) {
    let parsed;

    try {
      parsed = new URL(url);
    } catch {
      return { active: false, reason: "invalid-url" };
    }

    if (!["http:", "https:"].includes(parsed.protocol)) {
      return { active: false, reason: "unsupported-protocol" };
    }

    const host = normalizeHost(parsed.hostname);

    if (settings.mode === MODES.DISABLED || !settings.enabled) {
      return { active: false, reason: "disabled", host };
    }

    const pausedUntil = settings.pausedUntilByHost[host];
    if (pausedUntil && pausedUntil > Date.now()) {
      return { active: false, reason: "paused", host, pausedUntil };
    }

    const scheduled = getScheduleState(settings).active;
    if (settings.scheduleOnly && !scheduled) {
      return { active: false, reason: "outside-schedule", host };
    }

    if (settings.activeUntil && settings.activeUntil <= Date.now() && !scheduled) {
      return {
        active: false,
        reason: "timer-ended",
        host,
        activeUntil: settings.activeUntil,
      };
    }

    if (settings.mode === MODES.ALL) {
      return {
        active: true,
        type: "all",
        label: host || "This site",
        host,
        domain: host,
      };
    }

    for (const preset of PRESETS) {
      const enabled = settings.presets[preset.id] !== false;
      if (
        !enabled ||
        !preset.domains.some((domain) => domainMatches(host, domain))
      ) {
        continue;
      }

      if (settings.allowMessagingPages && isMessagingPage(url, preset.id)) {
        return {
          active: false,
          reason: "messaging-page",
          host,
          presetId: preset.id,
          label: preset.label,
        };
      }

      return {
        active: true,
        type: "preset",
        presetId: preset.id,
        label: preset.label,
        host,
        domain: preset.domains.find((domain) => domainMatches(host, domain)),
      };
    }

    const customDomain = settings.customDomains.find((domain) =>
      domainMatches(host, domain),
    );

    if (customDomain) {
      return {
        active: true,
        type: "custom",
        label: customDomain,
        host,
        domain: customDomain,
      };
    }

    return { active: false, reason: "not-blocked", host };
  }

  function matchUrl(url, settingsValue) {
    return matchUrlWithSettings(url, sanitizeSettings(settingsValue));
  }

  function getApi() {
    return root.browser || root.chrome;
  }

  function storageGet(area, defaults) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (value) => {
        if (!settled) {
          settled = true;
          const error = getApi()?.runtime?.lastError;
          if (error) {
            reject(new Error(error.message || String(error)));
          } else {
            resolve(value);
          }
        }
      };

      try {
        const result = area.get(defaults, finish);
        if (result?.then) {
          result.then(finish, reject);
        }
      } catch (error) {
        reject(error);
      }
    });
  }

  function storageSet(area, value) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = () => {
        if (!settled) {
          settled = true;
          const error = getApi()?.runtime?.lastError;
          if (error) {
            reject(new Error(error.message || String(error)));
          } else {
            resolve();
          }
        }
      };

      try {
        const result = area.set(value, finish);
        if (result?.then) {
          result.then(finish, reject);
        }
      } catch (error) {
        reject(error);
      }
    });
  }

  root.AntiScrollConfig = {
    SETTINGS_KEY,
    ANALYTICS_KEY,
    REGISTRATION_STATUS_KEY,
    ACCESS_REQUEST_KEY,
    MODES,
    PRESETS,
    FEED_SELECTORS,
    ENTRY_POINT_SELECTORS,
    SITE_MODES,
    DEFAULT_SETTINGS,
    EMPTY_ANALYTICS,
    MAX_ANALYTICS_DOMAINS,
    ALL_SITE_MATCH_PATTERNS,
    normalizeHost,
    normalizeDomainInput,
    parseDomainList,
    uniqueDomains,
    createRecord,
    domainMatches,
    getDomainMatchPatterns,
    sanitizeSettings,
    sanitizeSchedules,
    getScheduleState,
    sanitizeAnalytics,
    getPresetById,
    isFeedLikePage,
    matchFeedShield,
    matchShield,
    matchUrl,
    getApi,
    storageGet,
    storageSet,
  };
})(globalThis);

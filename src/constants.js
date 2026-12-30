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
    mode: MODES.SELECTED,
    enabled: true,
    activeUntil: null,
    lockPage: true,
    presets: DEFAULT_PRESET_STATE,
    siteParts: {},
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
    reddit: [/^\/(chat|message)(\/|$)/i],
    instagram: [/^\/direct(\/|$)/i],
    tiktok: [/^\/messages(\/|$)/i],
    x: [/^\/messages(\/|$)/i, /^\/i\/chat(\/|$)/i],
    facebook: [/^\/messages(\/|$)/i],
    linkedin: [/^\/messaging(\/|$)/i],
    threads: [/^\/messages(\/|$)/i],
    bluesky: [/^\/messages(\/|$)/i],
    substack: [/^\/(chat|messages)(\/|$)/i],
  };

  const REDDIT_FEED = [
    "shreddit-feed",
    "faceplate-batch",
    "main#main-content",
    "#subgrid-container",
    "[data-testid='post-container']",
    "shreddit-post",
    "article:has(a[href*='/comments/'])",
  ];
  const REDDIT_BESIDE = [
    "recent-posts",
    "reddit-recent-pages",
    "#right-sidebar-container",
  ];
  const INSTAGRAM_FEED = [
    // the login panel is an article too, but only posts have these
    "main article:has(time, header, video, a[href*='/p/'], a[href*='/reel/'])",
    "div:has(> [data-polaris-grid-row])",
    // floats over the end of the grid, so over the notice. a "Show more posts" button, or a sign-up panel on phones
    "div:has(> div > div > [data-polaris-grid-row]) + div",
    "main a[href*='/p/']",
    "main a[href*='/reel/']",
    "main div[role='presentation']:has(a[href^='/p/'])",
    "main div[role='presentation']:has(a[href^='/reel/'])",
    "main:has(a[href='/explore/people/'])",
    "div:has(> div > a[href='/explore/people/'])",
  ];
  const TIKTOK_FEED = [
    "#main-content-homepage_hot",
    "#main-content-homepage_follow",
    "#main-content-explore_page",
    "main [data-e2e='recommend-list-item-container']",
    "main [data-e2e='feed-video']",
    "main [data-e2e='browse-video-list']",
    "main div[class*='DivVideoFeed']",
    // the mobile site
    "[data-e2e='video-card']",
  ];
  const TIKTOK_BESIDE = [
    "h2:has(button[aria-label='For You'])",
    "h2:has(button[aria-label='Explore'])",
    "h2:has(button[aria-label='Following'])",
    ".TUXTooltip-reference:has(button[aria-label='For You'])",
    ".TUXTooltip-reference:has(button[aria-label='Explore'])",
    ".TUXTooltip-reference:has(button[aria-label='Following'])",
  ];
  const X_FEED = [
    "main ul:has(> li > [role='article'][data-href*='/status/'])",
    "main [role='article'][data-href*='/status/']",
    "main[role='main'] div[data-testid='cellInnerDiv']",
    "main[role='main'] article[data-testid='tweet']",
    "main[role='main'] div[aria-label*='Timeline'] > div > div",
    "main[role='main'] div[data-testid='primaryColumn'] section",
  ];
  const FACEBOOK_FEED = [
    "div[role='feed']",
    "div[role='main'] div[role='article']",
    "div[data-pagelet='MainFeed']",
    "div[data-pagelet*='FeedUnit']",
    "div[data-pagelet^='VideoHome']",
    "div[role='main'] div[role='main']:has(a[href*='/watch/'])",
  ];
  const FACEBOOK_BESIDE = [
    "a[href*='/reel/']",
    "a[href*='/reels/']",
    "[aria-label='Stories']",
    "[data-pagelet='Stories']",
  ];
  const LINKEDIN_FEED = [
    "main .feed-shared-update-v2",
    "div[data-testid='mainFeed']",
    "div[componentkey*='mainFeed']",
    "main div[data-view-tracking-scope*='FEED_UPDATE_SERVED'] > div",
    "main .scaffold-finite-scroll__content > div",
    ".scaffold-finite-scroll__load-button",
  ];
  const LINKEDIN_BESIDE = [
    ".feed-new-update-pill__new-update-button",
    ".feed-shared-news-module",
    ".feed-follows-module",
    ".feed-right-rail",
    "#feed-right-rail-tooltip-outlet",
    "[componentkey='newsAndGamesCard']",
    "section:has(.games-entrypoints-module__subheader)",
  ];
  const THREADS_FEED = [
    "main [role='article']",
    "main div[aria-label*='Timeline'] [role='article']",
    "#barcelona-page-layout > div > div",
  ];

  // everything that can be switched on its own. `feed` is hidden on the pages
  // pageParts() names, with a notice in its place. `beside` goes with it but
  // gets no notice. `links` is hidden all over the site. a part is hidden
  // unless it says otherwise
  const PROFILE_POSTS = { id: "profiles", label: "Posts on profiles", hidden: false };
  const SITE_PARTS = {
    reddit: [
      { id: "home", label: "Home and Popular", feed: REDDIT_FEED, beside: REDDIT_BESIDE },
      { id: "communities", label: "Communities", feed: REDDIT_FEED, beside: REDDIT_BESIDE },
      { ...PROFILE_POSTS, feed: REDDIT_FEED, beside: REDDIT_BESIDE },
    ],
    youtube: [
      {
        id: "home",
        label: "Home feed",
        feed: [
          "ytd-browse[page-subtype='home'] ytd-rich-grid-renderer #contents",
          "ytd-browse[page-subtype='home'] ytd-rich-grid-renderer",
          // the mobile site
          "ytm-rich-grid-renderer",
        ],
      },
      {
        id: "following",
        label: "Subscriptions",
        feed: [
          "ytd-browse[page-subtype='subscriptions'] ytd-section-list-renderer #contents",
          "ytd-browse[page-subtype='subscriptions'] ytd-rich-grid-renderer",
        ],
      },
      {
        id: "shorts",
        label: "Shorts",
        feed: [
          "ytd-shorts",
          "shorts-carousel",
          "ytd-browse[page-subtype='channels'] ytd-rich-grid-renderer",
          // the mobile site
          "ytm-rich-grid-renderer",
        ],
        links: [
          "ytd-rich-shelf-renderer[is-shorts]",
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
        ],
      },
      {
        id: "related",
        label: "Recommendations beside videos",
        links: [
          "#related",
          // the mobile site
          ".related-items-container",
          ".ytp-ce-element",
          ".html5-endscreen",
          ".ytp-suggestion-set",
        ],
      },
      {
        id: "search",
        label: "Search results",
        hidden: false,
        feed: [
          "ytd-two-column-search-results-renderer",
          "ytd-search ytd-section-list-renderer",
          // the mobile site
          "ytm-search",
        ],
      },
    ],
    instagram: [
      { id: "home", label: "Home feed", feed: INSTAGRAM_FEED },
      { id: "following", label: "Following feed", feed: INSTAGRAM_FEED },
      {
        id: "reels",
        label: "Reels",
        feed: [
          "main > div",
          // the mobile site has no main, only a player over the whole screen
          "div:has(> div > div > div > div > div > div > video)",
        ],
        links: ["nav a[href='/reels/']"],
      },
      {
        id: "explore",
        label: "Explore",
        feed: [...INSTAGRAM_FEED, "main > div:has(a[href^='/popular/'])"],
        links: ["nav a[href='/explore/']"],
      },
      { ...PROFILE_POSTS, feed: INSTAGRAM_FEED },
    ],
    tiktok: [
      { id: "home", label: "For You and Following", feed: TIKTOK_FEED, beside: TIKTOK_BESIDE },
      { id: "explore", label: "Explore", feed: TIKTOK_FEED, beside: TIKTOK_BESIDE },
    ],
    x: [
      { id: "home", label: "For you", feed: X_FEED },
      { id: "following", label: "Following", feed: X_FEED },
      {
        id: "explore",
        label: "Explore and trends",
        feed: X_FEED,
        links: [
          "div[data-testid='news_sidebar']",
          "div[data-testid='sidebarColumn'] a[href^='/i/connect_people']",
          "a[href='/explore/tabs/for-you']",
        ],
      },
      { id: "notifications", label: "Notifications", feed: X_FEED },
      { ...PROFILE_POSTS, feed: X_FEED },
    ],
    facebook: [
      { id: "home", label: "Home feed", feed: FACEBOOK_FEED, beside: FACEBOOK_BESIDE },
      { id: "following", label: "Feeds tab", feed: FACEBOOK_FEED, beside: FACEBOOK_BESIDE },
      {
        id: "video",
        label: "Video and Reels",
        feed: FACEBOOK_FEED, beside: FACEBOOK_BESIDE,
        links: ["[role='region'][aria-label='Reels']", "[aria-label='Reels and short videos']"],
      },
      { id: "groups", label: "Groups", feed: FACEBOOK_FEED, beside: FACEBOOK_BESIDE },
      { ...PROFILE_POSTS, feed: FACEBOOK_FEED, beside: FACEBOOK_BESIDE },
    ],
    linkedin: [{ id: "home", label: "Home feed", feed: LINKEDIN_FEED, beside: LINKEDIN_BESIDE }],
    threads: [
      { id: "home", label: "For you", feed: THREADS_FEED },
      { id: "following", label: "Following", feed: THREADS_FEED },
      { ...PROFILE_POSTS, feed: ["div:has(> [data-pagelet^='threads_profile_posts_timeline'])"] },
    ],
    bluesky: [
      { id: "home", label: "Discover and other feeds", feed: ["div[data-testid='customFeedPage-feed']"] },
      { id: "following", label: "Following", feed: ["div[data-testid='followingFeedPage']"] },
    ],
    twitch: [
      {
        id: "home",
        label: "Front page",
        feed: [
          "main:has(#front-page-main-content)",
          // the mobile site
          "#page-main-content-wrapper [role='list']",
          ".find-me",
          ".tw-tower:has([data-test-selector='shelf-card-selector'])",
        ],
      },
      {
        id: "suggested",
        label: "Suggested channels",
        links: [
          "div.side-nav-section:has([data-test-selector='recommended-channel'])",
          "div.side-nav-section:has(a[href^='/directory/category/'])",
          "div.side-nav-section:has([data-test-selector='similarity-channel'])",
        ],
      },
    ],
    substack: [
      { id: "home", label: "Home feed", feed: ["div[aria-label='Notes feed']", "div[aria-label='Activity']"] },
    ],
    github: [
      {
        id: "home",
        label: "Home feed",
        feed: ["#dashboard", "#feed"],
        beside: ["aside.feed-right-column", ".feed-right-sidebar"],
      },
    ],
    hackernews: [{ id: "home", label: "Story lists", feed: ["tr#bigbox td table"] }],
  };
  // not a part of the site but switched the same way
  const WHOLE_SITE = "whole";

  // for you and following share one address on x. its new site names the tabs,
  // the old one only has them in order. neither matching means for you
  const FOLLOWING_TAB = {
    x: [
      "main [role='tablist'] > [data-pinned-timeline='following'][aria-selected='true']",
      ":is([data-testid='primaryColumn'], [data-testid='TopNavBar']) nav [role='tablist'] > :nth-child(2) > div[role='tab'][aria-selected='true']",
    ].join(", "),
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

  // each site used to have one mode instead of parts
  function partsFromOldMode(presetId, mode) {
    if (mode === "full-page") return { [WHOLE_SITE]: true };
    if (mode !== "entry-points") return {};
    return Object.fromEntries(
      SITE_PARTS[presetId].map((part) => [part.id, Boolean(part.links)]),
    );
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

    const siteParts = createRecord();
    for (const { id } of PRESETS) {
      const choices = {
        ...partsFromOldMode(id, incoming.siteModes?.[id]),
        ...incoming.siteParts?.[id],
      };
      const valid = [WHOLE_SITE, ...SITE_PARTS[id].map((part) => part.id)]
        .filter((part) => typeof choices[part] === "boolean")
        .map((part) => [part, choices[part]]);
      if (valid.length) siteParts[id] = Object.fromEntries(valid);

      // both of these used to leave a ticked site alone, so untick it
      const oldMode = incoming.siteModes?.[id];
      if (oldMode === "off" || (incoming.strictFeeds === false && !oldMode)) {
        presetState[id] = false;
      }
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
      mode,
      enabled: mode !== MODES.DISABLED,
      activeUntil,
      lockPage:
        typeof incoming.lockPage === "boolean"
          ? incoming.lockPage
          : DEFAULT_SETTINGS.lockPage,
      presets: presetState,
      siteParts,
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
      return parsed.hostname === "chat.reddit.com" ||
        patterns.some((pattern) => pattern.test(parsed.pathname));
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

  // which parts a page shows as its main content. usually one, none for a page
  // that isn't a feed. isOpen(selector) looks at the live page, and is only
  // needed where two feeds share an address
  function pageParts(url, presetId, isOpen = () => false) {
    const path = normalizedPathname(url);
    const query = new URL(url).searchParams;

    switch (presetId) {
      case "reddit":
        // sort tabs are one click from a shielded feed
        if (/^\/((r\/(all|popular)\/)?(best|hot|new|top|rising|controversial))?$/.test(path)) return ["home"];
        if (/^\/r\/(all|popular)$/.test(path)) return ["home"];
        if (/^\/r\/[^/]+(\/(best|hot|new|top|rising|controversial))?$/.test(path)) return ["communities"];
        if (/^\/(user|u)\/[^/]+(\/(submitted|comments))?$/.test(path)) return ["profiles"];
        return [];

      case "youtube":
        if (path === "/" || /^\/feed\/(trending|explore)$/.test(path)) return ["home"];
        if (path === "/feed/subscriptions") return ["following"];
        if (/^\/shorts(\/|$)/.test(path) || /^\/(@[^/]+|(c|channel|user)\/[^/]+)\/shorts$/.test(path)) return ["shorts"];
        return path === "/results" ? ["search"] : [];

      case "instagram":
        if (path === "/") return [query.get("variant") === "following" ? "following" : "home"];
        if (/^\/reels(\/|$)/.test(path)) return ["reels"];
        if (/^\/explore(\/|$)/.test(path)) return ["explore"];
        return isSingleSegmentPath(path.replace(/^(\/[^/]+)\/(reels|tagged)$/, "$1"), [
          "accounts", "about", "direct", "developer", "legal", "p", "reel", "stories",
        ]) ? ["profiles"] : [];

      case "tiktok":
        if (path === "/" || /^\/(foryou|following)(\/|$)/.test(path)) return ["home"];
        return /^\/(live|explore)(\/|$)/.test(path) ? ["explore"] : [];

      case "x":
        if (path === "/" || /^\/(home|i\/flow)(\/|$)/.test(path)) return [isOpen(FOLLOWING_TAB.x) ? "following" : "home"];
        if (/^\/explore(\/|$)/.test(path)) return ["explore"];
        if (/^\/notifications(\/|$)/.test(path)) return ["notifications"];
        return isSingleSegmentPath(path.replace(/^(\/[^/]+)\/(with_replies|highlights|articles|media)$/, "$1"), [
          "about", "compose", "download", "i", "jobs", "messages", "privacy", "search", "settings", "tos",
        ]) ? ["profiles"] : [];

      case "facebook":
        if (path === "/" || path === "/home.php") return [query.get("sk") === "h_chr" ? "following" : "home"];
        if (/^\/(watch|reel|reels|gaming)(\/|$)/.test(path)) return ["video"];
        // one post in a group is a direct link like any other
        if (/^\/groups(\/|$)/.test(path)) return /^\/groups\/[^/]+\/(posts|permalink)\//.test(path) ? [] : ["groups"];
        return isSingleSegmentPath(path, [
          "about", "events", "friends", "help", "login", "login.php", "marketplace", "messages", "privacy", "settings",
        ]) ? ["profiles"] : [];

      case "linkedin":
        // connections live at /mynetwork, and /feed/update is a single post
        return path === "/" || (/^\/feed(\/|$)/.test(path) && !/^\/feed\/update\//.test(path)) ? ["home"] : [];

      case "threads":
        if (path === "/" || path === "/for_you") return ["home"];
        if (path === "/following") return ["following"];
        return /^\/@[^/]+(\/(replies|media|reposts))?$/.test(path) ? ["profiles"] : [];

      case "bluesky":
        // every pinned feed stays in the page, each with its own name
        return path === "/" ? ["home", "following"] : [];

      case "twitch":
        return path === "/" || /^\/directory\/following(\/|$)/.test(path) ? ["home"] : [];

      case "substack":
        return path === "/" || path === "/home" ? ["home"] : [];

      case "github":
        return path === "/" || path === "/feed" ? ["home"] : [];

      case "hackernews":
        return /^\/(news|front|newest|newcomments|ask|show)?$/.test(path) ? ["home"] : [];

      default:
        return [];
    }
  }

  function isPartHidden(settings, presetId, partId) {
    const choice = settings.siteParts[presetId]?.[partId];
    if (choice !== undefined) return choice;
    return partId !== WHOLE_SITE &&
      SITE_PARTS[presetId].find((part) => part.id === partId)?.hidden !== false;
  }

  function matchShield(url, settingsValue, isOpen) {
    const settings = sanitizeSettings(settingsValue);
    const urlMatch = matchUrlWithSettings(url, settings);

    if (!urlMatch.active) {
      return urlMatch;
    }

    if (urlMatch.type === "all") return { ...urlMatch, reason: "all-sites" };
    if (urlMatch.type === "custom") return { ...urlMatch, reason: "custom-domain" };

    const { presetId } = urlMatch;
    if (isPartHidden(settings, presetId, WHOLE_SITE)) {
      return { ...urlMatch, type: "full-page", reason: "full-page" };
    }

    const onPage = pageParts(url, presetId, isOpen);
    const feeds = onPage.filter((part) => isPartHidden(settings, presetId, part));
    const links = SITE_PARTS[presetId]
      .filter((part) => part.links && isPartHidden(settings, presetId, part.id))
      .map((part) => part.id);
    const reason = feeds.length ? "feed" : onPage.length ? "feed-allowed" : "not-feed-like";

    return {
      ...urlMatch,
      active: feeds.length + links.length > 0,
      type: feeds.length ? "feed" : "entry-points",
      reason,
      selected: true,
      feeds,
      links,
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

      if (isMessagingPage(url, preset.id)) {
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
    SITE_PARTS,
    WHOLE_SITE,
    FOLLOWING_TAB,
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
    pageParts,
    isPartHidden,
    matchShield,
    matchUrl,
    getApi,
    storageGet,
    storageSet,
  };
})(globalThis);

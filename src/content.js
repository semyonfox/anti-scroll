(function startAntiScroll(root) {
  "use strict";

  const config = root.AntiScrollConfig;
  const api = config.getApi();

  // static preset scripts and dynamic all-sites or custom-domain scripts can
  // both match one frame, and a second copy would double every listener
  if (!api?.storage || !api?.runtime || root.__antiScrollContentStarted) {
    return;
  }
  root.__antiScrollContentStarted = true;

  const MAIN_LOCK_TOKEN_REQUEST_EVENT = "anti-scroll-main-lock-token-request";
  const MAIN_LOCK_TOKEN_RESPONSE_PREFIX =
    "anti-scroll-main-lock-token-response:";
  const MAIN_LOCK_STATE_PREFIX = "anti-scroll-main-lock-state:";
  const SCROLLABLE_OVERFLOW = /^(auto|scroll|overlay)$/;
  const MAX_SCAN_COUNT = 900;
  const SCROLL_RECHECK_MS = 2000;
  const SCROLL_KEYS = new Set([
    " ",
    "ArrowDown",
    "ArrowLeft",
    "ArrowRight",
    "ArrowUp",
    "End",
    "Home",
    "PageDown",
    "PageUp",
    "Spacebar",
  ]);

  let settings = config.DEFAULT_SETTINGS;
  let activeMatch = null;
  let shieldMatch = null;
  let locked = false;
  let rootPosition = { x: 0, y: 0 };
  let restoringScroll = false;
  let lastAttemptAt = 0;
  let activeUntilTimer = null;
  let scanTimer = null;
  let periodicScanTimer = null;
  let mutationObserver = null;
  let surfaceObserver = null;
  let surfaceTimer = null;
  const pendingSurfaceRoots = new Set();
  let pointerStart = null;
  let mainLockToken = null;
  let mainLockStateEvent = null;
  let lockListenersAttached = false;
  let lastSeenHref = location.href;
  let settingsChangedSinceInitialRead = false;
  let previousPageFocus = null;

  const scrollContainers = new Set();
  const scrollPositions = new WeakMap();
  const surfaceTargets = new Set();
  const scrollCheckCache = new WeakMap();
  const site = config.PRESETS.find((preset) =>
    preset.domains.some((domain) => config.domainMatches(location.hostname, domain)));

  function isSurfaceShield(match) {
    return match?.type === "feed" || match?.type === "entry-points";
  }

  // the css hides everything, only feeds need a notice and their media paused
  function currentSurfaceSelectors() {
    return (config.SITE_PARTS[shieldMatch?.presetId] || [])
      .filter((part) => shieldMatch.feeds?.includes(part.id))
      .flatMap((part) => part.feed || []);
  }

  // live css, or anything rendered after the last scan and past the 80-target
  // cap stays visible
  function buildPartCss() {
    const rules = [];
    for (const { id, feed = [], beside = [], links = [] } of config.SITE_PARTS[site?.id] || []) {
      for (const [mark, selectors] of [["feeds", [...feed, ...beside]], ["links", links]]) {
        for (const selector of selectors) {
          // the notice takes the feed's place, so a loose selector can match it too
          rules.push(`:root[data-anti-scroll-${mark}~="${id}"] ${selector}:not(#anti-scroll-feed-placeholder) { display: none !important; }`);
        }
      }
      // visibility only, so a feed the user allows appears without a layout jump
      for (const selector of [...feed, ...beside, ...links]) {
        rules.push(`:root[data-anti-scroll-pending~="${id}"] ${selector} { visibility: hidden !important; }`);
      }
    }
    return rules.join("\n");
  }

  const { storageGet } = config;
  const rootMarks = new Map();
  let rootMarkObserver = null;
  let rootMarkRepairs = 0;

  function setRootMark(name, value) {
    const html = document.documentElement;
    if (!html) return;

    if (value === null) {
      rootMarks.delete(name);
      html.removeAttribute(name);
      return;
    }

    rootMarks.set(name, value);
    html.setAttribute(name, value);
    if (rootMarkObserver) return;
    rootMarkObserver = new MutationObserver(repairRootMarks);
    rootMarkObserver.observe(html, { attributes: true });
  }

  // x.com resets every attribute on <html> when its app starts. put ours back
  // before the next paint, with a limit so a site can't trap us in a loop
  function repairRootMarks() {
    const html = document.documentElement;
    const missing = Array.from(rootMarks).filter(([name, value]) => html.getAttribute(name) !== value);
    if (!missing.length || rootMarkRepairs >= 20) return;
    rootMarkRepairs += 1;
    for (const [name, value] of missing) html.setAttribute(name, value);
  }

  // settings arrive a few frames after document_start, long enough for a fast
  // page to paint its feed. hold feeds back until then, but never for long
  function holdFeedUntilSettings() {
    if (!site || !isTopFrame() || !document.documentElement) return;
    const held = config.pageParts(location.href, site.id, isOpen)
      .filter((part) => config.isPartHidden(config.DEFAULT_SETTINGS, site.id, part));
    if (!held.length) return;

    ensureStyle();
    setRootMark("data-anti-scroll-pending", held.join(" "));
    root.setTimeout(releaseHeldFeed, 1000);
  }

  function releaseHeldFeed() {
    setRootMark("data-anti-scroll-pending", null);
  }

  function ensureStyle() {
    if (document.getElementById("anti-scroll-style")) {
      return;
    }

    const style = document.createElement("style");
    style.id = "anti-scroll-style";
    style.textContent = `
      :root[data-anti-scroll-locked="true"],
      :root[data-anti-scroll-locked="true"] body {
        overflow: hidden !important;
        overscroll-behavior: none !important;
      }

      :root[data-anti-scroll-locked="true"] {
        scroll-behavior: auto !important;
      }

      :root[data-anti-scroll-locked="true"] * {
        scroll-behavior: auto !important;
        overscroll-behavior: contain !important;
      }

      :root[data-anti-scroll-shield="true"],
      :root[data-anti-scroll-shield="true"] body {
        overflow: hidden !important;
        background: #f7f8f8 !important;
      }

      :root[data-anti-scroll-shield="true"] body > :not(#anti-scroll-shield) {
        visibility: hidden !important;
        pointer-events: none !important;
      }

      #anti-scroll-shield {
        position: fixed !important;
        inset: 0 !important;
        z-index: 2147483647 !important;
        display: grid !important;
        outline: 0 !important;
        place-items: safe center !important;
        box-sizing: border-box !important;
        overflow: auto !important;
        padding: 24px !important;
        background: #f7f8f8 !important;
        color: #15191d !important;
        font: 500 15px/1.4 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important;
      }

      #anti-scroll-shield h1 {
        border: 0 !important;
        padding: 0 !important;
        display: block !important;
        margin-bottom: 6px !important;
        margin-top: 0 !important;
        font-size: 18px !important;
        line-height: 1.2 !important;
        letter-spacing: 0 !important;
        text-align: center !important;
      }

      #anti-scroll-shield p {
        margin: 0 !important;
        max-width: 360px !important;
        color: #697178 !important;
        text-align: center !important;
      }

      /* the cover hides the whole site, so it follows the browser instead */
      @media (prefers-color-scheme: dark) {
        :root[data-anti-scroll-shield="true"],
        :root[data-anti-scroll-shield="true"] body,
        #anti-scroll-shield {
          background: #1c2126 !important;
        }

        #anti-scroll-shield {
          color: #f1f3f5 !important;
        }

        #anti-scroll-shield p {
          color: #a9b3bb !important;
        }
      }

      :root[data-anti-scroll-feed-surface="true"] [data-anti-scroll-feed-target="true"] {
        display: none !important;
        visibility: hidden !important;
        pointer-events: none !important;
      }

      #anti-scroll-feed-placeholder {
        box-sizing: border-box !important;
        width: min(680px, calc(100% - 24px)) !important;
        min-height: 180px !important;
        flex: none !important;
        align-self: flex-start !important;
        display: grid !important;
        outline: 0 !important;
        place-items: center !important;
        margin: 12px auto !important;
        padding: 24px !important;
        border: 1px solid rgba(21, 25, 29, 0.12) !important;
        border-radius: 8px !important;
        background: #f7f8f8 !important;
        color: #15191d !important;
        font: 500 15px/1.4 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important;
        text-align: center !important;
      }

      #anti-scroll-feed-placeholder[data-dark] {
        border-color: rgba(241, 243, 245, 0.16) !important;
        background: #1c2126 !important;
        color: #f1f3f5 !important;
      }

      #anti-scroll-feed-placeholder[data-dark] p {
        color: #a9b3bb !important;
      }

      /* bluesky's feed box is as wide as the window with a 600px column inside */
      :root[data-anti-scroll-feed-preset="bluesky"] #anti-scroll-feed-placeholder {
        width: min(400px, calc(100% - 24px)) !important;
      }

      /* at these widths it moves that column left to fit its sidebar */
      @media (min-width: 1100px) and (max-width: 1300px) {
        :root[data-anti-scroll-feed-preset="bluesky"] #anti-scroll-feed-placeholder {
          transform: translateX(-105px) !important;
        }
      }

      /* and on a phone its tabs float over the top of the feed */
      @media (max-width: 799px) {
        :root[data-anti-scroll-feed-preset="bluesky"] #anti-scroll-feed-placeholder {
          margin-top: 116px !important;
        }
      }

      #anti-scroll-feed-placeholder h2 {
        border: 0 !important;
        padding: 0 !important;
        display: block !important;
        margin-bottom: 6px !important;
        margin-top: 0 !important;
        font-size: 18px !important;
        line-height: 1.2 !important;
        letter-spacing: 0 !important;
      }

      #anti-scroll-feed-placeholder p {
        margin: 0 !important;
        color: #697178 !important;
      }

      ${buildPartCss()}
    `;

    (document.head || document.documentElement).appendChild(style);
  }

  // firefox stops page-lock.js reading objects made here unless they are cloned into the page
  function readableByPage(detail) {
    return typeof root.cloneInto === "function"
      ? root.cloneInto(detail, root.window)
      : detail;
  }

  function requestMainLockToken() {
    const channelId = createMainLockChannelId();
    const responseEventName = `${MAIN_LOCK_TOKEN_RESPONSE_PREFIX}${channelId}`;
    const stateEventName = `${MAIN_LOCK_STATE_PREFIX}${channelId}`;
    const onTokenResponse = (event) => {
      const token = event.detail?.token;
      if (typeof token === "string" && token) {
        mainLockToken = token;
        mainLockStateEvent = stateEventName;

        // A late-established channel must still learn about a lock that was
        // already engaged before the handshake completed.
        dispatchMainLockState();
      }
    };

    try {
      document.addEventListener(responseEventName, onTokenResponse, {
        once: true,
      });
      document.dispatchEvent(
        new CustomEvent(MAIN_LOCK_TOKEN_REQUEST_EVENT, {
          detail: readableByPage({ responseEventName, stateEventName }),
        }),
      );
    } catch {
      document.removeEventListener(responseEventName, onTokenResponse);
    }
  }

  function createMainLockChannelId() {
    const bytes = new Uint32Array(4);
    try {
      root.crypto.getRandomValues(bytes);
      return Array.from(bytes, (value) => value.toString(36)).join("-");
    } catch {
      return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    }
  }

  function dispatchMainLockState() {
    syncLockAttribute();

    if (!mainLockToken || !mainLockStateEvent) {
      return;
    }

    try {
      document.dispatchEvent(
        new CustomEvent(mainLockStateEvent, {
          detail: readableByPage({ locked, token: mainLockToken }),
        }),
      );
    } catch {
      // CustomEvent can be unavailable in very old embedded documents.
    }
  }

  function isTopFrame() {
    try {
      // firefox content scripts run in a sandbox, so globalThis is not the window
      return root.top === root.window;
    } catch {
      return false;
    }
  }

  function isEditableTarget(target) {
    if (!target || !(target instanceof Element)) {
      return false;
    }

    return Boolean(
      target.closest(
        "input, textarea, select, [contenteditable='true'], [role='textbox']",
      ),
    );
  }

  function isDocumentLikeScroller(element) {
    return (
      element === document.documentElement ||
      element === document.body ||
      element === document.scrollingElement
    );
  }

  function isShieldTarget(target) {
    const shield = document.getElementById("anti-scroll-shield");
    return Boolean(shield && target instanceof Element && shield.contains(target));
  }

  function isScrollableElement(element) {
    if (!(element instanceof Element) || isDocumentLikeScroller(element)) {
      return false;
    }

    if (isShieldTarget(element)) return false;

    const style = root.getComputedStyle(element);
    const canScrollY =
      SCROLLABLE_OVERFLOW.test(style.overflowY) &&
      element.scrollHeight > element.clientHeight + 1;
    const canScrollX =
      SCROLLABLE_OVERFLOW.test(style.overflowX) &&
      element.scrollWidth > element.clientWidth + 1;

    return canScrollY || canScrollX;
  }

  function getRootScrollPosition() {
    const scrollingElement =
      document.scrollingElement || document.documentElement;
    return {
      x: root.scrollX || scrollingElement.scrollLeft || 0,
      y: root.scrollY || scrollingElement.scrollTop || 0,
    };
  }

  function captureRootScroll() {
    rootPosition = getRootScrollPosition();
  }

  function setRootScrollPosition() {
    const current = getRootScrollPosition();
    if (current.x === rootPosition.x && current.y === rootPosition.y) {
      return;
    }

    if (typeof root.scrollTo === "function") {
      root.scrollTo(rootPosition.x, rootPosition.y);
      return;
    }

    const scrollingElement =
      document.scrollingElement || document.documentElement;
    scrollingElement.scrollLeft = rootPosition.x;
    scrollingElement.scrollTop = rootPosition.y;
  }

  function isRecentNonScroller(element) {
    const checkedAt = scrollCheckCache.get(element);
    return (
      typeof checkedAt === "number" &&
      Date.now() - checkedAt < SCROLL_RECHECK_MS
    );
  }

  // useCache=false keeps mutation-driven and periodic scans authoritative so a
  // newly-scrollable container is still found as fast as without the cache.
  function registerScrollContainer(element, useCache = true) {
    if (!(element instanceof Element) || isDocumentLikeScroller(element)) {
      return;
    }

    if (scrollContainers.has(element)) {
      return;
    }

    if (useCache && isRecentNonScroller(element)) {
      return;
    }

    if (!isScrollableElement(element)) {
      scrollCheckCache.set(element, Date.now());
      return;
    }

    scrollPositions.set(element, {
      left: element.scrollLeft,
      top: element.scrollTop,
    });

    scrollContainers.add(element);
    element.addEventListener("scroll", restoreElementScroll, {
      capture: true,
      passive: true,
    });
  }

  function unregisterScrollContainer(element) {
    element.removeEventListener("scroll", restoreElementScroll, {
      capture: true,
    });
    scrollContainers.delete(element);
  }

  function restoreElement(element) {
    const position = scrollPositions.get(element);
    if (!position) {
      return;
    }

    if (element.scrollLeft !== position.left) {
      element.scrollLeft = position.left;
    }

    if (element.scrollTop !== position.top) {
      element.scrollTop = position.top;
    }
  }

  function withRestoringScroll(callback) {
    if (restoringScroll) {
      return;
    }

    restoringScroll = true;
    try {
      callback();
    } finally {
      root.requestAnimationFrame(() => {
        restoringScroll = false;
      });
    }
  }

  function restoreAllScrollPositions() {
    if (!locked) {
      return;
    }

    withRestoringScroll(() => {
      setRootScrollPosition();

      for (const element of Array.from(scrollContainers)) {
        if (!element.isConnected) {
          unregisterScrollContainer(element);
          continue;
        }

        restoreElement(element);
      }
    });
  }

  function restoreElementScroll(event) {
    if (!locked || restoringScroll) {
      return;
    }

    const element = event.currentTarget;
    if (!(element instanceof Element)) {
      return;
    }

    withRestoringScroll(() => {
      restoreElement(element);
      setRootScrollPosition();
    });
  }

  function captureEventScrollContainers(event) {
    const path =
      typeof event.composedPath === "function" ? event.composedPath() : [];

    for (const item of path) {
      if (item instanceof Element) {
        registerScrollContainer(item);
      }
    }
  }

  function scanScrollContainers() {
    if (!locked) {
      return;
    }

    const rootElement = document.body || document.documentElement;
    if (!rootElement) {
      return;
    }

    let scanned = 0;
    const walker = document.createTreeWalker(
      rootElement,
      NodeFilter.SHOW_ELEMENT,
    );

    registerScrollContainer(rootElement, false);

    while (scanned < MAX_SCAN_COUNT) {
      const node = walker.nextNode();
      if (!node) {
        break;
      }

      registerScrollContainer(node, false);
      scanned += 1;
    }
  }

  function scheduleContainerScan() {
    if (!locked || scanTimer) {
      return;
    }

    scanTimer = setTimeout(() => {
      scanTimer = null;
      scanScrollContainers();
      pauseMediaOnShield();
    }, 120);
  }

  function startContainerWatch() {
    if (mutationObserver || !document.documentElement) {
      return;
    }

    mutationObserver = new MutationObserver(scheduleContainerScan);
    mutationObserver.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });

    periodicScanTimer = setInterval(scanScrollContainers, 2000);
  }

  function stopContainerWatch() {
    mutationObserver?.disconnect();
    mutationObserver = null;

    clearTimeout(scanTimer);
    scanTimer = null;

    clearInterval(periodicScanTimer);
    periodicScanTimer = null;

    for (const element of Array.from(scrollContainers)) {
      unregisterScrollContainer(element);
    }
  }

  function isExtensionOwnedNode(node) {
    return (
      node instanceof Element &&
      (node.id === "anti-scroll-feed-placeholder" ||
        node.id === "anti-scroll-shield" ||
        node.id === "anti-scroll-style")
    );
  }

  function scheduleSurfaceRefresh(records) {
    if (!shieldMatch?.active || !isSurfaceShield(shieldMatch)) {
      return;
    }

    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node instanceof Element && !isExtensionOwnedNode(node)) {
          pendingSurfaceRoots.add(node);
        }
      }
    }

    if (surfaceTimer) {
      return;
    }

    surfaceTimer = setTimeout(() => {
      surfaceTimer = null;
      const addedRoots = Array.from(pendingSurfaceRoots);
      pendingSurfaceRoots.clear();
      refreshFeedTargets(addedRoots);
    }, 120);
  }

  function startSurfaceWatch() {
    if (surfaceObserver || !document.documentElement) {
      return;
    }

    surfaceObserver = new MutationObserver(scheduleSurfaceRefresh);
    surfaceObserver.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
  }

  function stopSurfaceWatch() {
    surfaceObserver?.disconnect();
    surfaceObserver = null;
    clearTimeout(surfaceTimer);
    surfaceTimer = null;
    pendingSurfaceRoots.clear();
  }

  function clearFeedTargets() {
    for (const element of Array.from(surfaceTargets)) {
      if (element instanceof Element) {
        delete element.dataset.antiScrollFeedTarget;
      }
    }

    surfaceTargets.clear();
  }

  function getFeedTargets() {
    const selectors = currentSurfaceSelectors();
    const targets = [];

    for (const selector of selectors) {
      let matches = [];

      try {
        matches = Array.from(document.querySelectorAll(selector));
      } catch {
        continue;
      }

      for (const element of matches) {
        if (isFeedTarget(element)) {
          targets.push(element);
        }
      }

      if (targets.length >= 80) {
        break;
      }
    }

    return targets.slice(0, 80);
  }

  function isFeedTarget(element) {
    return (
      element instanceof HTMLElement &&
      element.id !== "anti-scroll-feed-placeholder" &&
      !element.closest("#anti-scroll-feed-placeholder")
    );
  }

  function getFeedTargetsWithin(root) {
    const selectors = currentSurfaceSelectors();
    const targets = [];

    for (const selector of selectors) {
      try {
        // a :has() rule can start matching a wrapper only once its child arrives
        const wrapper = root.closest(selector);
        if (wrapper && isFeedTarget(wrapper)) {
          targets.push(wrapper);
        }
        for (const element of root.querySelectorAll(selector)) {
          if (isFeedTarget(element)) {
            targets.push(element);
          }
        }
      } catch {
        continue;
      }
    }

    return targets;
  }

  function stillMatchesFeedSelectors(element) {
    const selectors = currentSurfaceSelectors();

    for (const selector of selectors) {
      try {
        if (element.matches(selector)) {
          return true;
        }
      } catch {
        continue;
      }
    }

    return false;
  }

  // Moved nodes always arrive as addedNodes of their new parent, so a targeted
  // recheck here catches recycled targets that left feed context without
  // falling back to a full page rescan. Unmark and remark happen inside one
  // synchronous batch, so nothing flickers mid-frame.
  function unmarkStaleTargets(root) {
    for (const target of Array.from(surfaceTargets)) {
      if (!root.contains(target) || stillMatchesFeedSelectors(target)) {
        continue;
      }

      delete target.dataset.antiScrollFeedTarget;
      surfaceTargets.delete(target);
    }
  }

  function refreshFeedTargets(addedRoots) {
    if (!shieldMatch?.active || !isSurfaceShield(shieldMatch)) {
      return;
    }

    for (const target of Array.from(surfaceTargets)) {
      if (!target.isConnected) {
        delete target.dataset.antiScrollFeedTarget;
        surfaceTargets.delete(target);
      }
    }

    for (const root of addedRoots) {
      if (!root.isConnected) {
        continue;
      }

      unmarkStaleTargets(root);

      for (const target of getFeedTargetsWithin(root)) {
        if (surfaceTargets.size >= 80) {
          break;
        }
        target.dataset.antiScrollFeedTarget = "true";
        surfaceTargets.add(target);
      }
    }

    const targets = Array.from(surfaceTargets);
    insertFeedPlaceholder(targets);
    pauseMediaOnShield();
  }

  function targetInsertionParent(target) {
    if (!target || !target.parentElement) {
      return document.body || document.documentElement;
    }

    return target.parentElement;
  }

  // sites have their own dark modes, and youtube keeps black text in its one,
  // so go by what is painted behind the notice
  function isDarkBehind(element) {
    const isDark = ([red, green, blue]) => red * 0.299 + green * 0.587 + blue * 0.114 < 128;
    const channels = (colour) => (colour.match(/^rgba?\((.+)\)$/)?.[1].split(",") || []).map(Number);

    for (let node = element; node; node = node.parentElement) {
      const background = channels(getComputedStyle(node).backgroundColor);
      if (background.length === 3 || background[3] > 0.5) return isDark(background);
    }

    // nothing painted means the browser's own page colour, which root text contrasts with
    const text = channels(getComputedStyle(document.documentElement).color);
    return text.length > 0 && !isDark(text);
  }

  function insertFeedPlaceholder(targets) {
    // bluesky keeps every tab's feed in the page, so skip the ones not on show
    const onShow = targets.filter((target) => target.parentElement?.checkVisibility());
    const feedTargets = onShow.length ? onShow : targets;

    if (!feedTargets.length) {
      document.getElementById("anti-scroll-feed-placeholder")?.remove();
      return;
    }

    // Set insertion order follows selector list order, not the page, so pick
    // whichever target comes first in the document for stable placement.
    const outerTargets = feedTargets.filter((target) => !feedTargets.some((other) => other !== target && other.contains(target)));
    let feedTarget = outerTargets.reduce((top, element) => {
      if (!top) {
        return element;
      }

      return element.compareDocumentPosition(top) &
        Node.DOCUMENT_POSITION_FOLLOWING
        ? element
        : top;
    }, null);

    // a wrapper can start matching only once its children arrive, and the live
    // css then hides it with the notice inside, so step out to the widest one
    const feedSelector = `:is(${currentSurfaceSelectors().join(",")})`;
    while (feedTarget?.parentElement?.closest(feedSelector)) {
      feedTarget = feedTarget.parentElement.closest(feedSelector);
    }
    const parent = targetInsertionParent(feedTarget);
    let placeholder = document.getElementById("anti-scroll-feed-placeholder");

    if (!placeholder) {
      placeholder = document.createElement("div");
      placeholder.id = "anti-scroll-feed-placeholder";
      placeholder.setAttribute("role", "status");
      placeholder.setAttribute("aria-live", "polite");
      placeholder.setAttribute("tabindex", "-1");
      // a hidden feed never locks the page, so there is no blocked scroll to count
      reportAttempt();
    }

    if (!placeholder.firstChild) {
      const content = document.createElement("div");
      const heading = document.createElement("h2");
      const copy = document.createElement("p");

      heading.textContent = "Feed hidden by Anti Scroll";
      copy.textContent = "The rest of the page is still available. Open Anti Scroll in the browser toolbar and choose Pause 15 min to show this feed temporarily.";
      content.append(heading, copy);
      placeholder.replaceChildren(content);
    }

    placeholder.toggleAttribute("data-dark", isDarkBehind(parent));

    if (feedTarget && feedTarget.parentElement === parent) {
      // in a grid the feed can be pinned to a column, so stand in the same one
      const { gridArea, order } = getComputedStyle(feedTarget);
      Object.assign(placeholder.style, { gridArea, order });
      if (
        placeholder.parentElement !== parent ||
        placeholder.nextSibling !== feedTarget
      ) {
        parent.insertBefore(placeholder, feedTarget);
      }
      return;
    }

    if (
      placeholder.parentElement !== parent ||
      parent.firstChild !== placeholder
    ) {
      parent.prepend(placeholder);
    }
  }

  function applyFeedSurfaceShield() {
    if (!shieldMatch?.active || !isSurfaceShield(shieldMatch) || !isTopFrame()) {
      hideFeedSurfaceShield();
      return;
    }

    ensureStyle();
    hideFullPageShield();
    const focused = document.activeElement;
    setRootMark("data-anti-scroll-feeds", shieldMatch.feeds.join(" "));
    setRootMark("data-anti-scroll-links", shieldMatch.links.join(" "));
    setRootMark("data-anti-scroll-feed-surface", "true");
    setRootMark("data-anti-scroll-feed-preset", shieldMatch.presetId || "");

    clearFeedTargets();
    const targets = getFeedTargets();

    for (const target of targets) {
      target.dataset.antiScrollFeedTarget = "true";
      surfaceTargets.add(target);
    }

    insertFeedPlaceholder(targets);
    if (focused && targets.some((target) => target.contains(focused))) {
      document.getElementById("anti-scroll-feed-placeholder")?.focus({ preventScroll: true });
    }
    pauseMediaOnShield();
    if (shieldMatch.feeds.length) startSurfaceWatch();
    else stopSurfaceWatch();
  }

  function hideFeedSurfaceShield() {
    setRootMark("data-anti-scroll-feeds", null);
    setRootMark("data-anti-scroll-links", null);
    setRootMark("data-anti-scroll-feed-surface", null);
    setRootMark("data-anti-scroll-feed-preset", null);

    clearFeedTargets();
    document.getElementById("anti-scroll-feed-placeholder")?.remove();
    stopSurfaceWatch();
  }

  function reportAttempt() {
    if (!activeMatch) {
      return;
    }

    const now = Date.now();
    if (now - lastAttemptAt < 1200) {
      return;
    }

    lastAttemptAt = now;
    try {
      const result = api.runtime.sendMessage(
        {
          type: "anti-scroll-attempt",
          presetId: activeMatch.presetId || null,
          matchType: activeMatch.type || null,
          host: activeMatch.host,
          domain: activeMatch.domain,
          label: activeMatch.label,
        },
        () => {},
      );
      if (result?.catch) {
        result.catch(() => {});
      }
    } catch {
      // Analytics should never interfere with enforcement.
    }
  }

  function pauseMediaOnShield() {
    if (!shieldMatch?.active) {
      return;
    }

    const mediaElements = new Set();

    if (isSurfaceShield(shieldMatch)) {
      for (const target of Array.from(surfaceTargets)) {
        if (!(target instanceof Element) || !target.isConnected) {
          continue;
        }

        if (target.matches("video, audio")) {
          mediaElements.add(target);
        }

        for (const element of target.querySelectorAll("video, audio")) {
          mediaElements.add(element);
        }
      }
    } else {
      for (const element of document.querySelectorAll("video, audio")) {
        mediaElements.add(element);
      }
    }

    for (const element of mediaElements) {
      try {
        element.pause();
        element.preload = "none";
      } catch {
        // Media elements can be controlled by site wrappers; best effort only.
      }
    }
  }

  function showFullPageShield() {
    if (
      !shieldMatch?.active ||
      isSurfaceShield(shieldMatch) ||
      !document.documentElement
    ) {
      return;
    }

    ensureStyle();
    hideFeedSurfaceShield();
    setRootMark("data-anti-scroll-shield", "true");

    let shield = document.getElementById("anti-scroll-shield");
    if (!shield) {
      previousPageFocus = document.activeElement;
      shield = document.createElement("div");
      shield.id = "anti-scroll-shield";
      shield.setAttribute("role", "status");
      shield.setAttribute("aria-live", "polite");
      shield.setAttribute("tabindex", "-1");
      document.documentElement.appendChild(shield);
      shield.focus({ preventScroll: true });
    }

    const title = shieldMatch.type === "all" ? "Page blocked" : "Site blocked";
    const detail = "Open Anti Scroll in the browser toolbar and choose Pause 15 min to use this page temporarily, or Off to stop blocking.";
    const content = document.createElement("div");
    const heading = document.createElement("h1");
    const copy = document.createElement("p");

    heading.textContent = title;
    copy.textContent = detail;
    content.append(heading, copy);
    shield.replaceChildren(content);
    pauseMediaOnShield();
  }

  function hideFullPageShield() {
    setRootMark("data-anti-scroll-shield", null);

    const shield = document.getElementById("anti-scroll-shield");
    const restoreFocus = shield?.contains(document.activeElement);
    shield?.remove();
    if (restoreFocus && previousPageFocus?.isConnected) previousPageFocus.focus({ preventScroll: true });
    previousPageFocus = null;
  }

  function hideShield() {
    hideFullPageShield();
    hideFeedSurfaceShield();
    shieldMatch = null;
  }

  function updateShield(match) {
    if (!isTopFrame() || !match?.active) {
      hideShield();
      return;
    }

    shieldMatch = match;

    if (isSurfaceShield(shieldMatch)) {
      applyFeedSurfaceShield();
      return;
    }

    showFullPageShield();
  }

  function getCandidateUrls() {
    const urls = [location.href];

    if (!isTopFrame() && document.referrer) {
      urls.push(document.referrer);
    }

    try {
      if (root.top && root.top !== root && root.top.location?.href) {
        urls.push(root.top.location.href);
      }
    } catch {
      // Cross-origin frames cannot expose their top document URL.
    }

    return Array.from(new Set(urls));
  }

  function isOpen(selector) {
    return Boolean(document.querySelector(selector));
  }

  // switching between for you and following doesn't change the address. this
  // runs before the next paint, so the other feed never shows
  function watchFollowingTab() {
    const tab = config.FOLLOWING_TAB[site?.id];
    if (!tab || !isTopFrame()) return;

    let wasOpen = isOpen(tab);
    new MutationObserver(() => {
      if (isOpen(tab) === wasOpen) return;
      wasOpen = !wasOpen;
      applyState();
    }).observe(document, { subtree: true, childList: true, attributeFilter: ["aria-selected"] });
  }

  function resolveCurrentMatch() {
    const matches = getCandidateUrls().map((url) =>
      config.matchShield(url, settings, isOpen),
    );
    return matches.find((match) => match.active) || matches[0];
  }

  function syncLockAttribute() {
    if (!document.documentElement) {
      return;
    }

    if (locked && settings.lockPage) {
      setRootMark("data-anti-scroll-locked", "true");
      return;
    }

    setRootMark("data-anti-scroll-locked", null);
  }

  function enableLock() {
    if (locked) {
      syncLockAttribute();
      dispatchMainLockState();
      return;
    }

    ensureStyle();
    captureRootScroll();
    locked = true;
    syncLockAttribute();
    attachLockListeners();
    dispatchMainLockState();
    scanScrollContainers();
    startContainerWatch();
  }

  function disableLock() {
    if (locked) {
      releaseLockOnly();
    }
  }

  function releaseLockOnly() {
    if (!locked) {
      return;
    }

    locked = false;
    syncLockAttribute();
    detachLockListeners();
    dispatchMainLockState();
    stopContainerWatch();
  }

  function applyState() {
    const match = resolveCurrentMatch();
    activeMatch = match.active ? match : null;

    if (activeMatch) {
      // only the top frame shows a shield, so locking a subframe would break
      // an embed with nothing on screen to explain it
      if (isSurfaceShield(activeMatch) || !isTopFrame()) {
        releaseLockOnly();
      } else {
        enableLock();
      }
      updateShield(activeMatch);
    } else {
      updateShield(null);
      disableLock();
    }

    scheduleTimerRefresh(match);
    releaseHeldFeed();
  }

  function scheduleTimerRefresh(match = null) {
    clearTimeout(activeUntilTimer);
    activeUntilTimer = null;

    const refreshTimes = [];
    const nextScheduleChange = config.getScheduleState?.(settings).nextChange;
    if (nextScheduleChange) refreshTimes.push(nextScheduleChange);

    if (settings.activeUntil && settings.activeUntil > Date.now()) {
      refreshTimes.push(settings.activeUntil);
    }

    if (match?.pausedUntil && match.pausedUntil > Date.now()) {
      refreshTimes.push(match.pausedUntil);
    }

    if (!refreshTimes.length) {
      return;
    }

    const delay = Math.min(...refreshTimes) - Date.now();

    activeUntilTimer = setTimeout(
      applyState,
      Math.min(delay + 250, 2147483647),
    );
  }

  function shouldAllowEvent(event) {
    if (!locked || !activeMatch) {
      return true;
    }

    if (isEditableTarget(event.target)) {
      return true;
    }

    if (event.type === "keydown") {
      return (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        !SCROLL_KEYS.has(event.key)
      );
    }

    if (event.type === "mousedown" || event.type === "auxclick") {
      return event.button !== 1;
    }

    if (event.type === "pointermove") {
      if (!pointerStart || event.pointerType === "mouse") {
        return true;
      }

      const distance =
        Math.abs(event.clientX - pointerStart.x) +
        Math.abs(event.clientY - pointerStart.y);
      return distance < 4;
    }

    return false;
  }

  function blockEvent(event) {
    if (shouldAllowEvent(event)) {
      return;
    }

    if (isShieldTarget(event.target)) {
      // the cover takes every scroll meant for the page, so count it here
      // unless the cover itself is too tall for the window and can scroll
      const shield = document.getElementById("anti-scroll-shield");
      if (shield.scrollHeight <= shield.clientHeight) reportAttempt();
      return;
    }

    captureEventScrollContainers(event);

    if (event.cancelable) {
      event.preventDefault();
    }

    event.stopImmediatePropagation();
    restoreAllScrollPositions();
    reportAttempt();
  }

  function onPointerDown(event) {
    pointerStart = {
      x: event.clientX,
      y: event.clientY,
      pointerId: event.pointerId,
    };
  }

  function onPointerUp(event) {
    if (!pointerStart || pointerStart.pointerId === event.pointerId) {
      pointerStart = null;
    }
  }

  function notifyLocationChange() {
    if (lastSeenHref === location.href) {
      return;
    }

    lastSeenHref = location.href;
    captureRootScroll();
    applyState();
  }

  // same-document changes use navigation events and background webNavigation
  // messages, with slower URL polling only when the navigation API is absent
  // history wrappers here would only intercept isolated-world callers

  function attachLockListeners() {
    if (lockListenersAttached) {
      return;
    }

    lockListenersAttached = true;
    root.addEventListener("wheel", blockEvent, {
      capture: true,
      passive: false,
    });
    root.addEventListener("mousewheel", blockEvent, {
      capture: true,
      passive: false,
    });
    root.addEventListener("DOMMouseScroll", blockEvent, {
      capture: true,
      passive: false,
    });
    root.addEventListener("touchmove", blockEvent, {
      capture: true,
      passive: false,
    });
    root.addEventListener("keydown", blockEvent, { capture: true });
    root.addEventListener("mousedown", blockEvent, {
      capture: true,
      passive: false,
    });
    root.addEventListener("auxclick", blockEvent, {
      capture: true,
      passive: false,
    });
    root.addEventListener("pointerdown", onPointerDown, {
      capture: true,
      passive: true,
    });
    root.addEventListener("pointermove", blockEvent, {
      capture: true,
      passive: false,
    });
    root.addEventListener("pointerup", onPointerUp, {
      capture: true,
      passive: true,
    });
    root.addEventListener("pointercancel", onPointerUp, {
      capture: true,
      passive: true,
    });
    root.addEventListener("scroll", restoreAllScrollPositions, {
      capture: true,
      passive: true,
    });
    document.addEventListener("scroll", restoreAllScrollPositions, {
      capture: true,
      passive: true,
    });
  }

  function detachLockListeners() {
    if (!lockListenersAttached) {
      return;
    }

    lockListenersAttached = false;
    pointerStart = null;
    root.removeEventListener("wheel", blockEvent, { capture: true });
    root.removeEventListener("mousewheel", blockEvent, { capture: true });
    root.removeEventListener("DOMMouseScroll", blockEvent, { capture: true });
    root.removeEventListener("touchmove", blockEvent, { capture: true });
    root.removeEventListener("keydown", blockEvent, { capture: true });
    root.removeEventListener("mousedown", blockEvent, { capture: true });
    root.removeEventListener("auxclick", blockEvent, { capture: true });
    root.removeEventListener("pointerdown", onPointerDown, { capture: true });
    root.removeEventListener("pointermove", blockEvent, { capture: true });
    root.removeEventListener("pointerup", onPointerUp, { capture: true });
    root.removeEventListener("pointercancel", onPointerUp, { capture: true });
    root.removeEventListener("scroll", restoreAllScrollPositions, {
      capture: true,
    });
    document.removeEventListener("scroll", restoreAllScrollPositions, {
      capture: true,
    });
  }

  if (root.navigation?.addEventListener) {
    // currententrychange runs after the URL commits, including push/replaceState
    root.navigation.addEventListener("currententrychange", notifyLocationChange);
  } else {
    root.setInterval(notifyLocationChange, 2000);
  }

  // sites on automatic themes repaint with the browser, often without adding anything
  root.matchMedia?.("(prefers-color-scheme: dark)").addEventListener("change", () => scheduleSurfaceRefresh([]));

  // timers stall while the machine sleeps, so re-check schedules and pauses
  // when the tab comes back
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      applyState();
    }
  });

  root.addEventListener("popstate", notifyLocationChange);
  root.addEventListener("hashchange", notifyLocationChange);

  // A bfcache restore can land with expired settings or a browser-restored
  // scroll offset, so re-pin the captured position and re-evaluate state.
  root.addEventListener("pageshow", (event) => {
    if (!event.persisted) {
      return;
    }

    if (locked) {
      captureRootScroll();
    }

    applyState();
  });

  api.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "sync" || !changes[config.SETTINGS_KEY]) {
      return;
    }

    settingsChangedSinceInitialRead = true;
    settings = config.sanitizeSettings(changes[config.SETTINGS_KEY].newValue);
    applyState();
  });

  api.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || typeof message !== "object") {
      return false;
    }

    if (message.type === "anti-scroll-current-state") {
      sendResponse({
        ok: true,
        match: resolveCurrentMatch(),
        locked,
      });
      return false;
    }

    if (message.type === "anti-scroll-location-change") {
      notifyLocationChange();
      return false;
    }

    return false;
  });

  requestMainLockToken();

  // One delayed retry covers injection-order edges where the main-world page
  // lock missed the first request. Duplicate requests are safe: page-lock
  // ignores anything after its channel is claimed.
  root.setTimeout(() => {
    if (!mainLockToken) {
      requestMainLockToken();
    }
  }, 300);

  holdFeedUntilSettings();
  watchFollowingTab();
  if (site?.id === "bluesky") {
    // its tabs only change classes, so bring the notice along after a click
    document.addEventListener("click", () => root.setTimeout(() => {
      if (shieldMatch?.feeds?.length) insertFeedPlaceholder(Array.from(surfaceTargets));
    }, 0));
  }

  storageGet(api.storage.sync, {
    [config.SETTINGS_KEY]: config.DEFAULT_SETTINGS,
  }).then((stored) => {
    if (settingsChangedSinceInitialRead) {
      return;
    }
    settings = config.sanitizeSettings(stored[config.SETTINGS_KEY]);
    applyState();
  }).catch(releaseHeldFeed);
})(globalThis);

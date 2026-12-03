(function startShortVideoGuard(root) {
  "use strict";

  const api = root.browser ?? root.chrome;
  if (root.top !== root || !api?.runtime?.sendMessage) {
    return;
  }

  const TICK_MS = 1000;
  const REPORT_EVERY_MS = 15 * 1000;
  // swiping within this window counts as actively watching the feed
  const ACTIVE_WINDOW_MS = 20 * 1000;
  const SHORT_VIDEOS_FOR_FEED = 3;
  const SCROLL_KEYS = new Set(["ArrowDown", "ArrowUp", "PageDown", "PageUp"]);
  // keys that move the page without arrows, including site shortcuts like j and k
  const PAGE_KEYS = new Set([...SCROLL_KEYS, " ", "Home", "End", "j", "k"]);
  const GREY_ATTRIBUTE = "data-anti-scroll-grey";
  const OPEN_ATTRIBUTE = "data-anti-scroll-card";

  const CHECKIN_TEXT = [
    ["Still on purpose?", (m) => `You've been swiping through videos here for about ${m} min.`],
    ["Quick check-in", (m) => `${m} min of short videos. Still getting something out of this?`],
    ["Time check", (m) => `About ${m} min of video feed so far. Is this what you meant to do?`],
    ["Worth it?", (m) => `${m} min in. Done, or is there something you're after?`],
  ];

  let isFeed = false;
  // "short", "feed" or null, see lockFor in the background
  let lock = null;
  let lockHref = null;
  let lockScrollY = 0;
  let lastInputAt = 0;
  let lastActivityAt = 0;
  let lastTickAt = Date.now();
  let lastHref = location.href;
  let unreportedMs = 0;
  let cardOpen = false;
  const seenVideoSources = new WeakMap();
  let shortVideoCount = 0;

  function isEditable(target) {
    return (
      target instanceof Element &&
      (target.isContentEditable || Boolean(target.closest("input, textarea, select")))
    );
  }

  // the page itself, a snapping scroller or one taking up most of the screen is
  // the feed, while side scrollers like comments or a chat list stay usable
  function scrollsTheFeed(target) {
    for (
      let element = target instanceof Element ? target : null;
      element && element !== document.body && element !== document.documentElement;
      element = element.parentElement
    ) {
      const style = getComputedStyle(element);
      if (/(auto|scroll)/.test(style.overflowY) && element.scrollHeight > element.clientHeight + 1) {
        const snaps = style.scrollSnapType !== "none" && style.scrollSnapType !== "";
        const rect = element.getBoundingClientRect();
        return (
          snaps || (rect.width >= root.innerWidth * 0.5 && rect.height >= root.innerHeight * 0.6)
        );
      }
    }
    return true;
  }

  function blockFeedScroll(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
    showLockCard();
  }

  // catches what the listeners can't, like dragging the scrollbar or a site's
  // own shortcut keys. scrolls the page does by itself just move the anchor
  function onPageScroll() {
    if (location.href !== lockHref) {
      return;
    }
    // smooth scrolling keeps going after the first undo, so keep undoing
    if ((cardOpen || Date.now() - lastInputAt < 1000) && Math.abs(root.scrollY - lockScrollY) > 2) {
      root.scrollTo({ left: root.scrollX, top: lockScrollY, behavior: "instant" });
      showLockCard();
    } else {
      lockScrollY = root.scrollY;
    }
  }

  function onWheel(event) {
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX) && scrollsTheFeed(event.target)) {
      blockFeedScroll(event);
    }
  }

  function onTouchMove(event) {
    if (scrollsTheFeed(event.target)) {
      blockFeedScroll(event);
    }
  }

  // a single short keeps space for play and pause, a frozen feed blocks every
  // key that would move it
  function onKeyDown(event) {
    const keys = lock === "feed" ? PAGE_KEYS : SCROLL_KEYS;
    if (keys.has(event.key) && !isEditable(event.target)) {
      blockFeedScroll(event);
    }
  }

  // blocking listeners can't be passive, which slows scrolling, so they only
  // exist while something is locked
  function setLock(kind) {
    if (kind && location.href !== lockHref) {
      lockHref = location.href;
      lockScrollY = root.scrollY;
    }
    if (Boolean(kind) !== Boolean(lock)) {
      const method = kind ? "addEventListener" : "removeEventListener";
      root[method]("wheel", onWheel, { capture: true, passive: false });
      root[method]("touchmove", onTouchMove, { capture: true, passive: false });
      root[method]("keydown", onKeyDown, { capture: true });
      root[method]("scroll", onPageScroll, { passive: true });
    }
    lock = kind;
    if (!kind) {
      lockHref = null;
    }
  }

  // short-video feeds on any site: big playing videos that change as you swipe
  function checkShortVideos(now) {
    if (now - lastActivityAt > 1500) {
      return;
    }
    for (const video of document.getElementsByTagName("video")) {
      if (video.paused || !video.currentSrc) {
        continue;
      }
      const rect = video.getBoundingClientRect();
      const tall = rect.height >= root.innerHeight * 0.6;
      const inView = rect.top > -root.innerHeight * 0.2 && rect.bottom < root.innerHeight * 1.2;
      if (tall && inView && seenVideoSources.get(video) !== video.currentSrc) {
        seenVideoSources.set(video, video.currentSrc);
        shortVideoCount += 1;
      }
    }
  }

  function tick() {
    const now = Date.now();
    const elapsed = Math.min(now - lastTickAt, 5 * TICK_MS);
    lastTickAt = now;

    // in-app navigation can move between a single short and other pages
    if (location.href !== lastHref) {
      lastHref = location.href;
      void report();
    }

    if (!isFeed) {
      checkShortVideos(now);
      isFeed = shortVideoCount >= SHORT_VIDEOS_FOR_FEED;
    }

    const watching =
      isFeed &&
      !cardOpen &&
      document.visibilityState === "visible" &&
      now - lastActivityAt < ACTIVE_WINDOW_MS;
    if (watching) {
      unreportedMs += elapsed;
      if (unreportedMs >= REPORT_EVERY_MS) {
        void report();
      }
    }
  }

  async function send(message) {
    try {
      const reply = await api.runtime.sendMessage(message);
      return reply && !reply.error ? reply : null;
    } catch {
      // the extension was reloaded or removed, this page's copy is orphaned
      return null;
    }
  }

  async function report() {
    const ms = unreportedMs;
    unreportedMs = 0;
    const reply = await send({ type: "feed-time", ms });
    setLock(reply?.lock ?? null);
    if (!reply?.active) {
      setGrey(false);
      return;
    }
    // a site already in a feed session doesn't need to prove itself again after a reload
    isFeed ||= reply.tracking;
    setGrey(reply.level >= 2 || reply.due === 2);
    if (reply.due === 1 || reply.due === 2) {
      showCheckin(reply.due, reply.feedMinutes);
    }
  }

  function ensureStyle() {
    if (document.getElementById("anti-scroll-style")) {
      return;
    }
    const style = document.createElement("style");
    style.id = "anti-scroll-style";
    style.textContent = `
      html[${GREY_ATTRIBUTE}] body {
        filter: grayscale(1) !important;
        transition: filter 45s linear !important;
      }
      html[${OPEN_ATTRIBUTE}], html[${OPEN_ATTRIBUTE}] body {
        overflow: hidden !important;
      }
    `;
    (document.head ?? document.documentElement).append(style);
  }

  function setGrey(on) {
    if (on) {
      ensureStyle();
    }
    document.documentElement.toggleAttribute(GREY_ATTRIBUTE, on);
  }

  // one card shell for every prompt, isolated from page styles in a closed shadow root
  function openCard({ eyebrow, title, body, reasonLabel = null, actions }) {
    if (cardOpen) {
      return null;
    }
    cardOpen = true;
    ensureStyle();

    const host = document.createElement("div");
    host.style.cssText = "all: initial; position: fixed; inset: 0; z-index: 2147483647;";
    const shadow = host.attachShadow({ mode: "closed" });
    shadow.innerHTML = `
      <style>
        :host { all: initial; }
        .backdrop {
          --paper: #f6f1e8; --ink: #201c17; --soft: #645b4f; --hair: #d9cfbe; --ember: #bf4d28; --focus: #2c6b6f;
          --serif: "Fraunces", "Iowan Old Style", "Palatino Linotype", Georgia, serif;
          position: fixed; inset: 0; display: grid; place-items: center; padding: 24px;
          background: rgb(22 19 15 / 0.5);
          backdrop-filter: blur(3px);
          font: 400 15px/1.5 ui-sans-serif, system-ui, sans-serif;
          animation: fade 300ms ease-out both;
        }
        section {
          box-sizing: border-box; width: min(420px, 100%); padding: 28px 28px 24px;
          border-radius: 20px; background: var(--paper); color: var(--ink);
          box-shadow: 0 30px 80px -30px rgb(0 0 0 / 0.55);
          animation: rise 450ms cubic-bezier(0.22, 1, 0.36, 1) both;
        }
        .eyebrow {
          display: flex; align-items: center; gap: 8px; margin: 0 0 12px;
          font-size: 11px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: var(--soft);
        }
        .dot {
          width: 8px; height: 8px; border-radius: 50%; background: var(--ember);
          animation: breathe 4s ease-in-out infinite alternate;
        }
        h2 { margin: 0 0 8px; font: 420 28px/1.1 var(--serif); letter-spacing: -0.015em; }
        p { margin: 0 0 22px; color: var(--soft); }
        label { display: block; margin: 0 0 4px; font-weight: 700; }
        input {
          box-sizing: border-box; width: 100%; margin: 0 0 22px; padding: 6px 0 8px;
          border: 0; border-bottom: 1.5px solid var(--hair); border-radius: 0; background: transparent;
          font: italic 20px/1.3 var(--serif); color: inherit;
        }
        input:focus { outline: none; border-bottom-color: var(--ember); }
        .actions { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 16px; }
        button { font: inherit; font-weight: 700; cursor: pointer; }
        button.primary {
          flex: 1 0 100%; padding: 12px 18px; border: 0; border-radius: 999px; background: var(--ink); color: var(--paper);
        }
        button.quiet {
          padding: 10px 4px 2px; border: 0; background: none; color: var(--soft);
          text-decoration: underline; text-decoration-color: var(--hair); text-underline-offset: 5px;
        }
        button.quiet:hover { color: var(--ink); text-decoration-color: var(--ember); }
        button:disabled { opacity: 0.4; cursor: default; }
        button:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
        @keyframes fade { from { opacity: 0; } }
        @keyframes rise { from { opacity: 0; transform: translateY(14px) scale(0.98); } }
        @keyframes breathe { from { transform: scale(0.6); opacity: 0.6; } to { transform: scale(1.15); } }
        @media (prefers-color-scheme: dark) {
          .backdrop { --paper: #1f1b16; --ink: #eee6d8; --soft: #a99f8f; --hair: #3a332a; --ember: #e57a4f; --focus: #7cc1c4; }
        }
        @media (prefers-reduced-motion: reduce) {
          .backdrop, section, .dot { animation: none; }
        }
      </style>
      <div class="backdrop">
        <section role="dialog" aria-modal="true" aria-labelledby="title" aria-describedby="body">
          <p class="eyebrow"><span class="dot"></span><span id="eyebrow"></span></p>
          <h2 id="title"></h2>
          <p id="body"></p>
          <form>
            <div class="reason" hidden>
              <label for="reason"></label>
              <input id="reason" autocomplete="off" maxlength="120">
            </div>
            <div class="actions"></div>
          </form>
        </section>
      </div>
    `;

    shadow.getElementById("eyebrow").textContent = eyebrow;
    shadow.getElementById("title").textContent = title;
    shadow.getElementById("body").textContent = body;
    const form = shadow.querySelector("form");
    const reason = shadow.getElementById("reason");

    const close = () => {
      host.remove();
      document.documentElement.removeAttribute(OPEN_ATTRIBUTE);
      cardOpen = false;
    };

    const buttons = actions.map(({ label, kind, submit = false, onClick }) => {
      const button = document.createElement("button");
      button.type = submit ? "submit" : "button";
      button.className = kind;
      button.textContent = label;
      if (!submit) {
        button.addEventListener("click", () => onClick({ close, buttons }));
      }
      return button;
    });
    shadow.querySelector(".actions").append(...buttons);

    const submitAction = actions.find((action) => action.submit);
    const submitButton = buttons[actions.indexOf(submitAction)];
    if (reasonLabel) {
      // a typed answer is harder to dismiss on autopilot than a button
      shadow.querySelector(".reason").hidden = false;
      shadow.querySelector("label").textContent = reasonLabel;
      submitButton.disabled = true;
      reason.addEventListener("input", () => {
        submitButton.disabled = reason.value.trim().length < 3;
      });
    }
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (submitAction && !submitButton.disabled) {
        submitAction.onClick({ close, buttons });
      }
    });

    document.documentElement.setAttribute(OPEN_ATTRIBUTE, "");
    document.documentElement.append(host);
    (reasonLabel ? reason : buttons[0]).focus();
    return { close };
  }

  function disableAll(buttons) {
    for (const button of buttons) {
      button.disabled = true;
    }
  }

  function showCheckin(level, minutes) {
    async function answer(outcome, { close, buttons }) {
      disableAll(buttons);
      const reply = await send({ type: "checkpoint-resolve", outcome });
      if (outcome === "continue" || !reply) {
        close();
        setGrey((reply?.level ?? 0) >= 2);
      }
    }

    const [title, text] =
      level >= 2
        ? [
            "Still here?",
            () =>
              `That's about ${minutes} min. To keep going, say what you're still after. The page fades to grey from here.`,
          ]
        : CHECKIN_TEXT[Math.floor(Math.random() * CHECKIN_TEXT.length)];

    openCard({
      eyebrow: `Check-in · ${minutes} min`,
      title,
      body: text(minutes),
      reasonLabel: level >= 2 ? "What are you still looking for?" : null,
      actions: [
        { label: "I'm done", kind: "primary", onClick: (card) => answer("leave", card) },
        { label: "Keep going", kind: "quiet", submit: true, onClick: (card) => answer("continue", card) },
      ],
    });
  }

  function lockText(expired, intent) {
    if (expired) {
      return {
        eyebrow: "Time's up",
        title: "That's the time you set.",
        body: intent
          ? `You came for “${intent}”. Did you get it? The feed is paused again.`
          : "The feed is paused again.",
        stay: "Stay here",
        pass: "Take another pass",
      };
    }
    if (lock === "feed") {
      return {
        eyebrow: "Feed paused",
        title: "The feed's on hold.",
        body: "Everything else here still works. Scrolling the feed takes a pass.",
        stay: "Stay here",
        pass: "Take a pass",
      };
    }
    return {
      eyebrow: "One at a time",
      title: "That's the one you opened.",
      body: "Watch it as long as you like. Scrolling on to the next one goes through the gate first.",
      stay: "Stay on this one",
      pass: "Scroll anyway",
    };
  }

  function showLockCard({ expired = false, intent = "" } = {}) {
    async function choose(choice, { close, buttons }) {
      disableAll(buttons);
      await send({ type: "lock-choice", choice });
      close();
    }

    const text = lockText(expired, intent);
    openCard({
      eyebrow: text.eyebrow,
      title: text.title,
      body: text.body,
      actions: [
        { label: "Leave", kind: "primary", onClick: (card) => choose("leave", card) },
        { label: text.stay, kind: "quiet", onClick: ({ close }) => close() },
        { label: text.pass, kind: "quiet", onClick: (card) => choose("gate", card) },
      ],
    });
  }

  const markActive = () => {
    lastActivityAt = Date.now();
  };
  // only input that scrolls on its own counts, so typing a message or
  // clicking a button that moves the page doesn't trip the freeze
  const markInput = (event) => {
    const scrolls =
      event.type === "keydown"
        ? PAGE_KEYS.has(event.key) && !isEditable(event.target)
        : event.type !== "pointerdown" || event.target === document.documentElement;
    if (scrolls) {
      lastInputAt = Date.now();
    }
  };
  for (const type of ["wheel", "touchmove", "keydown", "pointerdown"]) {
    root.addEventListener(type, markInput, { capture: true, passive: true });
  }
  for (const type of ["wheel", "touchmove", "scroll"]) {
    root.addEventListener(type, markActive, { capture: true, passive: true });
  }
  root.addEventListener("keydown", (event) => {
    if (SCROLL_KEYS.has(event.key)) {
      markActive();
    }
  }, { capture: true, passive: true });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && unreportedMs > 0) {
      void report();
    }
  });
  setInterval(tick, TICK_MS);

  // a pass ran out while this page was open, so freeze the feed right here
  api.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type !== "pass-ended") {
      return false;
    }
    void report().then(() => {
      if (lock) {
        showLockCard({ expired: true, intent: String(message.intent ?? "") });
      }
      sendResponse({ frozen: Boolean(lock) });
    });
    return true;
  });

  // learns whether this page is a single short, and picks up a check-in that
  // was still waiting when the page reloaded
  void report();
})(globalThis);

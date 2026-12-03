(function startGate(root) {
  "use strict";

  const api = root.browser ?? root.chrome;
  const AS = root.AntiScroll;
  const params = new URLSearchParams(location.search);
  const reason = params.get("reason");
  const target = AS.parseWebUrl(params.get("to") ?? "");
  const to = target?.href ?? null;
  const host = AS.normalizeHost(params.get("host") ?? target?.hostname ?? "");
  // worked out from `to` once settings load, so a gate opened by an older
  // version or before a settings change still knows what it's guarding
  let site = null;
  // matches the 8s breathe animation in gate.css, half in and half out
  const BREATH_HALF_SECONDS = 4;

  const $ = (id) => document.getElementById(id);
  let countdown = null;

  async function send(message) {
    const reply = await api.runtime.sendMessage(message);
    if (!reply || reply.error) {
      throw new Error(reply?.error ?? "no reply from Anti Scroll");
    }
    return reply;
  }

  function showError(error) {
    $("error").textContent = error.message;
    $("error").hidden = false;
  }

  function timeOf(ms) {
    return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function renderTally(stats) {
    const parts = [
      [stats.left, "walked away"],
      [stats.entered, "went in"],
    ];
    $("tally").replaceChildren(
      "Today ",
      ...parts.flatMap(([value, label], index) => {
        const number = document.createElement("strong");
        number.textContent = String(value);
        return [index ? " · " : "", number, ` ${label}`];
      }),
    );
  }

  function showMessage({ eyebrow = "", title, body = "", time = null, reenter = false }) {
    clearInterval(countdown);
    document.body.dataset.phase = "rest";
    $("view-gate").hidden = true;
    $("view-message").hidden = false;
    $("message-eyebrow").textContent = eyebrow;
    $("message-title").textContent = title;
    $("message-body").textContent = body;
    $("message-time").hidden = !time;
    $("message-time").textContent = time ?? "";
    $("reenter").hidden = !reenter;
    document.title = `${title} · Anti Scroll`;
    $("close-tab").focus();
  }

  function showLeft(state) {
    renderTally(state.stats);
    showMessage({
      eyebrow: "Walked away",
      title: "Good call.",
      body:
        state.stats.left === 1
          ? "That's the first one today."
          : `That's ${state.stats.left} times today. It adds up.`,
    });
  }

  function minuteChoices() {
    return AS.PASS_MINUTES.map((value, index) => {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "minutes";
      input.value = String(value);
      input.checked = index === 0;
      label.append(input, `${value} min`);
      return label;
    });
  }

  function showGate(state) {
    if (state.passes[site.id]) {
      location.replace(to);
      return;
    }

    renderTally(state.stats);
    $("view-message").hidden = true;
    $("view-gate").hidden = false;
    $("gate-form").hidden = true;
    $("enter").hidden = true;
    $("gate-site").textContent = site.label;
    $("minutes").replaceChildren(...minuteChoices());
    document.title = `${site.label} · Anti Scroll`;
    document.body.dataset.phase = "breathing";
    $("leave").focus();

    const total = state.gateWaitSeconds;
    let elapsed = 0;
    const ring = $("ring");
    const render = () => {
      const remaining = total - elapsed;
      ring.style.strokeDashoffset = String(100 * (1 - elapsed / total));
      $("gate-cue").textContent =
        Math.floor(elapsed / BREATH_HALF_SECONDS) % 2 === 0 ? "Breathe in…" : "and out.";
      $("gate-wait").textContent = `You can go in after ${remaining} s, or leave now.`;
    };

    render();
    clearInterval(countdown);
    countdown = setInterval(() => {
      elapsed += 1;
      render();
      if (elapsed >= total) {
        clearInterval(countdown);
        document.body.dataset.phase = "ready";
        $("gate-cue").textContent = "";
        $("gate-wait").textContent = "";
        $("gate-form").hidden = false;
        $("enter").hidden = false;
        $("intent").focus();
      }
    }, 1000);
  }

  async function start() {
    const state = await send({ type: "get-state" });
    site = (to && AS.passSiteForUrl(to, state.settings)) ?? AS.getSite(params.get("site"));
    const cooldownUntil = host ? AS.cooldownFor(state.cooldowns, host) : null;
    const name = site?.label ?? host;
    renderTally(state.stats);

    if (cooldownUntil) {
      showMessage({
        eyebrow: name,
        title: "Closed for now.",
        time: timeOf(cooldownUntil),
        body: "You reached your last check-in. It opens again then.",
      });
    } else if (reason === "left") {
      showLeft(state);
    } else if (reason === "expired" && to) {
      const intent = AS.sanitizeIntent(params.get("intent"));
      showMessage({
        eyebrow: name,
        title: "Time's up.",
        body: intent ? `You came for “${intent}”. Did you get it?` : "That's the time you set.",
        reenter: Boolean(site),
      });
    } else if (reason === "gate" && to) {
      // nothing guards this link any more, so there's nothing to wait for
      if (site && AS.passSiteForUrl(to, state.settings)) {
        showGate(state);
      } else {
        location.replace(to);
      }
    } else {
      showMessage({
        title: "Nothing here.",
        body: "Anti Scroll opens this page itself when it needs to. You can close it.",
      });
    }
  }

  $("gate-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const intent = AS.sanitizeIntent($("intent").value);
    if (!intent) {
      $("intent").focus();
      return;
    }
    const minutes = Number(new FormData($("gate-form")).get("minutes"));
    try {
      await send({ type: "grant-pass", site: site.id, minutes, intent });
      location.replace(to);
    } catch (error) {
      showError(error);
    }
  });

  $("leave").addEventListener("click", async () => {
    try {
      showLeft(await send({ type: "left" }));
    } catch (error) {
      showError(error);
    }
  });

  $("reenter").addEventListener("click", async () => {
    try {
      showGate(await send({ type: "get-state" }));
    } catch (error) {
      showError(error);
    }
  });

  $("close-tab").addEventListener("click", () => {
    send({ type: "close-tab" }).catch(showError);
  });

  start().catch(showError);
})(globalThis);

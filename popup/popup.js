(function startPopup(root) {
  "use strict";

  const api = root.browser ?? root.chrome;
  const AS = root.AntiScroll;
  const $ = (id) => document.getElementById(id);
  let currentHost = null;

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

  function dayAndTime(ms) {
    const today = new Date(ms).toDateString() === new Date().toDateString();
    return `${today ? "today" : "tomorrow"} ${timeOf(ms)}`;
  }

  const BLOCK_STYLES = {
    freeze: ["Freeze the feed", "The app works as normal, only the feed won't scroll."],
    gate: ["Gate first", "A short pause page before the feed loads at all."],
  };

  function describeChange(change) {
    switch (change.type) {
      case "enabled":
        return change.value ? "Turn Anti Scroll on" : "Turn Anti Scroll off";
      case "site":
        return `${change.value ? "Gate" : "Stop gating"} ${AS.getSite(change.id)?.label ?? change.id}`;
      case "blockStyle":
        return BLOCK_STYLES[change.value]?.[0] ?? "Change how feeds are blocked";
      case "detectEverywhere":
        return change.value ? "Catch video feeds everywhere" : "Stop catching video feeds";
      case "checkpointMinutes":
        return `First check-in after ${change.value} min`;
      case "ignoreHost":
        return `${change.value ? "Skip" : "Check"} ${change.host}`;
      default:
        return "Change a setting";
    }
  }

  function item(text, buttonLabel, onClick) {
    const li = document.createElement("li");
    li.className = "item";
    const span = document.createElement("span");
    span.textContent = text;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "button-quiet";
    button.textContent = buttonLabel;
    button.addEventListener("click", onClick);
    li.append(span, button);
    return li;
  }

  function render(state) {
    const { settings, stats, passes, pending } = state;
    $("error").hidden = true;

    $("enabled").checked = settings.enabled;
    $("enabled-label").textContent = settings.enabled ? "On" : "Off";
    $("stat-left").textContent = String(stats.left);
    $("stat-entered").textContent = String(stats.entered);
    $("stat-checkpoints").textContent = String(stats.checkpoints);

    const passItems = Object.entries(passes).map(([id, pass]) =>
      item(`${AS.getSite(id)?.label ?? id} until ${timeOf(pass.until)}`, "End now", () =>
        act({ type: "end-pass", site: id }),
      ),
    );
    $("passes").replaceChildren(...passItems);
    $("passes-section").hidden = passItems.length === 0;

    $("current").hidden = !currentHost;
    if (currentHost) {
      $("current-host").textContent = currentHost;
      $("ignore-current").checked = AS.isIgnored(settings, currentHost);
    }

    const chip = (site) => {
      const li = document.createElement("li");
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = settings.sites[site.id];
      input.addEventListener("change", () =>
        change({ type: "site", id: site.id, value: input.checked }),
      );
      label.append(input, site.label);
      li.append(label);
      return li;
    };
    $("short-sites").replaceChildren(...AS.SITES.filter((site) => site.group === "short").map(chip));
    $("feed-sites").replaceChildren(...AS.SITES.filter((site) => site.group !== "short").map(chip));

    $("block-style").replaceChildren(
      ...AS.BLOCK_STYLES.map((style) => {
        const label = document.createElement("label");
        const input = document.createElement("input");
        input.type = "radio";
        input.name = "block-style";
        input.value = style;
        input.checked = style === settings.blockStyle;
        input.addEventListener("change", () => change({ type: "blockStyle", value: style }));
        label.append(input, BLOCK_STYLES[style][0]);
        return label;
      }),
    );
    $("block-style-hint").textContent = BLOCK_STYLES[settings.blockStyle][1];

    $("detect").checked = settings.detectEverywhere;
    $("checkpoint").replaceChildren(
      ...AS.CHECKPOINT_MINUTES.map((minutes) => {
        const label = document.createElement("label");
        const input = document.createElement("input");
        input.type = "radio";
        input.name = "checkpoint";
        input.value = String(minutes);
        input.checked = minutes === settings.checkpointMinutes;
        input.addEventListener("change", () => change({ type: "checkpointMinutes", value: minutes }));
        label.append(input, `${minutes}m`);
        return label;
      }),
    );

    $("pending").replaceChildren(
      ...pending.map((entry) =>
        item(`${describeChange(entry.change)}, ${dayAndTime(entry.applyAt)}`, "Cancel", () =>
          act({ type: "cancel-pending", id: entry.id }),
        ),
      ),
    );
    $("pending-section").hidden = pending.length === 0;
  }

  // the background decides whether a change applies now or waits, so the
  // popup always re-renders from what it sends back
  async function act(message) {
    try {
      render(await send(message));
    } catch (error) {
      showError(error);
    }
  }

  function change(value) {
    return act({ type: "change", change: value });
  }

  $("enabled").addEventListener("change", (event) =>
    change({ type: "enabled", value: event.target.checked }),
  );
  $("detect").addEventListener("change", (event) =>
    change({ type: "detectEverywhere", value: event.target.checked }),
  );
  $("ignore-current").addEventListener("change", (event) =>
    change({ type: "ignoreHost", host: currentHost, value: event.target.checked }),
  );

  async function start() {
    const [tab] = await api.tabs.query({ active: true, currentWindow: true });
    const url = AS.parseWebUrl(tab?.url ?? "");
    currentHost = url ? AS.normalizeHost(url.hostname) : null;
    await act({ type: "get-state" });
  }

  start().catch(showError);
})(globalThis);

// notify.js — the Settings button in the header and its panel (units + notifications). Requires
// common.js and notify-core.js. Built for Chrome (and other Chromium browsers).
//
// While any Nerd Map tab is open, alerts are checked every ~10 minutes (all tabs share
// one schedule through IndexedDB). If the site is installed as an app, Chrome's
// periodic background sync also runs the checks from sw.js when no tab is open.

(function () {
  // Inside the store app (Capacitor), the app's native.js provides window.NerdNative,
  // which shows alerts as native notifications. On the website it's undefined.
  const native = window.NerdNative?.notifications || null;
  const supported = native ? true : "Notification" in window && "serviceWorker" in navigator && "indexedDB" in window;
  const permission = () => (native ? native.permission() : Notification.permission);
  const requestPermission = () => (native ? native.request() : Notification.requestPermission());
  const PERIODIC_TAG = "nerdmap-alerts";
  const DEFAULT_ON = ["weather", "severe", "seismic", "wildfires"];

  const DIST = METRIC ? "km" : "mi";
  const TEMP = METRIC ? "°C" : "°F";

  // Each alert type: label, what it does, and its options.
  const TYPES = [
    {
      key: "weather",
      icon: "cloud-sun",
      label: "Weather",
      about: "Rain or snow likely in the next 12 hours, plus optional cold and heat warnings for tomorrow.",
      options: [
        { key: "rainChance", label: "Rain or snow chance at least", type: "select", values: [50, 60, 70, 80, 90], suffix: "%" },
        { key: "coldOn", label: `Warn if tomorrow's low is at or below`, type: "check", pair: "cold", suffix: TEMP },
        { key: "heatOn", label: `Warn if tomorrow's high is at or above`, type: "check", pair: "heat", suffix: TEMP },
      ],
    },
    {
      key: "severe",
      icon: "alert",
      label: "Severe weather",
      about: "National Weather Service alerts issued for your location (US only), including tsunami alerts on the coast.",
      options: [
        {
          key: "level",
          label: "Alert me about",
          type: "select",
          values: [
            ["warning", "Warnings only"],
            ["watch", "Warnings and watches"],
            ["all", "Everything, including advisories"],
          ],
        },
      ],
    },
    {
      key: "seismic",
      icon: "activity",
      label: "Earthquakes",
      about: "Earthquakes near you, worldwide.",
      options: [
        { key: "minMag", label: "Magnitude at least", type: "select", values: [2.5, 3, 4, 5, 6] },
        { key: "radius", label: "Within", type: "select", values: METRIC ? [100, 250, 400, 800, 1600] : [50, 150, 250, 500, 1000], suffix: DIST },
      ],
    },
    {
      key: "wildfires",
      icon: "flame",
      label: "Wildfires",
      about: "Active wildfire perimeters near you (US only).",
      options: [{ key: "radius", label: "Within", type: "select", values: METRIC ? [15, 40, 80, 160, 300] : [10, 25, 50, 100, 200], suffix: DIST }],
    },
    {
      key: "air",
      icon: "wind",
      label: "Air quality",
      about: "When the US Air Quality Index reaches a level you choose, now or in the next 12 hours.",
      options: [
        {
          key: "aqi",
          label: "When AQI reaches",
          type: "select",
          values: [
            [51, "51 · Moderate"],
            [101, "101 · Unhealthy for sensitive groups"],
            [151, "151 · Unhealthy"],
            [201, "201 · Very unhealthy"],
          ],
        },
      ],
    },
    {
      key: "floods",
      icon: "droplets",
      label: "River flooding",
      about: "NWS river gauges near you that rise above flood stage (US only).",
      options: [{ key: "radius", label: "Within", type: "select", values: METRIC ? [15, 40, 80, 160] : [10, 25, 50, 100], suffix: DIST }],
    },
    {
      key: "aurora",
      icon: "sun",
      label: "Aurora",
      about: "Geomagnetic storms forecast in the next 24 hours. Kp 5 can reach the northern US and Europe; Kp 7 and up much further south.",
      options: [{ key: "kp", label: "Kp index at least", type: "select", values: [4, 5, 6, 7, 8] }],
    },
    {
      key: "volcano",
      icon: "mountain",
      label: "Volcanoes",
      about: "US volcanoes near you raised to advisory, watch or warning.",
      options: [{ key: "radius", label: "Within", type: "select", values: METRIC ? [300, 800, 1600, 4000] : [200, 500, 1000, 2500], suffix: DIST }],
    },
  ];

  let settings = null;
  let dialog = null;
  let justEnabled = false;
  let timer = null;

  // Check now, then every minute; run() itself skips until ~10 minutes have passed.
  function startSchedule() {
    if (timer) return;
    runChecks();
    timer = setInterval(runChecks, 60 * 1000);
  }

  // ------------------------------------------------------------------------
  // Showing notifications (through the service worker, as Chrome prefers)
  // ------------------------------------------------------------------------
  async function show(n) {
    if (native) return native.show(n);
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification(n.title, {
      body: n.body,
      tag: n.tag,
      icon: "icon-192.png",
      badge: "icon-192.png",
      data: { url: n.url },
    });
  }

  async function syncLocation() {
    const loc = loadSavedLocation();
    if (loc) await NerdNotify.setLocation({ latitude: loc.latitude, longitude: loc.longitude, name: loc.name });
    return loc;
  }

  async function runChecks(force = false) {
    if (!settings?.enabled || permission() !== "granted") return null;
    await syncLocation();
    try {
      return await NerdNotify.run(show, { force });
    } catch (e) {
      console.error("Notification check failed:", e);
      return { errors: [e.message] };
    }
  }

  async function registerPeriodicSync() {
    if (native) return "app";
    try {
      const reg = await navigator.serviceWorker.ready;
      if (!("periodicSync" in reg)) return "unsupported";
      const perm = await navigator.permissions.query({ name: "periodic-background-sync" });
      if (perm.state !== "granted") return "not-installed";
      await reg.periodicSync.register(PERIODIC_TAG, { minInterval: 60 * 60 * 1000 });
      return "on";
    } catch {
      return "unsupported";
    }
  }

  // ------------------------------------------------------------------------
  // Header button
  // ------------------------------------------------------------------------
  function updateButton() {
    const button = $("btnNotify");
    if (!button) return;
    const on = supported && settings?.enabled && permission() === "granted";
    button.classList.toggle("is-on", Boolean(on));
    button.setAttribute("aria-label", on ? "Settings (notifications on)" : "Settings");
    button.title = on ? "Settings · notifications on" : "Settings";
  }

  function addButton() {
    const login = document.querySelector(".login-btn");
    if (!login || $("btnNotify")) return;
    const places = document.querySelector(".places-btn"); // the bell sits just left of My Places
    const button = document.createElement("button");
    button.type = "button";
    button.id = "btnNotify";
    button.className = "btn btn-secondary notify-btn";
    button.innerHTML = icon("settings");
    button.addEventListener("click", openDialog);
    (places || login).before(button);
  }

  // ------------------------------------------------------------------------
  // Settings panel
  // ------------------------------------------------------------------------
  function optionHtml(type, opt) {
    const t = settings.types[type.key];
    const id = `n-${type.key}-${opt.key}`;
    const select = (key, values, selId) =>
      `<select id="${selId}" data-type="${type.key}" data-key="${key}">${values
        .map((v) => {
          const [value, label] = Array.isArray(v) ? v : [v, `${v}${opt.suffix && opt.type === "select" ? ` ${opt.suffix}` : ""}`];
          return `<option value="${value}" ${String(t[key]) === String(value) ? "selected" : ""}>${escapeHtml(label)}</option>`;
        })
        .join("")}</select>`;

    if (opt.type === "select") {
      return `<label class="notify-option" for="${id}"><span>${escapeHtml(opt.label)}</span>${select(opt.key, opt.values, id)}</label>`;
    }
    // A checkbox with a number beside it (cold / heat).
    return `<div class="notify-option">
      <label class="switch"><input type="checkbox" id="${id}" data-type="${type.key}" data-key="${opt.key}" ${t[opt.key] ? "checked" : ""}> ${escapeHtml(opt.label)}</label>
      <span class="notify-number"><input type="number" step="1" data-type="${type.key}" data-key="${opt.pair}" value="${t[opt.pair]}" aria-label="${escapeHtml(opt.label)}"> ${opt.suffix}</span>
    </div>`;
  }

  function typeHtml(type) {
    const t = settings.types[type.key];
    return `
      <fieldset class="notify-type ${t.on ? "is-on" : ""}" data-type="${type.key}">
        <legend class="visually-hidden">${escapeHtml(type.label)}</legend>
        <label class="notify-type-head">
          <span class="notify-type-icon">${icon(type.icon)}</span>
          <span><span class="list-title">${escapeHtml(type.label)}</span><span class="list-meta">${escapeHtml(type.about)}</span></span>
          <span class="switch"><input type="checkbox" data-type="${type.key}" data-key="on" ${t.on ? "checked" : ""} aria-label="${escapeHtml(type.label)} alerts"></span>
        </label>
        <div class="notify-options" ${t.on ? "" : "hidden"}>${type.options.map((o) => optionHtml(type, o)).join("")}</div>
      </fieldset>`;
  }

  function statusHtml(state, periodic) {
    const loc = loadSavedLocation();
    const where = loc ? escapeHtml(loc.name || `${loc.latitude.toFixed(2)}, ${loc.longitude.toFixed(2)}`) : null;
    const last = state?.lastRun ? formatRelative(state.lastRun) : "not yet";
    const bg = native
      ? "Alerts are checked every 10 minutes while the app is open, and again whenever you come back to it."
      : periodic === "on"
        ? "Installed app: Chrome also checks when the site is closed (a few times a day, Chrome decides when)."
        : "Checks run every 10 minutes while a Nerd Map tab is open. Install the site as an app (⋮ menu → Install) to also get checks when it's closed.";
    return `
      <p class="notify-where">${icon("map-pin")}<span>${where ? `Alerts for <strong>${where}</strong>. Pick a different place on any page to change it.` : "<strong>Choose a location on any page first</strong>: alerts are for your saved location."}</span></p>
      <p class="panel-sub">${bg} Last check: ${last}.${state?.lastErrors?.length ? ` Some sources didn't respond (${escapeHtml(state.lastErrors.map((e) => e.split(":")[0]).join(", "))}).` : ""}</p>`;
  }

  async function render() {
    const body = dialog.querySelector(".notify-body");
    const perm = permission();

    if (!supported) {
      body.innerHTML = `<p class="lede">Notifications aren't available in this browser yet.</p><p class="panel-sub">For now they work in Google Chrome (and other Chromium browsers such as Edge) on desktop and Android.</p>`;
      return;
    }
    if (perm === "denied") {
      body.innerHTML = native
        ? `<p class="lede">Notifications are turned off for The Nerd Map.</p>
        <p class="panel-sub">To allow them, open your phone's <strong>Settings</strong>, find <strong>The Nerd Map</strong>, turn on <strong>Notifications</strong>, then come back to the app.</p>`
        : `<p class="lede">Notifications are blocked for this site.</p>
        <p class="panel-sub">To allow them, click the icon at the left of Chrome's address bar, open <strong>Site settings</strong>, set <strong>Notifications</strong> to <strong>Allow</strong>, then reload the page.</p>`;
      return;
    }
    if (perm !== "granted" || !settings.enabled) {
      body.innerHTML = `
        <p class="lede">Get alerts for the place you care about.</p>
        <p class="panel-sub">Turning notifications on starts with <strong>weather, severe weather, earthquakes and wildfires</strong>. You can then choose exactly which alerts you get and when, including air quality, river flooding, aurora and volcanoes.</p>
        ${statusHtml(await NerdNotify.getState(), null)}
        <div class="notify-actions"><button type="button" class="btn btn-primary" data-action="enable">${icon("bell")}Turn on notifications</button></div>`;
      return;
    }

    const [state, periodic] = await Promise.all([NerdNotify.getState(), registerPeriodicSync()]);
    body.innerHTML = `
      ${
        justEnabled
          ? `<div class="callout notify-welcome">${icon("star")}<p><strong>Notifications are on</strong> for weather, severe weather, earthquakes and wildfires. Now make them yours: switch alerts on or off below, set your own thresholds, and add air quality, river flooding, aurora or volcano alerts.</p></div>`
          : ""
      }
      ${statusHtml(state, periodic)}
      <form class="notify-types">${TYPES.map(typeHtml).join("")}</form>
      <div class="notify-actions">
        <button type="button" class="btn btn-secondary" data-action="test">Send a test</button>
        <button type="button" class="btn btn-secondary" data-action="check">Check now</button>
        <button type="button" class="btn btn-ghost" data-action="disable">Turn off</button>
        <span class="notify-result status" role="status"></span>
      </div>`;
  }

  async function save() {
    settings.metric = METRIC;
    await NerdNotify.saveSettings(settings);
    updateButton();
  }

  function onInput(e) {
    const el = e.target;
    const { type, key } = el.dataset;
    if (!type || !key) return;
    const t = settings.types[type];
    if (el.type === "checkbox") t[key] = el.checked;
    else if (el.type === "number") t[key] = Number(el.value);
    else t[key] = isNaN(Number(el.value)) ? el.value : Number(el.value);

    if (key === "on") {
      const fieldset = el.closest(".notify-type");
      fieldset.classList.toggle("is-on", el.checked);
      fieldset.querySelector(".notify-options").hidden = !el.checked;
    }
    save();
  }

  // Ask Chrome for permission; on yes, start with the default alert set.
  async function enable() {
    localStorage.setItem(ASKED_KEY, "1");
    const result = await requestPermission();
    if (result !== "granted") return false;
    settings = NerdNotify.defaults(METRIC);
    for (const [key, t] of Object.entries(settings.types)) t.on = DEFAULT_ON.includes(key);
    settings.enabled = true;
    await save();
    justEnabled = true;
    startSchedule();
    return true;
  }

  // ------------------------------------------------------------------------
  // Auto-ask after about a minute of use
  // ------------------------------------------------------------------------
  // Time on the site is counted while a tab is visible and added up across pages.
  // Once it passes ASK_AFTER_MS, the next click or key press asks Chrome for
  // permission (Chrome hides prompts that aren't tied to a gesture). Asked once only.
  const ASKED_KEY = "nerdmap_notify_asked";
  const ACTIVE_KEY = "nerdmap_active_ms";
  const ASK_AFTER_MS = 60 * 1000;

  function scheduleAutoAsk() {
    if (permission() !== "default" || localStorage.getItem(ASKED_KEY)) return;
    let active = Number(localStorage.getItem(ACTIVE_KEY)) || 0;
    const tick = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      active += 5000;
      localStorage.setItem(ACTIVE_KEY, String(active));
      if (active < ASK_AFTER_MS) return;
      clearInterval(tick);
      const ask = async () => {
        removeEventListener("pointerup", ask, true);
        removeEventListener("keydown", ask, true);
        if (permission() !== "default" || localStorage.getItem(ASKED_KEY)) return;
        if (await enable()) openDialog(); // show the "customize your alerts" welcome
      };
      addEventListener("pointerup", ask, true);
      addEventListener("keydown", ask, true);
    }, 5000);
  }

  async function onAction(e) {
    const action = e.target.closest("[data-action]")?.dataset.action;
    if (!action) return;
    const result = dialog.querySelector(".notify-result");

    if (action === "enable") {
      await enable();
      await render();
    } else if (action === "disable") {
      settings.enabled = false;
      await save();
      if (!native) {
        try {
          const reg = await navigator.serviceWorker.ready;
          await reg.periodicSync?.unregister(PERIODIC_TAG);
        } catch {
          /* not registered */
        }
      }
      justEnabled = false;
      await render();
    } else if (action === "test") {
      await show({ tag: `test-${Date.now()}`, title: "The Nerd Map", body: "Notifications are working. You'll hear from us when something happens near you.", url: "index.html" });
      if (result) result.textContent = "Test sent.";
    } else if (action === "check") {
      if (result) result.textContent = "Checking…";
      const r = await runChecks(true);
      if (result) {
        result.textContent = !loadSavedLocation()
          ? "Choose a location first."
          : r?.shown
            ? `Sent ${r.shown} alert${r.shown === 1 ? "" : "s"}.`
            : "Nothing new right now.";
      }
    }
  }

  function buildDialog() {
    dialog = document.createElement("dialog");
    dialog.className = "notify-dialog panel";
    dialog.setAttribute("aria-labelledby", "settingsHeading");
    dialog.innerHTML = `
      <div class="panel-head">
        <h2 id="settingsHeading">${icon("settings")}Settings</h2>
        <button type="button" class="btn btn-icon btn-ghost" data-close aria-label="Close">${icon("close")}</button>
      </div>
      <section class="settings-section" aria-labelledby="unitsHeading">
        <h3 id="unitsHeading">${icon("ruler")}Units</h3>
        ${UNITS_TOGGLE_HTML}
        <p class="panel-sub">Applies to every page. The page reloads to switch.</p>
      </section>
      <section class="settings-section" aria-labelledby="notifyHeading">
        <h3 id="notifyHeading">${icon("bell")}Notifications</h3>
        <div class="notify-body"></div>
      </section>`;
    setupUnitsToggle(dialog);
    dialog.addEventListener("click", (e) => {
      if (e.target === dialog || e.target.closest("[data-close]")) dialog.close();
      else onAction(e);
    });
    dialog.addEventListener("change", onInput);
    dialog.addEventListener("close", () => (justEnabled = false));
    document.body.append(dialog);
  }

  async function openDialog() {
    if (!dialog) buildDialog();
    await render();
    dialog.showModal();
  }

  // ------------------------------------------------------------------------
  // Start
  // ------------------------------------------------------------------------
  document.addEventListener("DOMContentLoaded", async () => {
    await window.NerdNative?.ready; // the app reads its notification permission first
    addButton();
    if (!supported) return updateButton();
    try {
      settings = (await NerdNotify.loadSettings()) || NerdNotify.defaults(METRIC);
    } catch {
      settings = NerdNotify.defaults(METRIC);
    }
    updateButton();
    if (settings.enabled && permission() === "granted") startSchedule();
    else scheduleAutoAsk();
  });
})();

// notify-core.js — personalised alert checks, shared by the pages (notify.js) and the
// service worker (sw.js, for Chrome's periodic background sync). No DOM, no
// localStorage: settings, the location and what's already been sent live in IndexedDB
// so the service worker can read them too.
//
// NerdNotify.run(show) loads everything, asks each enabled check for alerts, drops
// ones already sent, and calls show({ tag, title, body, url }) for the rest.

(function (scope) {
  const DB_NAME = "nerdmap-notify";
  const STORE = "kv";
  const MIN_GAP_MS = 9 * 60 * 1000; // all tabs and the service worker share one ~10-minute rhythm
  const MAX_PER_RUN = 4; // more than this become one summary notification
  const SEEN_DAYS = 7;

  // ------------------------------------------------------------------------
  // Tiny IndexedDB key-value store
  // ------------------------------------------------------------------------
  function db() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function get(key) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const req = d.transaction(STORE).objectStore(STORE).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function set(key, value) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  // ------------------------------------------------------------------------
  // Settings
  // ------------------------------------------------------------------------
  // Thresholds are stored in the units the visitor picked (°F/°C, mi/km).
  function defaults(metric = false) {
    return {
      enabled: false,
      metric,
      types: {
        weather: { on: true, rainChance: 70, cold: metric ? -10 : 15, coldOn: false, heat: metric ? 35 : 95, heatOn: false },
        severe: { on: true, level: "watch" }, // "warning" | "watch" | "all"
        seismic: { on: true, minMag: 4, radius: metric ? 400 : 250 },
        wildfires: { on: true, radius: metric ? 80 : 50 },
        air: { on: false, aqi: 101 },
        floods: { on: false, radius: metric ? 40 : 25 },
        aurora: { on: false, kp: 5 },
        volcano: { on: false, radius: metric ? 800 : 500 },
      },
    };
  }

  async function loadSettings() {
    const saved = await get("settings");
    if (!saved) return null;
    const base = defaults(saved.metric);
    // Keep any new options added since the visitor saved.
    for (const [k, v] of Object.entries(saved.types || {})) base.types[k] = { ...base.types[k], ...v };
    return { ...base, ...saved, types: base.types };
  }

  // ------------------------------------------------------------------------
  // Helpers
  // ------------------------------------------------------------------------
  const toRad = (d) => (d * Math.PI) / 180;
  function miles(lat1, lon1, lat2, lon2) {
    const a = Math.sin(toRad(lat2 - lat1) / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(toRad(lon2 - lon1) / 2) ** 2;
    return 3958.8 * 2 * Math.asin(Math.sqrt(a));
  }
  const radiusMiles = (s, value) => (s.metric ? value / 1.609344 : value);
  const distText = (s, mi) => (s.metric ? `${Math.round(mi * 1.609344)} km` : `${Math.round(mi)} mi`);

  async function json(url, headers) {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
    return res.json();
  }

  // "2026-12-06T15:00" (location's local time) -> "3 PM"
  function hourLabel(local) {
    const h = Number(local.slice(11, 13));
    return `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`;
  }
  const dayKey = () => new Date().toISOString().slice(0, 10);
  const place = (loc) => (loc.name ? loc.name.split(",")[0] : "your location");

  // ------------------------------------------------------------------------
  // Checks: each returns [{ tag, title, body, url }]
  // ------------------------------------------------------------------------
  const CHECKS = {
    async weather(t, s, loc) {
      const params = new URLSearchParams({
        latitude: loc.latitude,
        longitude: loc.longitude,
        hourly: "precipitation_probability,snowfall,temperature_2m",
        daily: "temperature_2m_max,temperature_2m_min",
        forecast_hours: "12",
        forecast_days: "2",
        timezone: "auto",
        temperature_unit: s.metric ? "celsius" : "fahrenheit",
      });
      const d = await json(`https://api.open-meteo.com/v1/forecast?${params}`);
      const out = [];
      const h = d.hourly;
      const i = h.precipitation_probability.findIndex((p) => p != null && p >= t.rainChance);
      if (i !== -1) {
        const snow = h.snowfall.slice(i).some((v) => v > 0);
        const half = Number(h.time[i].slice(11, 13)) < 12 ? "am" : "pm";
        out.push({
          tag: `weather-precip-${h.time[i].slice(0, 10)}-${half}`,
          title: `${snow ? "Snow" : "Rain"} likely in ${place(loc)}`,
          body: `${h.precipitation_probability[i]}% chance from around ${hourLabel(h.time[i])}.`,
          url: "index.html",
        });
      }
      const unit = s.metric ? "°C" : "°F";
      const tomorrow = d.daily.time[1];
      if (t.coldOn && d.daily.temperature_2m_min[1] <= t.cold) {
        out.push({
          tag: `weather-cold-${tomorrow}`,
          title: `Cold night ahead in ${place(loc)}`,
          body: `Low of ${Math.round(d.daily.temperature_2m_min[1])}${unit} expected tomorrow.`,
          url: "index.html",
        });
      }
      if (t.heatOn && d.daily.temperature_2m_max[1] >= t.heat) {
        out.push({
          tag: `weather-heat-${tomorrow}`,
          title: `Hot day ahead in ${place(loc)}`,
          body: `High of ${Math.round(d.daily.temperature_2m_max[1])}${unit} expected tomorrow.`,
          url: "index.html",
        });
      }
      return out;
    },

    async severe(t, s, loc) {
      const d = await json(`https://api.weather.gov/alerts/active?point=${loc.latitude.toFixed(4)},${loc.longitude.toFixed(4)}`, {
        Accept: "application/geo+json",
      });
      const wanted = (event) =>
        /Warning|Emergency/i.test(event) || (t.level !== "warning" && /Watch/i.test(event)) || t.level === "all";
      return (d.features || [])
        .map((f) => f.properties)
        .filter((p) => wanted(p.event || ""))
        .map((p) => ({
          tag: `severe-${p.id}`,
          title: `${p.event} · ${place(loc)}`,
          body: p.headline || p.areaDesc || "",
          url: "severe.html",
        }));
    },

    async seismic(t, s, loc) {
      const d = await json("https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson");
      const limit = radiusMiles(s, t.radius);
      return d.features
        .filter((f) => f.properties.mag >= t.minMag)
        .map((f) => ({ f, mi: miles(loc.latitude, loc.longitude, f.geometry.coordinates[1], f.geometry.coordinates[0]) }))
        .filter(({ mi }) => mi <= limit)
        .map(({ f, mi }) => ({
          tag: `quake-${f.id}`,
          title: `M ${f.properties.mag.toFixed(1)} earthquake ${distText(s, mi)} away`,
          body: f.properties.place || "",
          url: "seismic.html",
        }));
    },

    async wildfires(t, s, loc) {
      const params = new URLSearchParams({
        where: "1=1",
        geometry: `${loc.longitude},${loc.latitude}`,
        geometryType: "esriGeometryPoint",
        inSR: "4326",
        distance: String(radiusMiles(s, t.radius)),
        units: "esriSRUnit_StatuteMile",
        spatialRel: "esriSpatialRelIntersects",
        outFields: "poly_IncidentName,poly_GISAcres,attr_PercentContained,attr_UniqueFireIdentifier,OBJECTID",
        returnGeometry: "false",
        f: "json",
      });
      const d = await json(
        `https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/WFIGS_Interagency_Perimeters_Current/FeatureServer/0/query?${params}`
      );
      return (d.features || []).map(({ attributes: a }) => {
        const acres = Number(a.poly_GISAcres) || 0;
        const size = s.metric ? `${Math.round(acres * 0.404686).toLocaleString()} ha` : `${Math.round(acres).toLocaleString()} acres`;
        return {
          tag: `fire-${a.attr_UniqueFireIdentifier || a.OBJECTID}`,
          title: `Wildfire within ${t.radius} ${s.metric ? "km" : "mi"}: ${a.poly_IncidentName || "Unnamed fire"}`,
          body: `${size}${a.attr_PercentContained != null ? `, ${Math.round(a.attr_PercentContained)}% contained` : ""}.`,
          url: "wildfires.html",
        };
      });
    },

    async air(t, s, loc) {
      const params = new URLSearchParams({
        latitude: loc.latitude,
        longitude: loc.longitude,
        current: "us_aqi",
        hourly: "us_aqi",
        forecast_hours: "12",
        timezone: "auto",
      });
      const d = await json(`https://air-quality-api.open-meteo.com/v1/air-quality?${params}`);
      const now = d.current?.us_aqi;
      const peakIdx = d.hourly.us_aqi.reduce((best, v, i, arr) => (v != null && v > (arr[best] ?? -1) ? i : best), 0);
      const peak = d.hourly.us_aqi[peakIdx];
      if (now >= t.aqi) {
        return [{ tag: `air-${dayKey()}`, title: `Air quality alert · ${place(loc)}`, body: `US AQI is ${Math.round(now)} right now.`, url: "air.html" }];
      }
      if (peak >= t.aqi) {
        return [
          {
            tag: `air-${dayKey()}`,
            title: `Air quality worsening · ${place(loc)}`,
            body: `US AQI expected to reach ${Math.round(peak)} around ${hourLabel(d.hourly.time[peakIdx])}.`,
            url: "air.html",
          },
        ];
      }
      return [];
    },

    async floods(t, s, loc) {
      const dLat = radiusMiles(s, t.radius) / 69;
      const dLon = dLat / Math.max(Math.cos(toRad(loc.latitude)), 0.2);
      const params = new URLSearchParams({
        where: "status IN ('minor','moderate','major')",
        geometry: `${loc.longitude - dLon},${loc.latitude - dLat},${loc.longitude + dLon},${loc.latitude + dLat}`,
        geometryType: "esriGeometryEnvelope",
        inSR: "4326",
        spatialRel: "esriSpatialRelIntersects",
        outFields: "gaugelid,status,location,waterbody,observed,units",
        returnGeometry: "false",
        f: "json",
      });
      const d = await json(`https://mapservices.weather.noaa.gov/eventdriven/rest/services/water/riv_gauges/MapServer/0/query?${params}`);
      return (d.features || []).map(({ attributes: g }) => ({
        tag: `flood-${g.gaugelid}-${g.status}-${dayKey()}`,
        title: `${g.status[0].toUpperCase()}${g.status.slice(1)} flooding: ${g.waterbody || "river"}`,
        body: `At ${g.location}: ${g.observed} ${g.units || ""}.`,
        url: "water.html",
      }));
    },

    async aurora(t) {
      const d = await json("https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json");
      const now = Date.now();
      const rows = (Array.isArray(d[0]) ? d.slice(1).map((r) => ({ time_tag: r[0], kp: Number(r[1]) })) : d).filter((r) => {
        const time = Date.parse(`${r.time_tag}Z`);
        return time >= now - 3 * 3600000 && time <= now + 24 * 3600000;
      });
      const peak = rows.reduce((best, r) => (Number(r.kp) > Number(best?.kp ?? -1) ? r : best), null);
      if (!peak || Number(peak.kp) < t.kp) return [];
      return [
        {
          tag: `aurora-${peak.time_tag.slice(0, 10)}`,
          title: `Aurora alert: Kp ${Number(peak.kp).toFixed(1)} forecast`,
          body: "Geomagnetic activity may bring the northern lights within view in the next 24 hours.",
          url: "aurora.html",
        },
      ];
    },

    async volcano(t, s, loc) {
      const base = "https://volcanoes.usgs.gov/hans-public/api/volcano";
      const elevated = await json(`${base}/getElevatedVolcanoes`);
      const limit = radiusMiles(s, t.radius);
      const out = [];
      for (const v of elevated) {
        const info = await json(`${base}/getVolcano/${v.vnum}`).catch(() => null);
        if (!info || !Number.isFinite(info.latitude)) continue;
        const mi = miles(loc.latitude, loc.longitude, info.latitude, info.longitude);
        if (mi > limit) continue;
        out.push({
          tag: `volcano-${v.notice_identifier || v.vnum}`,
          title: `${v.volcano_name} volcano: ${String(v.alert_level || v.color_code).toLowerCase()}`,
          body: `${distText(s, mi)} away. ${v.obs_fullname || "USGS"} raised its alert level.`,
          url: "seismic.html",
        });
      }
      return out;
    },
  };

  // ------------------------------------------------------------------------
  // Run all enabled checks
  // ------------------------------------------------------------------------
  // Web Locks keep two tabs (or a tab and the service worker) from checking at the
  // same moment and both sending the same alert.
  function run(show, options) {
    return scope.navigator?.locks
      ? scope.navigator.locks.request("nerdmap-notify-run", () => runChecks(show, options))
      : runChecks(show, options);
  }

  async function runChecks(show, { force = false } = {}) {
    const settings = await loadSettings();
    const location = await get("location");
    if (!settings?.enabled || !location) return { skipped: "off" };

    const state = (await get("state")) || { lastRun: 0, seen: {} };
    if (!force && Date.now() - state.lastRun < MIN_GAP_MS) return { skipped: "recent" };
    state.lastRun = Date.now();
    await set("state", state); // claim this run before the slow part, so other tabs skip

    const enabled = Object.entries(settings.types).filter(([key, t]) => t.on && CHECKS[key]);
    const results = await Promise.allSettled(enabled.map(([key, t]) => CHECKS[key](t, settings, location)));
    const errors = [];
    const fresh = [];
    results.forEach((r, i) => {
      if (r.status === "rejected") errors.push(`${enabled[i][0]}: ${r.reason?.message || r.reason}`);
      else for (const n of r.value) if (!state.seen[n.tag]) fresh.push(n);
    });

    const toShow =
      fresh.length > MAX_PER_RUN
        ? [
            ...fresh.slice(0, MAX_PER_RUN - 1),
            {
              tag: `summary-${Date.now()}`,
              title: `${fresh.length - MAX_PER_RUN + 1} more alerts`,
              body: fresh
                .slice(MAX_PER_RUN - 1)
                .map((n) => n.title)
                .join(" · "),
              url: "index.html",
            },
          ]
        : fresh;
    for (const n of toShow) await show(n);

    // Remember everything (including summarised ones); forget anything older than a week.
    const cutoff = Date.now() - SEEN_DAYS * 86400000;
    const latest = (await get("state")) || state;
    const seen = Object.fromEntries(Object.entries({ ...latest.seen, ...state.seen }).filter(([, at]) => at > cutoff));
    for (const n of fresh) seen[n.tag] = Date.now();
    await set("state", { ...latest, lastRun: state.lastRun, seen, lastErrors: errors, lastCount: fresh.length });
    return { shown: toShow.length, errors };
  }

  scope.NerdNotify = { defaults, loadSettings, saveSettings: (s) => set("settings", s), setLocation: (l) => set("location", l), getState: () => get("state"), run };
})(typeof self !== "undefined" ? self : window);

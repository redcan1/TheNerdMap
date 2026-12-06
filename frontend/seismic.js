// seismic.js — Seismic page: earthquakes, US volcanoes and tsunami alerts. Requires common.js.

let map;
let quakeLayer = null;
let userMarker = null;
let userLocation = null;
let allQuakes = []; // past 7 days, M2.5+
let showWeek = false;
let volcanoLayer = null;
let volcanoes = []; // US volcanoes with their current alert level
let tsunamiAlerts = [];

const DAY_MS = 24 * 60 * 60 * 1000;

// Depth classes (ordinal blue ramp: deeper = darker).
const DEPTH_CLASSES = [
  { max: 10, label: "0–10 km", color: "#86b6ef" },
  { max: 70, label: "10–70 km", color: "#3987e5" },
  { max: 300, label: "70–300 km", color: "#1c5cab" },
  { max: Infinity, label: "300+ km", color: "#0d366b" },
];

const depthColor = (km) => DEPTH_CLASSES.find((c) => km < c.max).color;
const magnitudeRadius = (mag) => Math.max(3, (mag - 1.5) * 3.2);

// ==========================================================================
// USGS earthquakes (FDSN event service)
// ==========================================================================
async function fetchEarthquakes(days) {
  const params = new URLSearchParams({
    format: "geojson",
    starttime: new Date(Date.now() - days * DAY_MS).toISOString(),
    minmagnitude: "2.5",
    orderby: "magnitude",
  });

  const res = await fetch(`https://earthquake.usgs.gov/fdsnws/event/1/query?${params}`);
  if (!res.ok) throw new Error(`USGS HTTP ${res.status}`);
  const data = await res.json();

  return data.features.map((f) => ({
    mag: Number(f.properties.mag) || 0,
    place: f.properties.place || "Unknown location",
    time: f.properties.time,
    url: f.properties.url,
    depth: Number(f.geometry.coordinates[2]) || 0,
    lat: f.geometry.coordinates[1],
    lon: f.geometry.coordinates[0],
  }));
}

function visibleQuakes() {
  const cutoff = Date.now() - (showWeek ? 7 : 1) * DAY_MS;
  return allQuakes.filter((q) => q.time >= cutoff); // already sorted strongest first
}

function quakePopup(q) {
  return (
    popupHtml(`M ${q.mag.toFixed(1)} · ${q.place}`, [
      ["Magnitude", q.mag.toFixed(1)],
      ["Depth", `${formatNumber(q.depth, 1)} km`],
      ["Time", new Date(q.time).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })],
      ["", formatRelative(q.time)],
    ]) + (q.url ? `<p style="margin-top:8px"><a href="${escapeHtml(q.url)}" target="_blank" rel="noopener">USGS event page ↗</a></p>` : "")
  );
}

// ==========================================================================
// Rendering
// ==========================================================================
function nearestQuake(quakes) {
  if (!userLocation) return null;
  let best = null;
  for (const q of quakes) {
    const miles = distanceMiles(userLocation.latitude, userLocation.longitude, q.lat, q.lon);
    if (!best || miles < best.miles) best = { quake: q, miles };
  }
  return best;
}

function renderMap(quakes) {
  quakeLayer?.remove();

  // Strongest drawn first so smaller quakes stay clickable on top.
  quakeLayer = L.layerGroup(
    quakes.map((q) => {
      const marker = L.circleMarker([q.lat, q.lon], {
        radius: magnitudeRadius(q.mag),
        fillColor: depthColor(q.depth),
        fillOpacity: 0.85,
        color: "#ffffff",
        weight: 1,
      }).bindPopup(quakePopup(q));
      q.marker = marker;
      return marker;
    })
  ).addTo(map);
}

function renderStats(quakes) {
  const dayCutoff = Date.now() - DAY_MS;
  const dayCount = allQuakes.filter((q) => q.time >= dayCutoff).length;
  const strongest = quakes[0];
  const nearest = nearestQuake(quakes);
  const period = showWeek ? "7 days" : "24 hours";

  setHtml(
    "quakeStats",
    `
    <div class="stat">
      <div class="stat-label">${icon("clock")}Past 24 hours</div>
      <div class="stat-value">${formatNumber(dayCount)}</div>
      <div class="stat-note">M2.5+ worldwide</div>
    </div>
    <div class="stat">
      <div class="stat-label">${icon("activity")}Past 7 days</div>
      <div class="stat-value">${formatNumber(allQuakes.length)}</div>
      <div class="stat-note">M2.5+ worldwide</div>
    </div>
    <div class="stat">
      <div class="stat-label">${icon("alert")}Strongest · ${period}</div>
      <div class="stat-value">${strongest ? `M ${strongest.mag.toFixed(1)}` : "—"}</div>
      <div class="stat-note">${strongest ? escapeHtml(strongest.place) : "—"}</div>
    </div>
    <div class="stat">
      <div class="stat-label">${icon("ruler")}Nearest to you</div>
      <div class="stat-value">${nearest ? formatNumber(toDistance(nearest.miles)) : "—"}<span class="stat-unit">${nearest ? UNIT.distance : ""}</span></div>
      <div class="stat-note">${nearest ? `M ${nearest.quake.mag.toFixed(1)} · ${escapeHtml(nearest.quake.place)}` : "Set a location to see"}</div>
    </div>
  `
  );
}

function renderList(quakes) {
  const list = $("quakeList");
  if (!list) return;

  setText("quakeListSub", `Past ${showWeek ? "7 days" : "24 hours"}, by magnitude`);

  if (quakes.length === 0) {
    list.innerHTML = emptyState("activity", "No M2.5+ earthquakes in this period.");
    return;
  }

  const ol = document.createElement("ol");
  ol.className = "list";
  ol.append(
    ...quakes.slice(0, 8).map((q) => {
      const li = document.createElement("li");
      li.innerHTML = `
        <button type="button" class="list-item">
          <span class="badge">${q.mag.toFixed(1)}</span>
          <span>
            <span class="list-title">${escapeHtml(q.place)}</span>
            <span class="list-meta">${formatRelative(q.time)} · ${formatNumber(q.depth, 0)} km deep</span>
          </span>
          <span class="swatch" style="background:${depthColor(q.depth)}" title="Depth ${formatNumber(q.depth, 0)} km"></span>
        </button>`;
      li.querySelector("button").addEventListener("click", () => {
        map.setView([q.lat, q.lon], 7);
        q.marker.openPopup();
      });
      return li;
    })
  );
  list.replaceChildren(ol);
}

function render() {
  const quakes = visibleQuakes();
  renderMap(quakes);
  renderStats(quakes);
  renderList(quakes);
  setText("eqStatus", `Showing ${formatNumber(quakes.length)} earthquakes · updated ${nowClock()}`);
}

function renderLegend() {
  setHtml(
    "depthLegend",
    DEPTH_CLASSES.map(
      (c) => `<div class="legend-row"><span class="swatch" style="background:${c.color}"></span>${c.label}</div>`
    ).join("") + `<p class="map-card-note">Circle size shows magnitude.</p>`
  );
  setHtml(
    "volcanoLegend",
    [...Object.values(VOLCANO_CODES), UNMONITORED]
      .map(
        (c) =>
          `<div class="legend-row"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M12 3 22 20H2Z" fill="${c.color}"/></svg>${c.label}</div>`
      )
      .join("")
  );
}

// ==========================================================================
// US volcanoes (USGS Volcano Hazards Program) and tsunami alerts (NWS)
// ==========================================================================
const VOLCANO_API = "https://volcanoes.usgs.gov/hans-public/api/volcano";

// Aviation colour codes, most serious last. Volcanoes with no monitoring status are grey.
const VOLCANO_CODES = {
  GREEN: { label: "Normal", color: "#34b44a", rank: 1 },
  YELLOW: { label: "Advisory", color: "#f2cc0c", rank: 2 },
  ORANGE: { label: "Watch", color: "#ff8a1f", rank: 3 },
  RED: { label: "Warning", color: "#e8352e", rank: 4 },
};
const UNMONITORED = { label: "No current status", color: "#a0a8b5", rank: 0 };
const volcanoStatus = (v) => VOLCANO_CODES[v.color_code] || UNMONITORED;

async function fetchVolcanoes() {
  const get = async (path) => {
    const res = await fetch(`${VOLCANO_API}/${path}`);
    if (!res.ok) throw new Error(`USGS volcanoes HTTP ${res.status}`);
    return res.json();
  };
  const [all, monitored] = await Promise.all([get("getUSVolcanoes"), get("getMonitoredVolcanoes")]);
  const status = new Map(monitored.map((m) => [m.vnum, m]));
  return all
    .filter((v) => Number.isFinite(v.latitude) && Number.isFinite(v.longitude))
    .map((v) => {
      const m = status.get(v.vnum) || {};
      return {
        name: v.volcano_name,
        region: v.region,
        lat: v.latitude,
        lon: v.longitude,
        elevation: v.elevation_meters,
        threat: v.nvews_threat,
        url: v.volcano_url,
        observatory: v.obs_fullname,
        color_code: m.color_code,
        alert_level: m.alert_level,
        noticeUrl: m.notice_url,
        sent: m.sent_unixtime ? m.sent_unixtime * 1000 : null,
      };
    })
    .sort((a, b) => volcanoStatus(a).rank - volcanoStatus(b).rank); // most serious drawn last (on top)
}

function volcanoPopup(v) {
  const st = volcanoStatus(v);
  const elevation = v.elevation != null ? (METRIC ? `${formatNumber(v.elevation)} m` : `${formatNumber(v.elevation * 3.28084)} ft`) : "—";
  const links = [
    v.noticeUrl ? `<a href="${escapeHtml(v.noticeUrl)}" target="_blank" rel="noopener">Latest notice ↗</a>` : "",
    v.url ? `<a href="${escapeHtml(v.url)}" target="_blank" rel="noopener">Volcano page ↗</a>` : "",
  ].filter(Boolean);
  return (
    popupHtml(v.name, [
      ["Status", v.alert_level ? `${st.label} (${v.color_code.toLowerCase()})` : st.label],
      ["Threat", v.threat || "—"],
      ["Elevation", elevation],
      ["Region", v.region || "—"],
      ["Updated", v.sent ? formatRelative(v.sent) : "—"],
    ]) + (links.length ? `<p style="margin-top:8px">${links.join(" · ")}</p>` : "")
  );
}

function renderVolcanoes() {
  volcanoLayer?.remove();
  volcanoLayer = L.layerGroup(
    volcanoes.map((v) => {
      const st = volcanoStatus(v);
      const size = st.rank >= 2 ? 22 : 15;
      const m = L.marker([v.lat, v.lon], {
        icon: L.divIcon({
          className: "volcano-icon",
          html: `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path d="M12 3 22 20H2Z" fill="${st.color}" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>`,
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        }),
        title: `${v.name} volcano`,
        zIndexOffset: st.rank * 100,
      }).bindPopup(volcanoPopup(v));
      v.marker = m;
      return m;
    })
  );
  if ($("toggleVolcanoes")?.checked) volcanoLayer.addTo(map);
}

async function fetchTsunamiAlerts() {
  const events = ["Tsunami Warning", "Tsunami Watch", "Tsunami Advisory"].map(encodeURIComponent).join(",");
  const res = await fetch(`https://api.weather.gov/alerts/active?event=${events}`, { headers: { Accept: "application/geo+json" } });
  if (!res.ok) throw new Error(`NWS HTTP ${res.status}`);
  const data = await res.json();
  return (data.features || []).map((f) => f.properties);
}

function renderHazards() {
  const box = $("hazardList");
  if (!box) return;

  const elevated = volcanoes.filter((v) => volcanoStatus(v).rank >= 2).reverse();
  const tsunamiHtml = tsunamiAlerts.length
    ? tsunamiAlerts
        .map(
          (a) => `
        <li><div class="list-item" style="cursor:default">
          <span class="badge" style="background:${/Warning/.test(a.event) ? "#e8352e" : /Watch/.test(a.event) ? "#ff8a1f" : "#f2cc0c"};color:#111">${icon("waves")}</span>
          <span>
            <span class="list-title">${escapeHtml(a.event)}</span>
            <span class="list-meta">${escapeHtml(a.areaDesc || "")}</span>
          </span>
        </div></li>`
        )
        .join("")
    : `<li><div class="list-item" style="cursor:default"><span class="badge">${icon("waves")}</span><span><span class="list-title">No tsunami alerts</span><span class="list-meta">No US tsunami warnings, watches or advisories are in effect.</span></span></div></li>`;

  const volcanoHtml = elevated.length
    ? elevated
        .map((v) => {
          const st = volcanoStatus(v);
          return `
        <li><button type="button" class="list-item" data-name="${escapeHtml(v.name)}">
          <span class="badge" style="background:${st.color};color:#111">${icon("mountain")}</span>
          <span>
            <span class="list-title">${escapeHtml(v.name)}</span>
            <span class="list-meta">${escapeHtml(st.label)} · ${escapeHtml(v.region || "")}${v.sent ? ` · ${formatRelative(v.sent)}` : ""}</span>
          </span>
        </button></li>`;
        })
        .join("")
    : `<li><div class="list-item" style="cursor:default"><span class="badge">${icon("mountain")}</span><span><span class="list-title">All monitored US volcanoes are at normal</span><span class="list-meta">None at advisory, watch or warning.</span></span></div></li>`;

  box.innerHTML = `<ol class="list">${tsunamiHtml}${volcanoHtml}</ol>`;
  box.querySelectorAll("button[data-name]").forEach((button) => {
    const v = elevated.find((x) => x.name === button.dataset.name);
    button.addEventListener("click", () => {
      const toggle = $("toggleVolcanoes");
      if (toggle && !toggle.checked) {
        toggle.checked = true;
        volcanoLayer?.addTo(map);
      }
      map.setView([v.lat, v.lon], 7);
      v.marker?.openPopup();
    });
  });
}

async function loadHazards() {
  const [v, t] = await Promise.allSettled([fetchVolcanoes(), fetchTsunamiAlerts()]);
  if (v.status === "fulfilled") {
    volcanoes = v.value;
    renderVolcanoes();
  } else console.error("Volcano data unavailable:", v.reason);
  if (t.status === "fulfilled") tsunamiAlerts = t.value;
  else console.error("Tsunami alerts unavailable:", t.reason);

  if (v.status === "rejected" && t.status === "rejected") {
    setHtml("hazardList", emptyState("alert", "Volcano and tsunami data are unavailable right now."));
    return;
  }
  renderHazards();
  const elevatedCount = volcanoes.filter((x) => volcanoStatus(x).rank >= 2).length;
  setText(
    "hazardSub",
    `${tsunamiAlerts.length ? `${tsunamiAlerts.length} tsunami alert${tsunamiAlerts.length === 1 ? "" : "s"}` : "No tsunami alerts"} · ${elevatedCount} volcano${elevatedCount === 1 ? "" : "es"} above normal`
  );
}

// ==========================================================================
// Location
// ==========================================================================
function useLocation(location, source) {
  userLocation = location;
  const latLng = [location.latitude, location.longitude];

  userMarker?.remove();
  userMarker = locationMarker(latLng, location.name || "Your location").addTo(map);

  if (allQuakes.length) renderStats(visibleQuakes());
  if (source !== "saved") map.setView(latLng, 5);
}

// ==========================================================================
// Page setup
// ==========================================================================
document.addEventListener("DOMContentLoaded", async () => {
  map = createBaseMap({ center: [20, -40], zoom: 2 });
  renderLegend();
  setupLocationPanel(useLocation);

  const toggle = $("togglePastWeek");
  toggle?.addEventListener("change", () => {
    showWeek = toggle.checked;
    render();
  });

  $("toggleVolcanoes")?.addEventListener("change", (e) => {
    if (!volcanoLayer) return;
    if (e.target.checked) volcanoLayer.addTo(map);
    else volcanoLayer.remove();
  });
  loadHazards();

  try {
    setText("eqStatus", "Loading earthquakes…");
    allQuakes = await fetchEarthquakes(7);
    render();
  } catch (e) {
    console.error("Earthquake load error:", e);
    setText("eqStatus", `Couldn't load earthquake data (${e.message}).`);
    setHtml("quakeList", emptyState("alert", "Earthquake data is unavailable right now."));
  }

  // Auto-refresh earthquakes every 5 minutes.
  autoRefresh(async () => {
    allQuakes = await fetchEarthquakes(7);
    render();
    await loadHazards();
  }, 5);
});

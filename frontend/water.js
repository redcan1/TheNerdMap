// water.js — Water page: river levels, flooding and drought. Requires common.js and charts.js.
//
// - Flooding: every NWS river gauge at or above action stage nationwide, plus every
//   gauge near the chosen location (NOAA river gauge map service).
// - The nearest gauge's recent levels and forecast come from the National Water
//   Prediction Service (NWPS) API.
// - Drought: the weekly US Drought Monitor map, from Esri's hosted copy of the
//   official shapefile (simplified on the server so it loads quickly).

let map;
let floodLayer = null; // nationwide gauges at action stage or above
let nearbyLayer = null; // every gauge around the chosen location
let droughtLayer = null;
let userMarker = null;
let userLocation = null;
let floodGauges = [];
let droughtAtLocation; // undefined = not checked yet, null = no drought, number = D0–D4
let droughtRelease = null;
let nearestGauge = null;

const GAUGES_URL = "https://mapservices.weather.noaa.gov/eventdriven/rest/services/water/riv_gauges/MapServer/0/query";
const NWPS_URL = "https://api.water.noaa.gov/nwps/v1/gauges";
const USDM_URL = "https://services5.arcgis.com/0OTVzJS4K09zlixn/arcgis/rest/services/USDM_current/FeatureServer/0/query";

const NEARBY_DEGREES = 1.2; // half-width of the box searched for nearby gauges

// NWS flood categories, mildest first (colours follow the NWS map, softened slightly).
const FLOOD_LEVELS = {
  no_flooding: { label: "Below flood stage", color: "#34b44a", rank: 0 },
  action: { label: "Action stage", color: "#f2cc0c", rank: 1 },
  minor: { label: "Minor flooding", color: "#ff8a1f", rank: 2 },
  moderate: { label: "Moderate flooding", color: "#e8352e", rank: 3 },
  major: { label: "Major flooding", color: "#b23bd1", rank: 4 },
};
const NO_STATUS = { label: "No flood stage set", color: "#a0a8b5", rank: -1 };
const floodLevel = (status) => FLOOD_LEVELS[status] || NO_STATUS;

// US Drought Monitor categories.
const DROUGHT_LEVELS = [
  { code: "D0", label: "Abnormally dry", color: "#ffff00" },
  { code: "D1", label: "Moderate drought", color: "#fcd37f" },
  { code: "D2", label: "Severe drought", color: "#ffaa00" },
  { code: "D3", label: "Extreme drought", color: "#e60000" },
  { code: "D4", label: "Exceptional drought", color: "#730000" },
];

// Stages come in feet; show metres when metric.
const stage = (ft) => (METRIC ? ft * 0.3048 : ft);
const stageText = (ft, digits = 1) => (Number.isFinite(ft) ? `${formatNumber(stage(ft), digits)} ${UNIT.height}` : "—");
const num = (v) => (v === "" || v == null || Number(v) <= -999 ? NaN : Number(v));

// ==========================================================================
// River gauges
// ==========================================================================
async function queryGauges(extra) {
  const params = new URLSearchParams({
    outFields: "gaugelid,status,location,waterbody,state,observed,units,action,flood,moderate,major,obstime,url",
    outSR: "4326",
    f: "geojson",
    ...extra,
  });
  const res = await fetch(`${GAUGES_URL}?${params}`);
  if (!res.ok) throw new Error(`NOAA gauges HTTP ${res.status}`);
  const data = await res.json();
  if (data.error) throw new Error(data.error.message || "gauge query failed");
  return (data.features || []).map((f) => ({
    ...f.properties,
    lid: String(f.properties.gaugelid || "").toUpperCase(),
    lat: f.geometry.coordinates[1],
    lon: f.geometry.coordinates[0],
  }));
}

function gaugePopup(g) {
  const level = floodLevel(g.status);
  const rows = [
    ["Status", level.label],
    ["Level now", g.units === "ft" ? stageText(num(g.observed), 2) : `${g.observed || "—"} ${g.units || ""}`],
    ["Flood stage", g.units === "ft" ? stageText(num(g.flood)) : g.flood || "—"],
    ["Reading", g.obstime ? `${g.obstime} UTC` : "—"],
  ];
  return (
    popupHtml(`${g.waterbody || "River"} at ${g.location || g.lid}`, rows) +
    `<p style="margin-top:8px"><a href="${escapeHtml(g.url || `https://water.noaa.gov/gauges/${g.lid.toLowerCase()}`)}" target="_blank" rel="noopener">NWS gauge page ↗</a></p>`
  );
}

function gaugeMarker(g, radius) {
  const level = floodLevel(g.status);
  return L.circleMarker([g.lat, g.lon], {
    radius,
    fillColor: level.color,
    fillOpacity: 0.9,
    color: "#ffffff",
    weight: 1.5,
  }).bindPopup(gaugePopup(g));
}

async function loadFloodGauges() {
  floodGauges = await queryGauges({ where: "status IN ('action','minor','moderate','major')" });
  floodGauges.sort((a, b) => floodLevel(b.status).rank - floodLevel(a.status).rank);

  floodLayer?.remove();
  // Most serious last so they draw on top.
  floodLayer = L.layerGroup([...floodGauges].reverse().map((g) => (g.marker = gaugeMarker(g, 4 + floodLevel(g.status).rank * 1.5))));
  if ($("toggleFloods")?.checked) floodLayer.addTo(map);

  renderFloodList();
  renderStats();
  setText("waterStatus", `${formatNumber(floodGauges.length)} gauges at action stage or above · updated ${nowClock()}`);
}

function renderFloodList() {
  const box = $("floodList");
  if (!box) return;
  const flooding = floodGauges.filter((g) => floodLevel(g.status).rank >= 2);
  if (!flooding.length) {
    box.innerHTML = emptyState("droplet", "No river gauges in the US are above flood stage right now.");
    return;
  }

  const ol = document.createElement("ol");
  ol.className = "list";
  ol.append(
    ...flooding.slice(0, 8).map((g) => {
      const level = floodLevel(g.status);
      const li = document.createElement("li");
      li.innerHTML = `
        <button type="button" class="list-item">
          <span class="badge" style="background:${level.color};color:${level.rank >= 3 ? "#fff" : "#111"}">${icon("droplet")}</span>
          <span>
            <span class="list-title">${escapeHtml(g.waterbody || "River")} at ${escapeHtml(g.location || g.lid)}</span>
            <span class="list-meta">${escapeHtml(level.label)} · ${escapeHtml(g.state || "")} · ${g.units === "ft" ? stageText(num(g.observed)) : ""}</span>
          </span>
        </button>`;
      li.querySelector("button").addEventListener("click", () => {
        map.setView([g.lat, g.lon], 9);
        g.marker?.openPopup();
      });
      return li;
    })
  );
  box.replaceChildren(ol);
  if (flooding.length > 8) {
    const more = document.createElement("p");
    more.className = "updated";
    more.textContent = `Showing the 8 most serious of ${flooding.length} gauges above flood stage.`;
    box.append(more);
  }
}

async function loadNearbyGauges(location) {
  const d = NEARBY_DEGREES;
  const gauges = await queryGauges({
    where: "1=1",
    geometry: `${location.longitude - d},${location.latitude - d},${location.longitude + d},${location.latitude + d}`,
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
  });

  nearbyLayer?.remove();
  nearbyLayer = L.layerGroup(
    gauges.filter((g) => floodLevel(g.status).rank < 1).map((g) => gaugeMarker(g, 4)) // flooding ones are already on the map
  ).addTo(map);
  floodLayer?.eachLayer((layer) => layer.bringToFront());

  const usable = gauges.filter((g) => g.units === "ft" && Number.isFinite(num(g.observed)) && !/out_of_service|obs_not_current/.test(g.status));
  let best = null;
  for (const g of usable) {
    const miles = distanceMiles(location.latitude, location.longitude, g.lat, g.lon);
    if (!best || miles < best.miles) best = { gauge: g, miles };
  }
  return best;
}

// ==========================================================================
// Nearest gauge: details and hydrograph (NWPS)
// ==========================================================================
async function loadHydrograph(gauge) {
  const [detailRes, flowRes] = await Promise.all([fetch(`${NWPS_URL}/${gauge.lid}`), fetch(`${NWPS_URL}/${gauge.lid}/stageflow`)]);
  if (!flowRes.ok) throw new Error(`NWPS HTTP ${flowRes.status}`);
  const detail = detailRes.ok ? await detailRes.json() : {};
  const flow = await flowRes.json();
  return { detail, flow };
}

function renderNearest() {
  const box = $("gaugeOut");
  if (!box) return;
  if (!userLocation) {
    box.innerHTML = emptyState("map-pin", "Choose a location to find its nearest river gauge.");
    return;
  }
  if (!nearestGauge) {
    box.innerHTML = emptyState("droplet", "No river gauges with current readings within about 80 miles. Gauges cover the US only.");
    return;
  }
  const { gauge: g, miles } = nearestGauge;
  const level = floodLevel(g.status);
  const flood = num(g.flood);
  const observed = num(g.observed);
  const toFlood = Number.isFinite(flood) && Number.isFinite(observed) ? flood - observed : NaN;

  box.innerHTML = `
    <div class="hero">
      ${icon("droplet")}
      <div>
        <div class="hero-value">${formatNumber(stage(observed), 1)}<small> ${UNIT.height}</small></div>
        <div class="hero-label"><span class="pill"><span class="swatch" style="background:${level.color}"></span>${escapeHtml(level.label)}</span></div>
      </div>
    </div>
    <p class="list-title" style="margin-top:12px">${escapeHtml(g.waterbody || "River")} at ${escapeHtml(g.location || g.lid)}, ${escapeHtml(g.state || "")}</p>
    <p class="list-meta">${formatNumber(toDistance(miles))} ${UNIT.distance} away · gauge ${escapeHtml(g.lid)}</p>
    <dl class="popup-grid" style="margin-top:12px">
      <dt>Flood stage</dt><dd>${stageText(flood)}</dd>
      <dt>${toFlood >= 0 ? "Below flood stage by" : "Above flood stage by"}</dt><dd>${Number.isFinite(toFlood) ? stageText(Math.abs(toFlood)) : "—"}</dd>
      <dt>Moderate / major</dt><dd>${stageText(num(g.moderate))} / ${stageText(num(g.major))}</dd>
    </dl>
    <p class="updated">Reading from ${escapeHtml(g.obstime || "—")} UTC · <a href="${escapeHtml(g.url || `https://water.noaa.gov/gauges/${g.lid.toLowerCase()}`)}" target="_blank" rel="noopener">NWS gauge page ↗</a></p>`;
}

function renderHydrograph({ detail, flow }, gauge) {
  const box = $("hydroChart");
  if (!box) return;

  // Observed: last 7 days, one point every 2 hours. Forecast: everything issued.
  const cutoff = Date.now() - 7 * 86400000;
  const observed = (flow.observed?.data || []).filter((d) => d.primary > -999 && Date.parse(d.validTime) >= cutoff);
  const forecast = (flow.forecast?.data || []).filter((d) => d.primary > -999 && Date.parse(d.validTime) > Date.now());
  const thinned = [];
  let lastKept = -Infinity;
  for (const d of observed) {
    const t = Date.parse(d.validTime);
    if (t - lastKept >= 2 * 3600000) {
      thinned.push(d);
      lastKept = t;
    }
  }
  if (observed.length && thinned[thinned.length - 1] !== observed[observed.length - 1]) thinned.push(observed[observed.length - 1]);

  const series = [...thinned.map((d) => ({ ...d, kind: "Observed" })), ...forecast.map((d) => ({ ...d, kind: "Forecast" }))];
  if (series.length < 2) {
    box.innerHTML = emptyState("clock", "This gauge has no recent level history to chart.");
    return;
  }

  const unitsFt = (flow.observed?.primaryUnits || "ft") === "ft";
  const data = series.map((d) => ({
    value: unitsFt ? stage(d.primary) : d.primary,
    time: d.validTime,
    kind: d.kind,
    label: new Date(d.validTime).toLocaleDateString(undefined, { weekday: "short" }),
  }));

  const cats = detail.flood?.categories || {};
  const refs = [
    ["action", "Action"],
    ["minor", "Flood"],
    ["moderate", "Moderate"],
    ["major", "Major"],
  ]
    .map(([key, label]) => ({ key, label, ft: cats[key]?.stage }))
    .filter((r) => r.ft != null && r.ft > -999);

  const values = data.map((d) => d.value);
  const floodRef = refs.find((r) => r.key === "minor");
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  // Show flood stage when the river is within reach of it, so the gap is honest.
  if (floodRef && stage(floodRef.ft) < hi + (hi - lo + 1) * 1.5) hi = Math.max(hi, stage(floodRef.ft));
  const pad = Math.max((hi - lo) * 0.1, 0.2);
  lo -= pad;
  hi += pad;
  const step = niceStep((hi - lo) / 4);
  const yMin = Math.floor(lo / step) * step;
  const yMax = Math.ceil(hi / step) * step;
  const yTicks = [];
  for (let t = yMin; t <= yMax + step / 2; t += step) yTicks.push(+t.toFixed(2));

  const firstForecast = data.findIndex((d) => d.kind === "Forecast");
  // Label each day once, where it starts (the partial first day stays unlabelled).
  let lastDay = data[0]?.time.slice(0, 10);
  data.forEach((d, i) => {
    const day = d.time.slice(0, 10);
    d.label = i > 0 && day !== lastDay ? d.label : "";
    lastDay = day;
  });

  mountChart(box, {
    type: "line",
    data,
    yMin,
    yMax,
    yTicks,
    labelEvery: 1,
    dashFrom: firstForecast > 0 ? firstForecast : null,
    refLines: refs.map((r) => ({ value: stage(r.ft), label: `${r.label} ${formatNumber(stage(r.ft), 1)} ${UNIT.height}`, color: FLOOD_LEVELS[r.key].color })),
    formatValue: (v) => `${formatNumber(v, 2)} ${UNIT.height}`,
    formatNote: (d) => `${d.kind} · ${new Date(d.time).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}`,
    formatTick: (t) => formatNumber(t, step < 1 ? 1 : 0),
    ariaLabel: `River level at ${gauge.location}: past 7 days${firstForecast > 0 ? " and the official forecast" : ""}, between ${formatNumber(Math.min(...values), 1)} and ${formatNumber(Math.max(...values), 1)} ${UNIT.height}.`,
  });
  setText(
    "hydroSub",
    `${gauge.waterbody || "River"} at ${gauge.location}: past 7 days${firstForecast > 0 ? " (solid) and NWS forecast (dashed)" : " (no forecast issued for this gauge)"}`
  );
}

function niceStep(raw) {
  const pow = 10 ** Math.floor(Math.log10(raw || 1));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}

// ==========================================================================
// Drought (US Drought Monitor)
// ==========================================================================
async function loadDroughtMap() {
  const params = new URLSearchParams({
    where: "1=1",
    outFields: "DM,ReleaseDate",
    maxAllowableOffset: "0.03",
    geometryPrecision: "3",
    outSR: "4326",
    f: "geojson",
  });
  const res = await fetch(`${USDM_URL}?${params}`);
  if (!res.ok) throw new Error(`Drought Monitor HTTP ${res.status}`);
  const data = await res.json();
  const features = (data.features || []).sort((a, b) => a.properties.DM - b.properties.DM);
  droughtRelease = features[0]?.properties.ReleaseDate || null;

  droughtLayer?.remove();
  droughtLayer = L.geoJSON(features, {
    style: (f) => ({
      stroke: false,
      fillColor: DROUGHT_LEVELS[f.properties.DM]?.color || "#ccc",
      fillOpacity: 0.45,
    }),
    onEachFeature: (f, layer) => {
      const level = DROUGHT_LEVELS[f.properties.DM];
      if (level) layer.bindTooltip(`${level.code} · ${level.label}`, { sticky: true });
    },
  });
  if ($("toggleDrought")?.checked) {
    droughtLayer.addTo(map);
    droughtLayer.bringToBack();
  }
  setText("droughtNote", droughtRelease ? `Map released ${formatDate(droughtRelease)}. Updated every Thursday.` : "Updated every Thursday.");
}

async function loadDroughtAt(location) {
  const params = new URLSearchParams({
    geometry: `${location.longitude},${location.latitude}`,
    geometryType: "esriGeometryPoint",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: "DM,ReleaseDate",
    returnGeometry: "false",
    f: "json",
  });
  const res = await fetch(`${USDM_URL}?${params}`);
  if (!res.ok) throw new Error(`Drought Monitor HTTP ${res.status}`);
  const data = await res.json();
  if (data.error) throw new Error(data.error.message || "drought query failed");
  const levels = (data.features || []).map((f) => f.attributes.DM);
  // Categories nest (D2 areas are also inside D1 and D0), so the worst one applies.
  return levels.length ? Math.max(...levels) : null;
}

function inUsBounds(location) {
  const { latitude: lat, longitude: lon } = location;
  return (lat > 17 && lat < 72 && lon > -180 && lon < -64) || (lat > 13 && lat < 21 && lon > 144 && lon < 146);
}

function renderDrought() {
  const box = $("droughtOut");
  if (!box) return;
  if (!userLocation) {
    box.innerHTML = emptyState("map-pin", "Choose a location to see its drought status.");
    return;
  }
  if (!inUsBounds(userLocation)) {
    box.innerHTML = emptyState("sun", "The US Drought Monitor covers the United States and its territories only.");
    return;
  }
  if (droughtAtLocation === undefined) {
    box.innerHTML = emptyState("clock", "Checking drought status…");
    return;
  }
  const level = droughtAtLocation == null ? null : DROUGHT_LEVELS[droughtAtLocation];
  const scale = DROUGHT_LEVELS.map(
    (l, i) =>
      `<span style="background:${l.color};${level && i === droughtAtLocation ? "outline:2px solid var(--ink);outline-offset:1px" : ""}" title="${l.code} ${l.label}"></span>`
  ).join("");
  box.innerHTML = `
    <div class="hero">
      ${icon("sun")}
      <div>
        <div class="hero-value" style="font-size:28px">${level ? level.code : "None"}</div>
        <div class="hero-label">${level ? `<span class="pill"><span class="swatch" style="background:${level.color}"></span>${level.label}</span>` : "Not in drought or abnormally dry"}</div>
      </div>
    </div>
    <div class="aqi-scale" aria-hidden="true" style="margin-top:14px">${scale}</div>
    <div class="aqi-ticks" aria-hidden="true"><span>D0</span><span>D1</span><span>D2</span><span>D3</span><span>D4</span></div>
    <p class="updated">${droughtRelease ? `US Drought Monitor, released ${formatDate(droughtRelease)}.` : "US Drought Monitor."} D0 is a warning sign; D1–D4 are drought.</p>`;
}

// ==========================================================================
// Key figures
// ==========================================================================
function renderStats() {
  const count = (rank) => floodGauges.filter((g) => floodLevel(g.status).rank >= rank).length;
  const majorCount = floodGauges.filter((g) => g.status === "major").length;
  const dLevel = droughtAtLocation == null ? null : DROUGHT_LEVELS[droughtAtLocation];
  const g = nearestGauge?.gauge;

  setHtml(
    "waterStats",
    `
    <div class="stat">
      <div class="stat-label">${icon("droplet")}Above flood stage</div>
      <div class="stat-value">${floodGauges.length ? formatNumber(count(2)) : "—"}</div>
      <div class="stat-note">US river gauges now</div>
    </div>
    <div class="stat">
      <div class="stat-label">${icon("alert")}Major flooding</div>
      <div class="stat-value">${floodGauges.length ? formatNumber(majorCount) : "—"}</div>
      <div class="stat-note">${floodGauges.length ? `${formatNumber(count(1) - count(2))} more at action stage` : "—"}</div>
    </div>
    <div class="stat">
      <div class="stat-label">${icon("waves")}Nearest river</div>
      <div class="stat-value">${g ? formatNumber(stage(num(g.observed)), 1) : "—"}<span class="stat-unit">${g ? UNIT.height : ""}</span></div>
      <div class="stat-note">${g ? escapeHtml(`${g.waterbody || "River"} at ${g.location}`) : "Set a US location to see"}</div>
    </div>
    <div class="stat">
      <div class="stat-label">${icon("sun")}Drought here</div>
      <div class="stat-value">${dLevel ? dLevel.code : droughtAtLocation === null ? "None" : "—"}</div>
      <div class="stat-note">${dLevel ? dLevel.label : droughtAtLocation === null ? "Not abnormally dry" : "Set a US location to see"}</div>
    </div>`
  );
}

function renderLegend() {
  setHtml(
    "floodLegend",
    Object.values(FLOOD_LEVELS)
      .slice(1)
      .reverse()
      .map((l) => `<div class="legend-row"><span class="swatch" style="background:${l.color}"></span>${l.label}</div>`)
      .join("") + `<div class="legend-row"><span class="swatch" style="background:${FLOOD_LEVELS.no_flooding.color}"></span>Normal (near you)</div>`
  );
  setHtml(
    "droughtLegend",
    DROUGHT_LEVELS.map((l) => `<div class="legend-row"><span class="swatch" style="background:${l.color}"></span>${l.code} ${l.label}</div>`).join("")
  );
}

// ==========================================================================
// Location + page setup
// ==========================================================================
let locationRequest = 0;

async function useLocation(location, source) {
  const request = ++locationRequest;
  userLocation = location;
  const latLng = [location.latitude, location.longitude];
  userMarker?.remove();
  userMarker = locationMarker(latLng, location.name || "Your location").addTo(map);
  const keepView = source === "refresh" || (source === "saved" && OPENED_WITH_MAP_VIEW);
  if (!keepView) map.setView(latLng, 8);

  if (source !== "refresh") {
    nearestGauge = null;
    droughtAtLocation = undefined;
    renderDrought();
    setHtml("gaugeOut", emptyState("clock", "Finding the nearest river gauge…"));
  }

  const us = inUsBounds(location);
  const [near, drought] = await Promise.allSettled([
    us ? loadNearbyGauges(location) : Promise.resolve(null),
    us ? loadDroughtAt(location) : Promise.resolve(null),
  ]);
  if (request !== locationRequest) return; // a newer location was picked meanwhile

  nearestGauge = near.status === "fulfilled" ? near.value : null;
  droughtAtLocation = drought.status === "fulfilled" ? drought.value : null;
  if (near.status === "rejected") console.error("Nearby gauges unavailable:", near.reason);
  if (drought.status === "rejected") console.error("Drought lookup failed:", drought.reason);

  renderNearest();
  renderDrought();
  renderStats();

  if (!nearestGauge) {
    setHtml("hydroChart", emptyState("droplet", us ? "No nearby gauge to chart." : "River gauges cover the US only."));
    return;
  }
  if (source !== "refresh") setHtml("hydroChart", emptyState("clock", "Loading river levels…"));
  try {
    const result = await loadHydrograph(nearestGauge.gauge);
    if (request !== locationRequest) return;
    renderHydrograph(result, nearestGauge.gauge);
  } catch (e) {
    console.error(e);
    setHtml("hydroChart", emptyState("alert", `Couldn't load this gauge's levels (${e.message}).`));
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  map = createBaseMap({ center: [39, -97], zoom: 4 });
  renderLegend();
  renderStats();
  renderDrought();

  $("toggleFloods")?.addEventListener("change", (e) => {
    if (!floodLayer) return;
    if (e.target.checked) floodLayer.addTo(map);
    else floodLayer.remove();
  });
  $("toggleDrought")?.addEventListener("change", (e) => {
    const card = $("droughtCard");
    if (card) card.hidden = !e.target.checked;
    if (!droughtLayer) return;
    if (e.target.checked) droughtLayer.addTo(map).bringToBack();
    else droughtLayer.remove();
  });

  setupLocationPanel(useLocation);

  loadDroughtMap().catch((e) => {
    console.error(e);
    setText("droughtNote", `The drought map is unavailable right now (${e.message}).`);
  });
  try {
    await loadFloodGauges();
  } catch (e) {
    console.error(e);
    setText("waterStatus", `Couldn't load river gauges (${e.message}).`);
    setHtml("floodList", emptyState("alert", "River gauge data is unavailable right now."));
  }

  // River levels change slowly: refresh every 15 minutes. The drought map changes weekly.
  autoRefresh(async () => {
    await loadFloodGauges();
    if (userLocation) await useLocation(userLocation, "refresh");
  }, 15);
});

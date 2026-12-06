// air.js — Air quality page. Requires common.js and charts.js.

let map;
let marker = null;

// ==========================================================================
// US AQI categories (EPA breakpoints; colours tuned slightly for legibility)
// ==========================================================================
const AQI_LEVELS = [
  {
    max: 50,
    label: "Good",
    color: "#34b44a",
    advice: "Air quality is satisfactory, and air pollution poses little or no risk.",
  },
  {
    max: 100,
    label: "Moderate",
    color: "#f2cc0c",
    advice: "Air quality is acceptable. Unusually sensitive people should consider limiting prolonged outdoor exertion.",
  },
  {
    max: 150,
    label: "Unhealthy for sensitive groups",
    color: "#ff8a1f",
    advice: "People with heart or lung disease, older adults, children and teens may experience health effects.",
  },
  {
    max: 200,
    label: "Unhealthy",
    color: "#e8352e",
    advice: "Some members of the general public may experience health effects; sensitive groups may be more seriously affected.",
  },
  {
    max: 300,
    label: "Very unhealthy",
    color: "#8f3f97",
    advice: "Health alert: the risk of health effects is increased for everyone.",
  },
  {
    max: 500,
    label: "Hazardous",
    color: "#7e0023",
    advice: "Health warning of emergency conditions: everyone is more likely to be affected.",
  },
];

const UNKNOWN_LEVEL = { label: "Unknown", color: "#a0a8b5", advice: "No air quality reading is available here." };

function aqiLevel(aqi) {
  if (aqi == null) return UNKNOWN_LEVEL;
  return AQI_LEVELS.find((level) => aqi <= level.max) || AQI_LEVELS[AQI_LEVELS.length - 1];
}

// Position (0–100%) on a scale where each category gets an equal-width segment.
function aqiScalePosition(aqi) {
  const index = AQI_LEVELS.findIndex((level) => aqi <= level.max);
  const i = index === -1 ? AQI_LEVELS.length - 1 : index;
  const lo = i === 0 ? 0 : AQI_LEVELS[i - 1].max;
  const hi = AQI_LEVELS[i].max;
  const within = Math.min(Math.max((aqi - lo) / (hi - lo), 0), 1);
  return ((i + within) / AQI_LEVELS.length) * 100;
}

const POLLUTANTS = [
  ["pm2_5", "PM2.5", "Fine particles"],
  ["pm10", "PM10", "Coarse particles"],
  ["ozone", "O₃", "Ozone"],
  ["nitrogen_dioxide", "NO₂", "Nitrogen dioxide"],
  ["sulphur_dioxide", "SO₂", "Sulfur dioxide"],
  ["carbon_monoxide", "CO", "Carbon monoxide"],
];

// Pollen (grains/m³). Thresholds roughly follow the US National Allergy Bureau scale,
// which differs by plant type: grasses trigger symptoms at much lower counts than trees.
const POLLEN_TYPES = [
  ["grass_pollen", "Grass", "grass"],
  ["birch_pollen", "Birch", "tree"],
  ["alder_pollen", "Alder", "tree"],
  ["olive_pollen", "Olive", "tree"],
  ["ragweed_pollen", "Ragweed", "weed"],
  ["mugwort_pollen", "Mugwort", "weed"],
];
const POLLEN_THRESHOLDS = { tree: [15, 90, 1500], grass: [5, 20, 200], weed: [10, 50, 500] };
const POLLEN_LEVELS = [
  { label: "Low", color: "#34b44a" },
  { label: "Moderate", color: "#f2cc0c" },
  { label: "High", color: "#ff8a1f" },
  { label: "Very high", color: "#e8352e" },
];
function pollenLevel(value, kind) {
  if (value == null) return null;
  const index = POLLEN_THRESHOLDS[kind].findIndex((t) => value < t);
  return POLLEN_LEVELS[index === -1 ? 3 : index];
}

// ==========================================================================
// Rendering
// ==========================================================================
function renderAqi(aqi, current) {
  const level = aqiLevel(aqi);
  const scale = AQI_LEVELS.map((l) => `<span style="background:${l.color}" title="${escapeHtml(l.label)}"></span>`).join("");

  setHtml(
    "aqiOut",
    `
    <div class="hero">
      ${icon("gauge")}
      <div>
        <div class="hero-value">${aqi ?? "—"}<small> AQI</small></div>
        <div class="hero-label"><span class="pill"><span class="swatch" style="background:${level.color}"></span>${escapeHtml(level.label)}</span></div>
      </div>
    </div>
    <div class="aqi-scale" aria-hidden="true">${scale}</div>
    <div class="aqi-track" aria-hidden="true">
      ${aqi != null ? `<span class="aqi-marker" style="left:${aqiScalePosition(aqi)}%"></span>` : ""}
    </div>
    <div class="aqi-ticks" aria-hidden="true"><span>0</span><span>50</span><span>100</span><span>150</span><span>200</span><span>300</span><span>500</span></div>
    <p class="health">${escapeHtml(level.advice)}</p>
    <p class="updated">US AQI · Updated ${current.time ? formatClock(current.time) : "—"} local time</p>
  `
  );
}

function renderPollutants(current) {
  const tiles = POLLUTANTS.map(
    ([key, symbol, name]) => `
      <div class="stat">
        <div class="stat-label">${symbol}</div>
        <div class="stat-value">${formatNumber(current[key], 1)}<span class="stat-unit">µg/m³</span></div>
        <div class="stat-note">${name}</div>
      </div>`
  );
  setHtml("pollutantsOut", `<div class="stat-grid pollutants">${tiles.join("")}</div>`);
}

function renderForecast(data) {
  const { current, hourly } = data;
  const container = $("aqiChart");
  if (!container) return;

  const start = Math.max(0, hourly.time.findIndex((t) => t >= current.time));
  const points = hourly.time
    .slice(start, start + 24)
    .map((time, k) => ({ time, label: formatHour(time), value: hourly.us_aqi[start + k] }))
    .filter((d) => d.value != null);

  if (points.length === 0) {
    container.innerHTML = emptyState("gauge", "No hourly forecast available for this location.");
    return;
  }

  const peak = Math.max(...points.map((d) => d.value));
  const yMax = Math.max(100, Math.ceil(peak / 50) * 50);
  const yTicks = [];
  for (let t = 0; t <= yMax; t += 50) yTicks.push(t);

  mountChart(container, {
    type: "bar",
    data: points,
    yMax,
    yTicks,
    colorFor: (v) => aqiLevel(v).color,
    formatValue: (v) => `AQI ${v} · ${aqiLevel(v).label}`,
    formatNote: (d) => formatLocalTime(d.time, { weekday: "short", hour: "numeric" }),
    labelEvery: 4,
    ariaLabel: `Hourly US AQI forecast for the next ${points.length} hours, peaking at ${peak}.`,
  });
}

function renderPollen(data) {
  const { hourly } = data;
  const available = POLLEN_TYPES.filter(([key]) => (hourly[key] || []).some((v) => v != null));
  if (available.length === 0) {
    setHtml(
      "pollenOut",
      emptyState("flower", "Pollen forecasts are only available for Europe. The model behind them (Copernicus CAMS) doesn't cover this location.")
    );
    return;
  }

  // Daily peak per plant for the next 4 days.
  const days = [...new Set(hourly.time.map((t) => t.slice(0, 10)))].slice(0, 4);
  const head = days.map((d, i) => `<th scope="col">${i === 0 ? "Today" : formatLocalTime(d, { weekday: "short" })}</th>`).join("");
  const rows = available
    .map(([key, name, kind]) => {
      const cells = days.map((day) => {
        const values = hourly.time.map((t, i) => (t.startsWith(day) ? hourly[key][i] : null)).filter((v) => v != null);
        if (!values.length) return `<td>—</td>`;
        const peak = Math.max(...values);
        const level = pollenLevel(peak, kind);
        return `<td title="Peak ${formatNumber(peak)} grains/m³"><span class="pill"><span class="swatch" style="background:${level.color}"></span>${level.label}</span></td>`;
      });
      return `<tr><th scope="row">${name}<span class="list-meta">${kind}</span></th>${cells.join("")}</tr>`;
    })
    .join("");

  setHtml(
    "pollenOut",
    `<div class="table-wrap"><table class="data-table"><thead><tr><th scope="col">Plant</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>
     <p class="updated">Daily peak pollen level. Hover a cell for the count in grains/m³.</p>`
  );
}

function showOnMap(lat, lon, label, aqi, keepView = false) {
  const level = aqiLevel(aqi);
  if (marker) marker.remove();

  marker = L.circleMarker([lat, lon], {
    radius: 14,
    fillColor: level.color,
    fillOpacity: 0.95,
    color: "#ffffff",
    weight: 3,
  })
    .addTo(map)
    .bindPopup(popupHtml(label, [["US AQI", aqi ?? "n/a"], ["Category", level.label]]))
    .openPopup();

  if (!keepView) map.setView([lat, lon], 9);
}

// ==========================================================================
// Open-Meteo air quality
// ==========================================================================
async function fetchAirQuality(lat, lon, label, { quiet = false, keepView = quiet } = {}) {
  const params = new URLSearchParams({
    latitude: lat,
    longitude: lon,
    current: "us_aqi,pm2_5,pm10,carbon_monoxide,nitrogen_dioxide,ozone,sulphur_dioxide",
    hourly: `us_aqi,${POLLEN_TYPES.map(([key]) => key).join(",")}`,
    forecast_days: 4,
    timezone: "auto",
  });

  if (!quiet) setHtml("aqiOut", emptyState("clock", "Loading air quality…"));

  try {
    const res = await fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?${params}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    const current = data.current || {};
    const aqi = Number.isFinite(current.us_aqi) ? Math.round(current.us_aqi) : null;

    renderAqi(aqi, current);
    renderPollutants(current);
    renderForecast(data);
    renderPollen(data);
    showOnMap(lat, lon, label, aqi, keepView);
  } catch (e) {
    console.error(e);
    setHtml("aqiOut", emptyState("alert", `Couldn't load air quality (${e.message}).`));
  }
}

function useLocation(location, source) {
  fetchAirQuality(location.latitude, location.longitude, location.name || "Your location", {
    keepView: source === "saved" && OPENED_WITH_MAP_VIEW, // opened from a shared link with a map view
  });
}

// ==========================================================================
// Page setup
// ==========================================================================
function renderLegend() {
  setHtml(
    "aqiLegend",
    AQI_LEVELS.map(
      (l) => `<div class="legend-row"><span class="swatch" style="background:${l.color}"></span>${escapeHtml(l.label)}</div>`
    ).join("")
  );
}

document.addEventListener("DOMContentLoaded", () => {
  map = createBaseMap({ center: DEFAULT_CENTER, zoom: 6 });
  renderLegend();
  setupLocationPanel(useLocation);

  // Auto-refresh every 30 minutes (the air quality model updates hourly).
  autoRefresh(async () => {
    if (currentLocation) {
      await fetchAirQuality(currentLocation.latitude, currentLocation.longitude, currentLocation.name || "Your location", { quiet: true });
    }
  }, 30);
});

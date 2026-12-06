// weather.js — Weather page (index.html). Requires common.js.

let map;
let marker = null;

// ==========================================================================
// WMO weather codes -> label + icon
// ==========================================================================
const WEATHER_CODES = {
  0: ["Clear sky", "clear"],
  1: ["Mainly clear", "clear"],
  2: ["Partly cloudy", "partly"],
  3: ["Overcast", "cloud"],
  45: ["Fog", "fog"],
  48: ["Freezing fog", "fog"],
  51: ["Light drizzle", "drizzle"],
  53: ["Drizzle", "drizzle"],
  55: ["Heavy drizzle", "drizzle"],
  56: ["Freezing drizzle", "drizzle"],
  57: ["Freezing drizzle", "drizzle"],
  61: ["Light rain", "rain"],
  63: ["Rain", "rain"],
  65: ["Heavy rain", "rain"],
  66: ["Freezing rain", "rain"],
  67: ["Freezing rain", "rain"],
  71: ["Light snow", "snow"],
  73: ["Snow", "snow"],
  75: ["Heavy snow", "snow"],
  77: ["Snow grains", "snow"],
  80: ["Light showers", "rain"],
  81: ["Showers", "rain"],
  82: ["Heavy showers", "rain"],
  85: ["Snow showers", "snow"],
  86: ["Heavy snow showers", "snow"],
  95: ["Thunderstorm", "storm"],
  96: ["Thunderstorm with hail", "storm"],
  99: ["Thunderstorm with hail", "storm"],
};

function describeWeather(code, isDay = 1) {
  const [label, kind] = WEATHER_CODES[code] || ["Unknown", "cloud"];
  const iconName =
    kind === "clear" ? (isDay ? "sun" : "moon") : kind === "partly" ? (isDay ? "cloud-sun" : "cloud-moon") : kind;
  return { label, icon: iconName };
}

function compassDirection(degrees) {
  const points = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return points[Math.round(degrees / 45) % 8];
}

const deg = (value) => `${Math.round(value)}°`;

// ==========================================================================
// Rendering
// ==========================================================================
// WHO/EPA UV index categories (shown with a label, never color alone).
function uvLevel(uv) {
  const v = Math.round(uv ?? 0);
  if (v <= 2) return { label: "Low", advice: "UV is low today. No sun protection needed for most people." };
  if (v <= 5) return { label: "Moderate", advice: "Moderate UV at midday. Sunscreen and sunglasses are a good idea." };
  if (v <= 7) return { label: "High", advice: "High UV at midday. Wear sunscreen and a hat, and seek shade 10 AM–4 PM." };
  if (v <= 10) return { label: "Very high", advice: "Very high UV. Unprotected skin can burn quickly; limit midday sun." };
  return { label: "Extreme", advice: "Extreme UV. Avoid the sun around midday and cover up outdoors." };
}

function daylightText(seconds) {
  const minutes = Math.round((seconds || 0) / 60);
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

function renderCurrent(data) {
  const c = data.current;
  const today = data.daily;
  const sky = describeWeather(c.weather_code, c.is_day);

  setHtml(
    "currentOut",
    `
    <div class="hero">
      ${icon(sky.icon)}
      <div>
        <div class="hero-value">${Math.round(c.temperature_2m)}<small>${UNIT.temp}</small></div>
        <div class="hero-label">${escapeHtml(sky.label)}</div>
      </div>
    </div>
    <p class="hero-sub">Feels like ${deg(c.apparent_temperature)} · High ${deg(today.temperature_2m_max[0])} · Low ${deg(today.temperature_2m_min[0])}</p>
    <div class="stat-grid">
      <div class="stat">
        <div class="stat-label">${icon("droplet")}Humidity</div>
        <div class="stat-value">${Math.round(c.relative_humidity_2m)}<span class="stat-unit">%</span></div>
        <div class="stat-note">Dew point ${deg(c.dew_point_2m)}</div>
        <div class="stat-note">Feels ${comfortLevel(c.dew_point_2m).toLowerCase()}</div>
      </div>
      <div class="stat">
        <div class="stat-label">${icon("wind")}Wind</div>
        <div class="stat-value">${Math.round(c.wind_speed_10m)}<span class="stat-unit">${UNIT.wind} ${compassDirection(c.wind_direction_10m)}</span></div>
        <div class="stat-note">Gusts ${Math.round(c.wind_gusts_10m)} ${UNIT.wind}</div>
      </div>
      <div class="stat">
        <div class="stat-label">${icon("rain")}Precipitation</div>
        <div class="stat-value">${formatNumber(c.precipitation, UNIT.precipDigits)}<span class="stat-unit">${UNIT.precip}</span></div>
        <div class="stat-note">Today ${formatNumber(today.precipitation_sum[0], UNIT.precipDigits)} ${UNIT.precip}</div>
      </div>
      <div class="stat">
        <div class="stat-label">${icon("gauge")}Pressure</div>
        <div class="stat-value">${METRIC ? formatNumber(c.pressure_msl, 0) : formatNumber(c.pressure_msl * 0.02953, 2)}<span class="stat-unit">${METRIC ? "hPa" : "inHg"}</span></div>
        <div class="stat-note">At sea level</div>
      </div>
      <div class="stat">
        <div class="stat-label">${icon("uv")}UV index</div>
        <div class="stat-value">${c.uv_index != null ? formatNumber(c.uv_index, 0) : "—"}<span class="stat-unit">${c.uv_index != null ? uvLevel(c.uv_index).label : ""}</span></div>
        <div class="stat-note">Max ${formatNumber(today.uv_index_max[0], 0)} today</div>
      </div>
      <div class="stat">
        <div class="stat-label">${icon("sunrise")}Sunrise</div>
        <div class="stat-value">${formatClock(today.sunrise[0])}</div>
        <div class="stat-note">Sunset ${formatClock(today.sunset[0])}</div>
        <div class="stat-note">${daylightText(today.daylight_duration[0])} of daylight</div>
      </div>
    </div>
    <p class="health">${escapeHtml(uvLevel(today.uv_index_max[0]).advice)}</p>
    <p class="updated">Updated ${formatClock(c.time)} local time · ${data.latitude.toFixed(2)}°, ${data.longitude.toFixed(2)}°</p>
  `
  );
}

function renderHourly(data) {
  const { current, hourly } = data;

  // Hourly data starts at local midnight; begin at the first hour at or after now.
  const start = Math.max(0, hourly.time.findIndex((t) => t >= current.time));
  const hours = hourly.time.slice(start, start + 24).map((time, k) => {
    const i = start + k;
    const sky = describeWeather(hourly.weather_code[i], hourly.is_day[i]);
    const pop = hourly.precipitation_probability[i] ?? 0;
    return `
      <li class="hour" title="${escapeHtml(sky.label)} · Humidity ${hourly.relative_humidity_2m[i]}% · Precip ${hourly.precipitation[i]} ${UNIT.precip}">
        <span class="hour-time">${formatHour(time)}</span>
        ${icon(sky.icon)}
        <span class="hour-temp">${deg(hourly.temperature_2m[i])}</span>
        <span class="hour-pop ${pop === 0 ? "dry" : ""}">${icon("droplet")}${pop}%</span>
      </li>`;
  });

  setHtml("hourlyOut", `<ol class="hourly">${hours.join("")}</ol>`);
}

function renderDaily(data) {
  const d = data.daily;
  const weekMin = Math.min(...d.temperature_2m_min);
  const weekMax = Math.max(...d.temperature_2m_max);
  const span = Math.max(weekMax - weekMin, 1);

  const rows = d.time.map((date, i) => {
    const sky = describeWeather(d.weather_code[i], 1);
    const pop = d.precipitation_probability_max[i] ?? 0;
    const left = ((d.temperature_2m_min[i] - weekMin) / span) * 100;
    const width = ((d.temperature_2m_max[i] - d.temperature_2m_min[i]) / span) * 100;
    const name = i === 0 ? "Today" : formatLocalTime(date, { weekday: "short" });

    return `
      <li class="day" title="${escapeHtml(sky.label)} · ${formatNumber(d.precipitation_sum[i], UNIT.precipDigits)} ${UNIT.precip}">
        <span class="day-name">${name}</span>
        ${icon(sky.icon)}
        <span class="day-pop ${pop === 0 ? "dry" : ""}">${pop}%</span>
        <span class="day-low">${deg(d.temperature_2m_min[i])}</span>
        <span class="range"><span style="left:${left}%;width:${Math.max(width, 2)}%"></span></span>
        <span class="day-high">${deg(d.temperature_2m_max[i])}</span>
      </li>`;
  });

  setHtml("dailyOut", `<ol class="daily">${rows.join("")}</ol>`);
}

// ==========================================================================
// Open-Meteo forecast
// ==========================================================================
async function fetchWeather(lat, lon, { quiet = false } = {}) {
  const params = new URLSearchParams({
    latitude: lat,
    longitude: lon,
    current:
      "temperature_2m,apparent_temperature,relative_humidity_2m,dew_point_2m,precipitation,weather_code,is_day," +
      "wind_speed_10m,wind_direction_10m,wind_gusts_10m,uv_index,pressure_msl,snow_depth",
    hourly:
      "temperature_2m,relative_humidity_2m,dew_point_2m,precipitation,precipitation_probability,weather_code,is_day",
    daily:
      "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,sunrise,sunset," +
      "daylight_duration,uv_index_max,snowfall_sum",
    forecast_days: 7,
    ...UNIT.openMeteo,
    timezone: "auto",
  });

  if (!quiet) setHtml("currentOut", emptyState("clock", "Loading the latest conditions…"));

  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    renderCurrent(data);
    renderHourly(data);
    renderDaily(data);
    renderHumidityChart(data);
    renderSnow(data);
  } catch (e) {
    setHtml("currentOut", emptyState("alert", `Couldn't load the weather (${e.message}).`));
    console.error(e);
  }
}

// ==========================================================================
// Humidity: comfort level, 24-hour chart and the regional grid map layer
// ==========================================================================
// How the air feels, based on dew point (thresholds in °F; metric values are converted).
function comfortLevel(dewPoint) {
  const dewPointF = METRIC ? (dewPoint * 9) / 5 + 32 : dewPoint;
  if (dewPointF < 40) return "Dry";
  if (dewPointF < 55) return "Comfortable";
  if (dewPointF < 60) return "Slightly humid";
  if (dewPointF < 65) return "Humid";
  if (dewPointF < 70) return "Muggy";
  return "Oppressive";
}

function renderHumidityChart(data) {
  const { current, hourly } = data;
  const start = Math.max(0, hourly.time.findIndex((t) => t >= current.time));
  const points = hourly.time.slice(start, start + 24).map((time, k) => ({
    time,
    label: formatHour(time),
    value: hourly.relative_humidity_2m[start + k],
    dewPoint: hourly.dew_point_2m[start + k],
  }));

  const values = points.map((d) => d.value);
  setText("humiditySub", `Relative humidity ranges from ${Math.min(...values)}% to ${Math.max(...values)}% over the next 24 hours`);

  mountChart($("humidityChart"), {
    type: "line",
    data: points,
    yMax: 100,
    yTicks: [0, 25, 50, 75, 100],
    formatValue: (v) => `${v}% humidity`,
    formatNote: (d) =>
      `${formatLocalTime(d.time, { weekday: "short", hour: "numeric" })} · dew point ${Math.round(d.dewPoint)}${UNIT.temp}, feels ${comfortLevel(d.dewPoint).toLowerCase()}`,
    labelEvery: 3,
    ariaLabel: `Relative humidity for the next 24 hours, between ${Math.min(...values)} and ${Math.max(...values)} percent.`,
  });
}

// ==========================================================================
// Snow: depth on the ground now and snowfall over the next 7 days
// ==========================================================================
// Open-Meteo gives snow depth in ft (imperial) or m (metric); show it in in or cm.
const snowDepthDisplay = (depth) => depth * (METRIC ? 100 : 12);
const SNOW_UNIT = METRIC ? "cm" : "in";

function renderSnow(data) {
  const box = $("snowChart");
  if (!box) return;
  const depth = snowDepthDisplay(data.current.snow_depth ?? 0);
  const days = data.daily.time.map((date, i) => ({
    date,
    label: i === 0 ? "Today" : formatLocalTime(date, { weekday: "short" }),
    value: data.daily.snowfall_sum[i] ?? 0,
  }));
  const total = days.reduce((sum, d) => sum + d.value, 0);
  const snowiest = days.reduce((best, d) => (d.value > best.value ? d : best), days[0]);
  const digits = METRIC ? 0 : 1;

  setHtml(
    "snowStats",
    `
    <div class="stat">
      <div class="stat-label">${icon("snowflake")}On the ground</div>
      <div class="stat-value">${formatNumber(depth, digits)}<span class="stat-unit">${SNOW_UNIT}</span></div>
      <div class="stat-note">Modelled snow depth now</div>
    </div>
    <div class="stat">
      <div class="stat-label">${icon("snow")}Next 7 days</div>
      <div class="stat-value">${formatNumber(total, digits)}<span class="stat-unit">${SNOW_UNIT}</span></div>
      <div class="stat-note">Total new snowfall</div>
    </div>
    <div class="stat">
      <div class="stat-label">${icon("clock")}Snowiest day</div>
      <div class="stat-value" style="font-size:20px">${snowiest.value > 0 ? escapeHtml(snowiest.label) : "—"}</div>
      <div class="stat-note">${snowiest.value > 0 ? `${formatNumber(snowiest.value, digits)} ${SNOW_UNIT} expected` : "No snow in the forecast"}</div>
    </div>`
  );

  if (total === 0) {
    box.innerHTML = emptyState("snowflake", "No snow is forecast for the next 7 days.");
    return;
  }
  const peak = Math.max(...days.map((d) => d.value));
  const stepSize = peak <= 2 ? 0.5 : peak <= 6 ? 1 : peak <= 12 ? 2 : 5;
  const yMax = Math.ceil(peak / stepSize) * stepSize || stepSize;
  const yTicks = [];
  for (let t = 0; t <= yMax + 1e-9; t += stepSize) yTicks.push(+t.toFixed(1));
  mountChart(box, {
    type: "bar",
    data: days,
    yMax,
    yTicks,
    height: 180,
    formatValue: (v) => `${formatNumber(v, digits)} ${SNOW_UNIT} of snow`,
    formatNote: (d) => formatLocalTime(d.date, { weekday: "long", month: "short", day: "numeric" }),
    labelEvery: 1,
    ariaLabel: `Daily snowfall for the next 7 days, ${formatNumber(total, digits)} ${SNOW_UNIT} in total.`,
  });
}

// ==========================================================================
// Regional grid map layers (humidity, snow depth)
// --------------------------------------------------------------------------
// GRID_SIZE × GRID_SIZE points GRID_STEP degrees apart, fetched in one Open-Meteo
// request. One grid shows at a time.
// ==========================================================================
const GRID_SIZE = 7;
const GRID_STEP = 0.3;

const GRID_LAYERS = {
  humidity: {
    toggle: "toggleHumidity",
    card: "humidityLegendCard",
    legend: "humidityLegend",
    note: "humidityNote",
    variable: "relative_humidity_2m",
    noun: "humidity",
    // Sequential blue ramp (light = dry, dark = humid).
    bins: [
      { max: 30, color: "#cde2fb" },
      { max: 40, color: "#9ec5f4" },
      { max: 50, color: "#6da7ec" },
      { max: 60, color: "#3987e5" },
      { max: 70, color: "#256abf" },
      { max: 80, color: "#184f95" },
      { max: Infinity, color: "#0d366b" },
    ],
    labels: ["<30", "30", "40", "50", "60", "70", "80+"],
    value: (v) => v,
    tip: (v) => `${v}% humidity`,
  },
  snow: {
    toggle: "toggleSnowGrid",
    card: "snowLegendCard",
    legend: "snowLegend",
    note: "snowNote",
    variable: "snow_depth",
    noun: "snow depth",
    // Sequential violet ramp in display units (in or cm); bare ground is left clear.
    bins: METRIC
      ? [
          { max: 1, color: "transparent" },
          { max: 5, color: "#e4dcf7" },
          { max: 15, color: "#c4b3ee" },
          { max: 30, color: "#9c83e0" },
          { max: 60, color: "#7457c9" },
          { max: 100, color: "#5236a3" },
          { max: Infinity, color: "#33206e" },
        ]
      : [
          { max: 0.5, color: "transparent" },
          { max: 2, color: "#e4dcf7" },
          { max: 6, color: "#c4b3ee" },
          { max: 12, color: "#9c83e0" },
          { max: 24, color: "#7457c9" },
          { max: 40, color: "#5236a3" },
          { max: Infinity, color: "#33206e" },
        ],
    labels: METRIC ? ["0", "1", "5", "15", "30", "60", "100+"] : ["0", "½", "2", "6", "12", "24", "40+"],
    value: (v) => snowDepthDisplay(v),
    tip: (v) => (v < 0.05 ? "No snow" : `${formatNumber(v, METRIC ? 0 : 1)} ${SNOW_UNIT} of snow`),
  },
};
const gridColor = (layer, v) => layer.bins.find((b) => v < b.max).color;

let gridLayer = null;
let gridRequest = 0;

async function loadGrid(key, location) {
  const layer = GRID_LAYERS[key];
  const request = ++gridRequest;
  const half = (GRID_SIZE - 1) / 2;
  const cells = [];
  for (let row = 0; row < GRID_SIZE; row++) {
    for (let col = 0; col < GRID_SIZE; col++) {
      cells.push({ lat: location.latitude + (row - half) * GRID_STEP, lon: location.longitude + (col - half) * GRID_STEP });
    }
  }

  const params = new URLSearchParams({
    latitude: cells.map((c) => c.lat.toFixed(3)).join(","),
    longitude: cells.map((c) => c.lon.toFixed(3)).join(","),
    current: layer.variable,
    ...UNIT.openMeteo,
  });

  setText(layer.note, `Loading regional ${layer.noun}…`);
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const results = await res.json();
    if (request !== gridRequest || !$(layer.toggle)?.checked) return; // switched off or replaced while loading

    gridLayer?.remove();
    gridLayer = L.layerGroup(
      cells.map((cell, i) => {
        const raw = results[i]?.current?.[layer.variable];
        const v = raw == null ? null : layer.value(raw);
        const d = GRID_STEP / 2;
        const fill = v == null ? "#a0a8b5" : gridColor(layer, v);
        return L.rectangle(
          [
            [cell.lat - d, cell.lon - d],
            [cell.lat + d, cell.lon + d],
          ],
          { color: "#ffffff", weight: 1, fillColor: fill, fillOpacity: fill === "transparent" ? 0 : 0.6 }
        ).bindTooltip(v == null ? "No data" : layer.tip(v), { sticky: true, className: "cell-tip" });
      })
    ).addTo(map);
    marker?.bringToFront();

    // Zoom so the whole grid is visible.
    const extent = (half + 0.5) * GRID_STEP;
    map.fitBounds(
      [
        [location.latitude - extent, location.longitude - extent],
        [location.latitude + extent, location.longitude + extent],
      ],
      { padding: [20, 20] }
    );
    setText(layer.note, `${GRID_SIZE}×${GRID_SIZE} points, ~${Math.round(GRID_STEP * 69)} mi apart.`);
  } catch (e) {
    console.error(e);
    setText(layer.note, `Regional ${layer.noun} unavailable (${e.message}).`);
  }
}

const activeGridKey = () => Object.keys(GRID_LAYERS).find((key) => $(GRID_LAYERS[key].toggle)?.checked);

function setupGridLayers() {
  setText("snowLegendUnit", SNOW_UNIT);
  for (const [key, layer] of Object.entries(GRID_LAYERS)) {
    const toggle = $(layer.toggle);
    if (!toggle) continue;

    // Stepped legend: one block per bin, labelled with its lower bound.
    setHtml(
      layer.legend,
      `<div class="legend-steps">${layer.bins
        .map((b) => `<span style="background:${b.color === "transparent" ? "var(--surface)" : b.color}"></span>`)
        .join("")}</div>
       <div class="legend-steps labels">${layer.labels.map((l) => `<span>${escapeHtml(l)}</span>`).join("")}</div>`
    );

    toggle.addEventListener("change", () => {
      // Only one grid at a time: switching one on switches the others off.
      if (toggle.checked) {
        for (const other of Object.values(GRID_LAYERS)) {
          if (other === layer) continue;
          const otherToggle = $(other.toggle);
          if (otherToggle) otherToggle.checked = false;
          const otherCard = $(other.card);
          if (otherCard) otherCard.hidden = true;
        }
      }
      const card = $(layer.card);
      if (card) card.hidden = !toggle.checked;

      gridRequest++;
      gridLayer?.remove();
      gridLayer = null;
      if (!toggle.checked) return;
      if (currentLocation) loadGrid(key, currentLocation);
      else setText(layer.note, `Pick a location to map ${layer.noun} around it.`);
    });
  }
}

function useLocation(location, source) {
  // (common.js has already set currentLocation to this location)
  const grid = activeGridKey();
  if (grid) loadGrid(grid, location);
  const latLng = [location.latitude, location.longitude];
  const label = location.name || "Your location";

  map.setView(latLng, source === "saved" ? 8 : 9);
  if (marker) marker.remove();
  marker = locationMarker(latLng, label).addTo(map);

  setText("currentPlace", label);
  fetchWeather(location.latitude, location.longitude);
}

// ==========================================================================
// Map overlays: RainViewer radar + NASA GIBS GOES-East satellite, animated together
// --------------------------------------------------------------------------
// One timeline (the radar frame times, past ~2 hours every 10 min) drives both
// layers. Every frame of a layer that's switched on sits on the map with only the
// current one visible, so playback never waits for tiles.
// ==========================================================================
const RADAR_OPACITY = 0.7;
const SATELLITE_OPACITY = 0.75;
const FRAME_MS = 500;
const LAST_FRAME_HOLD_MS = 1500; // pause on "now" before looping
const SATELLITE_STEP_MIN = 20; // satellite tiles are large, so use every other 10-min frame

const anim = { times: [], index: 0, timer: null }; // timeline in ms
const radar = { layers: [], on: false };
const satellite = { times: [], layers: [], forStep: [], on: false }; // forStep[i] -> satellite layer for step i

const clockTime = (date) => date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

const GIBS = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best";
const GOES_LAYER = "GOES-East_ABI_GeoColor";
const GOES_MATRIX = "GoogleMapsCompatible_Level7";

async function loadRadarFrames() {
  const res = await fetch("https://api.rainviewer.com/public/weather-maps.json");
  if (!res.ok) throw new Error(`RainViewer HTTP ${res.status}`);
  const data = await res.json();

  const frames = data.radar?.past || [];
  if (frames.length === 0) throw new Error("no radar frames");

  anim.times = frames.map((f) => f.time * 1000);
  // Free RainViewer tiles stop at zoom 7; Leaflet scales them up beyond that.
  radar.layers = frames.map((frame) =>
    L.tileLayer(`${data.host}${frame.path}/256/{z}/{x}/{y}/2/1_1.png`, {
      opacity: 0,
      zIndex: 3, // above the satellite layer
      maxNativeZoom: 7,
      maxZoom: 19,
      attribution: '<a href="https://www.rainviewer.com/">RainViewer</a>',
    })
  );
}

// GOES-East frames are every 10 minutes but arrive 30–60 min late and occasionally
// go missing, so ask GIBS which frames exist (DescribeDomains) instead of guessing.
async function availableSatelliteTimes(hours) {
  const iso = (date) => date.toISOString().slice(0, 19) + "Z";
  const now = new Date();
  const from = new Date(now.getTime() - hours * 60 * 60 * 1000);

  const res = await fetch(`${GIBS}/1.0.0/${GOES_LAYER}/default/${GOES_MATRIX}/all/${iso(from)}--${iso(now)}.xml`);
  if (!res.ok) throw new Error(`GIBS HTTP ${res.status}`);

  // <Domain> holds comma-separated "start/end/PT10M" ranges or single times.
  const domain = (await res.text()).match(/<Domain>([^<]+)<\/Domain>/)?.[1];
  if (!domain) throw new Error("no satellite frames");

  const times = [];
  for (const part of domain.split(",")) {
    const [start, end, period] = part.split("/");
    if (!end) {
      times.push(Date.parse(start));
      continue;
    }
    const stepMs = (Number(period?.match(/PT(\d+)M/)?.[1]) || 10) * 60 * 1000;
    for (let t = Date.parse(start); t <= Date.parse(end); t += stepMs) times.push(t);
  }
  return times.sort((a, b) => a - b);
}

async function loadSatelliteFrames() {
  const available = await availableSatelliteTimes(4);
  if (available.length === 0) throw new Error("no satellite frames");
  const onStep = (t) => new Date(t).getUTCMinutes() % SATELLITE_STEP_MIN === 0;

  // Without radar, the satellite frames from the last 2 hours become the timeline.
  if (anim.times.length === 0) {
    const cutoff = Date.now() - 2 * 60 * 60 * 1000;
    anim.times = available.filter((t) => t >= cutoff && onStep(t));
    if (anim.times.length === 0) anim.times = [available[available.length - 1]];
  }

  // Pair each step with the latest 20-minute frame at or before it; fall back to
  // any available frame when a 20-minute one is missing.
  const thinned = available.filter(onStep);
  const latestAtOrBefore = (list, t) => {
    let best = null;
    for (const s of list) if (s <= t) best = s;
    return best;
  };
  const picks = anim.times.map(
    (t) => latestAtOrBefore(thinned, t) ?? latestAtOrBefore(available, t) ?? thinned[0] ?? available[0]
  );

  satellite.times = [...new Set(picks)];
  satellite.forStep = picks.map((t) => satellite.times.indexOf(t));
  satellite.layers = satellite.times.map((t) =>
    L.tileLayer(
      `${GIBS}/${GOES_LAYER}/default/${new Date(t).toISOString().slice(0, 19)}Z/${GOES_MATRIX}/{z}/{y}/{x}.png`,
      {
        opacity: 0,
        zIndex: 2, // above the basemap, below radar
        maxNativeZoom: 7,
        maxZoom: 19,
        attribution: '<a href="https://www.earthdata.nasa.gov/gibs">NASA GIBS</a> / NOAA GOES-East',
      }
    )
  );
}

// Show timeline step i on every layer that's switched on.
function showStep(i) {
  anim.index = i;
  radar.layers.forEach((layer, j) => layer.setOpacity(radar.on && j === i ? RADAR_OPACITY : 0));
  satellite.layers.forEach((layer, j) =>
    layer.setOpacity(satellite.on && j === satellite.forStep[i] ? SATELLITE_OPACITY : 0)
  );

  const slider = $("radarSlider");
  if (slider) slider.value = String(i);

  const stepTime = clockTime(new Date(anim.times[i]));
  const latest = i === anim.times.length - 1 ? " · latest" : "";
  const satTime = satellite.layers.length ? clockTime(new Date(satellite.times[satellite.forStep[i]])) : null;

  let label = `${stepTime}${latest}`;
  if (satellite.on && satTime) label = radar.on ? `Radar ${stepTime} · Satellite ${satTime}` : `Satellite ${satTime}`;
  setText("radarTime", label);
}

function setPlaying(playing) {
  clearTimeout(anim.timer);
  anim.timer = null;

  const button = $("btnRadarPlay");
  if (button) {
    button.innerHTML = icon(playing ? "pause" : "play");
    button.setAttribute("aria-label", playing ? "Pause animation" : "Play animation");
    button.title = button.getAttribute("aria-label");
  }
  if (!playing) return;

  const step = () => {
    const next = (anim.index + 1) % anim.times.length;
    showStep(next);
    anim.timer = setTimeout(step, next === anim.times.length - 1 ? LAST_FRAME_HOLD_MS : FRAME_MS);
  };
  anim.timer = setTimeout(step, FRAME_MS);
}

// The player (bottom-left card) is greyed out unless radar or satellite is on.
function refreshPlayer() {
  const enabled = radar.on || satellite.on;
  if (!enabled) setPlaying(false);
  $("radarPlayer")?.classList.toggle("is-disabled", !enabled);
  for (const id of ["btnRadarPlay", "radarSlider"]) {
    const el = $(id);
    if (el) el.disabled = !enabled;
  }
  showStep(anim.index);
}

function setLayerOn(group, on) {
  group.on = on;
  group.layers.forEach((layer) => (on ? layer.addTo(map) : map.removeLayer(layer)));
  refreshPlayer();
}

function setupAnimationControls() {
  const slider = $("radarSlider");
  if (slider) {
    slider.max = String(anim.times.length - 1);
    slider.addEventListener("input", () => {
      setPlaying(false);
      showStep(Number(slider.value));
    });
  }
  $("btnRadarPlay")?.addEventListener("click", () => setPlaying(anim.timer === null));
  setPlaying(false); // draw the play icon

  anim.index = anim.times.length - 1;
  refreshPlayer();
  const player = $("radarPlayer");
  if (player) player.hidden = false;
}

function enableToggle(id, group) {
  const toggle = $(id);
  if (!toggle || group.layers.length === 0) return;
  toggle.disabled = false;
  toggle.addEventListener("change", () => setLayerOn(group, toggle.checked));
}

// Reload radar + satellite frames (auto-refresh), keeping which layers are on and playback.
async function refreshOverlays() {
  const wasPlaying = anim.timer !== null;
  setPlaying(false);
  [...radar.layers, ...satellite.layers].forEach((layer) => map.removeLayer(layer));
  anim.times = [];
  radar.layers = [];
  Object.assign(satellite, { times: [], layers: [], forStep: [] });

  try {
    await loadRadarFrames();
  } catch (e) {
    console.warn("Radar refresh failed:", e);
  }
  try {
    await loadSatelliteFrames();
  } catch (e) {
    console.warn("Satellite refresh failed:", e);
  }
  if (!anim.times.length) return;

  const slider = $("radarSlider");
  if (slider) slider.max = String(anim.times.length - 1);
  anim.index = anim.times.length - 1;
  if (radar.on) radar.layers.forEach((layer) => layer.addTo(map));
  if (satellite.on) satellite.layers.forEach((layer) => layer.addTo(map));
  refreshPlayer();
  if (wasPlaying) setPlaying(true);
}

async function setupOverlays() {
  const notes = [];

  try {
    await loadRadarFrames();
    notes.push("Radar and satellite cover the past 2 hours");
  } catch (e) {
    console.error("Radar unavailable:", e);
    notes.push("Radar unavailable");
  }

  try {
    await loadSatelliteFrames();
    notes.push("satellite runs 30–60 min behind (Americas only)");
  } catch (e) {
    console.error("Satellite imagery unavailable:", e);
    notes.push("satellite unavailable");
  }

  if (anim.times.length) {
    setupAnimationControls();
    enableToggle("toggleRadar", radar);
    enableToggle("toggleClouds", satellite);
  }
  setText("layerNote", `${notes.join(" · ")}.`);
}

// ==========================================================================
// Page setup
// ==========================================================================
document.addEventListener("DOMContentLoaded", () => {
  map = createBaseMap({ center: DEFAULT_CENTER, zoom: 6, basemap: "streets" });
  setupOverlays();
  setupGridLayers();
  setupLocationPanel(useLocation);

  // Auto-refresh: conditions and the radar/satellite timeline every 10 minutes.
  autoRefresh(async () => {
    if (currentLocation) await fetchWeather(currentLocation.latitude, currentLocation.longitude, { quiet: true });
    await refreshOverlays();
  }, 10);
});

// sky.js — Sky page: sun and moon times, twilight, planets tonight, meteor showers
// and the day/night line on the map. Requires common.js, charts.js and
// astronomy-engine (window.Astronomy).
//
// Everything astronomical is computed in the browser. Open-Meteo is used only for
// the location's UTC offset and tonight's cloud cover.

let map;
let userMarker = null;
let userLocation = null;
let nightLayer = null;
let sunMarker = null;
let moonMarker = null;
let utcOffsetSec = null; // the location's UTC offset (from Open-Meteo), seconds

const A = () => window.Astronomy;
const DAY_MS = 86400000;
const toRad = (d) => (d * Math.PI) / 180;
const toDeg = (r) => (r * 180) / Math.PI;

// ==========================================================================
// Time formatting in the chosen location's local time
// ==========================================================================
function offsetFor(location) {
  return utcOffsetSec ?? Math.round(location.longitude / 15) * 3600; // fallback: solar time zone
}

function localFormat(date, options) {
  if (!date) return "—";
  const shifted = new Date(date.getTime() + offsetFor(userLocation) * 1000);
  return shifted.toLocaleString(undefined, { timeZone: "UTC", ...options });
}
const localClock = (date) => localFormat(date, { hour: "numeric", minute: "2-digit" });
const localDay = (date) => localFormat(date, { weekday: "short", month: "short", day: "numeric" });

// UTC instant of the location's most recent local midnight.
function localMidnight(location, at = Date.now()) {
  const off = offsetFor(location) * 1000;
  const local = new Date(at + off);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - off);
}

function durationText(ms) {
  if (!Number.isFinite(ms)) return "—";
  const minutes = Math.round(Math.abs(ms) / 60000);
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

const compass = (deg) =>
  ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"][
    Math.round((((deg % 360) + 360) % 360) / 22.5) % 16
  ];

// ==========================================================================
// Sun
// ==========================================================================
function observerOf(location) {
  return new (A().Observer)(location.latitude, location.longitude, 0);
}

const search = (fn) => {
  try {
    return fn()?.date || null;
  } catch {
    return null; // e.g. no event in the window (polar day/night)
  }
};

function sunDay(location, start) {
  const Ast = A();
  const obs = observerOf(location);
  const sun = Ast.Body.Sun;
  const rise = search(() => Ast.SearchRiseSet(sun, obs, +1, start, 1));
  const set = search(() => Ast.SearchRiseSet(sun, obs, -1, start, 1));
  const alt = (dir, deg) => search(() => Ast.SearchAltitude(sun, obs, dir, start, 1, deg));
  return {
    rise,
    set,
    noon: search(() => Ast.SearchHourAngle(sun, obs, 0, start, +1).time),
    civilDawn: alt(+1, -6),
    nauticalDawn: alt(+1, -12),
    astroDawn: alt(+1, -18),
    civilDusk: alt(-1, -6),
    nauticalDusk: alt(-1, -12),
    astroDusk: alt(-1, -18),
    goldenMorningEnd: alt(+1, 6),
    goldenEveningStart: alt(-1, 6),
  };
}

function sunAltitude(location, date) {
  const Ast = A();
  const obs = observerOf(location);
  const eq = Ast.Equator(Ast.Body.Sun, date, obs, true, true);
  return Ast.Horizon(date, obs, eq.ra, eq.dec, "normal").altitude;
}

function renderSunTimes(today) {
  const rows = [
    ["Astronomical dawn", today.astroDawn, "Sky starts to brighten"],
    ["Nautical dawn", today.nauticalDawn, "Horizon becomes visible"],
    ["Civil dawn", today.civilDawn, "Enough light to be outdoors"],
    ["Sunrise", today.rise, ""],
    ["Golden hour ends", today.goldenMorningEnd, "Soft, warm light until now"],
    ["Solar noon", today.noon, "Sun at its highest"],
    ["Golden hour begins", today.goldenEveningStart, "Best light for photos"],
    ["Sunset", today.set, ""],
    ["Civil dusk", today.civilDusk, "Brightest stars and planets appear"],
    ["Nautical dusk", today.nauticalDusk, "Horizon fades from view"],
    ["Astronomical dusk", today.astroDusk, "Fully dark sky"],
  ];
  setHtml(
    "sunTimes",
    `<ol class="list compact">${rows
      .map(
        ([label, date, note]) => `
      <li><div class="list-item" style="cursor:default">
        <span>
          <span class="list-title">${label}</span>
          ${note ? `<span class="list-meta">${note}</span>` : ""}
        </span>
        <span class="list-value">${date ? localClock(date) : "—"}</span>
      </div></li>`
      )
      .join("")}</ol>
     <p class="updated">Local time at this location. “—” means it doesn't happen today (for example, during polar summer).</p>`
  );
}

// ==========================================================================
// Moon
// ==========================================================================
const PHASE_NAMES = [
  [22.5, "New moon"],
  [67.5, "Waxing crescent"],
  [112.5, "First quarter"],
  [157.5, "Waxing gibbous"],
  [202.5, "Full moon"],
  [247.5, "Waning gibbous"],
  [292.5, "Last quarter"],
  [337.5, "Waning crescent"],
  [361, "New moon"],
];
const phaseName = (deg) => PHASE_NAMES.find(([max]) => deg < max)[1];

// Small SVG of the lit part of the moon (northern-hemisphere view: waxing lit on the right).
function moonSvg(phaseDeg, size = 64, southern = false) {
  const r = size / 2 - 2;
  const c = size / 2;
  const k = Math.cos(toRad(phaseDeg)); // 1 = new, -1 = full
  const waxing = phaseDeg < 180;
  const litRight = southern ? !waxing : waxing;
  const sweepOuter = litRight ? 1 : 0;
  const rx = Math.abs(k) * r;
  const sweepInner = k > 0 ? (litRight ? 0 : 1) : litRight ? 1 : 0;
  return `<svg class="moon-svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">
    <circle cx="${c}" cy="${c}" r="${r}" fill="var(--moon-dark)"/>
    <path d="M${c},${c - r} A${r},${r} 0 0 ${sweepOuter} ${c},${c + r} A${rx},${r} 0 0 ${sweepInner} ${c},${c - r}Z" fill="var(--moon-lit)"/>
    <circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="var(--border-strong)"/>
  </svg>`;
}

function moonInfo(location, start) {
  const Ast = A();
  const now = new Date();
  const obs = observerOf(location);
  const phase = Ast.MoonPhase(now);
  const lit = Ast.Illumination(Ast.Body.Moon, now).phase_fraction;

  // Next new, first quarter, full and last quarter.
  const quarters = [];
  let q = Ast.SearchMoonQuarter(now);
  for (let i = 0; i < 4; i++) {
    quarters.push(q);
    q = Ast.NextMoonQuarter(q);
  }
  return {
    phase,
    lit,
    rise: search(() => Ast.SearchRiseSet(Ast.Body.Moon, obs, +1, start, 1)),
    set: search(() => Ast.SearchRiseSet(Ast.Body.Moon, obs, -1, start, 1)),
    quarters,
  };
}

function renderMoon(moon) {
  const names = ["New moon", "First quarter", "Full moon", "Last quarter"];
  const southern = userLocation.latitude < 0;
  setHtml(
    "moonOut",
    `
    <div class="hero">
      ${moonSvg(moon.phase, 64, southern)}
      <div>
        <div class="hero-value">${Math.round(moon.lit * 100)}<small>% lit</small></div>
        <div class="hero-label">${phaseName(moon.phase)}</div>
      </div>
    </div>
    <dl class="popup-grid" style="margin-top:14px">
      <dt>Moonrise today</dt><dd>${localClock(moon.rise)}</dd>
      <dt>Moonset today</dt><dd>${localClock(moon.set)}</dd>
    </dl>
    <ol class="list compact" style="margin-top:12px">${moon.quarters
      .map(
        (q) => `
      <li><div class="list-item" style="cursor:default">
        <span class="list-title">${names[q.quarter]}</span>
        <span class="list-value">${localDay(q.time.date)}, ${localClock(q.time.date)}</span>
      </div></li>`
      )
      .join("")}</ol>`
  );
}

// ==========================================================================
// Planets tonight
// ==========================================================================
const PLANETS = ["Mercury", "Venus", "Mars", "Jupiter", "Saturn"];

function planetsTonight(location, today, tomorrow) {
  const Ast = A();
  const obs = observerOf(location);
  // Dark enough to see planets: from civil dusk tonight to civil dawn tomorrow.
  const from = today.civilDusk || today.set;
  const to = tomorrow.civilDawn || tomorrow.rise;
  if (!from || !to || to <= from) return { from, to, planets: [] };

  const planets = PLANETS.map((name) => {
    let best = null;
    for (let t = from.getTime(); t <= to.getTime(); t += 15 * 60000) {
      const date = new Date(t);
      const eq = Ast.Equator(Ast.Body[name], date, obs, true, true);
      const hor = Ast.Horizon(date, obs, eq.ra, eq.dec, "normal");
      if (!best || hor.altitude > best.altitude) best = { date, altitude: hor.altitude, azimuth: hor.azimuth };
    }
    return { name, ...best, mag: Ast.Illumination(Ast.Body[name], best.date).mag };
  });
  return { from, to, planets };
}

function renderPlanets({ from, to, planets }) {
  if (!planets.length) {
    setHtml("planetsOut", emptyState("moon", "The sky doesn't get dark enough tonight to see planets here."));
    return;
  }
  const visible = planets.filter((p) => p.altitude >= 10).sort((a, b) => a.mag - b.mag);
  const hidden = planets.filter((p) => p.altitude < 10);
  setHtml(
    "planetsOut",
    `<ol class="list">${visible
      .map(
        (p) => `
      <li><div class="list-item" style="cursor:default">
        <span class="badge visible">${Math.round(p.altitude)}°</span>
        <span>
          <span class="list-title">${p.name}</span>
          <span class="list-meta">Highest around ${localClock(p.date)}, look ${compass(p.azimuth)} · magnitude ${p.mag.toFixed(1)}</span>
        </span>
        <span class="level-tag good">${p.mag < 0 ? "Very bright" : p.mag < 1.5 ? "Bright" : "Faint"}</span>
      </div></li>`
      )
      .join("")}${hidden
      .map(
        (p) => `
      <li><div class="list-item" style="cursor:default">
        <span class="badge">${Math.max(0, Math.round(p.altitude))}°</span>
        <span>
          <span class="list-title">${p.name}</span>
          <span class="list-meta">${p.altitude > 0 ? "Too low in the sky" : "Below the horizon while it's dark"}</span>
        </span>
        <span class="level-tag">Not visible</span>
      </div></li>`
      )
      .join("")}</ol>
     <p class="updated">Between ${localClock(from)} and ${localClock(to)}. Badge shows the highest point above the horizon; lower magnitudes are brighter.</p>`
  );
}

// ==========================================================================
// Meteor showers (dates of peak activity; vary by a day or so each year)
// ==========================================================================
const SHOWERS = [
  { name: "Quadrantids", month: 1, day: 3, zhr: 110, radiant: "Boötes" },
  { name: "Lyrids", month: 4, day: 22, zhr: 18, radiant: "Lyra" },
  { name: "Eta Aquariids", month: 5, day: 6, zhr: 50, radiant: "Aquarius" },
  { name: "Southern Delta Aquariids", month: 7, day: 30, zhr: 25, radiant: "Aquarius" },
  { name: "Perseids", month: 8, day: 12, zhr: 100, radiant: "Perseus" },
  { name: "Draconids", month: 10, day: 8, zhr: 10, radiant: "Draco" },
  { name: "Orionids", month: 10, day: 21, zhr: 20, radiant: "Orion" },
  { name: "Southern Taurids", month: 11, day: 5, zhr: 5, radiant: "Taurus" },
  { name: "Northern Taurids", month: 11, day: 12, zhr: 5, radiant: "Taurus" },
  { name: "Leonids", month: 11, day: 17, zhr: 15, radiant: "Leo" },
  { name: "Geminids", month: 12, day: 14, zhr: 150, radiant: "Gemini" },
  { name: "Ursids", month: 12, day: 22, zhr: 10, radiant: "Ursa Minor" },
];

function renderShowers() {
  const Ast = A();
  const now = new Date();
  const year = now.getUTCFullYear();
  const upcoming = SHOWERS.map((s) => {
    let peak = new Date(Date.UTC(year, s.month - 1, s.day, 9)); // ~4 am in the Americas
    if (peak.getTime() < now.getTime() - DAY_MS) peak = new Date(Date.UTC(year + 1, s.month - 1, s.day, 9));
    return { ...s, peak, moonLit: Ast.Illumination(Ast.Body.Moon, peak).phase_fraction };
  })
    .sort((a, b) => a.peak - b.peak)
    .slice(0, 6);

  setHtml(
    "showersOut",
    `<ol class="list">${upcoming
      .map((s) => {
        const days = Math.round((s.peak - now) / DAY_MS);
        const moon = s.moonLit < 0.35 ? ["Dark sky", "good"] : s.moonLit < 0.7 ? ["Some moonlight", ""] : ["Bright moon", "bad"];
        return `
      <li><div class="list-item" style="cursor:default">
        <span class="badge">${s.zhr}</span>
        <span>
          <span class="list-title">${s.name}</span>
          <span class="list-meta">Peaks ${s.peak.toLocaleDateString(undefined, { month: "short", day: "numeric" })} (${days <= 0 ? "now" : `in ${days} day${days === 1 ? "" : "s"}`}) · from ${s.radiant} · moon ${Math.round(s.moonLit * 100)}% lit</span>
        </span>
        <span class="level-tag ${moon[1]}">${moon[0]}</span>
      </div></li>`;
      })
      .join("")}</ol>
     <p class="updated">Badge shows the zenithal hourly rate: meteors per hour under perfect dark skies. Expect fewer from towns. Best after midnight.</p>`
  );
}

// ==========================================================================
// Cloud cover tonight (Open-Meteo)
// ==========================================================================
async function fetchLocalWeather(location) {
  const params = new URLSearchParams({
    latitude: location.latitude,
    longitude: location.longitude,
    hourly: "cloud_cover",
    forecast_days: 3,
    timezone: "auto",
  });
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function renderClouds(weather, from, to) {
  const box = $("cloudChart");
  if (!box) return;
  if (!weather || !from || !to) {
    box.innerHTML = emptyState("cloud", weather ? "No dark hours tonight at this location." : "Cloud cover is unavailable right now.");
    return;
  }
  const off = weather.utc_offset_seconds * 1000;
  const points = weather.hourly.time
    .map((t, i) => {
      const [d, hm] = t.split("T");
      const [y, mo, da] = d.split("-").map(Number);
      const [hh, mm] = hm.split(":").map(Number);
      return { utc: Date.UTC(y, mo - 1, da, hh, mm) - off, time: t, value: weather.hourly.cloud_cover[i] };
    })
    .filter((p) => p.utc >= from.getTime() - 3600000 && p.utc <= to.getTime() && p.value != null)
    .map((p) => ({ ...p, label: formatHour(p.time) }));

  if (!points.length) {
    box.innerHTML = emptyState("cloud", "No cloud forecast for tonight.");
    return;
  }
  const avg = points.reduce((s, p) => s + p.value, 0) / points.length;
  setText(
    "cloudSub",
    `Cloud cover from dusk to dawn: ${avg < 25 ? "mostly clear, a good night for stargazing" : avg < 60 ? "partly cloudy, with gaps for stargazing" : "mostly cloudy"}`
  );
  mountChart(box, {
    type: "bar",
    data: points,
    yMax: 100,
    yTicks: [0, 25, 50, 75, 100],
    height: 180,
    colorFor: (v) => (v < 25 ? "var(--series-1)" : v < 60 ? "#8fa3bd" : "#a0a8b5"),
    formatValue: (v) => `${v}% cloud cover`,
    formatNote: (d) => formatLocalTime(d.time, { weekday: "short", hour: "numeric" }),
    labelEvery: Math.max(1, Math.round(points.length / 8)),
    ariaLabel: `Hourly cloud cover tonight, averaging ${Math.round(avg)} percent.`,
  });
}

// ==========================================================================
// Map: day/night line with twilight bands, and the points under the sun and moon
// ==========================================================================
function subPoint(body, date) {
  const Ast = A();
  const eq = Ast.Equator(Ast.Body[body], date, new (Ast.Observer)(0, 0, 0), true, true);
  let lon = (eq.ra - Ast.SiderealTime(date)) * 15;
  lon = ((((lon + 180) % 360) + 360) % 360) - 180;
  return { lat: eq.dec, lon };
}

// Latitude on a meridian where the sun stands at `altitude` degrees (closest to the terminator).
function latitudeAtAltitude(decDeg, hourAngleDeg, altitude) {
  const d = toRad(decDeg);
  const a = Math.sin(d);
  const b = Math.cos(d) * Math.cos(toRad(hourAngleDeg));
  const r = Math.hypot(a, b);
  const theta = Math.atan2(b, a);
  const s = Math.sin(toRad(altitude)) / r;
  if (s > 1 || s < -1) return null; // this meridian never reaches that altitude
  const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));
  const base = -theta; // the terminator (altitude 0) solution family
  const candidates = [wrap(Math.asin(s) - theta), wrap(Math.PI - Math.asin(s) - theta)].filter((x) => Math.abs(x) <= Math.PI / 2 + 1e-9);
  if (!candidates.length) return null;
  candidates.sort((x, y) => Math.abs(wrap(x - base)) - Math.abs(wrap(y - base)));
  return toDeg(candidates[0]);
}

function nightPolygon(sub, altitude) {
  const pole = sub.lat >= 0 ? -85 : 85; // the dark pole
  const pts = [];
  for (let lon = -180; lon <= 180; lon += 2) {
    let lat = latitudeAtAltitude(sub.lat, lon - sub.lon, altitude);
    if (lat == null) lat = pole; // whole meridian on the bright side at this angle: hug the dark pole
    pts.push([Math.max(-85, Math.min(85, lat)), lon]);
  }
  return [[pole, -180], ...pts, [pole, 180]];
}

function renderDayNight() {
  const now = new Date();
  const sun = subPoint("Sun", now);
  const moon = subPoint("Moon", now);
  const shades = [0, -6, -12, -18].map((alt) => nightPolygon(sun, alt));

  nightLayer?.remove();
  nightLayer = L.layerGroup(
    shades.map((ring) =>
      L.polygon(ring, { stroke: false, fillColor: "#020814", fillOpacity: 0.2, interactive: false })
    )
  ).addTo(map);
  nightLayer.eachLayer((l) => l.bringToBack());

  const iconFor = (name, cls) =>
    L.divIcon({ className: `sky-icon ${cls}`, html: icon(name), iconSize: [28, 28], iconAnchor: [14, 14] });
  if (!sunMarker) {
    sunMarker = L.marker([sun.lat, sun.lon], { icon: iconFor("sun", "sun"), title: "Sun directly overhead here", zIndexOffset: 500 }).addTo(map);
    moonMarker = L.marker([moon.lat, moon.lon], { icon: iconFor("moon", "moon"), title: "Moon directly overhead here", zIndexOffset: 400 }).addTo(map);
  }
  sunMarker.setLatLng([sun.lat, sun.lon]).bindTooltip(`Sun overhead · ${Math.abs(sun.lat).toFixed(1)}°${sun.lat >= 0 ? "N" : "S"}`);
  moonMarker.setLatLng([moon.lat, moon.lon]).bindTooltip(`Moon overhead · ${Math.abs(moon.lat).toFixed(1)}°${moon.lat >= 0 ? "N" : "S"}`);
  setText("skyNote", `Shading deepens through civil, nautical and astronomical twilight into night. Updated ${nowClock()}.`);
}

// ==========================================================================
// Key figures
// ==========================================================================
function renderStats(today, yesterday, moon) {
  if (!today) {
    setHtml(
      "skyStats",
      ["Sunrise", "Sunset", "Daylight", "Moon"]
        .map((l) => `<div class="stat"><div class="stat-label">${l}</div><div class="stat-value">—</div><div class="stat-note">Set a location to see</div></div>`)
        .join("")
    );
    return;
  }
  const length = today.rise && today.set ? today.set - today.rise : NaN;
  const prev = yesterday.rise && yesterday.set ? yesterday.set - yesterday.rise : NaN;
  const change = length - prev;
  const altNow = sunAltitude(userLocation, new Date());
  const polar = !today.rise && !today.set ? (altNow > 0 ? "Sun up all day" : "Sun down all day") : null;

  setHtml(
    "skyStats",
    `
    <div class="stat">
      <div class="stat-label">${icon("sunrise")}Sunrise</div>
      <div class="stat-value" style="font-size:24px">${today.rise ? localClock(today.rise) : "—"}</div>
      <div class="stat-note">${today.civilDawn ? `First light ${localClock(today.civilDawn)}` : polar || "—"}</div>
    </div>
    <div class="stat">
      <div class="stat-label">${icon("sun")}Sunset</div>
      <div class="stat-value" style="font-size:24px">${today.set ? localClock(today.set) : "—"}</div>
      <div class="stat-note">${today.civilDusk ? `Last light ${localClock(today.civilDusk)}` : polar || "—"}</div>
    </div>
    <div class="stat">
      <div class="stat-label">${icon("clock")}Daylight</div>
      <div class="stat-value" style="font-size:24px">${Number.isFinite(length) ? durationText(length) : polar || "—"}</div>
      <div class="stat-note">${
        !Number.isFinite(change)
          ? "—"
          : Math.abs(change) < 60000
            ? `Under a minute ${change >= 0 ? "longer" : "shorter"} than yesterday`
            : `${Math.round(Math.abs(change) / 60000)} min ${change >= 0 ? "longer" : "shorter"} than yesterday`
      }</div>
    </div>
    <div class="stat">
      <div class="stat-label">${icon("moon")}Moon</div>
      <div class="stat-value" style="font-size:24px">${Math.round(moon.lit * 100)}<span class="stat-unit">% lit</span></div>
      <div class="stat-note">${phaseName(moon.phase)}</div>
    </div>`
  );
}

// ==========================================================================
// Location + page setup
// ==========================================================================
let request = 0;

async function useLocation(location, source) {
  const mine = ++request;
  userLocation = location;
  const latLng = [location.latitude, location.longitude];
  userMarker?.remove();
  userMarker = locationMarker(latLng, location.name || "Your location").addTo(map);
  const keepView = source === "refresh" || (source === "saved" && OPENED_WITH_MAP_VIEW);
  if (!keepView) map.setView(latLng, 4);

  let weather = null;
  try {
    weather = await fetchLocalWeather(location);
    if (mine !== request) return;
    utcOffsetSec = weather.utc_offset_seconds;
  } catch (e) {
    console.error("Open-Meteo unavailable, using solar time:", e);
    utcOffsetSec = null;
  }

  const midnight = localMidnight(location);
  const today = sunDay(location, midnight);
  const yesterday = sunDay(location, new Date(midnight.getTime() - DAY_MS));
  const tomorrow = sunDay(location, new Date(midnight.getTime() + DAY_MS));
  const moon = moonInfo(location, midnight);
  const tonight = planetsTonight(location, today, tomorrow);

  const place = location.name ? location.name.split(",")[0] : "your location";
  setText("sunSub", `Today in ${place}, local time${utcOffsetSec == null ? " (approximate time zone)" : ""}`);
  renderStats(today, yesterday, moon);
  renderSunTimes(today);
  renderMoon(moon);
  renderPlanets(tonight);
  renderClouds(weather, tonight.from, tonight.to);
}

document.addEventListener("DOMContentLoaded", () => {
  map = createBaseMap({ center: [20, 0], zoom: 2 });
  renderStats(null);

  if (!window.Astronomy) {
    setText("skyNote", "The astronomy library didn't load, so sky data can't be computed.");
    setHtml("sunTimes", emptyState("alert", "The astronomy library didn't load. Check your connection and reload."));
    return;
  }

  renderDayNight();
  setInterval(renderDayNight, 60000);
  renderShowers();
  setupLocationPanel(useLocation);

  // Times roll over at midnight and cloud forecasts update: recompute hourly.
  autoRefresh(async () => {
    if (userLocation) await useLocation(userLocation, "refresh");
  }, 60);
});

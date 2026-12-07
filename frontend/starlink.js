// starlink.js — Starlink page: the whole constellation, live. Requires common.js,
// charts.js and satellite.js (SGP4 orbit propagation).
//
// One file of orbital elements (TLEs) for every Starlink satellite comes from CelesTrak;
// every position is then computed in the browser and refreshed every 10 seconds.

let map;
let userLocation = null;
let userMarker = null;
let sats = []; // { name, rec, year, marker }
let renderer = null;
let timer = null;

const REFRESH_MS = 10 * 1000;
const DISH_MIN_ELEVATION = 25; // Starlink dishes connect to satellites at least ~25° up
const COLOR = "#6a4fd1";
const OVERHEAD_COLOR = "#e0702e";

// ==========================================================================
// Orbit data
// ==========================================================================
// CelesTrak updates orbits every 2 hours and refuses (HTTP 403) a second download of the
// same file from one network within that time, which a household or office sharing an
// address can hit. So: keep the 1.7 MB file in the browser's cache for 2 hours, fall back
// to CelesTrak's SpaceX-supplied file (its own limit), then to the last saved copy.
const STARLINK_SOURCES = [
  "https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=tle",
  "https://celestrak.org/NORAD/elements/supplemental/sup-gp.php?FILE=starlink&FORMAT=tle",
];
const STARLINK_KEY = STARLINK_SOURCES[0]; // one cache entry, whichever source filled it
const STARLINK_CACHE = "nerdmap-starlink";
const TLE_CACHE_MS = 2 * 60 * 60 * 1000;

async function starlinkText() {
  const cache = window.caches ? await caches.open(STARLINK_CACHE).catch(() => null) : null;
  const cached = await cache?.match(STARLINK_KEY);
  if (cached && Date.now() - Number(cached.headers.get("x-fetched-at")) < TLE_CACHE_MS) return cached.text();

  let error;
  for (const url of STARLINK_SOURCES) {
    try {
      const res = await fetch(url);
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status}`);
        if (res.status === 403) {
          err.userMessage = "CelesTrak allows each network one download every 2 hours, and another device here got there first. Try again later.";
        }
        throw err;
      }
      const text = await res.text();
      if (!text.includes("STARLINK")) throw new Error("unexpected response");
      cache?.put(STARLINK_KEY, new Response(text, { headers: { "x-fetched-at": String(Date.now()) } })).catch(() => {});
      return text;
    } catch (e) {
      error = e;
    }
  }
  if (cached) return cached.text(); // stale beats nothing
  throw error;
}

// TLE line 1, columns 10–11: the last two digits of the launch year.
function launchYear(line1) {
  const yy = Number(line1.slice(9, 11));
  return Number.isFinite(yy) ? (yy < 57 ? 2000 + yy : 1900 + yy) : null;
}

async function loadStarlink() {
  const lines = (await starlinkText()).split(/\r?\n/).map((l) => l.trim());
  const list = [];
  for (let i = 0; i + 2 < lines.length; i++) {
    if (lines[i + 1]?.startsWith("1 ") && lines[i + 2]?.startsWith("2 ")) {
      try {
        list.push({ name: lines[i], rec: satellite.twoline2satrec(lines[i + 1], lines[i + 2]), year: launchYear(lines[i + 1]) });
      } catch {
        /* skip a malformed element set */
      }
      i += 2;
    }
  }
  return list;
}

// ==========================================================================
// Positions (every 10 s while the tab is visible)
// ==========================================================================
function observerOf(location) {
  return { latitude: toRad(location.latitude), longitude: toRad(location.longitude), height: 0.1 };
}

function update() {
  if (!sats.length || document.hidden) return;
  const date = new Date();
  const gmst = satellite.gstime(date);
  const observer = userLocation ? observerOf(userLocation) : null;
  const altitudes = [];
  const overhead = [];

  for (const s of sats) {
    const pv = satellite.propagate(s.rec, date);
    if (!pv.position) {
      s.marker?.remove();
      continue;
    }
    const geo = satellite.eciToGeodetic(pv.position, gmst);
    const lat = satellite.degreesLat(geo.latitude);
    const lon = satellite.degreesLong(geo.longitude);
    altitudes.push(geo.height);

    let up = false;
    if (observer) {
      const look = satellite.ecfToLookAngles(observer, satellite.eciToEcf(pv.position, gmst));
      const elevation = toDeg(look.elevation);
      if (elevation > 0) overhead.push({ s, elevation, azimuth: toDeg(look.azimuth), height: geo.height });
      up = elevation >= DISH_MIN_ELEVATION;
    }

    const style = up
      ? { radius: 3, fillColor: OVERHEAD_COLOR, fillOpacity: 1 }
      : { radius: 1.6, fillColor: COLOR, fillOpacity: 0.75 };
    if (!s.marker) {
      s.marker = L.circleMarker([lat, lon], { renderer, stroke: false, interactive: false, ...style }).addTo(map);
    } else {
      s.marker.setLatLng([lat, lon]);
      if (s.up !== up) s.marker.setStyle(style);
      if (!map.hasLayer(s.marker)) s.marker.addTo(map);
    }
    if (up) s.marker.bringToFront();
    s.up = up;
  }

  renderStats(altitudes, overhead);
  renderOverhead(overhead);
  setText("starlinkNote", `${formatNumber(altitudes.length)} satellites · positions every 10 s · updated ${nowClock()}`);
}

// ==========================================================================
// Rendering
// ==========================================================================
const distance = (km) => (METRIC ? `${formatNumber(km)} km` : `${formatNumber(km * 0.621371)} mi`);

function renderStats(altitudes, overhead) {
  const sorted = [...altitudes].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const thisYear = new Date().getUTCFullYear();
  const launched = sats.filter((s) => s.year === thisYear).length;
  const inView = overhead.filter((o) => o.elevation >= DISH_MIN_ELEVATION).length;

  const stat = (label, value, note) =>
    `<div class="stat"><div class="stat-label">${label}</div><div class="stat-value">${value}</div>${note ? `<div class="stat-note">${note}</div>` : ""}</div>`;
  setHtml(
    "starlinkStats",
    stat("In orbit", formatNumber(altitudes.length), "Satellites with current orbit data") +
      stat(
        "Above you now",
        userLocation ? formatNumber(overhead.length) : "—",
        userLocation ? `${formatNumber(inView)} high enough for a dish (25°+)` : "Set a location to see"
      ) +
      stat("Typical altitude", median ? distance(median) : "—", "Median height above Earth") +
      stat(`Launched in ${thisYear}`, formatNumber(launched), "Still in orbit")
  );
}

function renderOverhead(overhead) {
  if (!userLocation) return;
  const place = userLocation.name ? userLocation.name.split(",")[0] : "your location";
  setText("overheadSub", `Highest Starlink satellites over ${place} right now`);
  const top = overhead.sort((a, b) => b.elevation - a.elevation).slice(0, 8);
  if (!top.length) {
    setHtml("overheadList", emptyState("satellite", "No Starlink satellites are above your horizon at this moment."));
    return;
  }
  setHtml(
    "overheadList",
    `<ol class="list compact">${top
      .map(
        (o) => `
      <li><div class="list-item" style="cursor:default">
        <span class="badge${o.elevation >= DISH_MIN_ELEVATION ? " visible" : ""}">${Math.round(o.elevation)}°</span>
        <span>
          <span class="list-title">${escapeHtml(o.s.name)}</span>
          <span class="list-meta">Look ${compass(o.azimuth)} · ${distance(o.height)} up${o.s.year ? ` · launched ${o.s.year}` : ""}</span>
        </span>
      </div></li>`
      )
      .join("")}</ol>`
  );
}

function renderLaunchChart() {
  const counts = new Map();
  for (const s of sats) if (s.year) counts.set(s.year, (counts.get(s.year) || 0) + 1);
  const years = [...counts.keys()].sort((a, b) => a - b);
  if (!years.length) return;
  const data = [];
  for (let y = years[0]; y <= years[years.length - 1]; y++) data.push({ label: String(y), value: counts.get(y) || 0 });

  const peak = Math.max(...data.map((d) => d.value));
  const step = niceStep(peak / 4);
  const yMax = Math.ceil(peak / step) * step;
  const yTicks = [];
  for (let t = 0; t <= yMax; t += step) yTicks.push(t);

  mountChart($("launchChart"), {
    type: "bar",
    data,
    yMax,
    yTicks,
    color: COLOR,
    formatValue: (v) => `${formatNumber(v)} satellites`,
    formatNote: (d) => `Launched in ${d.label}, still in orbit`,
    ariaLabel: `Starlink satellites still in orbit by launch year, ${data[0].label} to ${data[data.length - 1].label}, peaking at ${formatNumber(peak)}.`,
  });
}

// ==========================================================================
// Location + page setup
// ==========================================================================
function useLocation(location) {
  userLocation = location;
  userMarker?.remove();
  userMarker = locationMarker([location.latitude, location.longitude], location.name || "Your location").addTo(map);
  update();
}

async function start() {
  setText("starlinkNote", "Loading the Starlink constellation (about 1.7 MB)…");
  try {
    sats = await loadStarlink();
  } catch (e) {
    console.error(e);
    setText("starlinkNote", "Couldn't load the constellation.");
    showUnavailable("overheadList", "Starlink orbit data", e, start);
    setHtml("launchChart", emptyState("clock", "Waiting for orbit data."));
    return;
  }
  renderLaunchChart();
  update();
  clearInterval(timer);
  timer = setInterval(update, REFRESH_MS);
}

document.addEventListener("DOMContentLoaded", async () => {
  map = createBaseMap({ center: [20, 0], zoom: 2 });
  renderer = L.canvas({ padding: 0.2 });
  setupLocationPanel(useLocation);
  document.addEventListener("visibilitychange", update); // catch up as soon as the tab is shown
  await start();

  // Orbit elements drift: reload them (from the 2-hour cache when fresh) every 2 hours.
  autoRefresh(async () => {
    sats.forEach((s) => s.marker?.remove());
    sats = await loadStarlink();
    renderLaunchChart();
    update();
  }, 120);
});

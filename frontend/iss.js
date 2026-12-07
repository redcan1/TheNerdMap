// iss.js — Satellite tracker (the ISS by default). Requires common.js and
// satellite.js (SGP4 orbit propagation).
//
// Each satellite's orbit (a TLE from CelesTrak) is fetched once; position, ground
// track and passes are then computed in the browser, so there's no polling of an
// API. The optional Starlink layer propagates the whole constellation the same way.

let map;
let satrec = null;
let tleEpoch = null;
let issMarker = null;
let footprint = null;
let trackLayer = null;
let userMarker = null;
let userLocation = null;
let follow = true;
let lastTrackAt = 0;
let sat = null; // the selected entry of SATELLITES

const EARTH_RADIUS_KM = 6371;
const MIN_PASS_ELEVATION = 10; // degrees above the horizon

// Satellites you can pick. All are in low Earth orbit, so they pass overhead.
const SATELLITES = [
  { id: "iss", catnr: 25544, name: "International Space Station", short: "ISS", about: "Crewed lab, about the size of a football field" },
  { id: "tiangong", catnr: 48274, name: "Tiangong space station", short: "Tiangong", about: "China's crewed space station" },
  { id: "hubble", catnr: 20580, name: "Hubble Space Telescope", short: "Hubble", about: "Optical space telescope, launched 1990" },
  { id: "noaa20", catnr: 43013, name: "NOAA-20 weather satellite", short: "NOAA-20", about: "Polar-orbiting weather satellite" },
  { id: "landsat9", catnr: 49260, name: "Landsat 9", short: "Landsat 9", about: "Earth-imaging satellite (NASA/USGS)" },
  { id: "terra", catnr: 25994, name: "Terra", short: "Terra", about: "NASA Earth-observing satellite" },
  { id: "aqua", catnr: 27424, name: "Aqua", short: "Aqua", about: "NASA Earth-observing satellite (water cycle)" },
];
const SAT_STORAGE_KEY = "satellite";

function pickInitialSatellite() {
  const fromUrl = new URLSearchParams(window.location.search).get("sat");
  let saved = null;
  try {
    saved = localStorage.getItem(SAT_STORAGE_KEY);
  } catch {
    /* storage blocked */
  }
  return SATELLITES.find((x) => x.id === fromUrl) || SATELLITES.find((x) => x.id === saved) || SATELLITES[0];
}

// ==========================================================================
// Orbit data
// ==========================================================================
const TLE_CACHE_MS = 2 * 60 * 60 * 1000;

function useTle(line1, line2) {
  satrec = satellite.twoline2satrec(line1, line2);
  tleEpoch = epochFromTle(line1);
}

async function loadTle({ fresh = false } = {}) {
  const TLE_CACHE_KEY = sat.catnr === 25544 ? "iss_tle" : `tle_${sat.catnr}`;
  if (!fresh) {
    try {
      const cached = JSON.parse(localStorage.getItem(TLE_CACHE_KEY));
      if (cached && Date.now() - cached.time < TLE_CACHE_MS) return useTle(cached.line1, cached.line2);
    } catch {
      /* no cache */
    }
  }

  const sources = [
    async () => {
      const res = await fetch(`https://celestrak.org/NORAD/elements/gp.php?CATNR=${sat.catnr}&FORMAT=tle`);
      if (!res.ok) throw new Error(`CelesTrak HTTP ${res.status}`);
      const lines = (await res.text()).trim().split(/\r?\n/).map((l) => l.trim());
      return [lines[lines.length - 2], lines[lines.length - 1]];
    },
    async () => {
      if (sat.catnr !== 25544) throw new Error("no backup source for this satellite");
      const res = await fetch("https://api.wheretheiss.at/v1/satellites/25544/tles");
      if (!res.ok) throw new Error(`wheretheiss HTTP ${res.status}`);
      const data = await res.json();
      return [data.line1, data.line2];
    },
  ];

  for (const source of sources) {
    try {
      const [line1, line2] = await source();
      if (line1?.startsWith("1 ") && line2?.startsWith("2 ")) {
        useTle(line1, line2);
        try {
          localStorage.setItem(TLE_CACHE_KEY, JSON.stringify({ time: Date.now(), line1, line2 }));
        } catch {
          /* storage blocked */
        }
        return;
      }
    } catch (e) {
      console.warn("TLE source failed:", e);
    }
  }
  throw new Error("no orbit data");
}

// TLE epoch: two-digit year + fractional day of year (columns 19–32 of line 1).
function epochFromTle(line1) {
  const year = 2000 + Number(line1.slice(18, 20));
  const day = Number(line1.slice(20, 32));
  return new Date(Date.UTC(year, 0, 1) + (day - 1) * 86400000);
}

// ==========================================================================
// Geometry helpers
// ==========================================================================
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const norm = (a) => Math.sqrt(dot(a, a));

function stateAt(date) {
  const pv = satellite.propagate(satrec, date);
  if (!pv.position) return null;
  const gmst = satellite.gstime(date);
  const geo = satellite.eciToGeodetic(pv.position, gmst);
  return {
    lat: satellite.degreesLat(geo.latitude),
    lon: satellite.degreesLong(geo.longitude),
    altKm: geo.height,
    speedKms: norm(pv.velocity),
    eci: pv.position,
    gmst,
  };
}

// Low-precision sun direction (unit vector in ECI), good to ~0.01°.
function sunDirection(date) {
  const n = date.getTime() / 86400000 + 2440587.5 - 2451545.0;
  const L = toRad((280.46 + 0.9856474 * n) % 360);
  const g = toRad((357.528 + 0.9856003 * n) % 360);
  const lambda = L + toRad(1.915) * Math.sin(g) + toRad(0.02) * Math.sin(2 * g);
  const epsilon = toRad(23.439 - 0.0000004 * n);
  return { x: Math.cos(lambda), y: Math.cos(epsilon) * Math.sin(lambda), z: Math.sin(epsilon) * Math.sin(lambda) };
}

// Is the satellite in sunlight? (cylindrical Earth-shadow model)
function isSunlit(eci, sun) {
  const along = dot(eci, sun);
  if (along > 0) return true;
  return Math.sqrt(dot(eci, eci) - along * along) > EARTH_RADIUS_KM;
}

function observerOf(location) {
  return { latitude: toRad(location.latitude), longitude: toRad(location.longitude), height: 0.1 };
}

// Sun elevation at the observer, in degrees (dark sky below about -6°).
function sunElevation(observer, gmst, sun) {
  const ecf = satellite.geodeticToEcf(observer);
  const up = {
    x: ecf.x * Math.cos(gmst) - ecf.y * Math.sin(gmst),
    y: ecf.x * Math.sin(gmst) + ecf.y * Math.cos(gmst),
    z: ecf.z,
  };
  return toDeg(Math.asin(dot(up, sun) / norm(up)));
}

function formatLatLon(lat, lon) {
  return `${Math.abs(lat).toFixed(1)}°${lat >= 0 ? "N" : "S"}, ${Math.abs(lon).toFixed(1)}°${lon >= 0 ? "E" : "W"}`;
}

// ==========================================================================
// Passes over the chosen location (next 3 days)
// ==========================================================================
function findPasses(location, days = 3, stepSec = 20) {
  const observer = observerOf(location);
  const passes = [];
  let current = null;
  const start = Date.now();

  for (let t = start; t < start + days * 86400000; t += stepSec * 1000) {
    const date = new Date(t);
    const state = stateAt(date);
    if (!state) continue;
    const look = satellite.ecfToLookAngles(observer, satellite.eciToEcf(state.eci, state.gmst));
    const elevation = toDeg(look.elevation);
    const azimuth = toDeg(look.azimuth);

    if (elevation >= MIN_PASS_ELEVATION) {
      const sun = sunDirection(date);
      const visibleNow = isSunlit(state.eci, sun) && sunElevation(observer, state.gmst, sun) < -6;
      if (!current) current = { start: date, startAz: azimuth, maxElevation: elevation, visible: false, sunlit: false, dark: false };
      current.end = date;
      current.endAz = azimuth;
      current.maxElevation = Math.max(current.maxElevation, elevation);
      current.visible ||= visibleNow;
      current.sunlit ||= isSunlit(state.eci, sun);
      current.dark ||= sunElevation(observer, state.gmst, sun) < -6;
    } else if (current) {
      passes.push(current);
      current = null;
      if (passes.length >= 12) break;
    }
  }
  return passes;
}

function passReason(p) {
  if (p.visible) return "Visible";
  if (!p.dark) return "Daylight";
  return "In Earth's shadow";
}

function renderPasses() {
  const box = $("passList");
  if (!box) return;
  if (!userLocation) {
    box.innerHTML = emptyState("map-pin", `Choose a location to see when ${sat.short === "ISS" ? "the ISS" : sat.short} passes over.`);
    return;
  }

  const passes = findPasses(userLocation);
  renderStats(passes);
  setText("passSub", `Next 3 days over ${userLocation.name ? userLocation.name.split(",")[0] : "your location"}, at least ${MIN_PASS_ELEVATION}° above the horizon`);

  if (passes.length === 0) {
    box.innerHTML = emptyState("satellite", "No passes above 10° in the next 3 days.");
    return;
  }

  box.innerHTML = `<ol class="list">${passes
    .slice(0, 8)
    .map((p) => {
      const minutes = Math.max(1, Math.round((p.end - p.start) / 60000));
      return `
      <li><div class="list-item" style="cursor:default">
        <span class="badge${p.visible ? " visible" : ""}">${Math.round(p.maxElevation)}°</span>
        <span>
          <span class="list-title">${p.start.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
          <span class="list-meta">${minutes} min · ${compass(p.startAz)} → ${compass(p.endAz)}</span>
        </span>
        <span class="level-tag${p.visible ? " good" : ""}">${passReason(p)}</span>
      </div></li>`;
    })
    .join("")}</ol>
    <p class="updated">Badge shows the highest point in the sky. “Visible” means ${sat.short === "ISS" ? "the ISS" : sat.short} is sunlit while your sky is dark: look for a steady, fast-moving star${sat.id === "iss" || sat.id === "tiangong" ? "" : " (smaller satellites can be faint; binoculars help)"}.</p>`;
}

// ==========================================================================
// Live position, ground track and key figures
// ==========================================================================
function splitAtAntimeridian(points) {
  const segments = [[]];
  for (let i = 0; i < points.length; i++) {
    if (i > 0 && Math.abs(points[i][1] - points[i - 1][1]) > 180) segments.push([]);
    segments[segments.length - 1].push(points[i]);
  }
  return segments;
}

function renderTrack() {
  const now = Date.now();
  const past = [];
  const future = [];
  for (let m = -45; m <= 95; m++) {
    const s = stateAt(new Date(now + m * 60000));
    if (!s) continue;
    (m <= 0 ? past : future).push([s.lat, s.lon]);
  }
  if (past.length && future.length) future.unshift(past[past.length - 1]);

  trackLayer?.remove();
  trackLayer = L.layerGroup([
    ...splitAtAntimeridian(past).map((seg) => L.polyline(seg, { color: "#5b8fc4", weight: 2, opacity: 0.7, dashArray: "4 6" })),
    ...splitAtAntimeridian(future).map((seg) => L.polyline(seg, { color: "#c0612a", weight: 2.5, opacity: 0.9 })),
  ]).addTo(map);
  lastTrackAt = now;
}

let lastStats = { passes: null };

function renderStats(passes = lastStats.passes) {
  lastStats.passes = passes;
  const s = satrec ? stateAt(new Date()) : null;
  const sunlit = s ? isSunlit(s.eci, sunDirection(new Date())) : null;
  const nextVisible = passes?.find((p) => p.visible);
  const next = passes?.[0];

  setHtml(
    "issStats",
    `
    <div class="stat">
      <div class="stat-label">${icon("satellite")}Altitude</div>
      <div class="stat-value">${s ? formatNumber(kmToDisplay(s.altKm)) : "—"}${s ? `<span class="stat-unit">${UNIT.distance}</span>` : ""}</div>
      <div class="stat-note">${s ? (METRIC ? `${formatNumber(s.altKm * 0.621371)} mi above Earth` : `${formatNumber(s.altKm)} km above Earth`) : "—"}</div>
    </div>
    <div class="stat">
      <div class="stat-label">${icon("wind")}Speed</div>
      <div class="stat-value">${s ? formatNumber(kmToDisplay(s.speedKms * 3600)) : "—"}${s ? `<span class="stat-unit">${UNIT.speed}</span>` : ""}</div>
      <div class="stat-note">${s ? `One orbit every ~${Math.round((2 * Math.PI) / satrec.no)} minutes` : "—"}</div>
    </div>
    <div class="stat">
      <div class="stat-label">${icon("map-pin")}Position</div>
      <div class="stat-value" style="font-size:20px">${s ? formatLatLon(s.lat, s.lon) : "—"}</div>
      <div class="stat-note">${s ? (sunlit ? "In sunlight" : "In Earth's shadow") : "—"}</div>
    </div>
    <div class="stat">
      <div class="stat-label">${icon("clock")}Next visible pass</div>
      <div class="stat-value" style="font-size:20px">${
        nextVisible ? nextVisible.start.toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" }) : "—"
      }</div>
      <div class="stat-note">${
        !userLocation
          ? "Set a location to see"
          : nextVisible
            ? `${Math.round(nextVisible.maxElevation)}° high · ${compass(nextVisible.startAz)} → ${compass(nextVisible.endAz)}`
            : next
              ? "None visible in 3 days (passes are in daylight)"
              : "No passes in 3 days"
      }</div>
    </div>
  `
  );
}

function updatePosition() {
  const s = stateAt(new Date());
  if (!s) return;
  const latLng = [s.lat, s.lon];

  if (!issMarker) {
    issMarker = L.marker(latLng, {
      icon: L.divIcon({ className: "iss-icon", html: icon("satellite"), iconSize: [34, 34], iconAnchor: [17, 17] }),
      zIndexOffset: 1000,
      title: sat.name,
    }).addTo(map);
    footprint = L.circle(latLng, { radius: 0, color: "#c0612a", weight: 1, fillColor: "#c0612a", fillOpacity: 0.08 }).addTo(map);
  }
  issMarker.setLatLng(latLng);
  // Ground area that can see the ISS above the horizon.
  footprint.setLatLng(latLng).setRadius(EARTH_RADIUS_KM * Math.acos(EARTH_RADIUS_KM / (EARTH_RADIUS_KM + s.altKm)) * 1000);

  if (follow) map.panTo(latLng, { animate: false });
  if (Date.now() - lastTrackAt > 60000) renderTrack();
  renderStats();
}

// ==========================================================================
// Choosing a satellite
// ==========================================================================
function satLabel() {
  return sat.short === "ISS" ? "the ISS" : sat.short;
}

function applySatelliteText() {
  setText("followLabel", `Follow ${satLabel()}`);
  setText("seeLabel", `Can see ${satLabel()} now`);
  setText("satAbout", sat.about);
}

async function selectSatellite(next, { initial = false } = {}) {
  sat = next;
  try {
    localStorage.setItem(SAT_STORAGE_KEY, sat.id);
  } catch {
    /* storage blocked */
  }
  writeUrlState({ sat: sat.id === "iss" ? null : sat.id });
  applySatelliteText();

  satrec = null;
  issMarker?.remove();
  footprint?.remove();
  trackLayer?.remove();
  issMarker = footprint = trackLayer = null;
  renderStats(null);
  setText("issNote", "Loading orbit data…");
  if (userLocation) setHtml("passList", emptyState("clock", "Computing passes…"));

  try {
    await loadTle();
    if (sat !== next) return; // changed again while loading
    setText(
      "issNote",
      `Orbit data from ${tleEpoch.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} · position computed live in your browser`
    );
    renderTrack();
    if (!initial) {
      follow = true;
      const toggle = $("toggleFollow");
      if (toggle) toggle.checked = true;
    }
    updatePosition();
    renderPasses();
  } catch (e) {
    console.error(e);
    setText("issNote", `Couldn't load the orbit of ${sat.name} (${e.message}).`);
    setHtml("passList", emptyState("alert", "Orbit data is unavailable right now."));
  }
}

// ==========================================================================
// Starlink constellation (optional layer, ~10,000 satellites on a canvas)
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
const starlink = { sats: null, timer: null, loading: false, renderer: null };

async function starlinkText() {
  const cache = window.caches ? await caches.open(STARLINK_CACHE).catch(() => null) : null;
  const cached = await cache?.match(STARLINK_KEY);
  if (cached && Date.now() - Number(cached.headers.get("x-fetched-at")) < TLE_CACHE_MS) return cached.text();

  let error;
  for (const url of STARLINK_SOURCES) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(res.status === 403 ? "CelesTrak allows one download every 2 hours per network" : `HTTP ${res.status}`);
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

async function loadStarlink() {
  const lines = (await starlinkText()).split(/\r?\n/).map((l) => l.trim());
  const sats = [];
  for (let i = 0; i + 2 < lines.length; i++) {
    if (lines[i + 1]?.startsWith("1 ") && lines[i + 2]?.startsWith("2 ")) {
      try {
        sats.push({ rec: satellite.twoline2satrec(lines[i + 1], lines[i + 2]), marker: null });
      } catch {
        /* skip a malformed element set */
      }
      i += 2;
    }
  }
  return sats;
}

// One canvas marker per satellite, moved every 10 s (and skipped while the tab is hidden).
function drawStarlink() {
  if (!starlink.sats || document.hidden || !$("toggleStarlink")?.checked) return;
  const date = new Date();
  const gmst = satellite.gstime(date);
  const renderer = starlink.renderer || (starlink.renderer = L.canvas({ padding: 0.2 }));
  let shown = 0;
  for (const s of starlink.sats) {
    const pv = satellite.propagate(s.rec, date);
    if (!pv.position) {
      s.marker?.remove();
      continue;
    }
    const geo = satellite.eciToGeodetic(pv.position, gmst);
    const latLng = [satellite.degreesLat(geo.latitude), satellite.degreesLong(geo.longitude)];
    if (s.marker) s.marker.setLatLng(latLng);
    else s.marker = L.circleMarker(latLng, { renderer, radius: 1.6, stroke: false, fillColor: "#6a4fd1", fillOpacity: 0.75, interactive: false });
    if (!map.hasLayer(s.marker)) s.marker.addTo(map);
    shown++;
  }
  setText("starlinkNote", `${formatNumber(shown)} satellites · positions every 10 s`);
}

async function setStarlink(on) {
  clearInterval(starlink.timer);
  starlink.timer = null;
  if (!on) {
    starlink.sats?.forEach((s) => s.marker?.remove());
    setText("starlinkNote", "About 10,000 satellites, computed live in your browser.");
    return;
  }
  if (!starlink.sats) {
    if (starlink.loading) return;
    starlink.loading = true;
    setText("starlinkNote", "Loading the constellation (about 1.7 MB)…");
    try {
      starlink.sats = await loadStarlink();
    } catch (e) {
      console.error(e);
      setText("starlinkNote", `Starlink data is unavailable right now (${e.message}). Try again later.`);
      return;
    } finally {
      starlink.loading = false;
    }
    if (!$("toggleStarlink")?.checked) return; // switched off while loading
  }
  drawStarlink();
  starlink.timer = setInterval(drawStarlink, 10000);
}

// ==========================================================================
// Location + page setup
// ==========================================================================
function useLocation(location) {
  userLocation = location;
  const latLng = [location.latitude, location.longitude];
  userMarker?.remove();
  userMarker = locationMarker(latLng, location.name || "Your location").addTo(map);
  if (satrec) renderPasses();
}

document.addEventListener("DOMContentLoaded", async () => {
  map = createBaseMap({ center: [0, 0], zoom: 3 });
  renderStats();

  const followToggle = $("toggleFollow");
  // Opened from a shared link with a map view: show that view instead of chasing the ISS.
  if (OPENED_WITH_MAP_VIEW && followToggle) {
    follow = false;
    followToggle.checked = false;
  }
  followToggle?.addEventListener("change", () => {
    follow = followToggle.checked;
    if (follow) updatePosition();
  });
  // Dragging the map or jumping to your location means you want to look around: stop following.
  const stopFollowing = () => {
    follow = false;
    if (followToggle) followToggle.checked = false;
  };
  map.on("dragstart", stopFollowing);
  map.on("recenter", stopFollowing);

  setupLocationPanel(useLocation);

  const select = $("satSelect");
  if (select) {
    select.innerHTML = SATELLITES.map((x) => `<option value="${x.id}">${escapeHtml(x.short === "ISS" ? "ISS (space station)" : x.short)}</option>`).join("");
  }
  const initial = pickInitialSatellite();
  if (select) select.value = initial.id;
  select?.addEventListener("change", () => selectSatellite(SATELLITES.find((x) => x.id === select.value) || SATELLITES[0]));
  $("toggleStarlink")?.addEventListener("change", (e) => setStarlink(e.target.checked));
  document.addEventListener("visibilitychange", drawStarlink); // catch up when the tab is shown again

  await selectSatellite(initial, { initial: true });
  setInterval(() => satrec && updatePosition(), 1000);

  // Orbit data drifts slowly: fetch fresh elements every 6 hours.
  autoRefresh(async () => {
    await loadTle({ fresh: true });
    renderTrack();
    renderPasses();
  }, 360);
});

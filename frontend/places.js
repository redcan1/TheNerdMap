// places.js — My Places: current conditions for every saved place on one screen. Requires common.js.
//
// Places come from the Save place button on any tab (localStorage "saved_places").
// One Open-Meteo forecast call and one air-quality call cover every place at once;
// NWS alerts are fetched per place (US only, cached 5 minutes by fetchPointAlerts).

let request = 0;

// The saved places, plus the location currently picked if it isn't saved yet.
function placesToShow() {
  const places = loadPlaces().map((p) => ({ ...p, saved: true }));
  const current = loadSavedLocation();
  if (current && !places.some((p) => placeKey(p) === placeKey(current))) {
    places.unshift({ ...current, name: current.name || "Your current location", saved: false });
  }
  return places;
}

// Open-Meteo returns one object for one location and an array for several.
async function fetchAll(base, places, params) {
  const query = new URLSearchParams({
    latitude: places.map((p) => p.latitude.toFixed(4)).join(","),
    longitude: places.map((p) => p.longitude.toFixed(4)).join(","),
    timezone: "auto",
    ...params,
  });
  const res = await fetch(`${base}?${query}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return Array.isArray(data) ? data : [data];
}

const fetchForecasts = (places) =>
  fetchAll("https://api.open-meteo.com/v1/forecast", places, {
    current: "temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m,wind_direction_10m,relative_humidity_2m",
    daily: "temperature_2m_max,temperature_2m_min,precipitation_probability_max",
    forecast_days: 1,
    ...UNIT.openMeteo,
  });

const fetchAirQuality = (places) =>
  fetchAll("https://air-quality-api.open-meteo.com/v1/air-quality", places, { current: "us_aqi" });

// "Warning" outranks "Watch" outranks the rest, matching the Severe Weather tab.
function alertsChip(result) {
  if (!result) return "";
  if (result.outsideUS) return "";
  if (!result.alerts.length) return `<span class="chip chip-ok">${icon("shield")}No alerts</span>`;
  const levels = result.alerts.map((a) => alertLevelFromEvent(a.event));
  const top = levels.reduce((a, b) => (b.rank > a.rank ? b : a));
  const n = result.alerts.length;
  return `<a class="chip chip-alert" href="severe.html" data-go style="--chip:${top.color}"
    title="${escapeHtml(result.alerts.map((a) => a.event).join(", "))}">${icon("alert")}${n} ${n === 1 ? "alert" : "alerts"}</a>`;
}

function aqiChip(aqi) {
  if (!Number.isFinite(aqi)) return "";
  const level = aqiLevel(aqi);
  return `<a class="chip" href="air.html" data-go title="${escapeHtml(level.label)}">
    <span class="swatch" style="background:${level.color}"></span>AQI ${Math.round(aqi)}</a>`;
}

function cardHtml(place, index, wx, air, alerts) {
  const c = wx?.current;
  const d = wx?.daily;
  const look = c ? describeWeather(c.weather_code, c.is_day) : null;
  const name = escapeHtml(place.name || "Pinned spot");
  const [title, ...rest] = name.split(",");

  return `
    <article class="place-card" data-index="${index}">
      <header class="place-card-head">
        <div>
          <h3>${title}</h3>
          <p class="place-card-sub">${place.saved ? rest.join(",").trim() || "Saved place" : "Current location · not saved"}</p>
        </div>
        ${
          place.saved
            ? `<button type="button" class="btn btn-icon btn-ghost" data-remove aria-label="Remove ${title} from My Places">${icon("close")}</button>`
            : `<button type="button" class="btn btn-ghost btn-sm" data-save>${icon("star")}Save</button>`
        }
      </header>
      ${
        c
          ? `<div class="place-card-now">
              <span class="place-card-icon">${icon(look.icon)}</span>
              <span class="place-card-temp">${Math.round(c.temperature_2m)}°</span>
              <span class="place-card-look">${escapeHtml(look.label)}<br>
                <span class="muted">Feels like ${Math.round(c.apparent_temperature)}°</span></span>
            </div>
            <dl class="place-card-stats">
              <div><dt>High / low</dt><dd>${Math.round(d.temperature_2m_max[0])}° / ${Math.round(d.temperature_2m_min[0])}°</dd></div>
              <div><dt>Rain chance</dt><dd>${d.precipitation_probability_max[0] ?? "—"}%</dd></div>
              <div><dt>Wind</dt><dd>${Math.round(c.wind_speed_10m)} ${UNIT.wind} ${compass(c.wind_direction_10m, 8)}</dd></div>
              <div><dt>Humidity</dt><dd>${Math.round(c.relative_humidity_2m)}%</dd></div>
            </dl>`
          : `<p class="muted">Current conditions unavailable.</p>`
      }
      <div class="place-card-chips">${alertsChip(alerts)}${aqiChip(air?.current?.us_aqi)}</div>
      <a class="btn btn-secondary btn-block" href="index.html" data-go>${icon("map")}Open on the map</a>
    </article>`;
}

async function render({ quiet = false } = {}) {
  const mine = ++request;
  const places = placesToShow();
  const box = $("placesGrid");
  const saved = places.filter((p) => p.saved).length;
  setText("placesCount", saved ? `${saved} of ${MAX_PLACES} saved` : "");

  if (!places.length) {
    box.innerHTML = emptyState(
      "star",
      "No places yet. Search for a city or use your location, then press Save place. Saved places from any tab show up here."
    );
    return;
  }
  if (!quiet) box.innerHTML = emptyState("clock", "Loading your places…");

  let forecasts;
  try {
    forecasts = await fetchForecasts(places);
  } catch (e) {
    if (mine !== request) return;
    console.error(e);
    showUnavailable(box, "The forecast", e, () => render());
    return;
  }
  const [air, alerts] = await Promise.all([
    fetchAirQuality(places).catch((e) => (console.warn("Air quality unavailable:", e), [])),
    Promise.all(places.map((p) => fetchPointAlerts(p).catch(() => null))),
  ]);
  if (mine !== request) return;

  box.innerHTML = places.map((p, i) => cardHtml(p, i, forecasts[i], air[i], alerts[i])).join("");
  setText("placesUpdated", `${saved ? "· " : ""}Updated ${nowClock()}`);
}

// Card buttons: open a place on any tab, save the current spot, or remove a saved one.
function onCardClick(e) {
  const card = e.target.closest(".place-card");
  if (!card) return;
  const place = placesToShow()[Number(card.dataset.index)];
  if (!place) return;

  if (e.target.closest("[data-go]")) {
    // Make this the location every tab opens on, then follow the link.
    const { saved, ...location } = place;
    saveLocation({ ...location, timestamp: new Date().toISOString() });
  } else if (e.target.closest("[data-remove]")) {
    storePlaces(loadPlaces().filter((p) => placeKey(p) !== placeKey(place)));
    render({ quiet: true });
    updateLocationActions();
  } else if (e.target.closest("[data-save]")) {
    const list = loadPlaces();
    list.unshift({ name: place.name, latitude: place.latitude, longitude: place.longitude });
    if (list.length > MAX_PLACES) list.length = MAX_PLACES;
    storePlaces(list);
    render({ quiet: true });
    updateLocationActions();
  }
}

document.addEventListener("DOMContentLoaded", () => {
  // Picking a place in the panel makes it the "current location" card.
  setupLocationPanel(() => render({ quiet: true }));
  // Save place / remove buttons in the panel change the list too.
  $("locPanel")?.addEventListener("click", (e) => {
    if (e.target.closest("#btnSavePlace, .place-remove")) setTimeout(() => render({ quiet: true }), 0);
  });
  $("placesGrid").addEventListener("click", onCardClick);

  render();
  autoRefresh(() => render({ quiet: true }), 10);
});

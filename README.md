# The Nerd Map

A static website that shows live environmental data on interactive maps: weather and snow, severe weather alerts and thunderstorm outlooks, hurricanes, wildfires, earthquakes, volcanoes and tsunamis, rivers, floods and drought, air quality and pollen, climate history, natural events, the aurora, the sun, moon and planets, tides, and satellites including the ISS and Starlink.

For a summary of the skills and data this project demonstrates, see [PROJECT_OVERVIEW.md](PROJECT_OVERVIEW.md).



## Features across every page

- **Header buttons** (top right): **Settings** (gear), **My Places** (star) and **Log in**.
- **Settings** (gear): the °F/°C switch (stored in `localStorage`, applied by reloading; pages read `UNIT` / `METRIC` from `common.js`) and the notification settings.
- **Personalized notifications** (Chrome): the Settings panel has per-alert settings. Weather (rain/snow chance, optional cold and heat limits), severe weather (warnings, watches or all), earthquakes (magnitude and distance) and wildfires (distance) are on by default; air quality, river flooding, aurora and volcanoes can be added. Checks run in the browser about every 10 minutes while a tab is open, and through periodic background sync when the site is installed as an app. No server: settings live in IndexedDB, alerts are deduplicated for 7 days and capped at 4 per check. `notify-core.js` holds the checks (shared with `sw.js`); `notify.js` holds the button and settings dialog.
- **First-visit prompts**: with no saved location, pages ask for the visitor's location right away, with a short explainer in the Location panel; after about a minute of use, the next click asks for notification permission (once only).
- **Saved places**: save the current location and switch between up to 8 places from the Location panel. The **My Places** page (star button in the header) shows them all side by side.
- **Link previews**: every page has Open Graph and Twitter card tags with `og-image.jpg`. They need absolute URLs, so `SITE_URL` at the top of `tools/build_pages.sh` must match where the site is published (change it for a custom domain, then rebuild).
- **Outage handling**: when a data source fails, `showUnavailable()` in `common.js` names the source, explains the likely cause (down, busy, unreachable, offline) and offers **Try again**. An offline banner appears under the header when the connection drops.
- **Shareable links**: the URL carries `lat`, `lon`, `name` and `map=lat,lon,zoom`; **Share** copies it (or opens the phone share sheet).
- **Auto-refresh**: each page re-fetches its data with `autoRefresh(task, minutes)` while the tab is visible (5 min for alerts and quakes, 10 for weather and radar, longer for slower sources).
- **Dark mode** follows the system setting, including Esri's dark gray basemap.
- **Installable app (PWA)**: `manifest.webmanifest` + `sw.js`. Site files are network-first with an offline fallback; map tiles are cache-first; the newest 150 API responses are kept for offline use. **Bump `VERSION` in `sw.js` when you add or rename site files.**
- **Security**: every page carries a Content Security Policy (`<meta>`, since GitHub Pages can't set headers) that only runs scripts from the site itself; the 404 page's one inline script is allowed by a hash that `build_pages.sh` computes. All text from APIs and the address bar is escaped (`escapeHtml`), and links from API data pass through `safeUrl()` (http/https only). No API keys or secrets anywhere.
- **Light on data and storage**: the wildfire query asks only for the fields it uses, with simplified outlines (about 25× smaller); map tiles are requested with CORS so cached tiles don't count against the storage quota as padded opaque responses; Starlink pauses while its tab is hidden; notification checks take a Web Lock so two tabs never check at once.
- **Accessibility**: skip link, labelled controls, WCAG AA colour contrast in both themes (checked with axe-core).

## Layout

| File | Purpose |
| --- | --- |
| `style.css` | Design system shared by every page: tokens, layout, panels, stats, charts, map cards |
| `common.js` | Shared helpers: icons, formatting, units, Esri basemaps, the location panel (city search, geolocation, saved places, sharing), outage messages (`showUnavailable`) and safe links (`safeUrl`) |
| `notify-core.js` | Notification checks, settings and dedupe in IndexedDB; loaded by pages and by `sw.js` |
| `notify.js` | Header Settings button and panel (units switch + notification settings), check schedule and the one-time permission prompt |
| `vendor/` | Local copies of Leaflet, satellite.js and Astronomy Engine (no outside script hosts) |
| `charts.js` | Small dependency-free SVG line and bar charts with hover tooltips, dashed reference lines, forecast sections and comparison series |
| `places.html` + `places.js` | My Places: current conditions, high/low, rain chance, wind, humidity, AQI and US alerts for every saved place, from one Open-Meteo forecast call and one air-quality call |
| `og-image.jpg` | 1200×630 link-preview image |
| `index.html` + `weather.js` | Current conditions, 24-hour outlook, 7-day forecast, humidity chart, snow panel; radar and satellite (animated together) and regional humidity and snow-depth map layers |
| `severe.html` + `severe.js` | NWS warnings, watches and advisories, local alert text, NHC storm tracks and cones, SPC Day 1 thunderstorm outlook |
| `wildfires.html` + `wildfires.js` | Active US fire perimeters, largest fires, nearest fire |
| `seismic.html` + `seismic.js` | Quakes & Volcanoes: M2.5+ earthquakes from the past day or week, US volcano alert levels, tsunami alerts |
| `water.html` + `water.js` | Rivers, floods and drought: flooding US river gauges, nearest gauge with a 7-day hydrograph and forecast, US Drought Monitor map and status |
| `air.html` + `air.js` | US AQI, pollutant levels, a 24-hour AQI forecast and a 4-day pollen forecast (Europe only) |
| `climate.html` + `climate.js` | Last 60 days vs the 1991–2020 normal, records for today's date, annual temperature trend since 1950 |
| `events.html` + `events.js` | NASA EONET natural events worldwide, with category filters and storm tracks |
| `aurora.html` + `aurora.js` | NOAA OVATION aurora probability map, viewing chance and Kp index chart |
| `sky.html` + `sky.js` | Sun and twilight times, moon phase, planets tonight, meteor showers, tonight's cloud cover, day/night map (astronomy-engine) |
| `ocean.html` + `ocean.js` | Nearest NOAA tide station, upcoming tides, tide chart, waves/swell/sea temperature |
| `iss.html` + `iss.js` | Satellites: live position, ground track, footprint and passes over you for the ISS and six other satellites (computed in the browser with satellite.js) |
| `starlink.html` + `starlink.js` | Starlink: every satellite in the constellation live, the ones above you (and high enough for a dish), median altitude, and satellites in orbit by launch year. Orbits are cached for 2 hours, with CelesTrak's SpaceX-supplied file as a backup, because CelesTrak allows one download per network every 2 hours |
| `login.html` | Placeholder for a future login (says "Feature to be implemented"); linked from the header's Log in button |
| `404.html` | Page-not-found screen that hosts serve for any missing URL (a `<base>` tag keeps its links working in subfolders) |
| `about.html` | What the site is, where every piece of data comes from, and the privacy note (location, notifications, what's stored on the device) |

The location a visitor picks is saved in `localStorage`, so every page opens on the same place.

## Data sources

All sources are free and need no API key. See `about.html` for details.

- **Open-Meteo**: forecast (including snow and cloud cover), air quality and pollen, historical (ERA5, since 1950) and geocoding APIs
- **RainViewer**: precipitation radar tiles (free tiles stop at zoom 7, so they're scaled up beyond that)
- **NASA GIBS**: GOES-East GeoColor satellite imagery (the newest frame is looked up via DescribeDomains)
- **National Weather Service**: alert shapes from NOAA's watch/warning map service; local alert text from api.weather.gov
- **National Hurricane Center**: storm forecast points, track and cone from NOAA's tropical map service (one `identify` request covers all 15 storm slots)
- **NOAA Storm Prediction Center**: Day 1 categorical convective outlook
- **NOAA National Water Prediction Service**: river gauge flood status (map service) and gauge stages and forecasts (NWPS API)
- **US Drought Monitor**: weekly drought map, from Esri's hosted copy (simplified on the server)
- **USGS Volcano Hazards Program**: US volcanoes and their alert levels
- **NWS tsunami alerts**: from api.weather.gov
- **Astronomy Engine**: sun, moon and planet positions and events, computed in the browser
- **NASA EONET**: open natural events (storms, wildfires, volcanoes, sea ice…)
- **NOAA SWPC**: OVATION aurora forecast grid and planetary Kp index (observed + forecast)
- **NOAA Tides & Currents**: tide stations and predictions (station list cached in the browser for a week)
- **Open-Meteo Marine**: waves, swell and sea surface temperature
- **CelesTrak** (backup for the ISS: wheretheiss.at): orbital elements for the tracked satellites and the Starlink group, with CelesTrak's SpaceX-supplied Starlink file as a backup (each allows one download per network every 2 hours); positions and passes computed with satellite.js
- **NIFC WFIGS**: current interagency fire perimeters
- **USGS**: FDSN earthquake event service
- **Esri ArcGIS Online**: Light Gray Canvas and World Street Map basemaps
- **Leaflet 1.9.4**, **satellite.js 5.0.0** and **Astronomy Engine 2.1.19**, copied into `frontend/vendor/` so the site doesn't depend on outside script hosts; the **Inter** font comes from Google Fonts

The Traffic and Crime tabs were removed. Traffic APIs (TomTom, HERE and others) and the FBI Crime Data API all require an API key. Flights and live lightning were left out for the same reason: free flight-tracking APIs (OpenSky, ADSB.lol, adsb.fi) block requests from other websites, and there is no free, keyless live lightning feed a browser can use.

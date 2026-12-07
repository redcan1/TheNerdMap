# The Nerd Map: Skills and Data Demonstrated

The Nerd Map is a dependency-light, installable web app that turns more than twenty public environmental data feeds into interactive maps and charts. It has 17 pages and about 7,700 lines of vanilla JavaScript, no framework, no build step for the app itself and no API keys. This document summarises what the project shows about how it was built.

## Skills demonstrated

### Front-end engineering (vanilla JS, no framework)
- **Multi-page architecture with shared modules.** `common.js` (about 1,150 lines) holds the location panel, saved places, formatting, unit handling, basemaps, share links and the shared outage message. Each page adds one script on top of it.
- **Interactive mapping with Leaflet.** Features include tile layers, GeoJSON polygons, markers, animated radar and satellite frames, storm tracks and cones, satellite ground tracks and footprints, a canvas-rendered map of about 10,000 Starlink satellites, a computed day/night line with twilight bands, and light and dark basemaps.
- **Custom data visualisation.** `charts.js` is a small SVG line and bar chart library with hover tooltips and no dependencies. It draws the forecast, humidity, snowfall, AQI, Kp index, tide, river-level, cloud-cover and climate charts, with dashed reference lines (flood stages), dashed forecast sections and comparison series (climate normals, trend lines).
- **State and persistence.** `localStorage` holds the unit preference, saved places (up to 8) and a week-long cache of the tide-station list. The URL carries state (`lat`, `lon`, `name`, `map`), so any view can be shared as a link.
- **Resilient async code.** Pages fetch several APIs in parallel, handle partial failures, refresh on a timer only while the tab is visible, and use a backup source for ISS data.

### Browser APIs and progressive web app
- **Service worker (`sw.js`).** Site files are network-first with an offline fallback, map tiles are cache-first, and the newest 150 API responses are kept for offline use. Cache versioning is built in. The 1.7 MB Starlink orbit file is cached for 2 hours to respect CelesTrak's one-download-per-network limit, with a second source and the last saved copy as fallbacks. Map tiles are requested with CORS so cached tiles count at their real size against the storage quota.
- **Personalized notifications without a server.** Visitors choose which alerts they want (weather, severe weather, earthquakes, wildfires, air quality, river flooding, aurora, volcanoes) and set thresholds. The same check code runs in the page every 10 minutes and in the service worker through Chrome's periodic background sync, sharing settings and seen-alert state through IndexedDB. Alerts are deduplicated, capped per check and open the matching tab when clicked.
- **Considerate permission prompts.** Location is requested on the first visit, but not again once blocked. Notification permission is asked only after about a minute of active use, tied to a click so Chrome shows it, and only once.
- **Graceful failure.** A shared helper turns any failed request into a plain-language message (source down, busy, unreachable or offline) with a Try again button that reruns just that load, and an offline banner appears when the connection drops.
- **Batched requests.** The My Places dashboard fetches conditions for up to 8 places in one Open-Meteo call and air quality in a second, rather than one call per place.
- **Web app manifest.** The site is installable with icons.
- **Web Locks.** Notification checks take a lock, so two tabs (or a tab and the service worker) never check and alert at the same moment.
- **Geolocation, Web Share and Clipboard.** These back the "Use my location" and Share buttons, with fallbacks where they are unavailable.

### Design, UX and accessibility
- **A shared design system** in `style.css`: tokens, panels, stat tiles and map cards.
- **One Settings panel** (gear button) for units and notifications, beside a My Places shortcut and Log in.
- **Automatic dark mode** that follows the system setting, including the map basemap.
- **Responsive layout**, including a tab bar that scrolls rather than overflows.
- **Shareable previews.** Open Graph and Twitter card tags on every page, with a generated 1200×630 preview image.
- **Privacy by design.** No server, accounts or analytics; the About page explains what is stored on the device and how to clear it.
- **Accessibility.** The site has a skip link, labelled controls and WCAG AA contrast in both themes, checked with axe-core.

### Security and performance
- **Content Security Policy** on every page: scripts may only come from the site itself, and the 404 page's single inline script is allowed by a SHA-256 hash that the build script computes, so the two can't drift apart.
- **Injection-safe rendering.** All API and address-bar text is escaped before it reaches the page, and links taken from API data must be http or https.
- **Lean requests.** The wildfire query asks only for the fields the page uses, with simplified outlines (about 25× less data), and heavy work such as the Starlink propagation pauses while its tab is hidden.
- **No secrets.** Every source is keyless, so nothing sensitive ships with the site.

### Tooling and deployment
- **Template-driven page generation.** `tools/build_pages.sh` generates every HTML page from one template, so the header, navigation and footer stay consistent.
- **Self-contained.** Leaflet, satellite.js and Astronomy Engine are copied into `frontend/vendor/`, so the site doesn't depend on outside script hosts. Shared helpers (nearest-item search, compass points, layer toggles, chart steps) live once in `common.js`.
- **CI/CD.** A GitHub Actions workflow (`.github/workflows/pages.yml`) publishes the static site to GitHub Pages.
- **Disciplined scope decisions.** The Traffic and Crime tabs were dropped because their sources require API keys, and flights and live lightning were left out because no free source allows browser access. The project is deliberately keyless and free to host.

### Domain and numerical work
- **Orbital mechanics in the browser.** Satellite positions, ground tracks and passes over the user are computed from orbital elements (TLE) with satellite.js (SGP4), not fetched ready-made. The Starlink tab propagates about 10,000 satellites every 10 seconds, reusing one canvas marker per satellite, and works out which are above the visitor and high enough for a dish.
- **Astronomy in the browser.** Sun, moon and planet rise and set times, twilight, moon phases and planet visibility come from astronomy-engine. The day/night line is drawn by solving for the latitude where the sun sits at 0°, −6°, −12° and −18° on each meridian.
- **Climate statistics.** From about 28,000 days of ERA5 data per location, the Climate page computes smoothed 1991–2020 daily normals, records for each calendar date, annual means and a least-squares warming trend.
- **Spatial lookups.** The app finds the nearest tide station, river gauge, fire, earthquake or alert to the user, looks up the drought category at a point, and handles unit conversion between °F/°C and imperial/metric.
- **Source-specific quirks.** The app scales RainViewer tiles up beyond zoom 7, looks up the newest GOES frame through GIBS DescribeDomains, and reads all 15 NHC storm slots with a single `identify` request.

## Data demonstrated

| Domain | Source | Data used |
| --- | --- | --- |
| Weather | Open-Meteo | Current conditions, 24-hour outlook, 7-day forecast, humidity, UV, snow depth and snowfall, cloud cover |
| Climate | Open-Meteo Historical (ERA5) | Daily highs, lows and precipitation since 1950 |
| Geocoding | Open-Meteo | City search |
| Radar | RainViewer | Animated precipitation tiles |
| Satellite | NASA GIBS | GOES-East GeoColor imagery |
| Severe weather | NWS (api.weather.gov and NOAA map services) | Warning, watch and advisory polygons plus alert text |
| Hurricanes | NOAA National Hurricane Center | Forecast points, tracks and cones |
| Thunderstorms | NOAA Storm Prediction Center | Day 1 categorical convective outlook polygons |
| Rivers and floods | NOAA National Water Prediction Service | Flood status at about 13,000 gauges, stage history and forecasts |
| Drought | US Drought Monitor (via Esri) | Weekly D0–D4 drought polygons |
| Wildfires | NIFC WFIGS (ArcGIS) | Current interagency fire perimeters |
| Earthquakes | USGS FDSN | M2.5+ events for the past day or week |
| Volcanoes | USGS Volcano Hazards Program | US volcanoes and alert levels |
| Tsunamis | NWS (api.weather.gov) | Tsunami warnings, watches and advisories |
| Air quality | Open-Meteo Air Quality | US AQI, pollutants, 24-hour forecast, pollen (Europe) |
| Natural events | NASA EONET | Worldwide storms, volcanoes, fires, sea ice |
| Space weather | NOAA SWPC | OVATION aurora probability grid, Kp index (observed and forecast) |
| Tides | NOAA Tides & Currents | Stations and tide predictions |
| Sea conditions | Open-Meteo Marine | Waves, swell, sea surface temperature |
| Space | CelesTrak (plus its SpaceX-supplied Starlink file), wheretheiss.at | Orbital elements for 7 satellites and the Starlink constellation |
| Sky | Astronomy Engine (computed) | Sun, moon and planet positions, rise and set, twilight, moon phases |
| Basemaps | Esri ArcGIS Online | Light gray and street tiles |

This covers a mix of formats and protocols: plain JSON REST APIs, ArcGIS feature and map services (including `identify` queries), GeoJSON, XYZ and WMTS-style raster tiles, gridded model output (aurora), reanalysis time series (climate) and orbital element sets. It combines time series, point data, polygon data, raster tiles and gridded data.

## Where to look in the code

| Interest | File |
| --- | --- |
| Shared architecture and location handling | `frontend/common.js` |
| Saved-places dashboard | `frontend/places.js` |
| Content Security Policy and page template | `tools/build_pages.sh` |
| Custom charting | `frontend/charts.js` |
| Offline and caching strategy | `frontend/sw.js` |
| Notifications | `frontend/notify-core.js`, `frontend/notify.js` |
| Raster layers and animation | `frontend/weather.js` |
| GIS polygon and track data | `frontend/severe.js`, `frontend/wildfires.js`, `frontend/water.js` |
| Orbital computation | `frontend/iss.js`, `frontend/starlink.js` |
| Astronomy and the day/night line | `frontend/sky.js` |
| Climate statistics | `frontend/climate.js` |
| Page generation | `tools/build_pages.sh` |
| Deployment | `.github/workflows/pages.yml` |

See [README.md](README.md) for how to run and edit the project.

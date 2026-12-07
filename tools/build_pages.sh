#!/usr/bin/env bash
# Generates every HTML page in frontend/ from one shared template, so the
# <head>, header/nav, location panel and footer stay identical across pages.
#
# Usage (from anywhere, in Git Bash / any bash):
#   bash tools/build_pages.sh
#
# Edit page layouts HERE, not in the .html files: running the script
# overwrites them. Page behaviour lives in the .js files and is untouched.
#
# Adding a page: add a <a class="tab"> line to the nav in page(), then a
# `page newpage.html ...` block below (copy an existing one).
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../frontend"

EXT='target="_blank" rel="noopener"'

# Where the site is published: link previews (Open Graph) need absolute URLs.
# Change this if the site moves to a custom domain.
SITE_URL="https://redcan1.github.io/TheNerdMap/"

# The 404 page can be served at any depth, so it sets <base> to the site's folder.
# Only a plain folder name is accepted from the address. The script's hash goes into
# the Content Security Policy below, so edit it here only.
BASE_JS='var s=location.pathname.split("/")[1];document.write("<base href=\""+(location.hostname.endsWith(".github.io")&&/^[\w.-]+$/.test(s)?"/"+s+"/":"/")+"\">");'
BASE_SCRIPT="  <script>$BASE_JS</script>
"

# Content Security Policy (a <meta> tag: GitHub Pages can't set headers). Scripts may
# only come from this site, plus the one inline script on the 404 page (by hash).
# Data comes from many public APIs, so connect-src allows any https host.
BASE_JS_HASH=$(printf '%s' "$BASE_JS" | openssl dgst -sha256 -binary | base64)
CSP="default-src 'self'; script-src 'self' 'sha256-$BASE_JS_HASH'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https:; connect-src 'self' https:; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'"

# page FILE TITLE DESCRIPTION SCRIPTS(space-separated, after common.js) USES_LEAFLET [EXTRA_HEAD]  < body
page() {
  local file=$1 title=$2 desc=$3 scripts=$4 leaflet=$5 extra_head=${6:-}
  local leaflet_tags="" script_tags=""
  if [ "$leaflet" = yes ]; then
    leaflet_tags='  <link rel="stylesheet" href="vendor/leaflet/leaflet.css">
  <script src="vendor/leaflet/leaflet.js" defer></script>
'
  fi
  local url="$SITE_URL$file"
  [ "$file" = index.html ] && url="$SITE_URL"
  for s in $scripts; do script_tags+="  <script src=\"$s\" defer></script>
"; done

  cat > "$file" <<EOF
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="$CSP">
  <meta name="referrer" content="strict-origin-when-cross-origin">
${extra_head}  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>$title · The Nerd Map</title>
  <meta name="description" content="$desc">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="The Nerd Map">
  <meta property="og:title" content="$title · The Nerd Map">
  <meta property="og:description" content="$desc">
  <meta property="og:url" content="$url">
  <meta property="og:image" content="${SITE_URL}og-image.jpg">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="The Nerd Map logo: live environmental data on one map">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="favicon.svg" type="image/svg+xml">
  <link rel="manifest" href="manifest.webmanifest">
  <link rel="apple-touch-icon" href="icon-192.png">
  <meta name="theme-color" content="#134b70" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#0e141c" media="(prefers-color-scheme: dark)">

  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap">
${leaflet_tags}  <link rel="stylesheet" href="style.css">

  <script src="common.js" defer></script>
  <script src="notify-core.js" defer></script>
  <script src="notify.js" defer></script>
${script_tags}</head>
<body>
  <a class="skip-link" href="#main">Skip to main content</a>
  <header class="site-header">
    <div class="container header-inner">
      <a class="brand" href="index.html" aria-label="The Nerd Map home">
        <img src="thenerdmap.png" alt="The Nerd Map" width="141" height="62">
      </a>
      <nav class="tabs" aria-label="Sections">
        <a class="tab" href="index.html"><svg data-icon="cloud-sun"></svg><span>Weather</span></a>
        <a class="tab" href="severe.html"><svg data-icon="alert"></svg><span>Severe Weather</span></a>
        <a class="tab" href="wildfires.html"><svg data-icon="flame"></svg><span>Wildfires</span></a>
        <a class="tab" href="seismic.html"><svg data-icon="activity"></svg><span>Quakes &amp; Volcanoes</span></a>
        <a class="tab" href="water.html"><svg data-icon="droplets"></svg><span>Water</span></a>
        <a class="tab" href="air.html"><svg data-icon="wind"></svg><span>Air</span></a>
        <a class="tab" href="climate.html"><svg data-icon="thermometer"></svg><span>Climate</span></a>
        <a class="tab" href="events.html"><svg data-icon="map"></svg><span>Natural Events</span></a>
        <a class="tab" href="aurora.html"><svg data-icon="sun"></svg><span>Aurora</span></a>
        <a class="tab" href="sky.html"><svg data-icon="moon"></svg><span>Sky</span></a>
        <a class="tab" href="ocean.html"><svg data-icon="waves"></svg><span>Ocean</span></a>
        <a class="tab" href="iss.html"><svg data-icon="satellite"></svg><span>Satellites</span></a>
        <a class="tab" href="starlink.html"><svg data-icon="orbit"></svg><span>Starlink</span></a>
        <a class="tab" href="about.html"><svg data-icon="info"></svg><span>About</span></a>
      </nav>
      <div class="header-actions">
        <a class="btn btn-secondary places-btn" href="places.html" aria-label="My Places" title="My Places"><svg data-icon="star"></svg></a>
        <a class="btn btn-secondary login-btn" href="login.html"><svg data-icon="user"></svg><span>Log in</span></a>
      </div>
    </div>
  </header>

  <main id="main" class="container page" tabindex="-1">
$(cat)
  </main>

  <footer class="site-footer">
    <div class="container footer-inner">
      <span>The Nerd Map · Live environmental data from public sources</span>
      <span>Data: Open-Meteo, NOAA, NASA, USGS, NIFC, US Drought Monitor, RainViewer and CelesTrak · <a href="about.html">About the data</a></span>
    </div>
  </footer>
</body>
</html>
EOF
}

head_block() { # EYEBROW TITLE LEDE SOURCES_HTML
  cat <<EOF
    <div class="page-head">
      <div>
        <p class="eyebrow"><span class="live-dot"></span>$1</p>
        <h1>$2</h1>
        <p class="lede">$3</p>
      </div>
      <div class="page-head-side">
        <div class="units-toggle" role="group" aria-label="Units">
          <button type="button" data-units="imperial" aria-label="Fahrenheit and imperial units">°F</button>
          <button type="button" data-units="metric" aria-label="Celsius and metric units">°C</button>
        </div>
        <div class="sources">Data from $4</div>
      </div>
    </div>
EOF
}

empty() { # ICON MESSAGE
  echo "<div class=\"empty\"><svg data-icon=\"$1\"></svg><p>$2</p></div>"
}

LOCATION_PANEL='        <section class="panel" aria-labelledby="locHeading">
          <div class="panel-head"><h2 id="locHeading">Location</h2></div>
          <div class="search-field">
            <svg data-icon="search"></svg>
            <input id="cityInput" type="search" placeholder="Search for a city" autocomplete="off" aria-label="Search for a city">
            <button id="btnCitySearch" class="btn btn-primary" type="button">Search</button>
          </div>
          <div id="cityResults" class="results" aria-live="polite"></div>
          <div class="divider">or</div>
          <button id="btnLocation" class="btn btn-secondary btn-block" type="button"><svg data-icon="navigation"></svg>Use my current location</button>
          <div id="locCard" class="loc-card is-empty">
            <svg data-icon="map-pin"></svg>
            <div>
              <div id="locName" class="loc-name">No location selected</div>
              <div id="locResult" class="loc-meta">Search for a city or use your current location.</div>
            </div>
          </div>
          <div class="loc-actions">
            <button id="btnSavePlace" class="btn btn-ghost" type="button" aria-pressed="false" hidden><svg data-icon="star"></svg><span>Save place</span></button>
            <button id="btnShare" class="btn btn-ghost" type="button" hidden><svg data-icon="share"></svg><span>Share</span></button>
          </div>
          <p id="locStatus" class="status" role="status" hidden></p>
          <div id="savedPlaces" class="saved-places" hidden></div>
        </section>'

src() { echo "<a href=\"$1\" $EXT>$2</a>"; }

# --------------------------------------------------------------------------
# Weather
# --------------------------------------------------------------------------
page index.html "Weather" "Current conditions, hourly outlook, 7-day forecast, humidity and live radar for anywhere on Earth." "charts.js weather.js" yes <<EOF
$(head_block "Live conditions" "Weather" "Current conditions, a 24-hour outlook, a 7-day forecast, humidity and snow for anywhere on Earth, with live radar, satellite, humidity and snow-depth map layers." "$(src https://open-meteo.com/ Open-Meteo)$(src https://www.rainviewer.com/ RainViewer)$(src https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api "NASA GIBS")")

    <div class="dashboard">
      <div class="stack">
$LOCATION_PANEL
        <section class="panel" aria-labelledby="currentHeading">
          <div class="panel-head">
            <div>
              <h2 id="currentHeading">Current conditions</h2>
              <p id="currentPlace" class="panel-sub">No location selected</p>
            </div>
          </div>
          <div id="currentOut">$(empty cloud-sun "Choose a location to see current conditions.")</div>
        </section>
      </div>

      <section class="panel map-panel" aria-label="Weather map">
        <div id="map"></div>
        <div class="map-overlay">
          <div class="map-card">
            <div class="map-card-title">Map layers</div>
            <label class="switch"><input type="checkbox" id="toggleRadar" disabled> Precipitation radar</label>
            <label class="switch"><input type="checkbox" id="toggleClouds" disabled> Satellite (clouds)</label>
            <label class="switch"><input type="checkbox" id="toggleHumidity"> Humidity (regional)</label>
            <label class="switch"><input type="checkbox" id="toggleSnowGrid"> Snow depth (regional)</label>
            <p id="layerNote" class="map-card-note">Loading layers…</p>
          </div>
          <div id="humidityLegendCard" class="map-card" hidden>
            <div class="map-card-title">Relative humidity (%)</div>
            <div id="humidityLegend"></div>
            <p id="humidityNote" class="map-card-note">Pick a location to map humidity around it.</p>
          </div>
          <div id="snowLegendCard" class="map-card" hidden>
            <div class="map-card-title">Snow depth (<span id="snowLegendUnit">in</span>)</div>
            <div id="snowLegend"></div>
            <p id="snowNote" class="map-card-note">Pick a location to map snow depth around it.</p>
          </div>
        </div>
        <div id="radarPlayer" class="map-card radar-player is-disabled" hidden>
          <div class="radar-player-head">
            <span class="map-card-title">Past 2 hours</span>
            <span id="radarTime" class="radar-time" aria-live="off"></span>
          </div>
          <div class="radar-player-controls">
            <button id="btnRadarPlay" class="btn btn-icon" type="button" aria-label="Play animation" disabled></button>
            <input id="radarSlider" type="range" min="0" max="0" step="1" value="0" aria-label="Radar time" disabled>
          </div>
          <p class="radar-hint map-card-note">Turn on radar or satellite to play.</p>
        </div>
      </section>
    </div>

    <div class="row row-2">
      <section class="panel" aria-labelledby="hourlyHeading">
        <div class="panel-head">
          <div>
            <h2 id="hourlyHeading">Next 24 hours</h2>
            <p class="panel-sub">Temperature and chance of precipitation</p>
          </div>
        </div>
        <div id="hourlyOut">$(empty clock "The hourly outlook appears once you pick a location.")</div>
      </section>

      <section class="panel" aria-labelledby="dailyHeading">
        <div class="panel-head">
          <div>
            <h2 id="dailyHeading">7-day forecast</h2>
            <p class="panel-sub">Chance of precipitation, low and high</p>
          </div>
        </div>
        <div id="dailyOut">$(empty sun "The weekly forecast appears once you pick a location.")</div>
      </section>
    </div>

    <div class="row">
      <section class="panel" aria-labelledby="humidityHeading">
        <div class="panel-head">
          <div>
            <h2 id="humidityHeading">Humidity</h2>
            <p id="humiditySub" class="panel-sub">Hourly relative humidity for the next 24 hours</p>
          </div>
        </div>
        <div id="humidityChart">$(empty droplet "The humidity trend appears once you pick a location.")</div>
      </section>
    </div>

    <div class="row">
      <section class="panel" aria-labelledby="snowHeading">
        <div class="panel-head">
          <div>
            <h2 id="snowHeading">Snow</h2>
            <p class="panel-sub">Snow on the ground and new snowfall expected each day</p>
          </div>
        </div>
        <div id="snowStats" class="stat-grid snow-stats"></div>
        <div id="snowChart">$(empty snowflake "The snow forecast appears once you pick a location.")</div>
      </section>
    </div>
EOF

# --------------------------------------------------------------------------
# Air quality
# --------------------------------------------------------------------------
page air.html "Air Quality" "Current US Air Quality Index, pollutant levels, a 24-hour AQI forecast and a pollen forecast for any location." "charts.js air.js" yes <<EOF
$(head_block "Live conditions" "Air quality" "The US Air Quality Index, the pollutants behind it, what to expect over the next 24 hours and the pollen forecast." "$(src https://open-meteo.com/en/docs/air-quality-api "Open-Meteo Air Quality")")

    <div class="dashboard">
      <div class="stack">
$LOCATION_PANEL
        <section class="panel" aria-labelledby="aqiHeading">
          <div class="panel-head"><h2 id="aqiHeading">Air quality now</h2></div>
          <div id="aqiOut">$(empty gauge "Choose a location to see its air quality.")</div>
        </section>
      </div>

      <section class="panel map-panel" aria-label="Air quality map">
        <div id="map"></div>
        <div class="map-overlay">
          <div class="map-card">
            <div class="map-card-title">US AQI</div>
            <div id="aqiLegend"></div>
          </div>
        </div>
      </section>
    </div>

    <div class="row row-2">
      <section class="panel" aria-labelledby="pollutantsHeading">
        <div class="panel-head">
          <div>
            <h2 id="pollutantsHeading">Pollutants</h2>
            <p class="panel-sub">Current concentrations near ground level</p>
          </div>
        </div>
        <div id="pollutantsOut">$(empty wind "Pollutant levels appear once you pick a location.")</div>
      </section>

      <section class="panel" aria-labelledby="forecastHeading">
        <div class="panel-head">
          <div>
            <h2 id="forecastHeading">Next 24 hours</h2>
            <p class="panel-sub">Hourly US AQI forecast</p>
          </div>
        </div>
        <div id="aqiChart">$(empty clock "The AQI forecast appears once you pick a location.")</div>
      </section>
    </div>

    <div class="row">
      <section class="panel" aria-labelledby="pollenHeading">
        <div class="panel-head">
          <div>
            <h2 id="pollenHeading">Pollen</h2>
            <p class="panel-sub">Expected peak level for each plant over the next 4 days (Europe only)</p>
          </div>
        </div>
        <div id="pollenOut">$(empty flower "The pollen forecast appears once you pick a location.")</div>
      </section>
    </div>
EOF

# --------------------------------------------------------------------------
# Severe weather
# --------------------------------------------------------------------------
page severe.html "Severe Weather" "Active National Weather Service warnings, watches and advisories across the US, plus tropical storms and hurricanes." "severe.js" yes <<EOF
$(head_block "Updated continuously" "Severe weather" "Active National Weather Service warnings, watches and advisories across the US, tropical storms and hurricanes tracked by the National Hurricane Center, and today's thunderstorm outlook." "$(src https://www.weather.gov/ NWS)$(src https://www.nhc.noaa.gov/ NHC)$(src https://www.spc.noaa.gov/ SPC)")

    <div id="alertStats" class="kpis" aria-live="polite">
      <div class="stat"><div class="stat-label">Warnings</div><div class="stat-value">—</div></div>
      <div class="stat"><div class="stat-label">Watches</div><div class="stat-value">—</div></div>
      <div class="stat"><div class="stat-label">Advisories &amp; statements</div><div class="stat-value">—</div></div>
      <div class="stat"><div class="stat-label">Tropical storms</div><div class="stat-value">—</div></div>
    </div>

    <div class="dashboard">
      <div class="stack">
$LOCATION_PANEL
        <section class="panel" aria-labelledby="localHeading">
          <div class="panel-head">
            <div>
              <h2 id="localHeading">Alerts for your location</h2>
              <p id="localSub" class="panel-sub">Pick a US location to check</p>
            </div>
          </div>
          <div id="localAlerts">$(empty shield "Search for a city or use your location to see its active alerts.")</div>
        </section>
        <section class="panel" aria-labelledby="typesHeading">
          <div class="panel-head">
            <div>
              <h2 id="typesHeading">Active alert types</h2>
              <p class="panel-sub">Most severe first. Click one to zoom to it.</p>
            </div>
          </div>
          <div id="alertTypes">$(empty alert "Loading alerts…")</div>
        </section>
      </div>

      <section class="panel map-panel" aria-label="Severe weather map">
        <div id="map"></div>
        <div class="map-overlay">
          <div class="map-card">
            <div class="map-card-title">Layers</div>
            <label class="switch"><input type="checkbox" id="toggleTropical" checked> Tropical storms</label>
            <label class="switch"><input type="checkbox" id="toggleMarine"> Marine alerts</label>
            <label class="switch"><input type="checkbox" id="toggleOutlook"> Thunderstorm outlook (today)</label>
            <p id="tropicalNote" class="map-card-note">Checking for tropical storms…</p>
            <p id="wxStatus" class="map-card-note">Loading alerts…</p>
          </div>
          <div class="map-card">
            <div class="map-card-title">Legend</div>
            <div id="alertLegend"></div>
          </div>
          <div id="outlookCard" class="map-card" hidden>
            <div class="map-card-title">Thunderstorm outlook</div>
            <div id="outlookLegend"></div>
            <p id="outlookNote" class="map-card-note">Loading today's outlook…</p>
          </div>
        </div>
      </section>
    </div>
EOF

# --------------------------------------------------------------------------
# Natural events
# --------------------------------------------------------------------------
page events.html "Natural Events" "Storms, wildfires, volcanoes, icebergs and other natural events happening around the world, tracked by NASA." "events.js" yes <<EOF
$(head_block "Updated daily" "Natural events" "Storms, wildfires, volcanoes, icebergs and other natural events happening around the world right now, tracked by NASA's Earth Observatory." "$(src https://eonet.gsfc.nasa.gov/ "NASA EONET")")

    <div id="eventStats" class="kpis" aria-live="polite">
      <div class="stat"><div class="stat-label">Active events</div><div class="stat-value">—</div></div>
      <div class="stat"><div class="stat-label">Categories shown</div><div class="stat-value">—</div></div>
      <div class="stat"><div class="stat-label">Latest update</div><div class="stat-value">—</div></div>
      <div class="stat"><div class="stat-label">Nearest to you</div><div class="stat-value">—</div></div>
    </div>

    <div class="dashboard">
      <div class="stack">
$LOCATION_PANEL
        <section class="panel" aria-labelledby="eventListHeading">
          <div class="panel-head">
            <div>
              <h2 id="eventListHeading">Latest events</h2>
              <p id="eventStatus" class="panel-sub">Loading events…</p>
            </div>
          </div>
          <div id="eventList">$(empty map "Loading events…")</div>
        </section>
      </div>

      <section class="panel map-panel" aria-label="Natural events map">
        <div id="map"></div>
        <div class="map-overlay">
          <div class="map-card">
            <div class="map-card-title">Categories</div>
            <div id="categoryFilters"><p class="map-card-note">Loading…</p></div>
            <p class="map-card-note">Lines show storm tracks. Open events from the last 30 days.</p>
          </div>
        </div>
      </section>
    </div>
EOF

# --------------------------------------------------------------------------
# Aurora
# --------------------------------------------------------------------------
page aurora.html "Aurora Forecast" "Where the northern and southern lights may be visible, your chance of seeing them, and the Kp index forecast." "charts.js aurora.js" yes <<EOF
$(head_block "Updated every 30 minutes" "Aurora forecast" "Where the northern and southern lights may be visible right now, your chance of seeing them, and how geomagnetic activity is expected to change over the next three days." "$(src https://www.swpc.noaa.gov/ "NOAA Space Weather")")

    <div id="auroraStats" class="kpis" aria-live="polite">
      <div class="stat"><div class="stat-label">Kp index now</div><div class="stat-value">—</div></div>
      <div class="stat"><div class="stat-label">Peak next 3 days</div><div class="stat-value">—</div></div>
      <div class="stat"><div class="stat-label">Chance at your location</div><div class="stat-value">—</div></div>
      <div class="stat"><div class="stat-label">Forecast for</div><div class="stat-value">—</div></div>
    </div>

    <div class="dashboard">
      <div class="stack">
$LOCATION_PANEL
        <section class="panel" aria-labelledby="viewingHeading">
          <div class="panel-head"><h2 id="viewingHeading">Your viewing chance</h2></div>
          <div id="viewingOut">$(empty map-pin "Choose a location to see its chance of aurora.")</div>
        </section>
      </div>

      <section class="panel map-panel" aria-label="Aurora forecast map">
        <div id="map"></div>
        <div class="map-overlay">
          <div class="map-card">
            <div class="map-card-title">Aurora chance</div>
            <div id="auroraLegend"></div>
            <p id="auroraNote" class="map-card-note">Loading the forecast…</p>
          </div>
        </div>
      </section>
    </div>

    <div class="row">
      <section class="panel" aria-labelledby="kpHeading">
        <div class="panel-head">
          <div>
            <h2 id="kpHeading">Kp index</h2>
            <p class="panel-sub">Geomagnetic activity on a 0–9 scale: past 24 hours observed, next 3 days forecast. Kp 5 and above is a geomagnetic storm.</p>
          </div>
        </div>
        <div id="kpChart">$(empty clock "Loading the Kp index…")</div>
      </section>
    </div>
EOF

# --------------------------------------------------------------------------
# Ocean
# --------------------------------------------------------------------------
page ocean.html "Ocean" "Tide times and heights from the nearest NOAA station, plus waves, swell and sea temperature." "charts.js ocean.js" yes <<EOF
$(head_block "Live conditions" "Ocean" "Tide times and heights from your nearest NOAA tide station, plus waves, swell and sea temperature along the coast." "$(src https://tidesandcurrents.noaa.gov/ "NOAA Tides &amp; Currents")$(src https://open-meteo.com/en/docs/marine-weather-api "Open-Meteo Marine")")

    <div id="oceanStats" class="kpis" aria-live="polite">
      <div class="stat"><div class="stat-label">Next high tide</div><div class="stat-value">—</div></div>
      <div class="stat"><div class="stat-label">Next low tide</div><div class="stat-value">—</div></div>
      <div class="stat"><div class="stat-label">Wave height</div><div class="stat-value">—</div></div>
      <div class="stat"><div class="stat-label">Sea temperature</div><div class="stat-value">—</div></div>
    </div>

    <div class="dashboard">
      <div class="stack">
$LOCATION_PANEL
        <section class="panel" aria-labelledby="stationHeading">
          <div class="panel-head">
            <div>
              <h2 id="stationHeading">Tide station</h2>
              <p id="stationSub" class="panel-sub">The nearest station to your location</p>
            </div>
          </div>
          <div id="stationOut">$(empty waves "Choose a location to find its nearest tide station.")</div>
        </section>
        <section class="panel" aria-labelledby="tideTableHeading">
          <div class="panel-head"><h2 id="tideTableHeading">Upcoming tides</h2></div>
          <div id="tideTable">$(empty clock "High and low tides appear once a station is selected.")</div>
        </section>
      </div>

      <section class="panel map-panel" aria-label="Tide station map">
        <div id="map"></div>
        <div class="map-overlay">
          <div class="map-card">
            <div class="map-card-title">Legend</div>
            <div id="oceanLegend"></div>
            <p id="stationCount" class="map-card-note">Loading tide stations…</p>
          </div>
        </div>
      </section>
    </div>

    <div class="row row-2">
      <section class="panel" aria-labelledby="tideChartHeading">
        <div class="panel-head">
          <div>
            <h2 id="tideChartHeading">Tide, next 24 hours</h2>
            <p id="tideChartSub" class="panel-sub">Predicted height in feet above mean lower low water (MLLW)</p>
          </div>
        </div>
        <div id="tideChart">$(empty clock "The tide curve appears once a station is selected.")</div>
      </section>

      <section class="panel" aria-labelledby="marineHeading">
        <div class="panel-head">
          <div>
            <h2 id="marineHeading">Sea conditions</h2>
            <p class="panel-sub">Waves, swell and water temperature right now</p>
          </div>
        </div>
        <div id="marineOut">$(empty waves "Sea conditions appear once you pick a location.")</div>
      </section>
    </div>
EOF

# --------------------------------------------------------------------------
# ISS
# --------------------------------------------------------------------------
page iss.html "Satellite Tracker" "Where the ISS, Tiangong, Hubble and other satellites are right now, their orbits and when they pass over you." "vendor/satellite.min.js iss.js" yes <<EOF
$(head_block "Live, updated every second" "Satellite tracker" "Where the International Space Station and other satellites are right now, where they're heading, and when you can see them pass over your location." "$(src https://celestrak.org/ CelesTrak)")

    <div id="issStats" class="kpis" aria-live="off">
      <div class="stat"><div class="stat-label">Altitude</div><div class="stat-value">—</div></div>
      <div class="stat"><div class="stat-label">Speed</div><div class="stat-value">—</div></div>
      <div class="stat"><div class="stat-label">Position</div><div class="stat-value">—</div></div>
      <div class="stat"><div class="stat-label">Next visible pass</div><div class="stat-value">—</div></div>
    </div>

    <div class="dashboard">
      <div class="stack">
$LOCATION_PANEL
        <section class="panel" aria-labelledby="passHeading">
          <div class="panel-head">
            <div>
              <h2 id="passHeading">Passes over you</h2>
              <p id="passSub" class="panel-sub">Next 3 days</p>
            </div>
          </div>
          <div id="passList">$(empty map-pin "Choose a location to see when the satellite passes over.")</div>
        </section>
      </div>

      <section class="panel map-panel" aria-label="ISS map">
        <div id="map"></div>
        <div class="map-overlay">
          <div class="map-card">
            <div class="map-card-title">Tracking</div>
            <label class="select-field"><span class="visually-hidden">Satellite</span><select id="satSelect" aria-label="Satellite to track"></select></label>
            <p id="satAbout" class="map-card-note"></p>
            <label class="switch"><input type="checkbox" id="toggleFollow" checked> <span id="followLabel">Follow the ISS</span></label>
            <div class="legend-row" style="margin-top:10px"><span class="swatch" style="background:#c0612a"></span>Next 95 minutes</div>
            <div class="legend-row"><span class="swatch" style="background:#5b8fc4"></span>Last 45 minutes</div>
            <div class="legend-row"><span class="swatch" style="background:rgba(192,97,42,.15);box-shadow:inset 0 0 0 1px #c0612a"></span><span id="seeLabel">Can see the ISS now</span></div>
            <p id="issNote" class="map-card-note">Loading orbit data…</p>
          </div>
        </div>
      </section>
    </div>
EOF

# --------------------------------------------------------------------------
# Starlink
# --------------------------------------------------------------------------
page starlink.html "Starlink" "Every Starlink satellite in orbit, live: where they are now, which are above you, and how the constellation has grown." "charts.js vendor/satellite.min.js starlink.js" yes <<EOF
$(head_block "Live, updated every 10 seconds" "Starlink" "Every Starlink satellite in orbit, computed live in your browser from their published orbits: where they are now, which ones are above you, and how quickly the constellation has grown." "$(src https://celestrak.org/ CelesTrak)")

    <div id="starlinkStats" class="kpis" aria-live="off">
      <div class="stat"><div class="stat-label">In orbit</div><div class="stat-value">—</div></div>
      <div class="stat"><div class="stat-label">Above you now</div><div class="stat-value">—</div><div class="stat-note">Set a location to see</div></div>
      <div class="stat"><div class="stat-label">Typical altitude</div><div class="stat-value">—</div></div>
      <div class="stat"><div class="stat-label">Launched this year</div><div class="stat-value">—</div></div>
    </div>

    <div class="dashboard">
      <div class="stack">
$LOCATION_PANEL
        <section class="panel" aria-labelledby="overheadHeading">
          <div class="panel-head">
            <div>
              <h2 id="overheadHeading">Above you now</h2>
              <p id="overheadSub" class="panel-sub">The highest Starlink satellites over your location</p>
            </div>
          </div>
          <div id="overheadList">$(empty map-pin "Choose a location to see which Starlink satellites are overhead.")</div>
        </section>
      </div>

      <section class="panel map-panel" aria-label="Starlink map">
        <div id="map"></div>
        <div class="map-overlay">
          <div class="map-card">
            <div class="map-card-title">Starlink constellation</div>
            <div class="legend-row"><span class="swatch" style="background:#6a4fd1"></span>Starlink satellite</div>
            <div class="legend-row"><span class="swatch" style="background:#e0702e"></span>Above you, 25° or higher</div>
            <p id="starlinkNote" class="map-card-note">Loading…</p>
          </div>
        </div>
      </section>
    </div>

    <div class="row">
      <section class="panel" aria-labelledby="launchHeading">
        <div class="panel-head">
          <div>
            <h2 id="launchHeading">Growth of the constellation</h2>
            <p class="panel-sub">Satellites still in orbit, by launch year</p>
          </div>
        </div>
        <div id="launchChart">$(empty clock "Loading launch history…")</div>
      </section>
    </div>
    <p class="updated">Positions come from CelesTrak's published orbits (refreshed every 2 hours) and are calculated in your browser with satellite.js. Starlink dishes connect to satellites at least about 25° above the horizon; satellites that have re-entered aren't counted.</p>
EOF

# --------------------------------------------------------------------------
# Wildfires
# --------------------------------------------------------------------------
page wildfires.html "Wildfires" "Active wildfire perimeters across the United States, with size, containment and distance from you." "wildfires.js" yes <<EOF
$(head_block "Updated continuously" "Wildfires" "Every active wildfire perimeter currently mapped by US fire agencies, with size, containment and how far each fire is from you." "$(src https://data-nifc.opendata.arcgis.com/ "NIFC WFIGS")")

    <div id="fireStats" class="kpis" aria-live="polite">
      <div class="stat"><div class="stat-label">Active perimeters</div><div class="stat-value">—</div></div>
      <div class="stat"><div class="stat-label">Area burned</div><div class="stat-value">—</div></div>
      <div class="stat"><div class="stat-label">Largest</div><div class="stat-value">—</div></div>
      <div class="stat"><div class="stat-label">Nearest to you</div><div class="stat-value">—</div></div>
    </div>

    <div class="dashboard">
      <div class="stack">
$LOCATION_PANEL
        <section class="panel" aria-labelledby="fireListHeading">
          <div class="panel-head">
            <div>
              <h2 id="fireListHeading">Largest active fires</h2>
              <p id="wfStatus" class="panel-sub">Loading fire perimeters…</p>
            </div>
            <button id="btnReloadPerimeters" class="btn btn-ghost" type="button" aria-label="Reload fire perimeters"><svg data-icon="refresh"></svg>Reload</button>
          </div>
          <div id="fireList">$(empty flame "Loading fires…")</div>
        </section>
      </div>

      <section class="panel map-panel" aria-label="Wildfire map">
        <div id="map"></div>
        <div class="map-overlay">
          <div class="map-card">
            <div class="map-card-title">Legend</div>
            <div class="legend-row"><span class="swatch" style="background:rgba(208,59,59,.3);box-shadow:inset 0 0 0 2px #d03b3b;border-radius:3px"></span>Fire perimeter</div>
            <div class="legend-row"><span class="swatch" style="background:#d03b3b"></span>Fire location</div>
            <p class="map-card-note">Dot size shows fire size. Dots hide when you zoom in close.</p>
          </div>
        </div>
      </section>
    </div>
EOF

# --------------------------------------------------------------------------
# Seismic
# --------------------------------------------------------------------------
page seismic.html "Seismic" "Magnitude 2.5+ earthquakes worldwide, US volcano alert levels and tsunami alerts." "seismic.js" yes <<EOF
$(head_block "Near real time" "Earthquakes, volcanoes &amp; tsunamis" "Magnitude 2.5 and stronger earthquakes around the world, sized by magnitude and colored by depth, plus the alert level of every US volcano and any active tsunami alerts. Click any point for details." "$(src https://earthquake.usgs.gov/fdsnws/event/1/ "USGS Earthquakes")$(src https://www.usgs.gov/programs/VHP "USGS Volcanoes")$(src https://www.tsunami.gov/ "NWS Tsunami")")

    <div id="quakeStats" class="kpis" aria-live="polite">
      <div class="stat"><div class="stat-label">Past 24 hours</div><div class="stat-value">—</div></div>
      <div class="stat"><div class="stat-label">Past 7 days</div><div class="stat-value">—</div></div>
      <div class="stat"><div class="stat-label">Strongest</div><div class="stat-value">—</div></div>
      <div class="stat"><div class="stat-label">Nearest to you</div><div class="stat-value">—</div></div>
    </div>

    <div class="dashboard">
      <div class="stack">
$LOCATION_PANEL
        <section class="panel" aria-labelledby="quakeListHeading">
          <div class="panel-head">
            <div>
              <h2 id="quakeListHeading">Strongest earthquakes</h2>
              <p id="quakeListSub" class="panel-sub">Past 24 hours, by magnitude</p>
            </div>
          </div>
          <div id="quakeList">$(empty activity "Loading earthquakes…")</div>
        </section>
        <section class="panel" aria-labelledby="hazardHeading">
          <div class="panel-head">
            <div>
              <h2 id="hazardHeading">Volcano &amp; tsunami alerts</h2>
              <p id="hazardSub" class="panel-sub">Loading…</p>
            </div>
          </div>
          <div id="hazardList">$(empty mountain "Loading volcano and tsunami alerts…")</div>
        </section>
      </div>

      <section class="panel map-panel" aria-label="Earthquake map">
        <div id="map"></div>
        <div class="map-overlay">
          <div class="map-card">
            <div class="map-card-title">Time range</div>
            <label class="switch"><input type="checkbox" id="togglePastWeek"> Show past 7 days</label>
            <p id="eqStatus" class="map-card-note">Loading earthquakes…</p>
          </div>
          <div class="map-card">
            <div class="map-card-title">Depth</div>
            <div id="depthLegend"></div>
          </div>
          <div class="map-card">
            <div class="map-card-title">US volcanoes</div>
            <label class="switch"><input type="checkbox" id="toggleVolcanoes" checked> Show volcanoes</label>
            <div id="volcanoLegend" style="margin-top:8px"></div>
          </div>
        </div>
      </section>
    </div>
EOF

# --------------------------------------------------------------------------
# Water (rivers, flooding, drought)
# --------------------------------------------------------------------------
page water.html "Water" "River levels and flooding at NWS gauges across the US, the nearest river to you, and the US Drought Monitor." "charts.js water.js" yes <<EOF
$(head_block "Updated every 15 minutes" "Rivers, floods &amp; drought" "Every US river gauge at or above flood stage, the level and forecast of the river nearest you, and where the country is too dry, from the weekly US Drought Monitor." "$(src https://water.noaa.gov/ "NOAA National Water Prediction Service")$(src https://droughtmonitor.unl.edu/ "US Drought Monitor")")

    <div id="waterStats" class="kpis" aria-live="polite"></div>

    <div class="dashboard">
      <div class="stack">
$LOCATION_PANEL
        <section class="panel" aria-labelledby="gaugeHeading">
          <div class="panel-head">
            <div>
              <h2 id="gaugeHeading">Nearest river gauge</h2>
              <p class="panel-sub">The closest NWS gauge with a current reading</p>
            </div>
          </div>
          <div id="gaugeOut">$(empty map-pin "Choose a location to find its nearest river gauge.")</div>
        </section>
        <section class="panel" aria-labelledby="droughtHeading">
          <div class="panel-head"><h2 id="droughtHeading">Drought here</h2></div>
          <div id="droughtOut">$(empty map-pin "Choose a location to see its drought status.")</div>
        </section>
      </div>

      <section class="panel map-panel" aria-label="Flooding and drought map">
        <div id="map"></div>
        <div class="map-overlay">
          <div class="map-card">
            <div class="map-card-title">River gauges</div>
            <label class="switch"><input type="checkbox" id="toggleFloods"> Flooding gauges</label>
            <div id="floodLegend" style="margin-top:8px"></div>
            <p id="waterStatus" class="map-card-note">Loading river gauges…</p>
          </div>
          <div class="map-card">
            <label class="switch"><input type="checkbox" id="toggleDrought"> Drought</label>
            <div id="droughtCard" hidden>
              <div id="droughtLegend" style="margin-top:8px"></div>
              <p id="droughtNote" class="map-card-note">Loading the drought map…</p>
            </div>
          </div>
        </div>
      </section>
    </div>

    <div class="row row-2">
      <section class="panel" aria-labelledby="hydroHeading">
        <div class="panel-head">
          <div>
            <h2 id="hydroHeading">River level</h2>
            <p id="hydroSub" class="panel-sub">Past 7 days and the official forecast, with flood stages</p>
          </div>
        </div>
        <div id="hydroChart">$(empty droplet "River levels appear once you pick a US location.")</div>
      </section>

      <section class="panel" aria-labelledby="floodListHeading">
        <div class="panel-head">
          <div>
            <h2 id="floodListHeading">Flooding now</h2>
            <p class="panel-sub">Most serious first. Click one to zoom to it.</p>
          </div>
        </div>
        <div id="floodList">$(empty droplet "Loading river gauges…")</div>
      </section>
    </div>
EOF

# --------------------------------------------------------------------------
# Climate
# --------------------------------------------------------------------------
page climate.html "Climate" "How recent weather compares with the 1991–2020 normal, record highs and lows for today's date, and the long-term warming trend anywhere on Earth." "charts.js climate.js" no <<EOF
$(head_block "Updated daily" "Climate" "How the last few weeks compare with the 1991–2020 normal, the records for today's date, and how average temperatures have changed since 1950, for anywhere on Earth." "$(src https://open-meteo.com/en/docs/historical-weather-api "Open-Meteo Historical (ERA5)")")

    <div id="climateStats" class="kpis" aria-live="polite">
      <div class="stat"><div class="stat-label">Last 30 days</div><div class="stat-value">—</div><div class="stat-note">Set a location to see</div></div>
      <div class="stat"><div class="stat-label">Precipitation, 30 days</div><div class="stat-value">—</div><div class="stat-note">Set a location to see</div></div>
      <div class="stat"><div class="stat-label">Record high today</div><div class="stat-value">—</div><div class="stat-note">Set a location to see</div></div>
      <div class="stat"><div class="stat-label">Record low today</div><div class="stat-value">—</div><div class="stat-note">Set a location to see</div></div>
    </div>

    <div class="row row-2" style="margin-top:0">
$LOCATION_PANEL
      <section class="panel" aria-labelledby="historyHeading">
        <div class="panel-head">
          <div>
            <h2 id="historyHeading">This date in history</h2>
            <p id="historySub" class="panel-sub">Records for today's date</p>
          </div>
        </div>
        <p id="climatePlace" class="visually-hidden" aria-live="polite"></p>
        <div id="historyOut">$(empty clock "Choose a location to see its records for today's date.")</div>
      </section>
    </div>

    <div class="row">
      <section class="panel" aria-labelledby="recentHeading">
        <div class="panel-head">
          <div>
            <h2 id="recentHeading">Last 60 days vs normal</h2>
            <p id="recentSub" class="panel-sub">Daily high (solid) against the 1991–2020 normal high (dashed)</p>
          </div>
        </div>
        <div id="recentChart">$(empty thermometer "The comparison appears once you pick a location.")</div>
      </section>
    </div>

    <div class="row">
      <section class="panel" aria-labelledby="trendHeading">
        <div class="panel-head">
          <div>
            <h2 id="trendHeading">Long-term trend</h2>
            <p id="trendSub" class="panel-sub">Average temperature each year since 1950</p>
          </div>
        </div>
        <div id="trendChart">$(empty thermometer "The trend appears once you pick a location.")</div>
      </section>
    </div>
    <p class="updated">Values come from the ERA5 reanalysis (about 25&nbsp;km grid), a model rebuild of past weather, so they can differ from a local weather station's official records.</p>
EOF

# --------------------------------------------------------------------------
# My Places (saved places dashboard)
# --------------------------------------------------------------------------
page places.html "My Places" "Current conditions, today's high and low, rain chance, air quality and alerts for every place you've saved, on one screen." "places.js" no <<EOF
$(head_block "Your saved places" "My Places" "Every place you've saved, side by side: what it's like there now, today's high and low, the chance of rain, air quality and any active alerts. Save places with the Save place button on any tab." "$(src https://open-meteo.com/ Open-Meteo) and the $(src https://www.weather.gov/ "National Weather Service")")

    <div class="places-layout">
      <div id="locPanel">
$LOCATION_PANEL
      </div>
      <section class="panel" aria-labelledby="placesHeading">
        <div class="panel-head">
          <div>
            <h2 id="placesHeading">At a glance</h2>
            <p class="panel-sub"><span id="placesCount"></span> <span id="placesUpdated"></span></p>
          </div>
        </div>
        <div id="placesGrid" class="place-grid" aria-live="polite">$(empty clock "Loading your places…")</div>
      </section>
    </div>
    <p class="updated">Alerts cover the US only. Opening a place makes it the location every tab shows.</p>
EOF

# --------------------------------------------------------------------------
# Sky (sun, moon, planets, meteor showers)
# --------------------------------------------------------------------------
page sky.html "Sky" "Sunrise, sunset and twilight times, the moon phase, planets visible tonight, upcoming meteor showers and the day/night line." "charts.js vendor/astronomy.browser.min.js sky.js" yes <<EOF
$(head_block "Computed live" "Sky" "Sunrise, sunset and twilight, the moon's phase, which planets you can see tonight, the next meteor showers, and where on Earth it's day and night right now." "$(src https://github.com/cosinekitty/astronomy "Astronomy Engine")$(src https://open-meteo.com/ Open-Meteo)")

    <div id="skyStats" class="kpis" aria-live="polite"></div>

    <div class="dashboard">
      <div class="stack">
$LOCATION_PANEL
        <section class="panel" aria-labelledby="sunHeading">
          <div class="panel-head">
            <div>
              <h2 id="sunHeading">Sun &amp; twilight</h2>
              <p id="sunSub" class="panel-sub">Today, local time</p>
            </div>
          </div>
          <div id="sunTimes">$(empty sunrise "Choose a location to see today's sun times.")</div>
        </section>
      </div>

      <section class="panel map-panel" aria-label="Day and night map">
        <div id="map"></div>
        <div class="map-overlay">
          <div class="map-card">
            <div class="map-card-title">Day and night</div>
            <div class="legend-row"><span class="swatch" style="background:rgba(2,8,20,.2);box-shadow:inset 0 0 0 1px var(--border-strong)"></span>Twilight</div>
            <div class="legend-row"><span class="swatch" style="background:rgba(2,8,20,.6);box-shadow:inset 0 0 0 1px var(--border-strong)"></span>Night</div>
            <div class="legend-row"><span class="sky-swatch sun"><svg data-icon="sun"></svg></span>Sun overhead</div>
            <div class="legend-row"><span class="sky-swatch moon"><svg data-icon="moon"></svg></span>Moon overhead</div>
            <p id="skyNote" class="map-card-note">Computing…</p>
          </div>
        </div>
      </section>
    </div>

    <div class="row row-2">
      <section class="panel" aria-labelledby="moonHeading">
        <div class="panel-head"><h2 id="moonHeading">Moon</h2></div>
        <div id="moonOut">$(empty moon "Choose a location to see moonrise and moonset.")</div>
      </section>

      <section class="panel" aria-labelledby="planetsHeading">
        <div class="panel-head">
          <div>
            <h2 id="planetsHeading">Planets tonight</h2>
            <p class="panel-sub">Naked-eye planets above 10° while the sky is dark</p>
          </div>
        </div>
        <div id="planetsOut">$(empty moon "Choose a location to see tonight's planets.")</div>
      </section>
    </div>

    <div class="row row-2">
      <section class="panel" aria-labelledby="cloudHeading">
        <div class="panel-head">
          <div>
            <h2 id="cloudHeading">Stargazing tonight</h2>
            <p id="cloudSub" class="panel-sub">Cloud cover from dusk to dawn</p>
          </div>
        </div>
        <div id="cloudChart">$(empty cloud "Tonight's cloud cover appears once you pick a location.")</div>
      </section>

      <section class="panel" aria-labelledby="showersHeading">
        <div class="panel-head">
          <div>
            <h2 id="showersHeading">Meteor showers</h2>
            <p class="panel-sub">The next six peaks, and how much the moon will wash them out</p>
          </div>
        </div>
        <div id="showersOut">$(empty star "Loading…")</div>
      </section>
    </div>
EOF

# --------------------------------------------------------------------------
# Log in (placeholder)
# --------------------------------------------------------------------------
page login.html "Log in" "Accounts for The Nerd Map are coming soon." "" no <<EOF
    <div class="narrow placeholder-page">
      <section class="panel placeholder" aria-labelledby="loginHeading">
        <div class="placeholder-icon"><svg data-icon="user"></svg></div>
        <h1 id="loginHeading">Log in</h1>
        <p class="lede">Feature to be implemented.</p>
        <p class="panel-sub">Accounts aren't available yet. Everything on The Nerd Map works without one; your location, saved places and units are kept in this browser.</p>
        <a class="btn btn-primary" href="index.html">Back to the map</a>
      </section>
    </div>
EOF

# --------------------------------------------------------------------------
# 404 (the host serves this for any missing URL)
# --------------------------------------------------------------------------
# A missing URL can be in a subfolder, so a <base> points every relative link at
# the site root: the repository folder on github.io project sites, otherwise "/".
page 404.html "Page not found" "This page doesn't exist on The Nerd Map." "" no "$BASE_SCRIPT" <<EOF
    <div class="narrow placeholder-page">
      <section class="panel placeholder" aria-labelledby="notFoundHeading">
        <div class="placeholder-icon"><svg data-icon="map"></svg></div>
        <h1 id="notFoundHeading">Page not found</h1>
        <p class="lede">This spot isn't on the map.</p>
        <p class="panel-sub">The page you were looking for doesn't exist or has moved. Pick a tab above, or head back to the weather map.</p>
        <a class="btn btn-primary" href="index.html">Back to the map</a>
      </section>
    </div>
EOF

# --------------------------------------------------------------------------
# About
# --------------------------------------------------------------------------
source_card() { # ICON URL NAME DESCRIPTION USED_ON COVERAGE UPDATES
  cat <<EOF
          <article class="source">
            <div class="source-icon"><svg data-icon="$1"></svg></div>
            <div>
              <h3><a href="$2" $EXT>$3</a></h3>
              <p>$4</p>
              <ul class="source-facts">
                <li><strong>Used on:</strong> $5</li>
                <li><strong>Coverage:</strong> $6</li>
                <li><strong>Updates:</strong> $7</li>
              </ul>
            </div>
          </article>
EOF
}

feature() { # HREF ICON TITLE TEXT
  echo "          <a class=\"feature\" href=\"$1\"><svg data-icon=\"$2\"></svg><h3>$3</h3><p>$4</p></a>"
}

page about.html "About" "What The Nerd Map is, where its data comes from and how your location is used." "" no <<EOF
    <div class="narrow">
      <div class="page-head">
        <div>
          <p class="eyebrow">About</p>
          <h1>About The Nerd Map</h1>
          <p class="lede">The Nerd Map brings live environmental data from trusted public sources together on one set of interactive maps, so you can see what the sky, the air and the ground are doing anywhere you care about.</p>
        </div>
      </div>

      <div class="stack">
        <section class="panel" aria-labelledby="exploreHeading">
          <div class="panel-head"><h2 id="exploreHeading">What you can explore</h2></div>
          <div class="feature-grid">
$(feature index.html cloud-sun Weather "Conditions, 24-hour and 7-day forecasts, humidity, snow, and radar, satellite, humidity and snow map layers.")
$(feature places.html star "My Places" "Conditions, rain chance, air quality and alerts for all your saved places side by side.")
$(feature wildfires.html flame Wildfires "Active US fire perimeters with size, containment and distance from you.")
$(feature seismic.html activity "Quakes &amp; Volcanoes" "M2.5+ earthquakes worldwide, US volcano alert levels and tsunami alerts.")
$(feature water.html droplets Water "River levels and flooding at US gauges, the river nearest you, and drought.")
$(feature air.html wind Air "The US Air Quality Index, pollutant levels, a 24-hour AQI forecast and pollen.")
$(feature climate.html thermometer Climate "Recent weather vs normal, records for today's date and the warming trend since 1950.")
$(feature severe.html alert "Severe Weather" "US warnings, watches and advisories, hurricane tracks and today's thunderstorm outlook.")
$(feature events.html map "Natural Events" "Storms, wildfires, volcanoes, icebergs and more, worldwide.")
$(feature aurora.html sun "Aurora" "Where the northern lights may be visible, plus the Kp forecast.")
$(feature sky.html moon Sky "Sun and twilight times, moon phase, planets tonight, meteor showers and the day/night line.")
$(feature ocean.html waves "Ocean" "Tide times from the nearest NOAA station, plus waves and sea temperature.")
$(feature iss.html satellite "Satellites" "Where the ISS, Hubble and other satellites are now and when they pass over you.")
$(feature starlink.html orbit "Starlink" "Every Starlink satellite live, which ones are above you now, and the constellation's growth.")
          </div>
        </section>

        <section class="panel" aria-labelledby="sourcesHeading">
          <div class="panel-head">
            <div>
              <h2 id="sourcesHeading">Where the data comes from</h2>
              <p class="panel-sub">Every reading is fetched live from these public services, straight from your browser. Nothing is cached or edited by The Nerd Map.</p>
            </div>
          </div>
          <div class="source-list">
$(source_card cloud-sun https://open-meteo.com/ "Open-Meteo Forecast API" "An open-source weather API that blends forecast models from national weather services, including NOAA's GFS and HRRR in the US, ECMWF and Germany's DWD, into one consistent forecast. Data is licensed CC&nbsp;BY&nbsp;4.0." "Weather (including snow), Sky (cloud cover)" "Worldwide" "Current conditions every 15 minutes; forecast models refresh hourly to every few hours")
$(source_card wind https://open-meteo.com/en/docs/air-quality-api "Open-Meteo Air Quality API" "Air-pollution and pollen forecasts from the Copernicus Atmosphere Monitoring Service (CAMS), the European Union's atmospheric monitoring program. The US AQI is calculated from the pollutant concentrations using EPA breakpoints." "Air" "Worldwide (about 45&nbsp;km grid; 11&nbsp;km in Europe). Pollen: Europe only" "Hourly values; forecasts refresh several times a day")
$(source_card search https://open-meteo.com/en/docs/geocoding-api "Open-Meteo Geocoding API" "Powers the city search box. Place names and coordinates come from the GeoNames geographical database." "Every map page" "Worldwide" "Static reference data")
$(source_card rain https://www.rainviewer.com/api.html "RainViewer" "A global precipitation radar mosaic assembled from weather radars run by national meteorological services around the world." "Weather (radar layer)" "Regions with weather radar" "Every 10 minutes")
$(source_card satellite https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api "NASA GIBS · NOAA GOES-East" "NASA's Global Imagery Browse Services provides GeoColor imagery from NOAA's GOES-East satellite: true color by day, infrared cloud imagery by night." "Weather (satellite layer)" "North and South America" "Every 10 minutes; the newest frame is usually 30–60 minutes old")
$(source_card flame https://data-nifc.opendata.arcgis.com/ "NIFC · WFIGS Interagency Fire Perimeters" "Current wildfire perimeters from the National Interagency Fire Center's Wildland Fire Interagency Geospatial Services, compiled from federal, state and local fire agencies." "Wildfires" "United States" "As incident teams map new perimeters, often daily on active fires")
$(source_card alert https://www.weather.gov/ "National Weather Service" "Official US watches, warnings and advisories. Alert shapes come from NOAA's watch/warning map service; the alerts for your location, with full text and safety instructions, come from the api.weather.gov alerts API." "Severe Weather" "United States and coastal waters" "As forecast offices issue alerts, typically within minutes")
$(source_card storm https://www.nhc.noaa.gov/ "National Hurricane Center" "Forecast positions, track and cone of uncertainty for active tropical storms and hurricanes, served by NOAA's tropical weather map service." "Severe Weather" "Atlantic, East and Central Pacific" "With each advisory, usually every 6 hours (more often near land)")
$(source_card map https://eonet.gsfc.nasa.gov/ "NASA EONET" "The Earth Observatory Natural Event Tracker, a curated catalog of natural events (storms, wildfires, volcanoes, icebergs and more) linked to their original sources." "Natural Events" "Worldwide" "Daily, as events are added or updated")
$(source_card sun https://www.swpc.noaa.gov/ "NOAA Space Weather Prediction Center" "The OVATION aurora model's probability of aurora overhead, plus the observed and forecast planetary Kp index of geomagnetic activity." "Aurora" "Worldwide (both hemispheres)" "Aurora every ~30 minutes; Kp every 3 hours")
$(source_card waves https://tidesandcurrents.noaa.gov/ "NOAA Tides &amp; Currents" "Tide predictions (high and low times and heights, plus a 30-minute tide curve where the station publishes one) for about 3,500 tide stations, from NOAA's Center for Operational Oceanographic Products and Services." "Ocean" "US coasts and territories" "Predictions are computed years ahead; the station list is cached for a week")
$(source_card wind https://open-meteo.com/en/docs/marine-weather-api "Open-Meteo Marine" "Wave height, period and direction, swell and sea surface temperature from ocean wave models (including ECMWF and NOAA WaveWatch III). For inland locations the nearest tide station's coast is used." "Ocean" "Worldwide oceans and coasts" "Hourly")
$(source_card satellite https://celestrak.org/ "CelesTrak" "Current orbital elements (two-line element sets) for the ISS, the other tracked satellites and the Starlink constellation. Positions, ground tracks and passes are then computed in your browser with the open-source satellite.js library (SGP4). wheretheiss.at is a backup source for the ISS." "Satellites, Starlink" "Worldwide" "Orbit data a few times a day; positions every second")
$(source_card droplets https://water.noaa.gov/ "NOAA National Water Prediction Service" "Observed river levels and flood categories at about 13,000 NWS river gauges (from NOAA's river gauge map service), plus each gauge's flood stages, recent readings and official forecast from the NWPS API." "Water" "United States" "Gauges report every 15–60 minutes; forecasts are issued once or more a day")
$(source_card sun https://droughtmonitor.unl.edu/ "US Drought Monitor" "The weekly map of drought conditions produced by the National Drought Mitigation Center, USDA and NOAA, loaded from Esri's hosted copy of the official map." "Water" "United States and territories" "Every Thursday")
$(source_card mountain https://www.usgs.gov/programs/VHP "USGS Volcano Hazards Program" "The location and current alert level (Normal, Advisory, Watch or Warning) of every US volcano, from the USGS volcano observatories." "Quakes &amp; Volcanoes" "United States" "As observatories issue notices")
$(source_card waves https://www.tsunami.gov/ "NWS Tsunami Warning Centers" "Active tsunami warnings, watches and advisories for US coasts, from the api.weather.gov alerts API." "Quakes &amp; Volcanoes" "US coasts and territories" "Within minutes of an event")
$(source_card storm https://www.spc.noaa.gov/ "NOAA Storm Prediction Center" "Today's categorical convective outlook: where thunderstorms, and severe thunderstorms, are expected." "Severe Weather" "Contiguous United States" "Several times a day")
$(source_card thermometer https://open-meteo.com/en/docs/historical-weather-api "Open-Meteo Historical Weather API" "Daily highs, lows and precipitation since 1950 from the ECMWF ERA5 reanalysis. The 1991–2020 normals, records and trends are calculated in your browser." "Climate" "Worldwide (about 25&nbsp;km grid)" "Daily, about 5 days behind")
$(source_card moon https://github.com/cosinekitty/astronomy "Astronomy Engine" "An open-source astronomy library that computes sun, moon and planet positions, rise and set times, twilight and moon phases in your browser to within about an arcminute." "Sky" "Worldwide" "Computed live")
$(source_card activity https://earthquake.usgs.gov/fdsnws/event/1/ "USGS Earthquake Hazards Program" "The U.S. Geological Survey's earthquake catalog, combining the USGS network with contributing seismic networks worldwide." "Seismic" "Worldwide, magnitude 2.5 and above" "Near real time, typically within minutes")
          </div>
        </section>

        <section class="panel" aria-labelledby="mapsHeading">
          <div class="panel-head"><h2 id="mapsHeading">Maps and tools</h2></div>
          <div class="source-list">
$(source_card map https://www.openstreetmap.org/copyright "OpenStreetMap" "Map data &copy; OpenStreetMap contributors, available under the Open Database License." "Every map" "Worldwide" "Continuously, by volunteers")
$(source_card layers https://www.esri.com/ "Esri basemaps" "The Light Gray Canvas and World Street Map styles, served from ArcGIS Online, with map data from Esri, HERE, Garmin, FAO, NOAA, USGS and OpenStreetMap contributors." "Every map" "Worldwide" "Regularly")
$(source_card map-pin https://leafletjs.com/ "Leaflet" "The open-source JavaScript library that powers every interactive map on the site." "Every map" "Desktop and mobile browsers" "Version 1.9.4")
          </div>
        </section>

        <section class="panel" id="privacy" aria-labelledby="privacyHeading">
          <div class="panel-head">
            <div>
              <h2 id="privacyHeading">Privacy</h2>
              <p class="panel-sub">The short version: everything stays in your browser. The Nerd Map has no server of its own, no accounts, no ads and no analytics.</p>
            </div>
          </div>
          <div class="prose">
            <h3>Your location</h3>
            <p>On your first visit your browser asks whether to share your location. If you allow it, the coordinates are used only to fetch data for that spot and are saved in your browser so every tab opens on the same place. If you'd rather not, search for a city instead; nothing else changes.</p>
            <p>To get readings, your browser sends the coordinates straight to the data services listed above (for example Open-Meteo or the National Weather Service), the same way any weather site works. They also appear in the page address so you can share a link; anyone you send a link to sees that place.</p>
            <h3>Notifications</h3>
            <p>After you've used the site for about a minute, Chrome may ask whether The Nerd Map can send notifications. Alerts are checked by your own browser against the public data services, using the alert settings you choose under the bell button. No list of subscribers exists anywhere, and you can turn alerts off from the bell or in your browser's site settings at any time.</p>
            <h3>What's stored on your device</h3>
            <ul>
              <li>Your chosen location, saved places and °F/°C choice (browser local storage).</li>
              <li>Notification settings and which alerts you've already been sent, so you aren't told twice (browser IndexedDB).</li>
              <li>Recently viewed map tiles and data, so pages still open when you're offline (browser cache).</li>
            </ul>
            <p>None of it leaves your device. To remove it all, clear this site's data in your browser's settings (in Chrome: the icon left of the address bar, then <em>Site settings</em>, then <em>Delete data</em>).</p>
          </div>
        </section>

        <div class="row row-2" style="margin-top:0">
          <div class="callout"><svg data-icon="shield"></svg><p><strong>Your location stays on your device.</strong> It's only sent to the public data services that supply the readings. See <a href="#privacy">Privacy</a> above for details.</p></div>
          <div class="callout warning"><svg data-icon="alert"></svg><p><strong>Not for emergency use.</strong> Data can be delayed, incomplete or based on models. For warnings and safety decisions, rely on official sources such as <a href="https://www.weather.gov/" $EXT>weather.gov</a>, <a href="https://www.airnow.gov/" $EXT>AirNow</a>, <a href="https://inciweb.wildfire.gov/" $EXT>InciWeb</a>, <a href="https://water.noaa.gov/" $EXT>water.noaa.gov</a> and the <a href="https://earthquake.usgs.gov/" $EXT>USGS</a>.</p></div>
        </div>
      </div>
    </div>
EOF

echo "Generated: $(ls *.html | tr '\n' ' ')"

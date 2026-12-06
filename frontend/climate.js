// climate.js — Climate page: how recent weather compares with the 1991–2020 normal,
// records for today's date and the long-term warming trend at any location.
// Requires common.js and charts.js.
//
// One Open-Meteo Historical Weather (ERA5 reanalysis) request returns every day
// since 1950; normals, records and trends are all computed here from that.

const FIRST_YEAR = 1950;
const NORMAL_FROM = 1991;
const NORMAL_TO = 2020;
const SMOOTH_DAYS = 7; // normals are averaged over ±7 calendar days

let request = 0;

// ==========================================================================
// Data
// ==========================================================================
const ymd = (date) => date.toISOString().slice(0, 10);

async function fetchHistory(location) {
  const end = new Date(Date.now() - 2 * 86400000); // the archive runs a few days behind
  const params = new URLSearchParams({
    latitude: location.latitude,
    longitude: location.longitude,
    start_date: `${FIRST_YEAR}-01-01`,
    end_date: ymd(end),
    daily: "temperature_2m_max,temperature_2m_min,precipitation_sum",
    timezone: "auto",
    ...UNIT.openMeteo,
  });
  const res = await fetch(`https://archive-api.open-meteo.com/v1/archive?${params}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (data.error) throw new Error(data.reason || "archive error");

  const d = data.daily;
  const days = [];
  for (let i = 0; i < d.time.length; i++) {
    if (d.temperature_2m_max[i] == null || d.temperature_2m_min[i] == null) continue; // not yet in the archive
    days.push({
      date: d.time[i],
      year: Number(d.time[i].slice(0, 4)),
      md: d.time[i].slice(5) === "02-29" ? "02-28" : d.time[i].slice(5),
      hi: d.temperature_2m_max[i],
      lo: d.temperature_2m_min[i],
      precip: d.precipitation_sum[i] ?? 0,
    });
  }
  return { days, offset: data.utc_offset_seconds };
}

// Calendar day keys "01-01".."12-31" (no leap day).
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const CALENDAR = MONTH_DAYS.flatMap((n, m) => Array.from({ length: n }, (_, d) => `${String(m + 1).padStart(2, "0")}-${String(d + 1).padStart(2, "0")}`));

function computeNormals(days) {
  const sums = new Map(CALENDAR.map((md) => [md, { hi: 0, lo: 0, precip: 0, n: 0 }]));
  for (const day of days) {
    if (day.year < NORMAL_FROM || day.year > NORMAL_TO) continue;
    const s = sums.get(day.md);
    s.hi += day.hi;
    s.lo += day.lo;
    s.precip += day.precip;
    s.n++;
  }
  const raw = CALENDAR.map((md) => {
    const s = sums.get(md);
    return s.n ? { hi: s.hi / s.n, lo: s.lo / s.n, precip: s.precip / s.n } : null;
  });
  // Smooth around the calendar (wraps at New Year).
  const normals = new Map();
  CALENDAR.forEach((md, i) => {
    let hi = 0, lo = 0, precip = 0, n = 0;
    for (let k = -SMOOTH_DAYS; k <= SMOOTH_DAYS; k++) {
      const v = raw[(i + k + CALENDAR.length) % CALENDAR.length];
      if (!v) continue;
      hi += v.hi;
      lo += v.lo;
      precip += v.precip;
      n++;
    }
    normals.set(md, n ? { hi: hi / n, lo: lo / n, precip: precip / n } : null);
  });
  return normals;
}

function recordsFor(days, md) {
  const same = days.filter((d) => d.md === md);
  if (!same.length) return null;
  const pick = (key, better) => same.reduce((best, d) => (better(d[key], best[key]) ? d : best), same[0]);
  return {
    hottest: pick("hi", (a, b) => a > b),
    coldest: pick("lo", (a, b) => a < b),
    coolestHigh: pick("hi", (a, b) => a < b),
    wettest: pick("precip", (a, b) => a > b),
    years: same.length,
  };
}

function annualMeans(days) {
  const byYear = new Map();
  for (const d of days) {
    const y = byYear.get(d.year) || { sum: 0, n: 0 };
    y.sum += (d.hi + d.lo) / 2;
    y.n++;
    byYear.set(d.year, y);
  }
  return [...byYear.entries()]
    .filter(([, y]) => y.n >= 360) // complete years only
    .map(([year, y]) => ({ year, value: y.sum / y.n }));
}

function linearTrend(points) {
  const n = points.length;
  const mx = points.reduce((s, p) => s + p.year, 0) / n;
  const my = points.reduce((s, p) => s + p.value, 0) / n;
  let num = 0, den = 0;
  for (const p of points) {
    num += (p.year - mx) * (p.value - my);
    den += (p.year - mx) ** 2;
  }
  const slope = den ? num / den : 0;
  return { slope, at: (year) => my + slope * (year - mx) };
}

// ==========================================================================
// Rendering
// ==========================================================================
const t1 = (v) => `${formatNumber(v, 1)}${UNIT.temp}`;
const t0 = (v) => `${Math.round(v)}${UNIT.temp}`;
const signed = (v, digits = 1) => `${v >= 0 ? "+" : "−"}${formatNumber(Math.abs(v), digits)}`;
const mdLabel = (md) => new Date(Date.UTC(2001, Number(md.slice(0, 2)) - 1, Number(md.slice(3)))).toLocaleDateString(undefined, { month: "long", day: "numeric", timeZone: "UTC" });

function niceTicks(lo, hi, count = 4) {
  const raw = (hi - lo) / count || 1;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw);
  const min = Math.floor(lo / step) * step;
  const max = Math.ceil(hi / step) * step;
  const ticks = [];
  for (let t = min; t <= max + step / 2; t += step) ticks.push(+t.toFixed(2));
  return { min, max, ticks };
}

function renderStats(days, normals, todayMd, records) {
  const last30 = days.slice(-30);
  const meanOf = (arr, fn) => arr.reduce((s, d) => s + fn(d), 0) / arr.length;
  const actual = meanOf(last30, (d) => (d.hi + d.lo) / 2);
  const normal = meanOf(last30, (d) => {
    const n = normals.get(d.md);
    return (n.hi + n.lo) / 2;
  });
  const anomaly = actual - normal;
  const precip = last30.reduce((s, d) => s + d.precip, 0);
  const normalPrecip = last30.reduce((s, d) => s + normals.get(d.md).precip, 0);
  const precipPct = normalPrecip > 0 ? (precip / normalPrecip) * 100 : null;
  const through = new Date(`${last30[last30.length - 1].date}T12:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });

  setHtml(
    "climateStats",
    `
    <div class="stat">
      <div class="stat-label">${icon("thermometer")}Last 30 days</div>
      <div class="stat-value">${signed(anomaly)}<span class="stat-unit">${UNIT.temp}</span></div>
      <div class="stat-note">${Math.abs(anomaly) < 0.5 ? "Close to" : anomaly > 0 ? "Warmer than" : "Colder than"} the 1991–2020 normal · to ${through}</div>
    </div>
    <div class="stat">
      <div class="stat-label">${icon("rain")}Precipitation, 30 days</div>
      <div class="stat-value">${precipPct == null ? "—" : formatNumber(precipPct)}<span class="stat-unit">${precipPct == null ? "" : "% of normal"}</span></div>
      <div class="stat-note">${formatNumber(precip, UNIT.precipDigits)} ${UNIT.precip} vs ${formatNumber(normalPrecip, UNIT.precipDigits)} ${UNIT.precip} normal</div>
    </div>
    <div class="stat">
      <div class="stat-label">${icon("sun")}Record high · ${escapeHtml(mdLabel(todayMd))}</div>
      <div class="stat-value">${records ? t0(records.hottest.hi) : "—"}</div>
      <div class="stat-note">${records ? `Set in ${records.hottest.year}` : "—"}</div>
    </div>
    <div class="stat">
      <div class="stat-label">${icon("snowflake")}Record low · ${escapeHtml(mdLabel(todayMd))}</div>
      <div class="stat-value">${records ? t0(records.coldest.lo) : "—"}</div>
      <div class="stat-note">${records ? `Set in ${records.coldest.year}` : "—"}</div>
    </div>`
  );
}

function renderToday(todayMd, normals, records, annual) {
  const n = normals.get(todayMd);
  if (!records || !n) {
    setHtml("historyOut", emptyState("clock", "No history is available for this date."));
    return;
  }
  const sorted = [...annual].sort((a, b) => b.value - a.value);
  const rows = [
    ["Normal high", t0(n.hi), "1991–2020 average"],
    ["Normal low", t0(n.lo), "1991–2020 average"],
    ["Hottest", t0(records.hottest.hi), String(records.hottest.year)],
    ["Coldest", t0(records.coldest.lo), String(records.coldest.year)],
    ["Coldest afternoon", t0(records.coolestHigh.hi), `Lowest high, ${records.coolestHigh.year}`],
    [
      "Wettest",
      `${formatNumber(records.wettest.precip, UNIT.precipDigits)} ${UNIT.precip}`,
      records.wettest.precip > 0 ? String(records.wettest.year) : "Always dry on this date",
    ],
  ];
  setHtml(
    "historyOut",
    `<ol class="list compact">${rows
      .map(
        ([label, value, note]) => `
      <li><div class="list-item" style="cursor:default">
        <span><span class="list-title">${label}</span><span class="list-meta">${escapeHtml(note)}</span></span>
        <span class="list-value">${value}</span>
      </div></li>`
      )
      .join("")}</ol>
     ${
       sorted.length
         ? `<p class="updated">Across every full year since ${FIRST_YEAR}, the warmest here was ${sorted[0].year} (${t1(sorted[0].value)} average) and the coldest ${sorted[sorted.length - 1].year} (${t1(sorted[sorted.length - 1].value)}).</p>`
         : ""
     }`
  );
  setText("historySub", `${mdLabel(todayMd)}, from ${records.years} years of records since ${FIRST_YEAR}`);
}

function renderRecent(days, normals) {
  const box = $("recentChart");
  const recent = days.slice(-60);
  const data = recent.map((d) => ({
    value: d.hi,
    date: d.date,
    normal: normals.get(d.md).hi,
    label: new Date(`${d.date}T12:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" }),
  }));
  const all = data.flatMap((d) => [d.value, d.normal]);
  const { min, max, ticks } = niceTicks(Math.min(...all), Math.max(...all));
  const above = data.filter((d) => d.value > d.normal).length;

  setText("recentSub", `Daily high (solid) against the normal high (dashed). ${above} of the last ${data.length} days were warmer than normal.`);
  mountChart(box, {
    type: "line",
    data,
    yMin: min,
    yMax: max,
    yTicks: ticks,
    compare: data.map((d) => ({ value: d.normal })),
    formatValue: (v) => `High ${t1(v)}`,
    formatNote: (d) => `${d.label} · normal ${t1(d.normal)} (${signed(d.value - d.normal)}${UNIT.temp})`,
    labelEvery: 10,
    ariaLabel: `Daily high temperatures for the last ${data.length} days compared with the 1991–2020 normal. ${above} days were above normal.`,
  });
}

function renderTrend(annual) {
  const box = $("trendChart");
  if (annual.length < 10) {
    box.innerHTML = emptyState("thermometer", "Not enough complete years to show a trend.");
    return;
  }
  const trend = linearTrend(annual);
  const perDecade = trend.slope * 10;
  const values = annual.map((a) => a.value);
  const { min, max, ticks } = niceTicks(Math.min(...values), Math.max(...values));
  const first = annual[0].year;
  const last = annual[annual.length - 1].year;

  setText(
    "trendSub",
    `Average temperature each year, ${first}–${last}, with the straight-line trend (dashed): ${signed(perDecade, 2)}${UNIT.temp} per decade, ${signed(trend.at(last) - trend.at(first))}${UNIT.temp} over the whole period.`
  );
  mountChart(box, {
    type: "line",
    data: annual.map((a) => ({ ...a, label: String(a.year) })),
    yMin: min,
    yMax: max,
    yTicks: ticks,
    compare: annual.map((a) => ({ value: trend.at(a.year) })),
    compareColor: "var(--accent-mark)",
    formatValue: (v) => `${t1(v)} average`,
    formatNote: (d) => `${d.year} · trend ${t1(trend.at(d.year))}`,
    labelEvery: 10,
    ariaLabel: `Annual average temperature from ${first} to ${last}, trending ${signed(perDecade, 2)} degrees per decade.`,
  });
}

// ==========================================================================
// Location + page setup
// ==========================================================================
function showLoading() {
  const loading = (iconName, text) => emptyState(iconName, text);
  setHtml("historyOut", loading("clock", "Loading 75 years of daily weather…"));
  setHtml("recentChart", loading("clock", "Loading…"));
  setHtml("trendChart", loading("clock", "Loading…"));
}

async function useLocation(location) {
  const mine = ++request;
  showLoading();
  const place = location.name ? location.name.split(",")[0] : "this location";
  setText("climatePlace", `Climate history for ${place}`);

  try {
    const { days, offset } = await fetchHistory(location);
    if (mine !== request) return;
    if (days.length < 3650) throw new Error("not enough history here");

    const normals = computeNormals(days);
    const localToday = new Date(Date.now() + offset * 1000).toISOString().slice(5, 10);
    const todayMd = localToday === "02-29" ? "02-28" : localToday;
    const records = recordsFor(days, todayMd);
    const annual = annualMeans(days);

    renderStats(days, normals, todayMd, records);
    renderToday(todayMd, normals, records, annual);
    renderRecent(days, normals);
    renderTrend(annual);
  } catch (e) {
    console.error(e);
    if (mine !== request) return;
    const msg = `Couldn't load climate history (${e.message}).`;
    setHtml("historyOut", emptyState("alert", msg));
    setHtml("recentChart", emptyState("alert", msg));
    setHtml("trendChart", emptyState("alert", msg));
  }
}

document.addEventListener("DOMContentLoaded", () => {
  setupLocationPanel(useLocation);
});

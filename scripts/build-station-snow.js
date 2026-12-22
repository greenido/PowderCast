#!/usr/bin/env node
/**
 * Collect measured snow depth from stations near each resort.
 *
 * The app's base depth and "already fell" figures come from a weather model,
 * and in the mountains the model can be badly wrong: Wolf Creek had 41in at its
 * SNOTEL station on a day the model said 1in. Where a real sensor stands at a
 * comparable elevation nearby, its reading replaces the model's.
 *
 * Runs hourly in deploy.yml and writes public/station-snow.json, which is
 * published with the site and never committed. One collector also keeps the
 * load off the sources: SLF asks that its API not serve end users directly.
 *
 * A network that fails is left out, and its resorts fall back to the model. If
 * every network fails the script exits non-zero without writing, so a scheduled
 * run stops there and the last published readings stay up.
 *
 *   yarn build:station-snow
 */

const fs = require('fs');
const path = require('path');

const RESORTS_PATH = path.join(__dirname, '..', 'public', 'resorts.json');
const OUT_PATH = path.join(__dirname, '..', 'public', 'station-snow.json');

const HOUR_MS = 3_600_000;
const FEET_PER_METRE = 3.28084;

/** Past this, a station describes a different valley's weather. */
const MAX_DISTANCE_KM = 10;
/** Slack around the resort's own vertical range, in feet. */
const BELOW_BASE_FT = 500;
const ABOVE_SUMMIT_FT = 300;
/** Stations tried per resort, nearest first, in case one is offline. */
const CANDIDATES = 2;
/** A sensor silent for longer than this is treated as offline. */
const MAX_READING_AGE_MS = 6 * HOUR_MS;
/** Deeper than any seasonal snowpack at these stations: a sensor fault. */
const MAX_DEPTH_CM = 1200;

const CONCURRENCY = 4;
const ATTEMPTS = 3;
const TIMEOUT_MS = 30_000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function getJson(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      if (attempt >= ATTEMPTS) throw new Error(`${url.split('?')[0]}: ${err.message}`);
      await sleep(1000 * attempt);
    }
  }
}

/** Run `task` over `items` a few at a time. */
async function pool(items, task) {
  let cursor = 0;
  const worker = async () => {
    while (cursor < items.length) await task(items[cursor++]);
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker));
}

// ---------------------------------------------------------------------------
// Pure logic, covered by tests/stationSnow.test.ts

function distanceKm(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

/** Stations that can speak for a resort, nearest first. */
function candidatesFor(resort, stations) {
  return stations
    .filter(
      (s) =>
        s.elevationFt >= resort.base_elevation - BELOW_BASE_FT &&
        s.elevationFt <= resort.summit_elevation + ABOVE_SUMMIT_FT
    )
    .map((station) => ({
      station,
      distanceKm: Math.min(
        distanceKm(resort.base_lat, resort.base_lon, station.lat, station.lon),
        distanceKm(resort.summit_lat, resort.summit_lon, station.lat, station.lon)
      ),
    }))
    .filter((c) => c.distanceKm <= MAX_DISTANCE_KM)
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, CANDIDATES);
}

function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function plausibleDepth(cm) {
  return typeof cm === 'number' && Number.isFinite(cm) && cm >= 0 && cm <= MAX_DEPTH_CM;
}

/**
 * Reduce a raw sensor series to a depth and its 24h/48h change.
 *
 * Ultrasonic depth sensors spike, badly, for single readings during heavy
 * snowfall. Every figure is a median over a couple of hours so that one bad
 * echo cannot announce a two-metre overnight dump.
 */
function summarize(readings, now) {
  const valid = readings.filter((r) => plausibleDepth(r.cm) && r.t <= now);
  if (valid.length === 0) return null;

  const measuredAt = Math.max(...valid.map((r) => r.t));
  const around = (from, to) => median(valid.filter((r) => r.t >= from && r.t <= to).map((r) => r.cm));

  const depthCm = around(measuredAt - 2 * HOUR_MS, measuredAt);
  const changeOver = (hours) => {
    const then = measuredAt - hours * HOUR_MS;
    const before = around(then - 2 * HOUR_MS, then);
    return before === null ? null : depthCm - before;
  };

  return { measuredAt, depthCm, change24hCm: changeOver(24), change48hCm: changeOver(48) };
}

/** SNOTEL stamps readings in the station's standard time, with no offset. */
function snotelTime(date, utcOffsetHours) {
  return Date.parse(`${date.replace(' ', 'T')}:00Z`) - utcOffsetHours * HOUR_MS;
}

const round1 = (value) => (value === null ? null : Math.round(value * 10) / 10);

/** Join resorts to the nearest candidate station that actually reported. */
function assemble(resorts, stations, summaries, now) {
  const out = {};
  for (const resort of resorts) {
    for (const { station, distanceKm: km } of candidatesFor(resort, stations)) {
      const summary = summaries.get(station.key);
      if (!summary || now - summary.measuredAt > MAX_READING_AGE_MS) continue;
      out[resort.id] = {
        network: station.network,
        station: station.name,
        elevationFt: Math.round(station.elevationFt),
        distanceKm: round1(km),
        measuredAt: summary.measuredAt,
        depthCm: round1(summary.depthCm),
        change24hCm: round1(summary.change24hCm),
        change48hCm: round1(summary.change48hCm),
      };
      break;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Networks. Each returns { stations, summaries } for the stations it needs.

function neededStations(resorts, stations) {
  const needed = new Map();
  for (const resort of resorts) {
    for (const { station } of candidatesFor(resort, stations)) needed.set(station.key, station);
  }
  return [...needed.values()];
}

/** USDA NRCS SNOTEL, western US. Public domain. Depth in inches. */
async function snotel(resorts, now) {
  const base = 'https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1';
  const raw = await getJson(`${base}/stations?stationTriplets=*:*:SNTL&activeOnly=true`);
  const stations = neededStations(
    resorts,
    raw.map((s) => ({
      key: s.stationTriplet,
      network: 'snotel',
      name: s.name,
      lat: s.latitude,
      lon: s.longitude,
      elevationFt: s.elevation,
      utcOffset: s.dataTimeZone,
    }))
  );

  const day = (t) => new Date(t).toISOString().slice(0, 10);
  const batches = [];
  for (let i = 0; i < stations.length; i += 40) batches.push(stations.slice(i, i + 40));

  const byKey = new Map(stations.map((s) => [s.key, s]));
  const summaries = new Map();
  await pool(batches, async (batch) => {
    const params = new URLSearchParams({
      stationTriplets: batch.map((s) => s.key).join(','),
      elements: 'SNWD',
      duration: 'HOURLY',
      beginDate: day(now - 72 * HOUR_MS),
      // Exclusive in practice: today's date alone stops at midnight.
      endDate: day(now + 24 * HOUR_MS),
    });
    for (const entry of await getJson(`${base}/data?${params}`)) {
      const station = byKey.get(entry.stationTriplet);
      const values = entry.data?.[0]?.values ?? [];
      const readings = values
        .filter((v) => typeof v.value === 'number')
        .map((v) => ({ t: snotelTime(v.date, station.utcOffset), cm: v.value * 2.54 }));
      summaries.set(station.key, summarize(readings, now));
    }
  });
  return { stations, summaries };
}

/** WSL Institute for Snow and Avalanche Research SLF. CC BY 4.0. Depth in cm. */
async function slf(resorts, now) {
  const base = 'https://measurement-api.slf.ch/public/api/imis';
  const raw = await getJson(`${base}/stations`);
  const stations = neededStations(
    resorts,
    raw
      .filter((s) => s.type === 'SNOW_FLAT')
      .map((s) => ({
        key: `slf:${s.code}`,
        code: s.code,
        network: 'slf',
        name: s.label,
        lat: s.lat,
        lon: s.lon,
        elevationFt: s.elevation * FEET_PER_METRE,
      }))
  );

  const summaries = new Map();
  let failures = 0;
  await pool(stations, async (station) => {
    try {
      const rows = await getJson(
        `${base}/station/${encodeURIComponent(station.code)}/measurements?period_in_days=3`
      );
      const readings = rows.map((r) => ({ t: Date.parse(r.measure_date), cm: r.HS }));
      summaries.set(station.key, summarize(readings, now));
    } catch {
      failures++; // One station down costs one station, not the network.
    }
  });
  if (stations.length > 0 && failures === stations.length) throw new Error('every station failed');
  return { stations, summaries };
}

/** Land Tirol avalanche service. CC BY 4.0. Publishes the changes itself, in cm. */
async function tirol(resorts, now) {
  const raw = await getJson('https://wiski.tirol.gv.at/lawine/produkte/ogd.geojson');
  const summaries = new Map();
  const all = [];
  for (const { id, geometry, properties: p } of raw.features) {
    const [lon, lat, elevation] = geometry.coordinates;
    const measuredAt = Date.parse(p.date);
    if (!plausibleDepth(p.HS) || !Number.isFinite(elevation) || !(measuredAt <= now)) continue;
    const key = `tirol:${id}`;
    all.push({
      key,
      network: 'tirol',
      name: p.name,
      lat,
      lon,
      elevationFt: elevation * FEET_PER_METRE,
    });
    summaries.set(key, {
      measuredAt,
      depthCm: p.HS,
      change24hCm: Number.isFinite(p.HSD24) ? p.HSD24 : null,
      change48hCm: Number.isFinite(p.HSD48) ? p.HSD48 : null,
    });
  }
  return { stations: neededStations(resorts, all), summaries };
}

async function main() {
  const resorts = JSON.parse(fs.readFileSync(RESORTS_PATH, 'utf8'));
  const now = Date.now();
  const inUS = resorts.filter((r) => r.country === 'US');
  const inEurope = resorts.filter((r) => ['alps', 'dolomites', 'pyrenees'].includes(r.regionCode));

  const networks = [
    ['SNOTEL', snotel(inUS, now)],
    ['SLF', slf(inEurope, now)],
    ['Tirol', tirol(inEurope, now)],
  ];
  const results = await Promise.allSettled(networks.map(([, promise]) => promise));

  const stations = [];
  const summaries = new Map();
  results.forEach((result, i) => {
    const name = networks[i][0];
    if (result.status === 'rejected') {
      console.warn(`⚠️  ${name} unavailable: ${result.reason.message}`);
      return;
    }
    stations.push(...result.value.stations);
    for (const [key, summary] of result.value.summaries) summaries.set(key, summary);
    console.log(`✅ ${name}: ${result.value.stations.length} candidate stations`);
  });

  const measured = assemble(resorts, stations, summaries, now);
  const count = Object.keys(measured).length;
  if (count === 0) throw new Error('No station readings collected; nothing written.');

  fs.writeFileSync(OUT_PATH, JSON.stringify({ generatedAt: now, resorts: measured }));
  console.log(`❄️  Measured snow for ${count} of ${resorts.length} resorts`);
}

module.exports = { candidatesFor, summarize, snotelTime, assemble };

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}

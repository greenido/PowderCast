/**
 * Tests for measured snow: matching stations to resorts, reducing noisy sensor
 * series, and rejecting readings the app should not show.
 */

import { strict as assert } from 'assert';
import { MAX_READING_AGE_MS, readStationSnow } from '../lib/stationSnow';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { candidatesFor, summarize, snotelTime, assemble } = require('../scripts/build-station-snow.js');

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${err instanceof Error ? err.message : err}`);
    process.exitCode = 1;
  }
}

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 22, 23, 0);

const resort = {
  id: 'r',
  base_lat: 39,
  base_lon: -120,
  base_elevation: 6000,
  summit_lat: 39,
  summit_lon: -120,
  summit_elevation: 9000,
};
// One degree of latitude is ~111km, so 0.01 is ~1.1km.
const station = (key: string, dLat: number, elevationFt = 7000) => ({
  key,
  network: 'snotel',
  name: key,
  lat: 39 + dLat,
  lon: -120,
  elevationFt,
});
/** Hourly readings, `depth(hoursAgo)` in cm. */
const hourly = (depth: (hoursAgo: number) => number | null) =>
  Array.from({ length: 73 }, (_, h) => ({ t: NOW - h * HOUR, cm: depth(h) }));

console.log('\nStation matching');

test('nearest first, and nothing beyond 10km', () => {
  const found = candidatesFor(resort, [station('far', 0.2), station('b', 0.05), station('a', 0.01)]);
  assert.deepEqual(found.map((c: any) => c.station.key), ['a', 'b']);
});

test('a valley-floor or ridge-top station outside the vertical range is skipped', () => {
  const found = candidatesFor(resort, [station('low', 0.01, 4000), station('high', 0.01, 11000)]);
  assert.equal(found.length, 0);
});

test('distance counts from the summit too', () => {
  const tall = { ...resort, summit_lat: 39.15 };
  assert.equal(candidatesFor(tall, [station('top', 0.16)]).length, 1);
});

console.log('\nReducing a sensor series');

test('depth and signed changes', () => {
  const s = summarize(hourly((h) => (h < 24 ? 100 : h < 46 ? 80 : 90)), NOW);
  assert.equal(s.depthCm, 100);
  assert.equal(s.change24hCm, 20);
  assert.equal(s.change48hCm, 10);
});

test('a single-reading spike does not become a two-metre dump', () => {
  const s = summarize(hourly((h) => (h === 0 ? 350 : 100)), NOW);
  assert.equal(s.depthCm, 100);
  assert.equal(s.change24hCm, 0);
});

test('nulls, negatives and faults are ignored', () => {
  const s = summarize(hourly((h) => (h < 3 ? [null, -5, 9999][h] : 100)), NOW);
  assert.equal(s.depthCm, 100);
  assert.equal(s.measuredAt, NOW - 3 * HOUR);
});

test('missing history is unknown, not zero change', () => {
  const s = summarize(hourly(() => 100).slice(0, 30), NOW);
  assert.equal(s.change24hCm, 0);
  assert.equal(s.change48hCm, null);
});

test('no usable reading is null', () => {
  assert.equal(summarize([], NOW), null);
});

test('SNOTEL local standard time converts to UTC', () => {
  assert.equal(snotelTime('2026-12-22 15:00', -8), NOW);
});

test('an offline nearest station yields to the next one', () => {
  const summary = { depthCm: 100, change24hCm: 0, change48hCm: 0 };
  const out = assemble(
    [resort],
    [station('a', 0.01), station('b', 0.05)],
    new Map([
      ['a', { ...summary, measuredAt: NOW - 30 * HOUR }],
      ['b', { ...summary, measuredAt: NOW }],
    ]),
    NOW
  );
  assert.equal(out.r.station, 'b');
});

console.log('\nReading the file in the app');

const entry = {
  network: 'slf',
  station: 'Stafelalp',
  elevationFt: 7900,
  distanceKm: 3.4,
  measuredAt: NOW,
  depthCm: 254,
  change24hCm: -2.54,
  change48hCm: null,
};
const file = (over: object) => ({ resorts: { r: { ...entry, ...over } } });

test('centimetres become inches, and unknown stays null', () => {
  const s = readStationSnow(file({}), 'r', NOW)!;
  assert.equal(s.depthIn, 100);
  assert.equal(s.change24hIn, -1);
  assert.equal(s.change48hIn, null);
});

test('a stale reading is dropped', () => {
  assert.ok(readStationSnow(file({}), 'r', NOW + MAX_READING_AGE_MS));
  assert.equal(readStationSnow(file({}), 'r', NOW + MAX_READING_AGE_MS + 1), null);
});

test('missing files, unknown resorts and malformed entries are null', () => {
  assert.equal(readStationSnow(null, 'r', NOW), null);
  assert.equal(readStationSnow('<html>', 'r', NOW), null);
  assert.equal(readStationSnow(file({}), 'other', NOW), null);
  assert.equal(readStationSnow(file({}), 'constructor', NOW), null);
  assert.equal(readStationSnow(file({ depthCm: null }), 'r', NOW), null);
  assert.equal(readStationSnow(file({ network: 'toString' }), 'r', NOW), null);
});

console.log(`\n${passed} passed\n`);

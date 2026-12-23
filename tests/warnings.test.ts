/**
 * Tests for official warnings. Each guards against showing a rider something
 * safer, or more current, than what was issued.
 * Offline: fetch is stubbed throughout.
 */

import { strict as assert } from 'assert';
import {
  bulletinDay,
  fetchAvalancheReport,
  parseEuropeRegion,
  parseUsZone,
  serviceFor,
} from '../lib/avalanche';
import { alertsOnDay, formatAlertTime, parseStormAlerts, unwrap } from '../lib/stormAlerts';
import { __resetSharedFetch } from '../lib/sharedFetch';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { zoneFor } = require('../scripts/build-avalanche-zones.js');

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  __resetSharedFetch();
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(`    ${err instanceof Error ? err.message : err}`);
    process.exitCode = 1;
  }
}

const NOW = Date.parse('2026-12-23T00:30:00Z');

const zone = (over: object = {}) => ({
  features: [
    {
      id: 2458,
      properties: {
        name: 'Central Sierra Nevada',
        center: 'Sierra Avalanche Center',
        center_link: 'https://www.sierraavalanchecenter.org/',
        link: 'https://www.sierraavalanchecenter.org/forecasts',
        travel_advice: 'Dangerous avalanche conditions.',
        danger_level: 3,
        end_date: '2026-12-23T12:00:00',
        warning: { product: null },
        ...over,
      },
    },
  ],
});

const alert = (over: object = {}) => ({
  properties: {
    id: 'a',
    event: 'Winter Storm Warning',
    severity: 'Severe',
    status: 'Actual',
    messageType: 'Alert',
    onset: '2026-12-24T00:00:00Z',
    expires: '2026-12-23T06:00:00Z',
    ends: '2026-12-26T00:00:00Z',
    description: 'Heavy snow.',
    instruction: null,
    senderName: 'NWS Reno NV',
    ...over,
  },
});

(async () => {
  console.log('\nUS avalanche ratings');

  await test('a current rating is shown as issued', () => {
    const r = parseUsZone(zone(), 2458, NOW)!;
    assert.equal(r.level, 3);
    assert.equal(r.label, 'Considerable');
    assert.equal(r.advice, 'Dangerous avalanche conditions.');
    assert.equal(r.issuer, 'Sierra Avalanche Center');
  });

  await test('expiry is read as UTC, and an expired rating is no rating', () => {
    const at = (iso: string) => parseUsZone(zone(), 2458, Date.parse(iso))!;
    assert.equal(at('2026-12-23T11:59:00Z').level, 3);
    const expired = at('2026-12-23T12:00:00Z');
    assert.equal(expired.level, null);
    assert.equal(expired.advice, null, 'old advice goes with it');
    assert.ok(expired.url, 'the link stays');
  });

  await test('a rating with no expiry, or none issued, is no rating', () => {
    assert.equal(parseUsZone(zone({ end_date: null }), 2458, NOW)!.level, null);
    const none = parseUsZone(zone({ danger_level: -1 }), 2458, NOW)!;
    assert.equal(none.level, null);
    assert.equal(none.missing, 'none-issued');
  });

  await test('a warning is reported even when the rating is missing', () => {
    const r = parseUsZone(zone({ danger_level: -1, warning: { product: {} } }), 2458, NOW)!;
    assert.equal(r.warning, true);
  });

  await test('an unknown zone or a non-web link yields nothing', () => {
    assert.equal(parseUsZone(zone(), 1, NOW), null);
    const bad = { link: 'javascript:alert(1)', center_link: null };
    assert.equal(parseUsZone(zone(bad), 2458, NOW), null);
  });

  console.log('\nEuropean avalanche ratings');

  await test('the evening switches to the next bulletin at 17:00 local', () => {
    const day = (iso: string) => bulletinDay(Date.parse(iso), 'Europe/Vienna');
    assert.equal(day('2026-12-22T15:59:00Z'), '2026-12-22', '16:59 in Vienna');
    assert.equal(day('2026-12-22T16:00:00Z'), '2026-12-23', '17:00 in Vienna');
    assert.equal(day('2026-12-23T05:00:00Z'), '2026-12-23', 'the next morning');
  });

  const ratings = { 'AT-07-14-01': 3, 'AT-07-14-01:high': 3, 'AT-07-14-01:low': 2, 'FR-10': 4 };

  await test('elevations are given only where they differ', () => {
    const r = parseEuropeRegion(ratings, 'AT-07-14-01', '2026-12-23')!;
    assert.deepEqual([r.level, r.upper, r.lower], [3, 3, 2]);
    const same = { ...ratings, 'AT-07-14-01:low': 3 };
    assert.equal(parseEuropeRegion(same, 'AT-07-14-01', '2026-12-23')!.upper, null);
  });

  await test('a rating we may not republish becomes a link', () => {
    const r = parseEuropeRegion(ratings, 'FR-10', '2026-12-23')!;
    assert.equal(r.level, null);
    assert.equal(r.missing, 'link-only');
    assert.equal(r.issuer, 'Météo-France');
  });

  await test('only the openly licensed services are shown', () => {
    const open = ['CH-1111', 'AT-07-14', 'AT-02-01', 'IT-32-BZ-01', 'IT-32-TN-01'];
    const closed = ['AT-05-01', 'DE-BY-10', 'IT-34-VR', 'ES-CT-L-01', 'AD-01'];
    for (const r of open) assert.equal(serviceFor(r)!.open, true, r);
    for (const r of closed) assert.equal(serviceFor(r)!.open, false, r);
  });

  const realFetch = global.fetch;
  const respond = (status: number, body: unknown = {}) => {
    global.fetch = (async () => ({
      ok: status === 200,
      status,
      json: async () => body,
    })) as unknown as typeof fetch;
  };
  const tirol = { source: 'eaws', region: 'AT-07-14-01' } as const;

  await test('an unpublished bulletin is no rating, but an outage is an error', async () => {
    respond(404);
    const r = await fetchAvalancheReport(tirol, 'Europe/Vienna', undefined, NOW);
    assert.equal(r!.missing, 'none-issued');
    respond(403);
    await assert.rejects(fetchAvalancheReport(tirol, 'Europe/Vienna', undefined, NOW));
  });
  global.fetch = realFetch;

  console.log('\nStorm alerts');

  await test('an alert lasts until the weather ends, not until its message lapses', () => {
    const late = Date.parse('2026-12-24T00:00:00Z');
    assert.equal(parseStormAlerts({ features: [alert()] }, late).length, 1);
    const over = Date.parse('2026-12-26T00:00:00Z');
    assert.equal(parseStormAlerts({ features: [alert()] }, over).length, 0);
  });

  await test('tests, cancellations and crop freezes are left out', () => {
    const features = [
      alert({ status: 'Test' }),
      alert({ messageType: 'Cancel' }),
      alert({ event: 'Freeze Warning' }),
    ];
    assert.equal(parseStormAlerts({ features }, NOW).length, 0);
  });

  await test('the most severe comes first', () => {
    const features = [
      alert({ event: 'Wind Advisory', severity: 'Moderate' }),
      alert({ event: 'Blizzard Warning', severity: 'Extreme' }),
    ];
    const events = parseStormAlerts({ features }, NOW).map((a) => a.event);
    assert.deepEqual(events, ['Blizzard Warning', 'Wind Advisory']);
  });

  await test('an unreadable response is an error, not an all-clear', () => {
    assert.throws(() => parseStormAlerts({}, NOW));
    assert.throws(() => parseStormAlerts(null, NOW));
  });

  await test('hard-wrapped text is joined, paragraphs and bullets kept', () => {
    assert.equal(
      unwrap('* WHAT...Heavy snow. Winds\ngusting to 60 mph.\n\n* WHERE...Sierra\nabove 4000 feet.\n* WHEN...Now.'),
      '* WHAT...Heavy snow. Winds gusting to 60 mph.\n\n* WHERE...Sierra above 4000 feet.\n* WHEN...Now.'
    );
  });

  console.log('\nStorm alerts by planner day');

  const DAYS = ['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'];
  const daysOf = (over: object, timezone = 'America/Los_Angeles', now = NOW) => {
    const parsed = parseStormAlerts({ features: [alert(over)] }, NOW);
    return DAYS.filter((d) => alertsOnDay(parsed, d, timezone, now).length > 0).map((d) => +d.slice(8));
  };

  await test('days are counted in the resort\'s time, from first to last', () => {
    // 10 AM Pacific on the 24th to 10 AM on the 26th.
    const storm = { onset: '2026-12-24T18:00:00Z', ends: '2026-12-26T18:00:00Z' };
    assert.deepEqual(daysOf(storm), [24, 25, 26]);
    // 5 PM Pacific on the 23rd is already the 24th in UTC.
    assert.deepEqual(daysOf({ onset: '2026-12-24T01:00:00Z', ends: '2026-12-24T03:00:00Z' }), [23]);
  });

  await test('an alert ending at midnight leaves the next day clear', () => {
    assert.deepEqual(daysOf({ onset: '2026-12-24T18:00:00Z', ends: '2026-12-25T08:00:00Z' }), [24]);
  });

  await test('no start means now, and no end means every day after', () => {
    assert.deepEqual(daysOf({ onset: null, ends: '2026-12-24T03:00:00Z' }), [22, 23]);
    const open = { onset: '2026-12-25T18:00:00Z', ends: null, expires: null };
    assert.deepEqual(daysOf(open), [25, 26]);
  });

  await test('an alert that lapses while the page is open stops being marked', () => {
    const storm = { onset: '2026-12-23T18:00:00Z', ends: '2026-12-24T18:00:00Z' };
    const after = Date.parse('2026-12-24T18:00:00Z');
    assert.deepEqual(daysOf(storm, 'America/Los_Angeles', after), []);
  });

  await test('times are the resort\'s, and a start already past is left out', () => {
    const [storm] = parseStormAlerts(
      { features: [alert({ onset: '2026-12-24T18:00:00Z', ends: '2026-12-26T18:00:00Z' })] },
      NOW
    );
    const text = (now: number) =>
      formatAlertTime(storm, 'America/Los_Angeles', now).replace(/[\u202f\u00a0]/g, ' ');
    assert.equal(text(NOW), ' from Thu 10 AM until Sat 10 AM');
    assert.equal(text(Date.parse('2026-12-25T00:00:00Z')), ' until Sat 10 AM');
  });

  console.log('\nMatching resorts to zones');

  const square = (id: string, a: number, b: number, hole?: number[][]) => ({
    properties: { id },
    geometry: {
      type: 'Polygon',
      coordinates: [[[a, a], [b, a], [b, b], [a, b], [a, a]], ...(hole ? [hole] : [])],
    },
  });
  const at = (summit: number, base = summit) => ({
    summit_lon: summit,
    summit_lat: summit,
    base_lon: base,
    base_lat: base,
  });

  await test('the summit decides, the base is a fallback, and holes are outside', () => {
    const zones = [square('A', 0, 10, [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]), square('B', 20, 30)];
    assert.equal(zoneFor(at(25, 2), zones).properties.id, 'B');
    assert.equal(zoneFor(at(15, 2), zones).properties.id, 'A');
    assert.equal(zoneFor(at(5), zones), null);
  });

  console.log(`\n${passed} passed\n`);
})();

/**
 * Tests for forecast ages: when it was issued, as opposed to when we asked.
 * Offline: fetch is stubbed throughout.
 */

import { strict as assert } from 'assert';
import { formatAge, oldest, plausibleIssueTime } from '../lib/freshness';
import { globalModelSlug, oldestRun } from '../lib/providers/modelRun';
import { NWSProvider } from '../lib/providers/nws';
import { OpenMeteoProvider } from '../lib/providers/openMeteo';
import { __resetSharedFetch } from '../lib/sharedFetch';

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

const HOUR = 3_600_000;
const NOW = Date.now();
const realFetch = global.fetch;
let requests: string[] = [];

function stub(respond: (url: string) => unknown) {
  requests = [];
  global.fetch = (async (url: string) => {
    requests.push(url);
    const body = respond(url);
    return { ok: body !== null, status: body === null ? 404 : 200, json: async () => body };
  }) as unknown as typeof fetch;
}
const runHoursAgo = (hours: number) => ({
  last_run_initialisation_time: Math.floor((NOW - hours * HOUR) / 1000),
});

(async () => {
  console.log('\nAges');

  await test('formats ages, never negative', () => {
    assert.equal(formatAge(-5000), 'just now');
    assert.equal(formatAge(59 * 60_000), '59 min ago');
    assert.equal(formatAge(5.9 * HOUR), '5h ago');
    assert.equal(formatAge(50 * HOUR), '2d ago');
  });

  await test('a stuck or future issue time is unknown', () => {
    assert.equal(plausibleIssueTime(NOW - 6 * HOUR, NOW), NOW - 6 * HOUR);
    assert.equal(plausibleIssueTime(NOW - 5064 * HOUR, NOW), null, 'the Canadian feed');
    assert.equal(plausibleIssueTime(NOW + HOUR, NOW), null);
    assert.equal(plausibleIssueTime(NaN, NOW), null, 'an unparseable NWS date');
  });

  await test('a list is as fresh as its oldest row', () => {
    assert.equal(oldest([]), null);
    assert.deepEqual(
      oldest([
        { fetchedAt: 5, issuedAt: null },
        { fetchedAt: 9, issuedAt: 2 },
        { fetchedAt: 7, issuedAt: 4 },
      ]),
      { fetchedAt: 5, issuedAt: 2 }
    );
  });

  console.log('\nModel runs');

  await test('a merged forecast takes the older run', async () => {
    stub((url) => runHoursAgo(url.includes('icon_d2') ? 3 : 9));
    const issued = await oldestRun(['dwd_icon_d2', 'dwd_icon']);
    assert.equal(issued, Math.floor((NOW - 9 * HOUR) / 1000) * 1000);
  });

  await test('one unknown run makes the whole answer unknown', async () => {
    stub((url) => (url.includes('icon_d2') ? runHoursAgo(3) : null));
    assert.equal(await oldestRun(['dwd_icon_d2', 'dwd_icon']), null);
  });

  await test('resorts on the same model share one metadata request', async () => {
    stub(() => runHoursAgo(3));
    await Promise.all([oldestRun(['dwd_icon']), oldestRun(['dwd_icon'])]);
    await oldestRun(['dwd_icon']);
    assert.equal(requests.length, 1);
  });

  await test('the global model follows the region', () => {
    assert.equal(globalModelSlug(-120), 'ncep_gfs013');
    assert.equal(globalModelSlug(10), 'dwd_icon');
    assert.equal(globalModelSlug(140), 'ecmwf_ifs');
  });

  console.log('\nProviders');

  await test('NWS reports its own update time', async () => {
    const updateTime = new Date(NOW - 5 * HOUR).toISOString();
    stub((url) =>
      url.endsWith('/forecast') ? { properties: { periods: [] } } : { properties: { updateTime } }
    );
    const forecast = await new NWSProvider().fetchForecast({
      lat: 39.2,
      lon: -120.2,
      nwsGrid: { office: 'REV', x: 28, y: 94 },
    });
    assert.equal(forecast.issuedAt, NOW - 5 * HOUR);
    assert.ok(forecast.fetchedAt >= NOW, 'and it is not the fetch time');
  });

  await test('losing the metadata does not lose the forecast', async () => {
    stub((url) =>
      url.includes('meta.json')
        ? null
        : { elevation: 2000, hourly: { time: [NOW / 1000], temperature_2m_dwd_icon_d2: [-3] } }
    );
    const forecast = await new OpenMeteoProvider().fetchForecast({ lat: 47.1, lon: 10.3 });
    assert.equal(forecast.issuedAt, null);
    assert.equal(forecast.hourly.temperatureC[0], -3);
  });

  global.fetch = realFetch;
  console.log(`\n${passed} passed\n`);
})();

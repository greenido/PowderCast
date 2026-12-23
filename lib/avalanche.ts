/**
 * Official avalanche danger ratings.
 *
 * This is safety information issued by other people, so the rules here are
 * stricter than elsewhere in the app:
 *
 *  - a rating is shown as issued, never averaged, adjusted or put in a score
 *  - an expired or unreadable rating is no rating, never the last known one
 *  - the issuer is always named and linked, rating or not
 *  - it is fetched live rather than through the hourly job, which can run late
 */

import type { AvalancheZone } from '@/lib/types';
import { sharedFetchJson, HttpError } from '@/lib/sharedFetch';

const TTL_MS = 10 * 60_000;
const HOUR_MS = 3_600_000;

export type DangerLevel = 1 | 2 | 3 | 4 | 5;

export interface AvalancheReport {
  /** Null when the service has no current rating, or we may not republish it. */
  level: DangerLevel | null;
  /** Differing levels by elevation, when the service gives them. */
  upper: DangerLevel | null;
  lower: DangerLevel | null;
  label: string | null;
  /** The issuer's own travel advice, verbatim. US only. */
  advice: string | null;
  /** True when a separate avalanche warning is in force. US only. */
  warning: boolean;
  zone: string | null;
  issuer: string;
  url: string;
  /** Epoch ms the rating lapses, when stated. */
  validUntil: number | null;
  /** YYYY-MM-DD the bulletin is for, when it is issued by day. */
  day: string | null;
  /** Why there is no level. */
  missing: 'none-issued' | 'link-only' | null;
}

/** Identical on both continents except for the top step. */
export function dangerLabel(level: DangerLevel, source: AvalancheZone['source']): string {
  const top = source === 'us' ? 'Extreme' : 'Very high';
  return ['Low', 'Moderate', 'Considerable', 'High', top][level - 1];
}

function asLevel(value: unknown): DangerLevel | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5
    ? (value as DangerLevel)
    : null;
}

/** Only http(s): these end up in an href. */
function safeUrl(value: unknown): string | null {
  return typeof value === 'string' && /^https?:\/\//i.test(value) ? value : null;
}

// ---------------------------------------------------------------------------
// United States: avalanche.org, on behalf of about twenty independent centres.

/** Times carry no offset. The same API's products endpoint shows they are UTC. */
function utc(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const ms = Date.parse(/(Z|[+-]\d\d:\d\d)$/.test(value) ? value : `${value}Z`);
  return Number.isFinite(ms) ? ms : null;
}

export function parseUsZone(data: any, id: number, now: number): AvalancheReport | null {
  const p = data?.features?.find?.((f: any) => f?.id === id)?.properties;
  if (!p) return null;
  const url = safeUrl(p.link) ?? safeUrl(p.center_link);
  if (!url || typeof p.center !== 'string') return null;

  const validUntil = utc(p.end_date);
  // No expiry means no way to know it is current.
  const current = validUntil !== null && validUntil > now;
  const level = current ? asLevel(p.danger_level) : null;

  return {
    level,
    upper: null,
    lower: null,
    label: level && dangerLabel(level, 'us'),
    advice: level && typeof p.travel_advice === 'string' ? p.travel_advice : null,
    warning: Boolean(p.warning?.product),
    zone: typeof p.name === 'string' ? p.name : null,
    issuer: p.center,
    url,
    validUntil: level ? validUntil : null,
    day: null,
    missing: level ? null : 'none-issued',
  };
}

// ---------------------------------------------------------------------------
// Europe: regional services, aggregated by avalanche.report.

interface Service {
  prefix: string;
  issuer: string;
  url: string;
  /**
   * Whether its licence lets us republish the rating. The aggregate file holds
   * everyone's, but its own terms grant rights only for the four services
   * behind it; SLF licenses its bulletin separately. All CC BY 4.0. The rest
   * get a link, which needs nobody's permission.
   */
  open: boolean;
}

const AINEVA = 'https://bollettini-en.aineva.it';

const SERVICES: Service[] = [
  {
    prefix: 'CH-',
    issuer: 'WSL Institute for Snow and Avalanche Research SLF',
    url: 'https://www.slf.ch/en/avalanche-bulletin-and-snow-situation/',
    open: true,
  },
  {
    prefix: 'AT-07-',
    issuer: 'Avalanche Warning Service of the Province of Tyrol',
    url: 'https://avalanche.report',
    open: true,
  },
  {
    prefix: 'IT-32-BZ-',
    issuer: 'Avalanche Warning Service of the Autonomous Province of Bolzano',
    url: 'https://avalanche.report',
    open: true,
  },
  {
    prefix: 'IT-32-TN-',
    issuer: 'Avalanche Warning Service of the Autonomous Province of Trento',
    url: 'https://avalanche.report',
    open: true,
  },
  {
    prefix: 'AT-02-',
    issuer: 'Avalanche Warning Service Carinthia, Office of the Carinthian Provincial Government',
    url: 'https://avalanche.report',
    open: true,
  },
  { prefix: 'AT-03-', issuer: 'LWD Niederösterreich', url: 'https://www.lawinenwarndienst-niederoesterreich.at', open: false },
  { prefix: 'AT-04-', issuer: 'LWD Oberösterreich', url: 'https://oberoesterreich.avalanche-warnings.eu', open: false },
  { prefix: 'AT-05-', issuer: 'LWD Salzburg', url: 'https://lawine.salzburg.at/en', open: false },
  { prefix: 'AT-06-', issuer: 'LWD Steiermark', url: 'https://www.lawine-steiermark.at', open: false },
  { prefix: 'AT-08-', issuer: 'LWD Vorarlberg', url: 'https://warnung.vorarlberg.at', open: false },
  { prefix: 'DE-BY-', issuer: 'LWD Bayern', url: 'https://lawinenwarndienst.bayern.de/', open: false },
  { prefix: 'FR-', issuer: 'Météo-France', url: 'https://meteofrance.com/meteo-montagne', open: false },
  { prefix: 'IT-', issuer: 'AINEVA', url: AINEVA, open: false },
  { prefix: 'ES-AR-', issuer: 'Aludes Aragón', url: 'https://aludes.aragon.es/', open: false },
  { prefix: 'ES-CT-L', issuer: "Centre de Lauegi d'Aran", url: 'https://lauegi.report/en', open: false },
  { prefix: 'ES-CT-', issuer: 'ICGC', url: 'https://bpa.icgc.cat', open: false },
  { prefix: 'ES-', issuer: 'AEMET', url: 'https://www.aemet.es/es/eltiempo/prediccion/montana/boletin_peligro_aludes', open: false },
  { prefix: 'AD-', issuer: 'Servei Meteorològic Andorra', url: 'https://www.meteo.ad/en/snowstate', open: false },
];

/** First match wins, so narrower prefixes are listed before wider ones. */
export function serviceFor(region: string): Service | null {
  return SERVICES.find((s) => region.startsWith(s.prefix)) ?? null;
}

/**
 * Which day's bulletin is in force, as YYYY-MM-DD.
 *
 * A bulletin takes effect at 17:00 the evening before the day it is named for.
 * Going by the calendar date alone would show a lapsed rating every evening,
 * exactly when people plan the next morning.
 */
export function bulletinDay(now: number, timezone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(now + 7 * HOUR_MS));
}

/** `ratings` is null where there is no bulletin, or none we may republish. */
export function parseEuropeRegion(
  ratings: Record<string, unknown> | null,
  region: string,
  day: string
): AvalancheReport | null {
  const service = serviceFor(region);
  if (!service) return null;

  const level = service.open ? asLevel(ratings?.[region]) : null;
  const upper = level && asLevel(ratings?.[`${region}:high`]);
  const lower = level && asLevel(ratings?.[`${region}:low`]);
  const differs = upper !== null && lower !== null && upper !== lower;

  return {
    level,
    upper: differs ? upper : null,
    lower: differs ? lower : null,
    label: level && dangerLabel(level, 'eaws'),
    advice: null,
    warning: false,
    zone: null,
    issuer: service.issuer,
    url: service.url,
    validUntil: null,
    day: level ? day : null,
    missing: level ? null : service.open ? 'none-issued' : 'link-only',
  };
}

// ---------------------------------------------------------------------------

/** Rejects when the source cannot be reached, which callers must not hide. */
export async function fetchAvalancheReport(
  zone: AvalancheZone,
  timezone: string,
  signal?: AbortSignal,
  now: number = Date.now()
): Promise<AvalancheReport | null> {
  if (zone.source === 'us') {
    const url = `https://api.avalanche.org/v2/public/products/map-layer/${zone.center}`;
    return parseUsZone(await sharedFetchJson(url, { signal, ttlMs: TTL_MS }), zone.id, now);
  }

  const day = bulletinDay(now, timezone);
  if (!serviceFor(zone.region)?.open) return parseEuropeRegion(null, zone.region, day);

  const url = `https://static.avalanche.report/eaws_bulletins/${day}/${day}.ratings.json`;
  try {
    const data = await sharedFetchJson<{ maxDangerRatings?: Record<string, unknown> }>(url, {
      signal,
      ttlMs: TTL_MS,
    });
    return parseEuropeRegion(data?.maxDangerRatings ?? null, zone.region, day);
  } catch (err) {
    // Not published yet, or out of season.
    if (err instanceof HttpError && err.status === 404) {
      return parseEuropeRegion(null, zone.region, day);
    }
    throw err;
  }
}

/**
 * Official NWS watches, warnings and advisories for a point. US only.
 *
 * Fetched live from the browser: a blizzard warning cannot wait for a schedule.
 */

import { sharedFetchJson } from '@/lib/sharedFetch';

const TTL_MS = 5 * 60_000;

export interface StormAlert {
  id: string;
  event: string;
  severe: boolean;
  /** Epoch ms. */
  starts: number | null;
  ends: number | null;
  description: string;
  instruction: string | null;
  issuer: string;
}

/** About crops and pipes, not riding. */
const IRRELEVANT = /^(Freeze|Frost|Hard Freeze)/;

const SEVERITY = ['Extreme', 'Severe', 'Moderate', 'Minor', 'Unknown'];

/**
 * NWS wraps its text at about 70 columns, which breaks mid-sentence on a phone.
 * Joins those lines and keeps the paragraphs and bullets.
 */
export function unwrap(text: string): string {
  return text.replace(/([^\n])\n(?!\n|\s*[*\-•])/g, '$1 ').trim();
}

export function parseStormAlerts(data: any, now: number): StormAlert[] {
  if (!Array.isArray(data?.features)) throw new Error('Unreadable alerts response');

  const time = (value: unknown) => {
    const ms = typeof value === 'string' ? Date.parse(value) : NaN;
    return Number.isFinite(ms) ? ms : null;
  };

  return data.features
    .map((f: any) => f?.properties)
    .filter((p: any) => p && typeof p.event === 'string')
    .filter((p: any) => p.status === 'Actual' && p.messageType !== 'Cancel')
    .filter((p: any) => !IRRELEVANT.test(p.event))
    // `expires` is when the message lapses; `ends` is when the weather does.
    .map((p: any) => ({ p, ends: time(p.ends) ?? time(p.expires) }))
    .filter(({ ends }: { ends: number | null }) => ends === null || ends > now)
    .sort((a: any, b: any) => SEVERITY.indexOf(a.p.severity) - SEVERITY.indexOf(b.p.severity))
    .map(({ p, ends }: any) => ({
      id: String(p.id),
      event: p.event,
      severe: p.severity === 'Extreme' || p.severity === 'Severe',
      starts: time(p.onset),
      ends,
      description: typeof p.description === 'string' ? unwrap(p.description) : '',
      instruction: typeof p.instruction === 'string' ? unwrap(p.instruction) : null,
      issuer: typeof p.senderName === 'string' ? p.senderName : 'National Weather Service',
    }));
}

/** Rejects when NWS cannot be reached: "could not check" is not "all clear". */
export async function fetchStormAlerts(
  lat: number,
  lon: number,
  signal?: AbortSignal
): Promise<StormAlert[]> {
  const url = `https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lon.toFixed(4)}`;
  const data = await sharedFetchJson(url, {
    signal,
    ttlMs: TTL_MS,
    headers: { Accept: 'application/geo+json' },
  });
  return parseStormAlerts(data, Date.now());
}

export function isActive(alert: StormAlert, now: number): boolean {
  return alert.ends === null || alert.ends > now;
}

/** " from Thu 10 AM until Sun 10 AM", in the resort's own time. */
export function formatAlertTime(alert: StormAlert, timezone: string, now: number): string {
  // Formatted apart, because browsers differ on "Thu 10 AM" and "Thu, 10 AM".
  const part = (options: Intl.DateTimeFormatOptions, ms: number) =>
    new Intl.DateTimeFormat('en-US', { ...options, timeZone: timezone }).format(ms);
  const format = (ms: number) => `${part({ weekday: 'short' }, ms)} ${part({ hour: 'numeric' }, ms)}`;

  const from = alert.starts !== null && alert.starts > now ? ` from ${format(alert.starts)}` : '';
  return from + (alert.ends !== null ? ` until ${format(alert.ends)}` : '');
}

/**
 * The alerts in force at any point of a local calendar day (YYYY-MM-DD).
 *
 * No start means already in force, and no end means it has not been called off.
 */
export function alertsOnDay(
  alerts: StormAlert[],
  dayKey: string,
  timezone: string,
  now: number
): StormAlert[] {
  const format = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return alerts.filter((alert) => {
    if (!isActive(alert, now)) return false;
    const first = format.format(alert.starts ?? now);
    // An alert ending at midnight does not touch the day that then begins.
    const last = alert.ends === null ? null : format.format(alert.ends - 1);
    return first <= dayKey && (last === null || dayKey <= last);
  });
}

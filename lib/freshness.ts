/**
 * How old a forecast is, which is two questions.
 *
 * "Updated just now" used to mean only that the app had just asked. The answer
 * it got could have been issued six hours earlier, and a rider deciding at 6am
 * needs to know which side of the evening's model run they are looking at.
 */

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/** Older than any routine gap between runs: a stuck feed, not a forecast time. */
const MAX_ISSUE_AGE_MS = 48 * HOUR_MS;
/** Allows for a clock that is slightly off. */
const MAX_CLOCK_SKEW_MS = 10 * MINUTE_MS;

export interface Freshness {
  /** When the app fetched it. */
  fetchedAt: number;
  /** When the forecaster issued it, or null when they do not say. */
  issuedAt: number | null;
}

/**
 * An issue time worth showing, or null. Open-Meteo's metadata for the Canadian
 * model, for one, has been stuck for months while the model itself updates.
 */
export function plausibleIssueTime(ms: unknown, now: number = Date.now()): number | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return null;
  if (ms > now + MAX_CLOCK_SKEW_MS || now - ms > MAX_ISSUE_AGE_MS) return null;
  return ms;
}

/** The worst case across a list, since a list is only as fresh as its oldest row. */
export function oldest(items: Freshness[]): Freshness | null {
  if (items.length === 0) return null;
  const issued = items.map((i) => i.issuedAt).filter((t): t is number => t !== null);
  return {
    fetchedAt: Math.min(...items.map((i) => i.fetchedAt)),
    issuedAt: issued.length ? Math.min(...issued) : null,
  };
}

export function formatAge(ageMs: number): string {
  const minutes = Math.floor(Math.max(0, ageMs) / MINUTE_MS);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`;
}

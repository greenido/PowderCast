/**
 * When a weather model's current run started, from Open-Meteo's metadata.
 *
 * The forecast response does not say, so this is a separate, tiny request,
 * shared by every resort on the same model. Never rejects: a missing issue
 * time is a missing label, not a missing forecast.
 */

import { sharedFetchJson } from '@/lib/sharedFetch';
import { plausibleIssueTime } from '@/lib/freshness';

const TTL_MS = 10 * 60_000;
const TIMEOUT_MS = 4_000;

async function runTime(slug: string, signal?: AbortSignal): Promise<number | null> {
  try {
    const meta = await sharedFetchJson<{ last_run_initialisation_time?: unknown }>(
      `https://api.open-meteo.com/data/${slug}/static/meta.json`,
      { signal, ttlMs: TTL_MS, timeoutMs: TIMEOUT_MS, maxRetries: 0 }
    );
    const seconds = meta?.last_run_initialisation_time;
    return typeof seconds === 'number' ? plausibleIssueTime(seconds * 1000) : null;
  } catch {
    return null;
  }
}

/** The model Open-Meteo's `best_match` resolves to in each part of the world. */
export function globalModelSlug(lon: number): string {
  if (lon < -30) return 'ncep_gfs013';
  return lon > 60 ? 'ecmwf_ifs' : 'dwd_icon';
}

/**
 * The older of the runs behind a merged forecast, so the label never flatters
 * it. Null unless every one of them is known.
 */
export async function oldestRun(slugs: string[], signal?: AbortSignal): Promise<number | null> {
  const times = await Promise.all(slugs.map((slug) => runTime(slug, signal)));
  return times.some((t) => t === null) ? null : Math.min(...(times as number[]));
}

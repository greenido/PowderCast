/**
 * Independent snowfall forecasts, for showing how far the models disagree.
 *
 * One request returns four global models run by four different centres. All four
 * publish snowfall for the whole week everywhere we have resorts, which the
 * high-resolution regional models do not. Open-Meteo's `best_match` is left out
 * on purpose: it is a copy of one of these (GFS in the US, ICON in the Alps),
 * and counting it would dress one opinion up as two.
 *
 * Kept apart from the forecast request so that it works the same whichever
 * provider served the forecast, and so that losing it costs only the range.
 */

import type { ModelSeries, NormalizedForecast } from '@/lib/types';
import { fetchWithRetry } from '@/lib/fetchWithRetry';

const API_BASE = 'https://api.open-meteo.com/v1/forecast';

/** The forecast waits for this, and is useful without it. */
const TIMEOUT_MS = 4_000;

const MODELS = [
  { model: 'ecmwf_ifs', label: 'ECMWF (Europe)' },
  { model: 'gfs_seamless', label: 'GFS (US)' },
  { model: 'icon_seamless', label: 'ICON (Germany)' },
  { model: 'gem_seamless', label: 'GEM (Canada)' },
];

export interface SnowModelsData {
  /** Epoch ms, hourly, ascending. */
  time: number[];
  models: ModelSeries[];
}

export interface SnowModelsRequest {
  lat: number;
  lon: number;
  elevationM?: number;
  signal?: AbortSignal;
}

/** Never rejects; a failure resolves to null, like fetchSupplement(). */
export async function fetchSnowModels({
  lat,
  lon,
  elevationM,
  signal,
}: SnowModelsRequest): Promise<SnowModelsData | null> {
  const params = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    hourly: 'snowfall',
    models: MODELS.map((m) => m.model).join(','),
    timeformat: 'unixtime',
    timezone: 'UTC',
    // Days start at midnight UTC, so seven of them end before "now + 7 days".
    forecast_days: '8',
  });
  if (elevationM !== undefined && Number.isFinite(elevationM)) {
    params.set('elevation', Math.round(elevationM).toString());
  }

  try {
    const res = await fetchWithRetry(`${API_BASE}?${params.toString()}`, {
      signal,
      timeoutMs: TIMEOUT_MS,
      maxRetries: 0,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const h = json.hourly ?? {};
    const time: number[] = (h.time ?? []).map((t: number) => t * 1000);

    const models = MODELS.flatMap(({ model, label }) => {
      const values: unknown = h[`snowfall_${model}`];
      if (!Array.isArray(values)) return [];
      // Open-Meteo reports snowfall in CENTIMETRES; our canonical unit is mm.
      const snowfallMm = values.map((v) =>
        typeof v === 'number' && Number.isFinite(v) ? v * 10 : null
      );
      return [{ model, label, snowfallMm }];
    });
    return { time, models };
  } catch (err) {
    if (!signal?.aborted) {
      console.warn(`[snow models] unavailable: ${err instanceof Error ? err.message : err}`);
    }
    return null;
  }
}

/**
 * Put the models on the forecast's own hourly grid, by timestamp.
 *
 * Must run last: the supplement prepends history to that grid. NWS joins as a
 * model of its own, being the one forecast here that people have worked over.
 */
export function attachSnowModels(
  forecast: NormalizedForecast,
  data: SnowModelsData | null
): NormalizedForecast {
  if (!data || data.models.length === 0) return forecast;

  const indexOf = new Map(data.time.map((t, i) => [t, i]));
  const ensemble: ModelSeries[] = data.models.map((member) => ({
    ...member,
    snowfallMm: forecast.hourly.time.map((t) => {
      const i = indexOf.get(t);
      return i === undefined ? null : member.snowfallMm[i] ?? null;
    }),
  }));

  if (forecast.source === 'nws') {
    ensemble.unshift({
      model: 'nws',
      label: 'National Weather Service',
      snowfallMm: forecast.hourly.snowfallMm,
    });
  }
  return { ...forecast, ensemble };
}

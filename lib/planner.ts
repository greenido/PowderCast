/**
 * Multi-day, multi-resort planning.
 *
 * Answers the question riders actually have — "where should I go this
 * weekend?" — by scoring every resort on every day of the forecast window and
 * ranking the whole grid.
 */

import type { NormalizedForecast, Resort } from '@/lib/types';
import { groupByLocalDay } from '@/lib/series';
import { mmToInches, celsiusToFahrenheit, kmhToMph } from '@/lib/unitConversion';
import { determineSnowQuality } from '@/lib/snowLogic';
import { snowRangeAt, type SnowRange } from '@/lib/snowRange';
import { scoreConditions, scoreLabel } from '@/lib/scoring';
import type { SnowQuality } from '@/lib/snowLogic';

export interface DayOutlook {
  /** Local calendar day, YYYY-MM-DD. */
  dayKey: string;
  /** Midday-ish timestamp, for formatting a weekday name. */
  timestamp: number;
  snowfallIn: number;
  /** Model spread on the day's snow. Null when fewer than two models cover it. */
  snowRange: SnowRange | null;
  maxTempF: number;
  minTempF: number;
  maxGustMph: number;
  avgCloudPct: number;
  snowQuality: SnowQuality;
  /** 0-100, same spirit as Ride Score but computed per day. */
  score: number;
  /**
   * False when the forecast carries no values for this day at all.
   *
   * Without this the grid fabricated a forecast. A day with no data produced
   * empty value lists, and every default that filled in for them happened to be
   * a good one -- 32°F, no gusts, no cloud -- so days 3-7 of the Alpine planner
   * scored a confident 45 "Fair Groomers" out of nothing. ICON-D2 stops at 49
   * hours, so that was every Austrian, Swiss and Dolomites resort in the grid.
   * Merging the global model in fixes the cause; this makes the symptom
   * impossible for the next provider that comes up short.
   */
  hasData: boolean;
}

export interface ResortOutlook {
  resort: Resort;
  days: DayOutlook[];
  /** Highest-scoring day in the window. */
  best: DayOutlook | null;
}

function mean(values: number[]): number {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
}

/**
 * Score a single day using the shared scorer.
 *
 * The planner has no instantaneous visibility figure, so it is omitted rather
 * than defaulted — scoreSky only deducts for visibility it actually knows.
 */
function scoreDay(day: Omit<DayOutlook, 'score'>): number {
  return scoreConditions({
    snowIn: day.snowfallIn,
    snowQuality: day.snowQuality,
    maxGustMph: day.maxGustMph,
    cloudPct: day.avgCloudPct,
    tempF: day.maxTempF,
  }).score;
}

export function buildOutlook(
  resort: Resort,
  forecast: NormalizedForecast,
  now: number = Date.now(),
  days = 7
): ResortOutlook {
  const h = forecast.hourly;
  const groups = groupByLocalDay(h.time, resort.timezone, now, days);

  const outlookDays: DayOutlook[] = groups.map((group) => {
    const pick = (series: Array<number | null>) =>
      group.indices
        .map((i) => series[i])
        .filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));

    const snowMm = pick(h.snowfallMm);
    const temps = pick(h.temperatureC);
    const gusts = pick(h.windGustKmh);
    const clouds = pick(h.cloudCoverPct);

    const snowfallIn = mmToInches(snowMm.reduce((a, b) => a + b, 0));

    // Snowfall-weighted temperature, same reasoning as the live conditions:
    // classify by the temperature while it is actually snowing.
    let weighted = 0;
    let totalSnow = 0;
    for (const i of group.indices) {
      const s = h.snowfallMm[i];
      const t = h.temperatureC[i];
      if (s && s > 0 && t !== null && t !== undefined) {
        weighted += t * s;
        totalSnow += s;
      }
    }
    const classifyTempC = totalSnow > 0 ? weighted / totalSnow : mean(temps);

    const base = {
      dayKey: group.dayKey,
      timestamp: h.time[group.indices[Math.floor(group.indices.length / 2)]],
      snowfallIn,
      snowRange: snowRangeAt(forecast, group.indices),
      maxTempF: temps.length ? celsiusToFahrenheit(Math.max(...temps)) : 32,
      minTempF: temps.length ? celsiusToFahrenheit(Math.min(...temps)) : 32,
      maxGustMph: gusts.length ? kmhToMph(Math.max(...gusts)) : 0,
      avgCloudPct: mean(clouds),
      snowQuality: determineSnowQuality(celsiusToFahrenheit(classifyTempC)),
      // Temperature is the marker: no provider forecasts snow or wind for an
      // hour it has no temperature for.
      hasData: temps.length > 0,
    };

    return { ...base, score: base.hasData ? scoreDay(base) : 0 };
  });

  // A 7*24h window from "now" straddles 8 local calendar days (a partial today
  // and a partial final day). Keep the first `days` so the grid matches its
  // label and the trailing stub — often only an hour or two — is dropped.
  const windowDays = outlookDays.slice(0, days);

  // A day nobody forecast cannot be the best day.
  const best = windowDays.reduce<DayOutlook | null>(
    (bestSoFar, day) =>
      day.hasData && (!bestSoFar || day.score > bestSoFar.score) ? day : bestSoFar,
    null
  );

  return { resort, days: windowDays, best };
}

/** Rank resorts by their best day, then by total snow in the window. */
export function rankOutlooks(outlooks: ResortOutlook[]): ResortOutlook[] {
  return [...outlooks].sort((a, b) => {
    const scoreDiff = (b.best?.score ?? 0) - (a.best?.score ?? 0);
    if (scoreDiff !== 0) return scoreDiff;

    const snowA = a.days.reduce((sum, d) => sum + d.snowfallIn, 0);
    const snowB = b.days.reduce((sum, d) => sum + d.snowfallIn, 0);
    return snowB - snowA;
  });
}

export interface DayPick {
  /** The day as it appears in the winning resort's outlook. */
  day: DayOutlook;
  resort: Resort;
}

/**
 * The best mountain on each day of the window: the grid read by column.
 *
 * On a phone the grid shows a day or two at a time, so "which day, and where"
 * needs its own answer. Columns follow the first outlook, as the grid does.
 * Ties go to the snowier day. A day nobody has data for is left out rather
 * than awarded to whichever resort happens to come first.
 */
export function bestPerDay(outlooks: ResortOutlook[]): DayPick[] {
  const columns = outlooks[0]?.days.map((d) => d.dayKey) ?? [];

  return columns.flatMap((dayKey) => {
    let pick: DayPick | null = null;
    for (const { resort, days } of outlooks) {
      const day = days.find((d) => d.dayKey === dayKey);
      if (!day?.hasData) continue;
      if (
        !pick ||
        day.score > pick.day.score ||
        (day.score === pick.day.score && day.snowfallIn > pick.day.snowfallIn)
      ) {
        pick = { day, resort };
      }
    }
    return pick ? [pick] : [];
  });
}

/** Kept for the planner grid's cell styling; delegates to the shared labels. */
export function scoreTone(score: number): { bg: string; text: string; label: string } {
  const label = scoreLabel(score);
  return { bg: label.bgColor, text: label.color, label: label.short };
}

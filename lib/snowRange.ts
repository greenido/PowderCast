/**
 * How far apart the models are on a snow total.
 *
 * Shared by the resort page and the planner, so the same day cannot be a sure
 * thing in one view and a coin toss in the other.
 */

import type { NormalizedForecast } from '@/lib/types';
import { mmToInches } from '@/lib/unitConversion';

/**
 * A single number implies a confidence nobody has. Two models agreeing on 10in
 * is a different decision from one saying 4in and another 16in, and the second
 * case is exactly when someone is weighing a three-hour drive.
 */
export interface SnowRange {
  lowIn: number;
  highIn: number;
  /** How many models contributed a figure. */
  models: number;
  /**
   * True when the spread is tight enough that showing one number is honest.
   * Within an inch, or within 30% of the mean -- forecasting 9-11in and
   * forecasting 2-14in are not the same claim, but nor is an inch of daylight
   * worth cluttering a card over.
   */
  agree: boolean;
  /**
   * True when the models differ on whether this is a snow day at all: somebody
   * has 4in or more, and somebody else has less than 4in and under a third of
   * the top figure. 5-15in is a wide range but a good day whoever is right.
   */
  split: boolean;
}

/** Hours a model may be missing and still speak for a window. */
const MIN_COVERAGE = 0.9;

const SNOW_DAY_IN = 4;

/**
 * Range of model totals over a set of hours, null with fewer than two models.
 *
 * A model that stops partway through is dropped rather than summed as if it
 * had forecast no snow after that: ICON-D2's 49 hours used to stand as a full
 * 7-day total. The forecast's own figure always counts, so the number shown
 * elsewhere can never fall outside its range.
 */
export function snowRangeAt(forecast: NormalizedForecast, indices: number[]): SnowRange | null {
  if (!forecast.ensemble || indices.length === 0) return null;

  const total = (series: Array<number | null>): number | null => {
    const values = indices
      .map((i) => series[i])
      .filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));
    if (values.length < indices.length * MIN_COVERAGE) return null;
    return mmToInches(values.reduce((a, b) => a + b, 0));
  };

  const totals = forecast.ensemble
    .map((member) => total(member.snowfallMm))
    .filter((v): v is number => v !== null);
  if (totals.length < 2) return null;

  const own = total(forecast.hourly.snowfallMm);
  const all = own === null ? totals : [...totals, own];
  const lowIn = Math.min(...all);
  const highIn = Math.max(...all);
  const mean = totals.reduce((a, b) => a + b, 0) / totals.length;

  return {
    lowIn,
    highIn,
    models: totals.length,
    agree: highIn - lowIn <= Math.max(1, mean * 0.3),
    split: highIn >= SNOW_DAY_IN && lowIn < SNOW_DAY_IN && lowIn < highIn / 3,
  };
}

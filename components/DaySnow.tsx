import type { DayOutlook } from '@/lib/planner';
import { formatSnow, formatSnowRange, type UnitSystem } from '@/lib/units';

/** Worth printing if the forecast has snow, or any model does. */
export function hasSnowToShow(day: DayOutlook): boolean {
  return day.snowfallIn >= 0.5 || (day.snowRange !== null && day.snowRange.highIn >= 1);
}

/** The day's snow in words, for tooltips and screen readers. */
export function describeDaySnow(day: DayOutlook, units: UnitSystem): string {
  const { snowRange: range } = day;
  if (!range || range.agree) return `${formatSnow(day.snowfallIn, units)} of snow`;
  return (
    `${formatSnowRange(range.lowIn, range.highIn, units)} of snow across ${range.models} models` +
    (range.split ? ', which disagree on whether it is a big day' : '')
  );
}

/**
 * A day's snow, as one number where the models agree and a range where they do
 * not. A question mark, not colour alone, flags the days they are split on.
 */
export default function DaySnow({
  day,
  units,
  tone,
  compact = false,
}: {
  day: DayOutlook;
  units: UnitSystem;
  /** Text colour when the models are not split. */
  tone: string;
  compact?: boolean;
}) {
  const { snowRange: range } = day;
  if (!range || range.agree) {
    return <span className={`whitespace-nowrap ${tone}`}>{formatSnow(day.snowfallIn, units)}</span>;
  }
  return (
    <span className={`whitespace-nowrap ${range.split ? 'text-amber-300' : tone}`}>
      {formatSnowRange(range.lowIn, range.highIn, units, compact)}
      {range.split && '?'}
    </span>
  );
}

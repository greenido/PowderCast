'use client';

import StationSource from '@/components/StationSource';
import type { StationSnow } from '@/lib/stationSnow';
import { useUnits } from '@/hooks/useUnits';
import { formatSnow } from '@/lib/units';

interface RecentSnowCardProps {
  /** Modelled inches over the trailing 24h, or null when no history exists. */
  pastSnow24h: number | null;
  pastSnow48h: number | null;
  reading: StationSnow | null;
}

/**
 * Snow that has already fallen.
 *
 * At 6am this is often the number that decides the day — a foot that landed
 * yesterday is still on the mountain, and no amount of "next 24 hours" tells
 * you it is there.
 *
 * With a station nearby this is the measured change in snow depth. Without one
 * it is the model's estimate, and says so: it was once labelled "observed",
 * which it never was.
 *
 * Hides itself when no history is available rather than showing a zero, which
 * would read as "nothing fell" instead of "we don't know".
 */
export default function RecentSnowCard({
  pastSnow24h,
  pastSnow48h,
  reading,
}: RecentSnowCardProps) {
  const { units } = useUnits();

  if (reading && reading.change48hIn !== null) {
    return <MeasuredChange reading={reading} change48hIn={reading.change48hIn} />;
  }

  if (pastSnow48h === null && pastSnow24h === null) return null;

  const total = pastSnow48h ?? pastSnow24h ?? 0;
  const assessment =
    total < 1
      ? { label: 'Nothing new', tone: 'text-gray-400', note: 'Whatever is down there has been there a while.' }
      : total < 4
        ? { label: 'A refresh', tone: 'text-cyan-400', note: 'Enough to soften the groomers.' }
        : total < 8
          ? { label: 'Worth chasing', tone: 'text-emerald-400', note: 'Still soft in the trees and on shaded aspects.' }
          : { label: 'Recent dump', tone: 'text-cyan-300', note: 'Tracked out by now on the obvious lines. Go looking.' };

  return (
    <div className="glass-card">
      <h3 className="metric-label mb-3">Already Fell</h3>

      <div className={`text-3xl font-bold ${assessment.tone}`}>
        {formatSnow(total, units)}
      </div>
      <div className="mt-1 text-sm font-semibold text-white">{assessment.label}</div>

      {/* Only worth splitting out when something actually fell, and when the
          two windows differ — "0cm of it in the last 24 hours" is noise. */}
      {pastSnow24h !== null && pastSnow48h !== null && pastSnow24h >= 0.1 && (
        <p className="mt-2 text-xs text-gray-400">
          {pastSnow48h - pastSnow24h < 0.1
            ? 'All of it in the last 24 hours'
            : `${formatSnow(pastSnow24h, units)} of it in the last 24 hours`}
        </p>
      )}

      <p className="mt-1 text-xs text-gray-400">{assessment.note}</p>
      <p className="mt-3 text-[11px] text-gray-400">
        Modelled for the past 48 hours, not measured. The real total can differ a lot.
      </p>
    </div>
  );
}

/**
 * Depth change, deliberately not called snowfall: fresh snow settles and blows
 * around, so nine inches can land and leave the pack only six deeper.
 */
function MeasuredChange({
  reading,
  change48hIn,
}: {
  reading: StationSnow;
  change48hIn: number;
}) {
  const { units } = useUnits();

  // Under an inch is within sensor noise.
  const signed = (inches: number) =>
    Math.abs(inches) < 1
      ? 'no real change'
      : `${inches > 0 ? '+' : '−'}${formatSnow(Math.abs(inches), units)}`;

  const verdict =
    change48hIn >= 8
      ? { label: 'Recent dump', tone: 'text-cyan-300' }
      : change48hIn >= 4
        ? { label: 'Worth chasing', tone: 'text-emerald-400' }
        : change48hIn >= 1
          ? { label: 'A refresh', tone: 'text-cyan-400' }
          : change48hIn > -1
            ? { label: 'Nothing new', tone: 'text-gray-400' }
            : { label: 'Settling', tone: 'text-gray-400' };

  return (
    <div className="glass-card">
      <h3 className="metric-label mb-3">Snow Depth, Last 48h</h3>

      <div className={`text-3xl font-bold ${verdict.tone}`}>
        {Math.abs(change48hIn) < 1 ? '±0' : signed(change48hIn)}
      </div>
      <div className="mt-1 text-sm font-semibold text-white">{verdict.label}</div>

      {reading.change24hIn !== null && (
        <p className="mt-2 text-xs text-gray-400">Last 24 hours: {signed(reading.change24hIn)}</p>
      )}
      <p className="mt-1 text-xs text-gray-400">
        Change in depth, not total snowfall: fresh snow settles and drifts.
      </p>
      <StationSource reading={reading} />
    </div>
  );
}

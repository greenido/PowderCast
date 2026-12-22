'use client';

import StationSource from '@/components/StationSource';
import type { StationSnow } from '@/lib/stationSnow';
import { useUnits } from '@/hooks/useUnits';
import { formatDepth } from '@/lib/units';

interface BaseDepthCardProps {
  /** Modelled depth, used only where no station qualifies. */
  snowDepthIn: number | null;
  reading: StationSnow | null;
}

/**
 * Settled snow already on the ground.
 *
 * Everything else in the app is forecast — what *will* fall. Early and late
 * season, the question that decides the trip is what is already there. A nearby
 * station's measurement is used where there is one, and Open-Meteo's modelled
 * depth otherwise; the card hides itself when there is neither.
 */
export default function BaseDepthCard({ snowDepthIn: modelledIn, reading }: BaseDepthCardProps) {
  const { units } = useUnits();

  const snowDepthIn = reading?.depthIn ?? modelledIn;
  if (snowDepthIn === null) return null;

  const assessment =
    snowDepthIn < 12
      ? { label: 'Thin cover', tone: 'text-red-400', note: 'Early season — watch for rocks and thin patches.' }
      : snowDepthIn < 30
        ? { label: 'Modest base', tone: 'text-yellow-400', note: 'Groomers should be fine; off-piste still hungry.' }
        : snowDepthIn < 60
          ? { label: 'Solid base', tone: 'text-cyan-400', note: 'Good coverage across the mountain.' }
          : { label: 'Deep base', tone: 'text-emerald-400', note: 'Everything is open and well covered.' };

  return (
    <div className="glass-card">
      <h3 className="metric-label mb-3">Base Depth</h3>

      <div className={`text-3xl font-bold ${assessment.tone}`}>
        {formatDepth(snowDepthIn, units)}
      </div>
      <div className="mt-1 text-sm font-semibold text-white">{assessment.label}</div>
      <p className="mt-1 text-xs text-gray-400">{assessment.note}</p>
      {reading ? (
        <StationSource reading={reading} />
      ) : (
        <p className="mt-3 text-[11px] text-gray-400">
          Modelled, not measured: no current station reading nearby. Models often read low in the
          mountains.
        </p>
      )}
    </div>
  );
}

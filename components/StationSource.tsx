'use client';

import { useUnits } from '@/hooks/useUnits';
import { formatDistance, formatElevation } from '@/lib/units';
import { NETWORKS, type StationSnow } from '@/lib/stationSnow';

function readingAge(measuredAt: number): string {
  const minutes = Math.max(0, Math.round((Date.now() - measuredAt) / 60_000));
  return minutes < 60 ? `${minutes} min ago` : `${Math.round(minutes / 60)}h ago`;
}

/** Where a measured figure was taken, and when. Carries the licence credit. */
export default function StationSource({ reading }: { reading: StationSnow }) {
  const { units } = useUnits();
  const { credit, url } = NETWORKS[reading.network];

  return (
    <p className="mt-3 text-[11px] text-gray-400">
      Measured {readingAge(reading.measuredAt)} at {reading.station},{' '}
      {formatElevation(reading.elevationFt, units)},{' '}
      {formatDistance(reading.distanceKm, units)} away.{' '}
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="underline hover:text-white"
      >
        {credit}
      </a>
    </p>
  );
}

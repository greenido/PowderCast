/**
 * Measured snow depth from a station near a resort.
 *
 * public/station-snow.json is written hourly by scripts/build-station-snow.js.
 * Like resorts.json it arrives over the network, so it is validated here, and a
 * reading that is missing, malformed or too old resolves to null. Callers then
 * show the modelled figure and say that it is modelled.
 */

const CM_PER_INCH = 2.54;

/**
 * The job runs hourly but GitHub's scheduler can lag. Past this, "measured" has
 * stopped describing what is on the hill this morning.
 */
export const MAX_READING_AGE_MS = 12 * 3_600_000;

export type StationNetwork = 'snotel' | 'slf' | 'tirol';

/** Credit lines. SLF and Tirol require theirs, in this wording, under CC BY 4.0. */
export const NETWORKS: Record<StationNetwork, { credit: string; url: string }> = {
  snotel: { credit: 'USDA NRCS SNOTEL', url: 'https://wcc.sc.egov.usda.gov/' },
  slf: {
    credit: 'WSL Institute for Snow and Avalanche Research SLF',
    url: 'https://www.slf.ch',
  },
  tirol: {
    credit: 'Datenquelle: Land Tirol - data.tirol.gv.at',
    url: 'https://data.tirol.gv.at',
  },
};

/** Depths in inches, matching RiderConditions. */
export interface StationSnow {
  network: StationNetwork;
  station: string;
  elevationFt: number;
  distanceKm: number;
  measuredAt: number;
  depthIn: number;
  /** Change in depth, negative when the pack settled. Not a snowfall total. */
  change24hIn: number | null;
  change48hIn: number | null;
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function readStationSnow(
  data: unknown,
  resortId: string,
  now: number = Date.now()
): StationSnow | null {
  const resorts = (data as { resorts?: Record<string, unknown> } | null)?.resorts;
  if (!resorts || !Object.prototype.hasOwnProperty.call(resorts, resortId)) return null;

  const r = resorts[resortId] as Record<string, unknown> | null;
  if (!r || typeof r !== 'object') return null;
  if (typeof r.network !== 'string' || !Object.prototype.hasOwnProperty.call(NETWORKS, r.network)) {
    return null;
  }
  if (typeof r.station !== 'string' || !finite(r.elevationFt) || !finite(r.distanceKm)) return null;
  if (!finite(r.depthCm) || r.depthCm < 0 || !finite(r.measuredAt)) return null;
  if (now - r.measuredAt > MAX_READING_AGE_MS) return null;

  const inches = (cm: unknown) => (finite(cm) ? cm / CM_PER_INCH : null);
  return {
    network: r.network as StationNetwork,
    station: r.station,
    elevationFt: r.elevationFt,
    distanceKm: r.distanceKm,
    measuredAt: r.measuredAt,
    depthIn: r.depthCm / CM_PER_INCH,
    change24hIn: inches(r.change24hCm),
    change48hIn: inches(r.change48hCm),
  };
}

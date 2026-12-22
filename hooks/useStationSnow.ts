'use client';

import { useEffect, useState } from 'react';
import { sharedFetchJson } from '@/lib/sharedFetch';
import { readStationSnow, type StationSnow } from '@/lib/stationSnow';

/** The file changes hourly; this only stops every resort switch refetching it. */
const FILE_TTL_MS = 10 * 60_000;

/** The cards wait for this file, so it gets less patience than a forecast. */
const FILE_TIMEOUT_MS = 4_000;

/**
 * The measured snow reading for a resort, or null when there is none.
 * Undefined until the file has loaded or failed: showing the modelled figure
 * meanwhile flashed 2in at a mountain with 41in measured.
 *
 * `refreshKey` is the forecast's fetch time, so the reading is rechecked
 * whenever the forecast refreshes rather than on a timer of its own.
 *
 * A failure is not surfaced: without a reading the cards show the modelled
 * figure, labelled as such, which is also what most resorts get.
 */
export function useStationSnow(
  resortId: string,
  refreshKey: number | null
): StationSnow | null | undefined {
  // Raw file, not the parsed reading, so switching resort never shows the
  // previous one's numbers.
  const [file, setFile] = useState<unknown>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';

    sharedFetchJson(`${basePath}/station-snow.json`, {
      signal: controller.signal,
      ttlMs: FILE_TTL_MS,
      maxRetries: 0,
      timeoutMs: FILE_TIMEOUT_MS,
      cache: 'no-cache',
    })
      .then(setFile)
      .catch(() => {
        // Keep an earlier file if there is one; readings age out by themselves.
        if (!controller.signal.aborted) setFile((previous: unknown) => previous ?? null);
      });

    return () => controller.abort();
  }, [refreshKey]);

  return file === undefined ? undefined : readStationSnow(file, resortId);
}

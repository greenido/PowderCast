'use client';

import { useEffect, useState } from 'react';
import type { Resort } from '@/lib/types';
import type { Checked } from '@/hooks/useWarnings';
import { fetchStormAlerts, type StormAlert } from '@/lib/stormAlerts';

const CONCURRENCY = 4;
const LOADING = { status: 'loading' } as const;

/**
 * Official alerts for each US resort in a list, by resort id.
 *
 * Waits for `refreshKey`, so the forecasts load first, and checks again each
 * time it changes. Resorts outside the US are left out: nobody was asked.
 */
export function useStormAlerts(
  resorts: Resort[],
  refreshKey: number | null
): Record<string, Checked<StormAlert[]>> {
  const us = resorts.filter((r) => r.country === 'US');
  const key = us
    .map((r) => r.id)
    .sort()
    .join(',');
  const [checked, setChecked] = useState<Record<string, Checked<StormAlert[]>>>({});

  useEffect(() => {
    if (refreshKey === null) return;
    const controller = new AbortController();
    const { signal } = controller;
    const queue = [...us];

    async function worker() {
      for (let resort = queue.shift(); resort && !signal.aborted; resort = queue.shift()) {
        const { id } = resort;
        let result: Checked<StormAlert[]>;
        try {
          const value = await fetchStormAlerts(resort.base_lat, resort.base_lon, signal);
          result = { status: 'ok', value };
        } catch {
          // Replaces an earlier answer on purpose; see useWarnings.
          result = { status: 'failed' };
        }
        if (!signal.aborted) setChecked((prev) => ({ ...prev, [id]: result }));
      }
    }
    for (let i = 0; i < CONCURRENCY; i++) worker();

    return () => controller.abort();
    // `us` is rebuilt every render; `key` says when it really changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, refreshKey]);

  return Object.fromEntries(us.map((r) => [r.id, checked[r.id] ?? LOADING]));
}

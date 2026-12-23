'use client';

import { useEffect, useState } from 'react';
import type { Resort } from '@/lib/types';
import { fetchAvalancheReport, type AvalancheReport } from '@/lib/avalanche';
import { fetchStormAlerts, type StormAlert } from '@/lib/stormAlerts';

/** `failed` is its own state so it can never be mistaken for "nothing to report". */
export type Checked<T> = 
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ok'; value: T };

const LOADING = { status: 'loading' } as const;

/**
 * Official warnings for a resort, rechecked whenever the forecast refreshes.
 *
 * Results are stored with the resort they belong to and ignored for any other,
 * so one mountain's warnings never flash up on the next.
 */
export function useWarnings(resort: Resort, refreshKey: number | null) {
  const [alerts, setAlerts] = useState<{ id: string; state: Checked<StormAlert[]> } | null>(null);
  const [avalanche, setAvalanche] = useState<{
    id: string;
    state: Checked<AvalancheReport | null>;
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const { id } = resort;

    const run = <T,>(
      request: Promise<T>,
      set: (entry: { id: string; state: Checked<T> }) => void
    ) =>
      request
        .then((value) => {
          if (!signal.aborted) set({ id, state: { status: 'ok', value } });
        })
        .catch(() => {
          // Replaces an earlier answer on purpose: a warning we can no longer
          // confirm should say so rather than quietly go stale.
          if (!signal.aborted) set({ id, state: { status: 'failed' } });
        });

    if (resort.country === 'US') {
      run(fetchStormAlerts(resort.base_lat, resort.base_lon, signal), setAlerts);
    }
    if (resort.avalanche_zone) {
      run(fetchAvalancheReport(resort.avalanche_zone, resort.timezone, signal), setAvalanche);
    }

    return () => controller.abort();
  }, [resort, refreshKey]);

  return {
    alerts: alerts?.id === resort.id ? alerts.state : LOADING,
    avalanche: avalanche?.id === resort.id ? avalanche.state : LOADING,
  };
}

'use client';

import type { Resort } from '@/lib/types';
import type { Checked } from '@/hooks/useWarnings';
import { formatAlertTime, isActive, type StormAlert } from '@/lib/stormAlerts';

/**
 * The planner's warnings, spelled out.
 *
 * The grid only has room for a symbol, and a phone has no hover to explain it.
 */
export default function PlannerWarnings({
  resorts,
  alerts,
  onSelectResort,
}: {
  resorts: Resort[];
  alerts: Record<string, Checked<StormAlert[]>>;
  onSelectResort: (resort: Resort) => void;
}) {
  const us = resorts.filter((r) => alerts[r.id]);
  if (us.length === 0) {
    return (
      <p className="text-xs text-gray-400">
        Storm warnings aren&apos;t checked here: they cover US resorts only.
      </p>
    );
  }

  const now = Date.now();
  const loading = us.some((r) => alerts[r.id].status === 'loading');
  const failed = us.filter((r) => alerts[r.id].status === 'failed');
  const warned = us.flatMap((resort) => {
    const state = alerts[resort.id];
    const active = state.status === 'ok' ? state.value.filter((a) => isActive(a, now)) : [];
    return active.length > 0 ? [{ resort, active }] : [];
  });

  return (
    <div className="space-y-2">
      {warned.length > 0 && (
        <details className="rounded-xl border border-amber-400/40 bg-amber-500/10 px-4 py-3">
          <summary className="cursor-pointer text-sm font-bold text-amber-200">
            ⚠️ Official weather alerts at {warned.length} of {us.length} US resorts
          </summary>
          <ul className="mt-2 divide-y divide-white/10">
            {warned.map(({ resort, active }) => (
              <li key={resort.id}>
                <button
                  onClick={() => onSelectResort(resort)}
                  className="w-full py-2 text-left hover:text-cyan-300"
                >
                  <span className="block text-sm font-semibold">{resort.name}</span>
                  {active.map((alert) => (
                    <span key={alert.id} className="block text-xs text-gray-300">
                      {alert.event}
                      {formatAlertTime(alert, resort.timezone, now)}
                    </span>
                  ))}
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-gray-400">
            From the National Weather Service. Open a resort for the full text.
          </p>
        </details>
      )}
      {loading && (
        <p role="status" className="text-xs text-gray-400">
          Checking for storm warnings…
        </p>
      )}
      {failed.length > 0 && (
        <p className="text-sm text-gray-300">
          Couldn&apos;t check for storm warnings at {failed.map((r) => r.name).join(', ')}.{' '}
          <a
            href="https://www.weather.gov/alerts"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-white"
          >
            Check weather.gov
          </a>
        </p>
      )}
    </div>
  );
}

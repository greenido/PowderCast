'use client';

import type { Resort } from '@/lib/types';
import type { Checked } from '@/hooks/useWarnings';
import type { StormAlert } from '@/lib/stormAlerts';

function when(ms: number, timezone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    hour: 'numeric',
    timeZone: timezone,
  }).format(new Date(ms));
}

/** Official NWS alerts, above everything else on a US resort's page. */
export default function StormAlerts({
  alerts,
  resort,
}: {
  alerts: Checked<StormAlert[]>;
  resort: Resort;
}) {
  if (resort.country !== 'US') return null;

  // Said out loud, because NWS can take several seconds and an empty space
  // reads as "no warnings".
  if (alerts.status === 'loading') {
    return (
      <p role="status" className="text-xs text-gray-400">
        Checking for storm warnings…
      </p>
    );
  }

  if (alerts.status === 'failed') {
    return (
      <p className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-gray-300">
        Couldn&apos;t check for storm warnings.{' '}
        <a
          href={`https://forecast.weather.gov/MapClick.php?lat=${resort.base_lat}&lon=${resort.base_lon}`}
          target="_blank"
          rel="noopener noreferrer"
          className="underline hover:text-white"
        >
          Check weather.gov
        </a>
      </p>
    );
  }

  if (alerts.value.length === 0) return null;
  const now = Date.now();

  return (
    <section aria-label="Official weather alerts" className="space-y-2">
      {alerts.value.map((alert) => (
        <details
          key={alert.id}
          className={`rounded-xl border px-4 py-3 ${
            alert.severe ? 'border-red-400/50 bg-red-500/15' : 'border-amber-400/40 bg-amber-500/10'
          }`}
        >
          <summary className="cursor-pointer text-sm text-gray-200">
            <span className={`font-bold ${alert.severe ? 'text-red-200' : 'text-amber-200'}`}>
              ⚠️ {alert.event}
            </span>
            {alert.starts !== null && alert.starts > now && ` from ${when(alert.starts, resort.timezone)}`}
            {alert.ends !== null && ` until ${when(alert.ends, resort.timezone)}`}
          </summary>
          <p className="mt-3 whitespace-pre-line text-sm text-gray-200">{alert.description}</p>
          {alert.instruction && (
            <p className="mt-3 whitespace-pre-line text-sm font-semibold text-white">
              {alert.instruction}
            </p>
          )}
          <p className="mt-3 text-xs text-gray-400">Issued by {alert.issuer}</p>
        </details>
      ))}
    </section>
  );
}

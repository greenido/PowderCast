'use client';

import type { Resort } from '@/lib/types';
import type { Checked } from '@/hooks/useWarnings';
import { dangerLabel, type AvalancheReport, type DangerLevel } from '@/lib/avalanche';

/** The international danger-scale colours, with text that stays readable on each. */
const COLORS: Record<DangerLevel, string> = {
  1: 'bg-[#ccff66] text-black',
  2: 'bg-[#ffff00] text-black',
  3: 'bg-[#ff9900] text-black',
  4: 'bg-[#d90000] text-white',
  5: 'bg-black text-white ring-2 ring-[#ff0000]',
};

function validity(report: AvalancheReport, timezone: string): string | null {
  if (report.validUntil !== null) {
    const until = new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      hour: 'numeric',
      minute: '2-digit',
      timeZone: timezone,
    }).format(new Date(report.validUntil));
    return `Valid until ${until}`;
  }
  if (report.day) {
    const day = new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${report.day}T12:00:00Z`));
    return `Bulletin for ${day}`;
  }
  return null;
}

/**
 * The official avalanche danger rating around a resort.
 *
 * Shows what the warning service issued and links to it. It gives no advice of
 * its own and feeds no score: 3 of 5 is not a middling day.
 */
export default function AvalancheCard({
  avalanche,
  resort,
}: {
  avalanche: Checked<AvalancheReport | null>;
  resort: Resort;
}) {
  if (!resort.avalanche_zone || avalanche.status === 'loading') return null;

  const report = avalanche.status === 'ok' ? avalanche.value : null;
  if (!report) {
    return (
      <section className="glass-card" aria-label="Avalanche danger">
        <h3 className="metric-label mb-2">Avalanche Danger</h3>
        <p className="text-sm text-gray-300">
          Couldn&apos;t load the rating. Check the{' '}
          <a
            href={
              resort.avalanche_zone.source === 'us'
                ? 'https://avalanche.org'
                : 'https://www.avalanches.org'
            }
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-white"
          >
            official avalanche forecast
          </a>{' '}
          before leaving the marked runs.
        </p>
      </section>
    );
  }

  const { level, upper, lower } = report;
  const { source } = resort.avalanche_zone;
  const valid = validity(report, resort.timezone);

  return (
    <section className="glass-card" aria-label="Avalanche danger">
      <h3 className="metric-label mb-3">Avalanche Danger</h3>

      {report.warning && (
        <p className="mb-3 rounded-lg border border-red-400/50 bg-red-500/15 px-3 py-2 text-sm font-bold text-red-200">
          ⚠️ Avalanche warning in effect
        </p>
      )}

      {level !== null ? (
        <div className="flex items-center gap-4">
          <span
            className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-xl text-3xl font-bold ${COLORS[level]}`}
            aria-hidden="true"
          >
            {level}
          </span>
          <div className="min-w-0">
            <div className="text-xl font-bold text-white">
              {report.label} <span className="text-sm font-normal text-gray-400">{level} of 5</span>
            </div>
            {upper !== null && lower !== null && (
              <p className="text-sm text-gray-200">
                Higher up: {upper} {dangerLabel(upper, source)} · lower down: {lower}{' '}
                {dangerLabel(lower, source)}
              </p>
            )}
            <p className="text-xs text-gray-400">
              {[report.zone, valid].filter(Boolean).join(' · ')}
            </p>
          </div>
        </div>
      ) : (
        <p className="text-sm text-gray-200">
          {report.missing === 'link-only'
            ? 'See the official bulletin for today’s rating.'
            : 'No current rating. That does not mean it is safe.'}
        </p>
      )}

      {report.advice && <p className="mt-3 text-sm text-gray-200">{report.advice}</p>}

      <p className="mt-3 text-xs text-gray-400">
        For terrain outside the marked, open runs.{' '}
        <a
          href={report.url}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-cyan-300 underline hover:text-white"
        >
          Read the full bulletin
        </a>{' '}
        from {report.issuer}
        {source === 'eaws' && level !== null && ' (CC BY 4.0)'}.
      </p>
    </section>
  );
}

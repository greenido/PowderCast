'use client';

import { useEffect, useState } from 'react';
import { ArrowPathIcon } from '@heroicons/react/24/solid';
import { formatAge, type Freshness } from '@/lib/freshness';

/** Re-render often enough that "3 min ago" stays true. */
function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/**
 * One line for views that list many resorts, giving the oldest of them.
 * Renders nothing until something has loaded.
 */
export function FreshnessLine({ freshness }: { freshness: Freshness | null }) {
  const now = useNow();
  if (!freshness) return null;
  // A fetch can finish after the last tick.
  const age = (t: number) => formatAge(Math.max(now, Date.now()) - t);

  return (
    <p className="text-xs text-gray-400">
      {freshness.issuedAt !== null && `Oldest forecast issued ${age(freshness.issuedAt)} · `}
      Checked {age(freshness.fetchedAt)}
    </p>
  );
}

interface DataFreshnessProps {
  freshness: Freshness | null;
  onRefresh: () => void;
  loading: boolean;
}

const BADGES = {
  fresh: { label: 'Up to date', text: 'text-emerald-400', dot: 'bg-emerald-400' },
  aging: { label: 'Aging', text: 'text-amber-400', dot: 'bg-amber-400' },
  stale: { label: 'Stale', text: 'text-rose-400', dot: 'bg-rose-400' },
};

const MINUTE_MS = 60_000;

/** Judged on both ages: a forecast fetched a second ago can still be old. */
function statusOf(freshness: Freshness | null, now: number): keyof typeof BADGES {
  if (!freshness) return 'stale';
  const checked = (now - freshness.fetchedAt) / MINUTE_MS;
  // Major models run every 6 hours and take up to 6 more to publish, so half a
  // day old is routine and only beyond that has a run been missed.
  const issuedHours = freshness.issuedAt === null ? 0 : (now - freshness.issuedAt) / MINUTE_MS / 60;
  if (checked >= 60 || issuedHours >= 24) return 'stale';
  if (checked >= 20 || issuedHours >= 14) return 'aging';
  return 'fresh';
}

export default function DataFreshness({ freshness, onRefresh, loading }: DataFreshnessProps) {
  const now = Math.max(useNow(), Date.now());
  const badge = BADGES[statusOf(freshness, now)];

  return (
    <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-medium shadow-lg shadow-black/10 backdrop-blur-md">
      <div className="flex shrink-0 items-center gap-2">
        <span className={`h-2 w-2 rounded-full ${badge.dot}`} aria-hidden="true" />
        <span className={`text-xs font-semibold uppercase tracking-wider ${badge.text}`}>
          {badge.label}
        </span>
      </div>

      <div className="h-4 w-px bg-white/15"></div>

      <span className="font-normal text-gray-300">
        {!freshness ? (
          'Never updated'
        ) : (
          <>
            {freshness.issuedAt !== null && (
              <>
                Forecast issued{' '}
                <span className="font-semibold text-white">
                  {formatAge(now - freshness.issuedAt)}
                </span>
                {' · '}
              </>
            )}
            checked {formatAge(now - freshness.fetchedAt)}
          </>
        )}
      </span>

      <button
        onClick={onRefresh}
        disabled={loading}
        title="Refresh weather data"
        aria-label="Refresh weather data"
        className="group ml-1 rounded-full p-1 text-gray-400 transition-all hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
      >
        <ArrowPathIcon
          className={`h-4 w-4 ${loading ? 'animate-spin text-cyan-400' : 'transition-transform duration-500 group-hover:rotate-180'}`}
        />
      </button>
    </div>
  );
}

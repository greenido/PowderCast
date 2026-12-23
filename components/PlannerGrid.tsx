'use client';

import type { Resort } from '@/lib/types';
import { alertsOnDay, type StormAlert } from '@/lib/stormAlerts';
import { useStormAlerts } from '@/hooks/useStormAlerts';
import type { Checked } from '@/hooks/useWarnings';
import PlannerWarnings from '@/components/PlannerWarnings';
import { usePlanner } from '@/hooks/usePlanner';
import { bestPerDay, scoreTone, type DayOutlook, type ResortOutlook } from '@/lib/planner';
import { useUnits } from '@/hooks/useUnits';
import { formatDistance, formatWind } from '@/lib/units';
import { FreshnessLine } from '@/components/DataFreshness';
import DaySnow, { describeDaySnow, hasSnowToShow } from '@/components/DaySnow';
import { PassBadgeList } from '@/components/PassBadge';
import { ArrowPathIcon } from '@heroicons/react/24/solid';

type AlertsByResort = Record<string, Checked<StormAlert[]>>;

/** Names of the alerts covering a day, or null. */
function dayWarning(alerts: AlertsByResort, resort: Resort, day: DayOutlook): string | null {
  const state = alerts[resort.id];
  if (state?.status !== 'ok') return null;
  const events = alertsOnDay(state.value, day.dayKey, resort.timezone, Date.now()).map(
    (a) => a.event
  );
  return events.length > 0 ? [...new Set(events)].join(', ') : null;
}

function WarningMark({ warning }: { warning: string }) {
  return (
    <span role="img" aria-label={warning} title={warning}>
      ⚠️
    </span>
  );
}

interface PlannerGridProps {
  resorts: Resort[];
  title: string;
  onSelectResort: (resort: Resort) => void;
  /** Resort id → km from the rider, shown in place of the region when set. */
  distances?: Record<string, number>;
}

function weekday(timestamp: number, timezone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    timeZone: timezone,
  }).format(new Date(timestamp));
}

function dayNumber(timestamp: number, timezone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    day: 'numeric',
    timeZone: timezone,
  }).format(new Date(timestamp));
}

/**
 * Resort x day grid answering "where should I go this week?".
 *
 * Every other view in the app shows one mountain at one moment. This is the
 * planning view: the whole region across the whole forecast window, ranked, so
 * the best day and the best mountain are visible at a glance.
 */
export default function PlannerGrid({ resorts, title, onSelectResort, distances }: PlannerGridProps) {
  const { outlooks, loading, errors, refresh, freshness } = usePlanner(resorts);
  const { units } = useUnits();
  const alerts = useStormAlerts(resorts, freshness?.fetchedAt ?? null);

  const columnDays = outlooks[0]?.days ?? [];
  const timezone = outlooks[0]?.resort.timezone ?? 'UTC';

  return (
    <div className="space-y-4">
      <div className="glass-card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white">
            🗓️ 7-Day Planner
            <span className="ml-2 text-sm font-medium text-gray-400">{title}</span>
          </h2>
          <p className="mt-1 hidden text-sm text-gray-400 sm:block">
            Every resort, every day, ranked by conditions. Best day per mountain is
            outlined.
          </p>
          <FreshnessLine freshness={freshness} />
        </div>

        <button
          onClick={refresh}
          disabled={loading}
          className="rounded-lg border border-white/10 bg-white/5 p-2.5 transition-colors hover:bg-white/10 disabled:opacity-50"
          aria-label="Refresh planner"
        >
          <ArrowPathIcon className={`h-5 w-5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {loading && outlooks.length === 0 && (
        <div className="glass-card py-16 text-center">
          <div className="mb-3 animate-bounce text-4xl">🗓️</div>
          <p className="text-gray-400">Building the outlook across {resorts.length} resorts…</p>
        </div>
      )}

      {outlooks.length > 0 && (
        <PlannerWarnings resorts={resorts} alerts={alerts} onSelectResort={onSelectResort} />
      )}

      {outlooks.length > 0 && (
        <BestPerDay
          outlooks={outlooks}
          alerts={alerts}
          onSelectResort={onSelectResort}
          units={units}
        />
      )}

      {/* On a phone the resort column is capped and the badges dropped, so
          five or six days fit beside it instead of one. */}
      {outlooks.length > 0 && (
        <div className="glass-card overflow-x-auto p-0">
          <table className="w-full border-collapse sm:min-w-[720px]">
            <thead>
              <tr className="border-b border-white/10">
                <th className="sticky left-0 z-10 bg-slate-900/80 px-3 py-3 text-left sm:px-4 text-xs font-semibold uppercase tracking-wide text-gray-400 backdrop-blur">
                  Resort
                </th>
                {columnDays.map((day) => (
                  <th
                    key={day.dayKey}
                    className="px-0.5 py-3 text-center text-xs font-semibold sm:px-2 uppercase tracking-wide text-gray-400"
                  >
                    <div>{weekday(day.timestamp, timezone)}</div>
                    <div className="text-[10px] font-normal text-gray-500">
                      {dayNumber(day.timestamp, timezone)}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {outlooks.map(({ resort, days, best }) => (
                <tr
                  key={resort.id}
                  className="border-b border-white/5 transition-colors last:border-b-0 hover:bg-white/5"
                >
                  <td className="sticky left-0 z-10 bg-slate-900/80 px-3 py-3 backdrop-blur sm:px-4">
                    <button
                      onClick={() => onSelectResort(resort)}
                      title={resort.name}
                      className="block w-24 text-left transition-colors hover:text-cyan-400 sm:w-auto"
                    >
                      <div className="truncate text-sm font-semibold text-white">{resort.name}</div>
                      <div className="truncate text-[11px] text-gray-500">
                        {distances?.[resort.id] !== undefined
                          ? `${formatDistance(distances[resort.id], units)} away`
                          : resort.region}
                      </div>
                      <PassBadgeList
                        passes={resort.passes}
                        size="compact"
                        className="mt-1 hidden sm:flex"
                      />
                    </button>
                  </td>

                  {days.map((day) => (
                    <DayCell
                      key={day.dayKey}
                      day={day}
                      isBest={best?.dayKey === day.dayKey && day.score >= 45}
                      warning={dayWarning(alerts, resort, day)}
                      units={units}
                    />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {Object.keys(errors).length > 0 && (
        <p className="text-center text-xs text-gray-500">
          {Object.keys(errors).length} resort(s) could not be loaded.
        </p>
      )}

      <div className="flex flex-wrap items-center justify-center gap-3 text-[11px] text-gray-500">
        {[80, 65, 45, 30, 0].map((threshold) => {
          const tone = scoreTone(threshold);
          return (
            <span key={threshold} className="flex items-center gap-1.5">
              <span className={`h-3 w-3 rounded ${tone.bg}`} />
              {tone.label}
            </span>
          );
        })}
      </div>
      <p className="text-center text-[11px] text-gray-400">
        Snow in {units === 'metric' ? 'cm' : 'inches'}. A range is the lowest and highest of the
        models; <span className="text-amber-300">?</span> means they disagree on whether it is a
        big day. ⚠️ marks an official weather alert that day. Scores use the main forecast and
        ignore alerts. Avalanche danger is on each resort&apos;s own page.
      </p>
    </div>
  );
}

function DayCell({
  day,
  isBest,
  warning,
  units,
}: {
  day: DayOutlook;
  isBest: boolean;
  warning: string | null;
  units: 'metric' | 'imperial';
}) {
  // No forecast for this day: say so. A score built from absent data reads as
  // a real one, and "Fair" is a worse answer than "don't know".
  if (!day.hasData) {
    return (
      <td className="p-0.5 sm:p-1">
        <div
          className="rounded-lg border border-dashed border-white/10 px-1 py-2.5 text-center sm:px-2"
          title="No forecast published for this day"
        >
          <div className="text-sm font-bold tabular-nums text-gray-600">–</div>
          {warning && (
            <div className="mt-0.5 text-[10px]">
              <WarningMark warning={warning} />
            </div>
          )}
        </div>
      </td>
    );
  }

  const tone = scoreTone(day.score);

  return (
    <td className="p-0.5 sm:p-1">
      <div
        className={`rounded-lg px-1 py-2.5 text-center sm:px-2 ${tone.bg} ${
          isBest ? 'ring-2 ring-inset ring-cyan-400/60' : ''
        }`}
        title={`${tone.label} · score ${day.score}/100 · ${describeDaySnow(day, units)} · gusts to ${formatWind(day.maxGustMph, units)}${warning ? ` · ${warning}` : ''}`}
      >
        <div className={`text-sm font-bold tabular-nums ${tone.text}`}>{day.score}</div>
        {hasSnowToShow(day) && (
          <div className="mt-0.5 text-[10px] font-semibold sm:text-[11px]">
            <DaySnow day={day} units={units} tone="text-white" compact />
          </div>
        )}
        {(warning || day.maxGustMph >= 40) && (
          <div className="mt-0.5 text-[10px] text-orange-300">
            {warning && <WarningMark warning={warning} />}
            {day.maxGustMph >= 40 && <span title="Wind hold risk">💨</span>}
          </div>
        )}
      </div>
    </td>
  );
}

/**
 * The grid read by column: where to go on each day.
 *
 * A phone shows the grid a few days at a time, so the question the planner
 * exists for, "which day, and where", would otherwise take a sideways scroll
 * per resort. Desktop sees every column at once and doesn't need it.
 */
function BestPerDay({
  outlooks,
  alerts,
  onSelectResort,
  units,
}: {
  outlooks: ResortOutlook[];
  alerts: AlertsByResort;
  onSelectResort: (resort: Resort) => void;
  units: 'metric' | 'imperial';
}) {
  const picks = bestPerDay(outlooks);
  if (picks.length === 0) return null;

  return (
    <section className="glass-card p-0 sm:hidden" aria-label="Best mountain each day">
      <h3 className="px-4 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-gray-400">
        Best pick each day
      </h3>
      <ol>
        {picks.map(({ day, resort }) => {
          const tone = scoreTone(day.score);
          const warning = dayWarning(alerts, resort, day);
          return (
            <li key={day.dayKey} className="border-t border-white/5 first:border-t-0">
              <button
                onClick={() => onSelectResort(resort)}
                className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/5"
              >
                <span className="w-9 shrink-0 text-xs font-semibold uppercase text-gray-400">
                  {weekday(day.timestamp, resort.timezone)}
                  <span className="block text-[10px] font-normal text-gray-500">
                    {dayNumber(day.timestamp, resort.timezone)}
                  </span>
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-white">
                  {resort.name}
                </span>
                {warning && (
                  <span className="shrink-0 text-xs">
                    <WarningMark warning={warning} />
                  </span>
                )}
                {hasSnowToShow(day) && (
                  <span className="shrink-0 text-xs font-semibold">
                    <DaySnow day={day} units={units} tone="text-cyan-300" />
                  </span>
                )}
                <span
                  className={`w-10 shrink-0 rounded-md py-1 text-center text-sm font-bold tabular-nums ${tone.bg} ${tone.text}`}
                >
                  {day.score}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

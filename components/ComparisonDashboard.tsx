'use client';

import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import type { Resort } from '@/lib/types';
import type { LatLon } from '@/lib/nearby';
import type { RiderConditions } from '@/lib/conditions';
import { FreshnessLine } from '@/components/DataFreshness';
import { useMultiForecast } from '@/hooks/useForecast';
import { calculateRideScore, getRideScoreLabel } from '@/lib/rideScore';
import { snowLabel } from '@/lib/snowVocabulary';
import { useUnits } from '@/hooks/useUnits';
import { formatTemp, formatWind, formatSnow, formatDistance } from '@/lib/units';
import { PassBadgeList } from '@/components/PassBadge';
import { 
  StarIcon, 
  ArrowPathIcon, 
  ChevronRightIcon, 
  ExclamationTriangleIcon,
  SparklesIcon,
  MapIcon,
} from '@heroicons/react/24/solid';

// Leaflet reads `window` at import, and most visits never open a comparison —
// so the map and its stylesheet load on demand, client-side only.
const ResortMap = dynamic(() => import('@/components/ResortMap'), {
  ssr: false,
  loading: () => (
    <div className="h-72 w-full animate-pulse rounded-2xl border border-white/10 bg-white/5 sm:h-96" />
  ),
});

interface ComparisonDashboardProps {
  resorts: Resort[];
  onSelectResort: (resort: Resort) => void;
  title: string;
  /** Resort id → km from the rider, shown in place of the region when set. */
  distances?: Record<string, number>;
  /** The rider's position, for the map's "you are here" dot. */
  origin?: LatLon | null;
}

type SortOption = 'rideScore' | 'snowfall' | 'name';

export default function ComparisonDashboard({
  resorts,
  onSelectResort,
  title,
  distances,
  origin = null,
}: ComparisonDashboardProps) {
  const { data, errors, loading, refresh, freshness } = useMultiForecast(resorts);
  const [sortBy, setSortBy] = useState<SortOption>('rideScore');
  const [showMap, setShowMap] = useState(false);
  const { units } = useUnits();

  // Open by default where there is room beside the grid; on a phone the map
  // is one tap away rather than a 300px block above every card.
  useEffect(() => {
    setShowMap(window.matchMedia('(min-width: 1024px)').matches);
  }, []);

  const mapPoints = useMemo(
    () =>
      resorts.map((resort) => ({
        resort,
        score: data[resort.id] ? calculateRideScore(data[resort.id]).score : null,
      })),
    [resorts, data]
  );

  // Prepare and enrich the resort list with weather & scores if available
  const processedResorts = resorts.map((resort) => {
    const weather = data[resort.id];
    const error = errors[resort.id];
    
    if (weather) {
      const scoreBreakdown = calculateRideScore(weather);
      return {
        resort,
        weather,
        score: scoreBreakdown.score,
        scoreBreakdown,
        error: null,
      };
    }
    
    return {
      resort,
      weather: null,
      score: -1,
      scoreBreakdown: null,
      error,
    };
  });

  // Sort the resorts based on selected sorting option
  const sortedResorts = [...processedResorts].sort((a, b) => {
    // If one is loading/has error, push it to the end
    if (!a.weather && b.weather) return 1;
    if (a.weather && !b.weather) return -1;
    if (!a.weather && !b.weather) return a.resort.name.localeCompare(b.resort.name);

    if (sortBy === 'rideScore') {
      return b.score - a.score;
    } else if (sortBy === 'snowfall') {
      return (b.weather?.snow24h || 0) - (a.weather?.snow24h || 0);
    } else {
      return a.resort.name.localeCompare(b.resort.name);
    }
  });

  return (
    <div className="space-y-6">
      {/* Dashboard Toolbar */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white/5 border border-white/10 p-4 sm:p-5 rounded-2xl backdrop-blur-md">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold flex items-center gap-2 text-white">
            🏔️ Compare Resorts
            <span className="text-sm font-normal text-gray-400 bg-white/10 px-2.5 py-0.5 rounded-full">
              {title} ({resorts.length})
            </span>
          </h2>
          <p className="hidden text-xs sm:block sm:text-sm text-gray-400 mt-1">
            Compare ski resort weather conditions and powder depth at a glance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
          {/* Sorting Controls */}
          <div className="flex bg-black/30 border border-white/10 rounded-lg p-1 text-xs sm:text-sm">
            <button
              onClick={() => setSortBy('rideScore')}
              className={`px-3 py-1.5 rounded-md font-semibold transition-all ${
                sortBy === 'rideScore'
                  ? 'bg-cyan-500 text-white shadow-lg shadow-cyan-500/25'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <span className="hidden sm:inline">🏆 Ride Score</span>
              <span className="sm:hidden">Score</span>
            </button>
            <button
              onClick={() => setSortBy('snowfall')}
              className={`px-3 py-1.5 rounded-md font-semibold transition-all ${
                sortBy === 'snowfall'
                  ? 'bg-cyan-500 text-white shadow-lg shadow-cyan-500/25'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <span className="hidden sm:inline">🌨️ 24h Snow</span>
              <span className="sm:hidden">Snow</span>
            </button>
            <button
              onClick={() => setSortBy('name')}
              className={`px-3 py-1.5 rounded-md font-semibold transition-all ${
                sortBy === 'name'
                  ? 'bg-cyan-500 text-white shadow-lg shadow-cyan-500/25'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <span className="hidden sm:inline">🔤 Name</span>
              <span className="sm:hidden">Name</span>
            </button>
          </div>

          <button
            onClick={() => setShowMap(!showMap)}
            aria-pressed={showMap}
            aria-label="Map"
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2.5 text-xs font-semibold transition-all sm:text-sm ${
              showMap
                ? 'border-cyan-400/30 bg-cyan-500/20 text-cyan-300'
                : 'border-white/10 bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <MapIcon className="h-4 w-4" />
            <span className="hidden sm:inline">Map</span>
          </button>

          {/* Refresh Button */}
          <button
            onClick={() => refresh()}
            disabled={loading}
            className="inline-flex items-center justify-center p-2.5 bg-white/10 hover:bg-white/20 border border-white/10 rounded-lg transition-all text-white disabled:opacity-50"
            title="Refresh All"
          >
            <ArrowPathIcon className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <FreshnessLine freshness={freshness} />

      {showMap && resorts.length > 0 && (
        <ResortMap points={mapPoints} origin={origin} onSelectResort={onSelectResort} />
      )}

      <CompactList
        rows={sortedResorts}
        loading={loading}
        onSelectResort={onSelectResort}
        distances={distances}
        units={units}
      />

      {/* Resorts Grid — from `sm` up. A phone gets the compact list above. */}
      <div className="hidden sm:grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
        {sortedResorts.map(({ resort, weather, score, scoreBreakdown, error }) => {
          const isResortLoading = loading && !weather && !error;

          // Loading Skeleton State
          if (isResortLoading) {
            return (
              <div 
                key={resort.id} 
                className="glass-card p-6 border border-white/10 animate-pulse space-y-4"
              >
                <div className="h-6 bg-white/10 rounded-md w-2/3"></div>
                <div className="flex gap-4 items-center">
                  <div className="w-16 h-16 rounded-full bg-white/10"></div>
                  <div className="space-y-2 flex-1">
                    <div className="h-4 bg-white/10 rounded-md w-1/2"></div>
                    <div className="h-4 bg-white/10 rounded-md w-3/4"></div>
                  </div>
                </div>
                <div className="h-10 bg-white/10 rounded-md w-full mt-4"></div>
              </div>
            );
          }

          // Error State for this specific resort
          if (error) {
            return (
              <div 
                key={resort.id} 
                className="glass-card p-6 border-2 border-red-500/20 bg-red-950/10 flex flex-col justify-between"
              >
                <div>
                  <div className="flex justify-between items-start">
                    <h3 className="text-lg font-bold text-white leading-tight">{resort.name}</h3>
                    <span className="text-xs text-gray-400 bg-white/10 px-2 py-0.5 rounded">
                      {resort.state}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-red-400 mt-4">
                    <ExclamationTriangleIcon className="w-5 h-5 shrink-0" />
                    <span className="text-sm font-semibold">Failed to fetch weather</span>
                  </div>
                  <p className="text-xs text-gray-400 mt-2 line-clamp-2">{error}</p>
                </div>
                <button
                  onClick={() => onSelectResort(resort)}
                  className="w-full mt-6 py-2.5 bg-white/5 hover:bg-white/10 border border-white/15 rounded-xl font-semibold text-sm transition-all text-gray-300 flex items-center justify-center gap-1"
                >
                  View Offline Info
                  <ChevronRightIcon className="w-4 h-4" />
                </button>
              </div>
            );
          }

          // Render Active Weather Data for this resort
          if (weather) {
            const scoreLabel = getRideScoreLabel(score);
            const snowInfo = snowLabel(weather.snowQuality, resort.regionCode);
            const isWindHold = weather.windHoldRisk;

            return (
              <div 
                key={resort.id} 
                className="glass-card hover-glow p-6 flex flex-col justify-between transition-all duration-300 hover:-translate-y-1"
              >
                <div>
                  {/* Resort Header */}
                  <div className="flex justify-between items-start">
                    <div>
                      <h3 className="text-lg font-bold text-white leading-tight tracking-wide">{resort.name}</h3>
                      <p className="text-xs text-gray-400 mt-0.5">
                        {distances?.[resort.id] !== undefined
                          ? `${formatDistance(distances[resort.id], units)} away · ${resort.region}`
                          : resort.region}
                      </p>
                      <PassBadgeList passes={resort.passes} size="compact" className="mt-1.5" />
                    </div>
                    <span className="text-xs text-gray-300 bg-white/10 px-2.5 py-0.5 rounded-full font-bold border border-white/5">
                      {resort.state}
                    </span>
                  </div>

                  {/* Condition Summary and Score */}
                  <div className="flex items-center gap-4 my-5 bg-white/5 p-3 rounded-xl border border-white/5">
                    {/* circular Ride Score Indicator */}
                    <div className="relative flex items-center justify-center shrink-0">
                      <div className="w-14 h-14 rounded-full border-4 border-black/30 flex flex-col items-center justify-center bg-black/40">
                        <span className={`text-xl font-bold tracking-tighter ${scoreLabel.color}`}>
                          {score}
                        </span>
                      </div>
                    </div>

                    <div>
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${scoreLabel.bgColor} ${scoreLabel.color} border ${scoreLabel.borderColor}`}>
                        {scoreLabel.label}
                      </span>
                      <p className="text-xs text-gray-400 mt-1">
                        {scoreLabel.summary}
                      </p>
                    </div>
                  </div>

                  {/* Conditions details Grid */}
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    {/* Temperature */}
                    <div className="bg-white/5 p-2.5 rounded-lg border border-white/5">
                      <span className="text-gray-400 block mb-0.5">Temp</span>
                      <span className="text-white font-bold text-sm block">
                        🌡️ {formatTemp(weather.currentTemp, units)}
                      </span>
                    </div>

                    {/* Snow Forecast */}
                    <div className="bg-white/5 p-2.5 rounded-lg border border-white/5">
                      <span className="text-gray-400 block mb-0.5">24h Snow</span>
                      <span className="text-white font-bold text-sm block flex items-center gap-1">
                        🌨️ {formatSnow(weather.snow24h, units)}
                        {weather.snow24h > 0 && (
                          <span className={`text-[10px] font-bold ${snowInfo.color} shrink-0`}>
                            ({snowInfo.label})
                          </span>
                        )}
                      </span>
                    </div>

                    {/* Wind and Holds */}
                    <div className={`p-2.5 rounded-lg border ${
                      isWindHold 
                        ? 'bg-amber-500/10 border-amber-500/20' 
                        : 'bg-white/5 border-white/5'
                    }`}>
                      <span className="text-gray-400 block mb-0.5">Wind / Gust</span>
                      <span className={`font-bold text-sm block flex items-center gap-1 ${
                        isWindHold ? 'text-amber-400' : 'text-white'
                      }`}>
                        💨 {formatWind(weather.currentWindSpeed, units)}
                        {weather.currentWindGust > weather.currentWindSpeed && (
                          <span className="text-[10px] font-normal text-gray-400">
                            ({formatWind(weather.currentWindGust, units)} gust)
                          </span>
                        )}
                      </span>
                    </div>

                    {/* Sky / Visibility */}
                    <div className="bg-white/5 p-2.5 rounded-lg border border-white/5">
                      <span className="text-gray-400 block mb-0.5">Sky / Vis</span>
                      <span className="text-white font-bold text-sm block truncate">
                        {weather.bluebirdDay ? '☀️ Bluebird' : `☁️ ${weather.currentSkyCover}% cover`}
                      </span>
                    </div>
                  </div>

                  {/* Condition Badges */}
                  <div className="flex flex-wrap gap-1.5 mt-4">
                    {weather.powderAlert && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-400 border border-cyan-400/20 flex items-center gap-0.5">
                        <SparklesIcon className="w-3 h-3 text-cyan-400" />
                        POWDER ALERT
                      </span>
                    )}
                    {weather.bluebirdDay && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-yellow-500/20 text-yellow-400 border border-yellow-400/20 flex items-center gap-0.5">
                        ☀️ BLUEBIRD DAY
                      </span>
                    )}
                    {isWindHold && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/20 text-amber-400 border border-amber-400/20 flex items-center gap-0.5">
                        <ExclamationTriangleIcon className="w-3 h-3 text-amber-400" />
                        WIND HOLD RISK
                      </span>
                    )}
                  </div>
                </div>

                {/* View Details Button */}
                <button
                  onClick={() => onSelectResort(resort)}
                  className="w-full mt-6 py-3 bg-gradient-to-r from-cyan-500 to-blue-500 hover:from-cyan-400 hover:to-blue-400 rounded-xl font-bold text-sm transition-all text-white shadow-md shadow-cyan-500/10 hover:shadow-cyan-400/20 flex items-center justify-center gap-1"
                >
                  View Details
                  <ChevronRightIcon className="w-4 h-4" />
                </button>
              </div>
            );
          }

          // Fallback loading
          return (
            <div key={resort.id} className="glass-card p-6 border border-white/10 flex items-center justify-center text-gray-400">
              <span className="text-sm">Initializing...</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface CompactRow {
  resort: Resort;
  weather: RiderConditions | null;
  score: number;
  error: string | null | undefined;
}

/**
 * One line per resort, for phones.
 *
 * The cards are a screen tall each on a phone, so a region of twelve took
 * twelve screens and the ranking (the point of the view) was invisible. Here
 * the whole ranking fits on about one screen; a tap opens the full forecast.
 */
function CompactList({
  rows,
  loading,
  onSelectResort,
  distances,
  units,
}: {
  rows: CompactRow[];
  loading: boolean;
  onSelectResort: (resort: Resort) => void;
  distances?: Record<string, number>;
  units: 'metric' | 'imperial';
}) {
  return (
    <ol className="glass-card divide-y divide-white/5 p-0 sm:hidden" aria-label="Resorts, ranked">
      {rows.map(({ resort, weather, score, error }, index) => {
        const subtitle =
          distances?.[resort.id] !== undefined
            ? `${formatDistance(distances[resort.id], units)} away`
            : resort.region;

        if (!weather) {
          return (
            <li key={resort.id}>
              <button
                onClick={() => onSelectResort(resort)}
                className="flex w-full items-center gap-3 px-4 py-3 text-left"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-white">
                    {resort.name}
                  </span>
                  <span className={`block text-xs ${error ? 'text-red-400' : 'text-gray-500'}`}>
                    {error ? 'Could not load the forecast' : loading ? 'Loading…' : subtitle}
                  </span>
                </span>
                {!error && loading && (
                  <span className="h-7 w-10 shrink-0 animate-pulse rounded-md bg-white/10" />
                )}
              </button>
            </li>
          );
        }

        const label = getRideScoreLabel(score);
        const flags = [
          weather.powderAlert && '❄️',
          weather.bluebirdDay && '☀️',
          weather.windHoldRisk && '💨',
        ].filter(Boolean);

        return (
          <li key={resort.id}>
            <button
              onClick={() => onSelectResort(resort)}
              className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-white/5"
            >
              <span className="w-4 shrink-0 text-xs font-semibold tabular-nums text-gray-500">
                {index + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-white">
                  {resort.name}
                </span>
                <span className="block truncate text-xs text-gray-400">
                  {subtitle} · {formatTemp(weather.currentTemp, units)}
                  {flags.length > 0 && ` · ${flags.join(' ')}`}
                </span>
              </span>
              <span
                className={`shrink-0 text-right text-sm font-semibold tabular-nums ${
                  weather.snow24h > 0 ? 'text-cyan-300' : 'text-gray-500'
                }`}
                title="Snow in the next 24 hours"
              >
                {formatSnow(weather.snow24h, units)}
              </span>
              <span
                className={`w-10 shrink-0 rounded-md border py-1 text-center text-sm font-bold tabular-nums ${label.bgColor} ${label.color} ${label.borderColor}`}
                title={label.label}
              >
                {score}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

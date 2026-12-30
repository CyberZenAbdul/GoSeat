import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Bookmark,
  BookmarkCheck,
  Calendar,
  ChevronDown,
  ChevronUp,
  Clock,
  Filter,
  Info,
  Search,
  Utensils,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDuration, QUOTAS, STATIONS } from '../shared/railwayData';
import type { QuotaCode, TrainCategory, TrainSearchResult, TravelClassCode, UserProfile } from '../shared/types';
import type { SearchParams } from './HomePage';
import { StationInput, getCachedStation } from './StationInput';

interface TrainSearchResultsProps {
  searchParams: SearchParams;
  onUpdateSearch: (params: SearchParams) => void;
  onSelectTrainClass: (train: TrainSearchResult, classCode: TravelClassCode, preferredCoach?: string) => void;
  user: UserProfile | null;
  onOpenAuth: () => void;
}

export const TrainSearchResults: React.FC<TrainSearchResultsProps> = ({
  searchParams,
  onUpdateSearch,
  onSelectTrainClass,
  user,
  onOpenAuth,
}) => {
  const [from, setFrom] = useState(searchParams.from);
  const [to, setTo] = useState(searchParams.to);
  const [date, setDate] = useState(searchParams.date);
  const [quota, setQuota] = useState<QuotaCode>(searchParams.quota);

  const [results, setResults] = useState<TrainSearchResult[]>([]);
  const [providerMode, setProviderMode] = useState<'sandbox' | 'authorized'>('sandbox');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters & sorting
  const [sortBy, setSortBy] = useState<'departure' | 'duration' | 'arrival' | 'fare'>('departure');
  const [selectedCategories, setSelectedCategories] = useState<TrainCategory[]>([]);
  const [selectedClassFilter, setSelectedClassFilter] = useState<TravelClassCode | 'ALL'>(
    searchParams.travelClass
  );
  const [departureWindow, setDepartureWindow] = useState<'ALL' | 'MORNING' | 'AFTERNOON' | 'EVENING' | 'NIGHT'>('ALL');
  const [pantryOnly, setPantryOnly] = useState(false);

  const [expandedRouteTrain, setExpandedRouteTrain] = useState<string | null>(null);
  const [savedRouteMsg, setSavedRouteMsg] = useState<string | null>(null);

  useEffect(() => {
    setFrom(searchParams.from);
    setTo(searchParams.to);
    setDate(searchParams.date);
    setQuota(searchParams.quota);
    setSelectedClassFilter(searchParams.travelClass);
  }, [searchParams]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .searchTrains({
        from: searchParams.from,
        to: searchParams.to,
        date: searchParams.date,
        travelClass: 'ALL',
        quota: searchParams.quota,
      })
      .then((res) => {
        if (!active) return;
        setResults(res.trains);
        setProviderMode(res.providerMode);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to fetch trains.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [searchParams]);

  const handleModifySearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (from === to) return;
    onUpdateSearch({
      ...searchParams,
      from,
      to,
      date,
      quota,
      travelClass: selectedClassFilter,
    });
  };

  const handleSaveFavouriteRoute = async () => {
    if (!user) {
      onOpenAuth();
      return;
    }
    try {
      await api.addFavouriteRoute({
        fromCode: searchParams.from,
        toCode: searchParams.to,
        preferredClass: selectedClassFilter === 'ALL' ? '3A' : selectedClassFilter,
      });
      setSavedRouteMsg('Saved to your Favourite Routes.');
    } catch (err) {
      setSavedRouteMsg(err instanceof Error ? err.message : 'Already in favourites.');
    }
  };

  const toggleCategory = (cat: TrainCategory) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const filteredAndSorted = useMemo(() => {
    const filtered = results.filter((train) => {
      if (selectedCategories.length > 0 && !selectedCategories.includes(train.category)) {
        return false;
      }
      if (pantryOnly && !train.pantryAvailable) {
        return false;
      }
      if (
        selectedClassFilter !== 'ALL' &&
        !train.classes.some((c) => c.classCode === selectedClassFilter)
      ) {
        return false;
      }
      if (departureWindow !== 'ALL') {
        const hour = Number(train.fromStation.departureTime.split(':')[0]);
        if (departureWindow === 'MORNING' && (hour < 6 || hour >= 12)) return false;
        if (departureWindow === 'AFTERNOON' && (hour < 12 || hour >= 18)) return false;
        if (departureWindow === 'EVENING' && (hour < 18 || hour >= 22)) return false;
        if (departureWindow === 'NIGHT' && hour >= 6 && hour < 22) return false;
      }
      return true;
    });

    const getMinutes = (hhmm: string) => {
      const [h, m] = hhmm.split(':').map(Number);
      return (h || 0) * 60 + (m || 0);
    };

    const getMinFare = (t: TrainSearchResult) =>
      Math.min(...t.classes.map((c) => c.baseFare + c.reservationCharge + c.superfastCharge));

    return [...filtered].sort((a, b) => {
      if (sortBy === 'duration') return a.durationMinutes - b.durationMinutes;
      if (sortBy === 'arrival') {
        return getMinutes(a.toStation.arrivalTime) - getMinutes(b.toStation.arrivalTime);
      }
      if (sortBy === 'fare') return getMinFare(a) - getMinFare(b);
      return getMinutes(a.fromStation.departureTime) - getMinutes(b.fromStation.departureTime);
    });
  }, [results, selectedCategories, pantryOnly, selectedClassFilter, departureWindow, sortBy]);

  const fromName =
    getCachedStation(searchParams.from)?.name ||
    STATIONS.find((s) => s.code === searchParams.from)?.name ||
    searchParams.from;
  const toName =
    getCachedStation(searchParams.to)?.name ||
    STATIONS.find((s) => s.code === searchParams.to)?.name ||
    searchParams.to;

  return (
    <div className="min-h-screen bg-[#F8FAFC] pb-16">
      {/* Compact Search Bar Strip */}
      <div className="bg-[#0B1F3A] text-white py-5 border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <form
            onSubmit={handleModifySearch}
            className="bg-white text-[#0B1F3A] rounded-xl p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
          >
            <div className="md:col-span-3">
              <StationInput label="From" value={from} onChange={setFrom} excludeCode={to} />
            </div>
            <div className="md:col-span-1 flex justify-center md:pb-1">
              <button
                type="button"
                onClick={() => {
                  setFrom(to);
                  setTo(from);
                }}
                aria-label="Swap stations"
                className="p-2.5 rounded-lg border border-slate-300 text-slate-600 hover:border-[#EA580C] hover:text-[#EA580C] cursor-pointer"
              >
                <ArrowLeftRight className="w-4 h-4" />
              </button>
            </div>
            <div className="md:col-span-3">
              <StationInput label="To" value={to} onChange={setTo} excludeCode={from} />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">Date</label>
              <div className="relative">
                <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full pl-9 pr-2.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                />
              </div>
            </div>
            <div className="md:col-span-1">
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">Quota</label>
              <select
                value={quota}
                onChange={(e) => setQuota(e.target.value as QuotaCode)}
                className="w-full px-2 py-2.5 text-xs font-mono font-semibold border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
              >
                {QUOTAS.map((q) => (
                  <option key={q.code} value={q.code}>
                    {q.code}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <button
                type="submit"
                className="w-full py-2.5 px-4 bg-[#EA580C] hover:bg-[#C2410C] text-white text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Search className="w-4 h-4" />
                Modify
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Results Header & Transparent Provider Notice */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-200">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#0B1F3A]">
              {fromName} ({searchParams.from}) to {toName} ({searchParams.to})
            </h1>
            <p className="text-xs text-slate-600 mt-1 flex flex-wrap items-center gap-2 tabular-nums">
              <span>{filteredAndSorted.length} train{filteredAndSorted.length === 1 ? '' : 's'} found</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{searchParams.date}</span>
              <span aria-hidden="true">·</span>
              <span>Quota: {searchParams.quota}</span>
              <span aria-hidden="true">·</span>
              <span>
                {providerMode === 'authorized'
                  ? 'Authorized IRCTC Inventory'
                  : 'Sandbox Schedule & Reservation Inventory'}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleSaveFavouriteRoute}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0B1F3A] bg-white border border-slate-300 hover:border-[#0B1F3A] rounded-lg cursor-pointer"
            >
              {savedRouteMsg ? (
                <BookmarkCheck className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Bookmark className="w-3.5 h-3.5" />
              )}
              {savedRouteMsg ? 'Route Saved' : 'Save Route'}
            </button>

            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg text-xs">
              {(
                [
                  ['departure', 'Departure'],
                  ['duration', 'Fastest'],
                  ['arrival', 'Arrival'],
                  ['fare', 'Lowest Fare'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSortBy(key)}
                  className={`px-3 py-1.5 rounded-md font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    sortBy === key ? 'bg-white text-[#0B1F3A] shadow-xs' : 'text-slate-600 hover:text-[#0B1F3A]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Main Split: Filters Sidebar + Train List */}
        <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Filters Panel */}
          <aside className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-5 space-y-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-[#0B1F3A]">
                <Filter className="w-4 h-4 text-[#EA580C]" />
                Refine Results
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedCategories([]);
                  setSelectedClassFilter('ALL');
                  setDepartureWindow('ALL');
                  setPantryOnly(false);
                }}
                className="text-xs font-semibold text-[#EA580C] hover:underline cursor-pointer"
              >
                Reset
              </button>
            </div>

            <div>
              <div className="text-xs font-semibold text-slate-700 mb-2">Travel Class</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(['ALL', '1A', '2A', '3A', '3E', 'SL', 'CC', 'EC', '2S'] as const).map((cls) => (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => setSelectedClassFilter(cls)}
                    className={`py-1.5 text-xs font-mono font-semibold rounded-md border transition-colors cursor-pointer ${
                      selectedClassFilter === cls
                        ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                    }`}
                  >
                    {cls === 'ALL' ? 'All' : cls}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-xs font-semibold text-slate-700 mb-2">Departure Window</div>
              <div className="space-y-1.5">
                {(
                  [
                    ['ALL', 'Any time'],
                    ['MORNING', 'Morning (06:00 – 12:00)'],
                    ['AFTERNOON', 'Afternoon (12:00 – 18:00)'],
                    ['EVENING', 'Evening (18:00 – 22:00)'],
                    ['NIGHT', 'Night (22:00 – 06:00)'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setDepartureWindow(key)}
                    className={`w-full text-left px-3 py-2 text-xs rounded-lg border transition-colors cursor-pointer ${
                      departureWindow === key
                        ? 'bg-slate-100 border-[#0B1F3A] text-[#0B1F3A] font-semibold'
                        : 'border-transparent text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-xs font-semibold text-slate-700 mb-2">Train Type</div>
              <div className="space-y-2">
                {(['Vande Bharat', 'Rajdhani', 'Shatabdi', 'Duronto', 'Superfast', 'Mail / Express'] as TrainCategory[]).map(
                  (cat) => (
                    <label key={cat} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedCategories.includes(cat)}
                        onChange={() => toggleCategory(cat)}
                        className="rounded border-slate-300 text-[#EA580C] focus:ring-[#EA580C]"
                      />
                      <span>{cat}</span>
                    </label>
                  )
                )}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pantryOnly}
                  onChange={(e) => setPantryOnly(e.target.checked)}
                  className="rounded border-slate-300 text-[#EA580C] focus:ring-[#EA580C]"
                />
                <span>Pantry / Onboard Catering Only</span>
              </label>
            </div>
          </aside>

          {/* Train Cards */}
          <div className="lg:col-span-9 space-y-4">
            {providerMode === 'sandbox' && (
              <div className="px-4 py-3 rounded-xl bg-slate-100 border border-slate-200 flex items-start gap-2.5 text-xs text-slate-700">
                <Info className="w-4 h-4 text-[#0B1F3A] shrink-0 mt-0.5" />
                <span>
                  Displaying GoSeat Sandbox Railway Inventory. Click any travel class card below to open the interactive coach layout and choose berths.
                </span>
              </div>
            )}

            {loading ? (
              <div className="space-y-4">
                {[1, 2, 3].map((idx) => (
                  <div key={idx} className="bg-white border border-slate-200 rounded-xl p-6 animate-pulse space-y-4">
                    <div className="h-5 w-1/3 bg-slate-200 rounded" />
                    <div className="h-12 w-full bg-slate-100 rounded" />
                    <div className="grid grid-cols-4 gap-3">
                      <div className="h-20 bg-slate-100 rounded-lg" />
                      <div className="h-20 bg-slate-100 rounded-lg" />
                      <div className="h-20 bg-slate-100 rounded-lg" />
                      <div className="h-20 bg-slate-100 rounded-lg" />
                    </div>
                  </div>
                ))}
              </div>
            ) : error ? (
              <div className="bg-white border border-red-200 rounded-xl p-6 text-sm text-red-700">
                {error}
              </div>
            ) : filteredAndSorted.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
                <h3 className="font-display text-lg font-bold text-[#0B1F3A]">
                  No direct trains found for {searchParams.from} → {searchParams.to}
                </h3>
                <p className="text-sm text-slate-600 max-w-md mx-auto">
                  Try clearing your active filters or search major Indian corridors like NDLS → MMCT, NDLS → HWH, MAS → SBC, CSMT → MAO, or CSMT → PUNE.
                </p>
                <div className="pt-2 flex flex-wrap justify-center gap-2">
                  {[
                    ['NDLS', 'MMCT'],
                    ['NDLS', 'HWH'],
                    ['MAS', 'SBC'],
                    ['CSMT', 'MAO'],
                    ['SBC', 'NDLS'],
                  ].map(([f, t]) => (
                    <button
                      key={`${f}-${t}`}
                      type="button"
                      onClick={() =>
                        onUpdateSearch({ ...searchParams, from: f, to: t, travelClass: 'ALL' })
                      }
                      className="px-3.5 py-2 text-xs font-mono font-semibold bg-slate-100 hover:bg-[#0B1F3A] hover:text-white rounded-lg transition-colors cursor-pointer"
                    >
                      {f} → {t}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              filteredAndSorted.map((train) => {
                const isExpanded = expandedRouteTrain === train.trainNumber;
                const bookableCoaches = train.coachComposition.filter((c) => c.bookable);

                return (
                  <article
                    key={train.trainNumber}
                    className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                  >
                    <div className="p-5 sm:p-6">
                      {/* Header Row */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100">
                        <div>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                            <span className="font-mono font-bold text-[#0B1F3A] text-sm">
                              {train.trainNumber}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-slate-700">{train.category}</span>
                            <span aria-hidden="true">·</span>
                            <span>{train.zone} Zone</span>
                            {train.pantryAvailable && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 text-slate-600">
                                  <Utensils className="w-3 h-3" /> Pantry
                                </span>
                              </>
                            )}
                          </div>
                          <h2 className="font-display text-lg font-bold text-[#0B1F3A] mt-0.5">
                            {train.trainName}
                          </h2>
                        </div>

                        <div className="flex items-center gap-3 text-xs">
                          <div className="font-mono text-slate-500">
                            Runs:{' '}
                            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                              <span
                                key={d}
                                className={`mx-0.5 ${
                                  train.runningDays.includes(d)
                                    ? 'font-bold text-[#0B1F3A]'
                                    : 'text-slate-300'
                                }`}
                              >
                                {d[0]}
                              </span>
                            ))}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedRouteTrain(isExpanded ? null : train.trainNumber)
                            }
                            className="inline-flex items-center gap-1 font-semibold text-[#EA580C] hover:text-[#C2410C] cursor-pointer whitespace-nowrap"
                          >
                            Route ({train.stopsBetween.length} stops)
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      {/* Timing & Route Bar */}
                      <div className="py-4 grid grid-cols-12 gap-4 items-center">
                        <div className="col-span-4">
                          <div className="font-mono text-xl font-bold text-[#0B1F3A] tabular-nums">
                            {train.fromStation.departureTime}
                          </div>
                          <div className="text-xs font-semibold text-slate-700 mt-0.5 truncate">
                            {train.fromStation.stationName} ({train.fromStation.stationCode})
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            Platform {train.fromStation.platform} · Day {train.fromStation.day}
                          </div>
                        </div>

                        <div className="col-span-4 text-center">
                          <div className="inline-flex items-center gap-1 text-xs font-mono font-semibold text-slate-600 tabular-nums">
                            <Clock className="w-3.5 h-3.5 text-slate-400" />
                            {formatDuration(train.durationMinutes)}
                          </div>
                          <div className="my-1.5 flex items-center gap-1">
                            <div className="h-px flex-1 bg-slate-300" />
                            <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                              {train.distanceKm} km
                            </span>
                            <div className="h-px flex-1 bg-slate-300" />
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {Math.max(0, train.stopsBetween.length - 2)} intermediate halts
                          </div>
                        </div>

                        <div className="col-span-4 text-right">
                          <div className="font-mono text-xl font-bold text-[#0B1F3A] tabular-nums">
                            {train.toStation.arrivalTime}
                          </div>
                          <div className="text-xs font-semibold text-slate-700 mt-0.5 truncate">
                            {train.toStation.stationName} ({train.toStation.stationCode})
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            Platform {train.toStation.platform} · Day {train.toStation.day}
                          </div>
                        </div>
                      </div>

                      {/* Class & Availability Matrix */}
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5 pt-2">
                        {train.classes.map((cls) => {
                          const displayFare =
                            cls.baseFare +
                            cls.reservationCharge +
                            cls.superfastCharge +
                            cls.cateringCharge;
                          const isAvailable = cls.availableCount > 0;
                          const firstCoachForClass = bookableCoaches.find(
                            (c) => c.classCode === cls.classCode
                          )?.code;

                          return (
                            <button
                              key={cls.classCode}
                              type="button"
                              onClick={() =>
                                onSelectTrainClass(train, cls.classCode, firstCoachForClass)
                              }
                              className="group text-left p-3 rounded-xl border border-slate-200 hover:border-[#EA580C] hover:bg-[#FFF7ED]/60 transition-colors cursor-pointer"
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-mono text-sm font-bold text-[#0B1F3A]">
                                  {cls.classCode}
                                </span>
                                <span className="font-mono text-sm font-bold text-[#0B1F3A] tabular-nums">
                                  ₹{displayFare}
                                </span>
                              </div>
                              <div
                                className={`mt-1.5 text-xs font-mono font-semibold tabular-nums ${
                                  isAvailable ? 'text-emerald-700' : 'text-amber-700'
                                }`}
                              >
                                {cls.availabilityLabel}
                              </div>
                              <div className="mt-2 text-[11px] font-semibold text-[#EA580C] group-hover:underline">
                                Select Coach &amp; Seat →
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {/* Quick Coach Consist Summary */}
                      <div className="mt-4 pt-3 border-t border-slate-100 flex items-center gap-2 overflow-x-auto coach-scroll text-[11px] text-slate-500">
                        <span className="font-semibold text-slate-600 shrink-0">Coaches:</span>
                        {train.coachComposition.map((c, idx) => (
                          <button
                            key={`${c.code}-${idx}`}
                            type="button"
                            disabled={!c.bookable}
                            onClick={() => {
                              if (c.bookable) {
                                onSelectTrainClass(
                                  train,
                                  c.classCode as TravelClassCode,
                                  c.code
                                );
                              }
                            }}
                            className={`px-2 py-0.5 rounded font-mono shrink-0 transition-colors ${
                              c.bookable
                                ? 'bg-slate-100 text-[#0B1F3A] hover:bg-[#EA580C] hover:text-white cursor-pointer'
                                : 'bg-slate-50 text-slate-400 cursor-default'
                            }`}
                          >
                            {c.code}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Expandable Intermediate Stations Route Table */}
                    {isExpanded && (
                      <div className="bg-slate-50 border-t border-slate-200 px-5 sm:px-6 py-4">
                        <div className="text-xs font-bold text-[#0B1F3A] mb-3">
                          Intermediate Stations &amp; Schedule ({train.fromStation.stationCode} →{' '}
                          {train.toStation.stationCode})
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs text-left">
                            <thead>
                              <tr className="text-slate-500 border-b border-slate-200">
                                <th className="py-2 pr-4 font-semibold">Station</th>
                                <th className="py-2 px-3 font-semibold">Arrives</th>
                                <th className="py-2 px-3 font-semibold">Departs</th>
                                <th className="py-2 px-3 font-semibold">Halt</th>
                                <th className="py-2 px-3 font-semibold text-right">Distance</th>
                                <th className="py-2 pl-3 font-semibold text-right">Platform</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200/70 font-mono tabular-nums">
                              {train.stopsBetween.map((stop) => (
                                <tr key={stop.stationCode} className="text-slate-700">
                                  <td className="py-2 pr-4 font-sans font-medium text-[#0B1F3A]">
                                    {stop.stationName}{' '}
                                    <span className="font-mono text-slate-500">({stop.stationCode})</span>
                                  </td>
                                  <td className="py-2 px-3">{stop.arrivalTime}</td>
                                  <td className="py-2 px-3">{stop.departureTime}</td>
                                  <td className="py-2 px-3 font-sans">
                                    {stop.haltMinutes > 0 ? `${stop.haltMinutes} min` : '—'}
                                  </td>
                                  <td className="py-2 px-3 text-right">{stop.distanceKm} km</td>
                                  <td className="py-2 pl-3 text-right">PF {stop.platform}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

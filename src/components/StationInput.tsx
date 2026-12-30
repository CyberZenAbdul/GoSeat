import React, { useCallback, useEffect, useRef, useState } from 'react';
import { List, Loader2, MapPin, Search } from 'lucide-react';
import { api } from '../lib/api';
import { STATIONS } from '../shared/railwayData';
import type { Station } from '../shared/types';
import { AllStationsModal } from './AllStationsModal';

// Lightweight client-side station metadata cache so selected station names render immediately
const stationCache = new Map<string, Station>(STATIONS.map((s) => [s.code, s]));

export function getCachedStation(code: string): Station | undefined {
  return stationCache.get(code.toUpperCase());
}

interface StationInputProps {
  label: string;
  value: string;
  onChange: (code: string) => void;
  placeholder?: string;
  excludeCode?: string;
}

const PAGE_SIZE = 50;

export const StationInput: React.FC<StationInputProps> = ({
  label,
  value,
  onChange,
  placeholder = 'Search any station, city, state or code',
  excludeCode,
}) => {
  const [selectedStation, setSelectedStation] = useState<Station | undefined>(() =>
    getCachedStation(value)
  );
  const [query, setQuery] = useState(() => {
    const st = getCachedStation(value);
    return st ? `${st.name} (${st.code})` : value;
  });
  const [open, setOpen] = useState(false);
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const [results, setResults] = useState<Station[]>(() =>
    STATIONS.filter((s) => s.code !== excludeCode)
  );
  const [totalMatches, setTotalMatches] = useState<number>(STATIONS.length);
  const [totalDirectory, setTotalDirectory] = useState<number>(8863);
  const [hasMore, setHasMore] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(false);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [highlightedIdx, setHighlightedIdx] = useState<number>(-1);

  const containerRef = useRef<HTMLDivElement>(null);
  const requestIdRef = useRef(0);
  const isTypingQueryRef = useRef(false);

  // Sync display value whenever parent updates `value`
  useEffect(() => {
    const cached = getCachedStation(value);
    if (cached) {
      setSelectedStation(cached);
      if (!open) setQuery(`${cached.name} (${cached.code})`);
      return;
    }
    if (value) {
      api
        .getStationByCode(value)
        .then((res) => {
          stationCache.set(res.station.code, res.station);
          setSelectedStation(res.station);
          if (!open) setQuery(`${res.station.name} (${res.station.code})`);
        })
        .catch(() => {
          if (!open) setQuery(value);
        });
    } else if (!open) {
      setSelectedStation(undefined);
      setQuery('');
    }
  }, [value, open]);

  // Outside click closes dropdown & restores selected station display text
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        isTypingQueryRef.current = false;
        const st = getCachedStation(value);
        setQuery(st ? `${st.name} (${st.code})` : value);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [value]);

  const fetchStationsPage = useCallback(
    async (searchText: string, offset: number, append: boolean) => {
      const reqId = ++requestIdRef.current;
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      try {
        const res = await api.getStations({
          q: searchText.trim(),
          exclude: excludeCode,
          limit: PAGE_SIZE,
          offset,
        });
        if (reqId !== requestIdRef.current) return;
        for (const s of res.stations) {
          stationCache.set(s.code, s);
        }
        setResults((prev) => (append ? [...prev, ...res.stations] : res.stations));
        setTotalMatches(res.total);
        setTotalDirectory(res.totalDirectory);
        setHasMore(res.hasMore);
        if (!append) setHighlightedIdx(res.stations.length > 0 ? 0 : -1);
      } catch {
        // Keep previously cached stations on transient network failure
      } finally {
        if (reqId === requestIdRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [excludeCode]
  );

  // Debounced server-side query across all Indian Railways stations
  useEffect(() => {
    if (!open) return;
    const effectiveQuery = isTypingQueryRef.current ? query : '';
    const timer = window.setTimeout(() => {
      fetchStationsPage(effectiveQuery, 0, false);
    }, effectiveQuery ? 120 : 0);
    return () => window.clearTimeout(timer);
  }, [open, query, excludeCode, fetchStationsPage]);

  const handleSelectStation = (station: Station) => {
    stationCache.set(station.code, station);
    setSelectedStation(station);
    isTypingQueryRef.current = false;
    onChange(station.code);
    setQuery(`${station.name} (${station.code})`);
    setOpen(false);
    setHighlightedIdx(-1);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open) {
      if (e.key === 'ArrowDown') {
        setOpen(true);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIdx((prev) => Math.min(results.length - 1, prev + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIdx((prev) => Math.max(0, prev - 1));
    } else if (e.key === 'Enter' && highlightedIdx >= 0 && results[highlightedIdx]) {
      e.preventDefault();
      handleSelectStation(results[highlightedIdx]);
    } else if (e.key === 'Escape') {
      setOpen(false);
      isTypingQueryRef.current = false;
      const st = getCachedStation(value);
      setQuery(st ? `${st.name} (${st.code})` : value);
    }
  };

  const activeSearchTerm = isTypingQueryRef.current ? query.trim() : '';

  return (
    <div ref={containerRef} className="relative">
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <label className="block text-xs font-semibold text-slate-600">{label}</label>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setDirectoryOpen(true);
          }}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#EA580C] hover:text-[#C2410C] hover:underline cursor-pointer"
        >
          <List className="w-3 h-3" />
          All {totalDirectory.toLocaleString('en-IN')}
        </button>
      </div>

      <div className="relative">
        <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={query}
          onFocus={() => {
            setOpen(true);
            isTypingQueryRef.current = false;
            if (selectedStation && query === `${selectedStation.name} (${selectedStation.code})`) {
              setQuery('');
            }
          }}
          onChange={(e) => {
            isTypingQueryRef.current = true;
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          aria-label={label}
          autoComplete="off"
          className="w-full pl-9 pr-8 py-2.5 text-sm font-medium text-[#0B1F3A] bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C] focus:ring-2 focus:ring-[#EA580C]/20 transition-colors"
        />
        {loading && open ? (
          <Loader2 className="w-3.5 h-3.5 text-slate-400 animate-spin absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        ) : (
          <Search className="w-3.5 h-3.5 text-slate-300 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        )}
      </div>

      {open && (
        <div className="absolute z-40 mt-1.5 w-full min-w-[290px] sm:min-w-[350px] bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
          <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-500">
            <span className="truncate">
              {activeSearchTerm
                ? `${totalMatches.toLocaleString('en-IN')} match${totalMatches === 1 ? '' : 'es'} for "${activeSearchTerm}"`
                : `All ${totalDirectory.toLocaleString('en-IN')} stations · Active hubs first`}
            </span>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                setOpen(false);
                setDirectoryOpen(true);
              }}
              className="font-semibold text-[#EA580C] hover:underline shrink-0 cursor-pointer"
            >
              Browse A–Z
            </button>
          </div>

          {results.length === 0 && !loading ? (
            <div className="px-4 py-5 text-center text-xs text-slate-500 space-y-2">
              <div>No matching Indian Railways station found for &ldquo;{query}&rdquo;.</div>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setOpen(false);
                  setDirectoryOpen(true);
                }}
                className="font-semibold text-[#EA580C] hover:underline cursor-pointer"
              >
                Open full A–Z directory ({totalDirectory.toLocaleString('en-IN')} stations)
              </button>
            </div>
          ) : (
            <ul
              className="max-h-72 overflow-y-auto divide-y divide-slate-100"
              onScroll={(e) => {
                if (!hasMore || loadingMore || loading) return;
                const el = e.currentTarget;
                if (el.scrollHeight - el.scrollTop - el.clientHeight < 48) {
                  fetchStationsPage(activeSearchTerm, results.length, true);
                }
              }}
            >
              {results.map((station, idx) => {
                const subParts = [
                  station.city && station.city !== station.name ? station.city : '',
                  station.state,
                  station.zone && station.zone !== 'Indian Railways' ? station.zone : '',
                ].filter(Boolean);
                return (
                  <li key={station.code}>
                    <button
                      type="button"
                      onMouseEnter={() => setHighlightedIdx(idx)}
                      onClick={() => handleSelectStation(station)}
                      className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        idx === highlightedIdx ? 'bg-[#FFF7ED]' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#0B1F3A] truncate">
                          {station.name}
                        </div>
                        <div className="text-xs text-slate-500 truncate">
                          {subParts.length > 0 ? subParts.join(' · ') : 'Indian Railways'}
                          {typeof station.trainCount === 'number' && station.trainCount > 0
                            ? ` · ${station.trainCount} trains`
                            : ' · Local halt'}
                        </div>
                      </div>
                      <span className="font-mono text-xs font-bold text-[#0B1F3A] bg-slate-100 px-2 py-0.5 rounded shrink-0">
                        {station.code}
                      </span>
                    </button>
                  </li>
                );
              })}

              {hasMore && (
                <li className="p-2 bg-slate-50 flex items-center gap-2">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() =>
                      fetchStationsPage(activeSearchTerm, results.length, true)
                    }
                    className="flex-1 py-2 px-3 rounded-lg border border-slate-200 bg-white hover:border-[#EA580C] hover:text-[#EA580C] text-xs font-semibold text-[#0B1F3A] transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {loadingMore
                      ? 'Loading more...'
                      : `Load more (${results.length.toLocaleString('en-IN')} / ${totalMatches.toLocaleString('en-IN')})`}
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setOpen(false);
                      setDirectoryOpen(true);
                    }}
                    className="py-2 px-3 rounded-lg bg-[#0B1F3A] hover:bg-[#132B4C] text-white text-xs font-semibold shrink-0 cursor-pointer"
                  >
                    A–Z
                  </button>
                </li>
              )}
            </ul>
          )}
        </div>
      )}

      <AllStationsModal
        open={directoryOpen}
        label={label}
        excludeCode={excludeCode}
        selectedCode={value}
        onSelect={handleSelectStation}
        onClose={() => setDirectoryOpen(false)}
      />
    </div>
  );
};

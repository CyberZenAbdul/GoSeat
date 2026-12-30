import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, MapPin, Search, Train, X } from 'lucide-react';
import { api } from '../lib/api';
import type { Station } from '../shared/types';

interface AllStationsModalProps {
  open: boolean;
  label: string;
  excludeCode?: string;
  selectedCode?: string;
  onSelect: (station: Station) => void;
  onClose: () => void;
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const PAGE_SIZE = 80;

export const AllStationsModal: React.FC<AllStationsModalProps> = ({
  open,
  label,
  excludeCode,
  selectedCode,
  onSelect,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [letter, setLetter] = useState<string>('');
  const [onlyWithTrains, setOnlyWithTrains] = useState(false);
  const [stations, setStations] = useState<Station[]>([]);
  const [total, setTotal] = useState(0);
  const [totalDirectory, setTotalDirectory] = useState(8863);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const reqIdRef = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const loadStations = useCallback(
    async (offset: number, append: boolean) => {
      const id = ++reqIdRef.current;
      if (append) setLoadingMore(true);
      else setLoading(true);
      try {
        const res = await api.getStations({
          q: query.trim(),
          exclude: excludeCode,
          letter: letter || undefined,
          onlyWithTrains,
          limit: PAGE_SIZE,
          offset,
        });
        if (id !== reqIdRef.current) return;
        setStations((prev) => (append ? [...prev, ...res.stations] : res.stations));
        setTotal(res.total);
        setTotalDirectory(res.totalDirectory);
        setHasMore(res.hasMore);
      } catch {
        // Keep current list on transient failure
      } finally {
        if (id === reqIdRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [query, excludeCode, letter, onlyWithTrains]
  );

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => {
      loadStations(0, false);
    }, query ? 140 : 0);
    return () => window.clearTimeout(t);
  }, [open, query, letter, onlyWithTrains, loadStations]);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0B1F3A]/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`All India Stations Directory for ${label}`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[88vh] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#0B1F3A] text-white px-5 py-4 flex items-center justify-between gap-4 shrink-0">
          <div>
            <div className="flex items-center gap-2 text-xs text-orange-300 font-semibold">
              <MapPin className="w-3.5 h-3.5" />
              Select {label} Station
            </div>
            <h2 className="font-display text-lg sm:text-xl font-bold mt-0.5">
              All {totalDirectory.toLocaleString('en-IN')} Indian Railway Stations
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close station directory"
            className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search & Filter Bar */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-slate-50 space-y-3 shrink-0">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search station name, code (NDLS, MMCT, SC, CBE, RJY), city, or state..."
                className="w-full pl-9 pr-9 py-2.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#EA580C] focus:ring-2 focus:ring-[#EA580C]/20"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-xl p-1 shrink-0">
              <button
                type="button"
                onClick={() => setOnlyWithTrains(false)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  !onlyWithTrains ? 'bg-[#0B1F3A] text-white' : 'text-slate-600 hover:text-[#0B1F3A]'
                }`}
              >
                All {totalDirectory.toLocaleString('en-IN')}
              </button>
              <button
                type="button"
                onClick={() => setOnlyWithTrains(true)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  onlyWithTrains ? 'bg-[#EA580C] text-white' : 'text-slate-600 hover:text-[#0B1F3A]'
                }`}
              >
                With Express Trains
              </button>
            </div>
          </div>

          {/* A–Z Alphabet Filter Strip */}
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setLetter('')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-bold shrink-0 transition-colors cursor-pointer ${
                letter === ''
                  ? 'bg-[#EA580C] text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:border-[#0B1F3A]'
              }`}
            >
              ALL
            </button>
            {LETTERS.map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setLetter(letter === l ? '' : l)}
                className={`w-7 h-7 rounded-md text-[11px] font-mono font-bold shrink-0 transition-colors cursor-pointer ${
                  letter === l
                    ? 'bg-[#0B1F3A] text-white'
                    : 'bg-white border border-slate-200 text-slate-600 hover:border-[#EA580C] hover:text-[#EA580C]'
                }`}
              >
                {l}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span>
              Showing <strong className="text-[#0B1F3A] tabular-nums">{stations.length.toLocaleString('en-IN')}</strong> of{' '}
              <strong className="text-[#0B1F3A] tabular-nums">{total.toLocaleString('en-IN')}</strong>{' '}
              matching stations{letter ? ` starting with "${letter}"` : ''}
            </span>
            <span className="hidden sm:inline">Scroll down to load every station</span>
          </div>
        </div>

        {/* Station Grid / List */}
        <div
          className="flex-1 overflow-y-auto bg-white"
          onScroll={(e) => {
            if (!hasMore || loadingMore || loading) return;
            const el = e.currentTarget;
            if (el.scrollHeight - el.scrollTop - el.clientHeight < 120) {
              loadStations(stations.length, true);
            }
          }}
        >
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-slate-500 text-xs">
              <Loader2 className="w-6 h-6 animate-spin text-[#EA580C]" />
              Loading Indian Railways stations...
            </div>
          ) : stations.length === 0 ? (
            <div className="py-16 text-center text-sm text-slate-500 px-4">
              No stations match your filter. Try clearing the letter or search query.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:gap-px bg-slate-100">
              {stations.map((st) => {
                const isSelected = selectedCode && st.code === selectedCode.toUpperCase();
                const sub = [
                  st.city && st.city !== st.name ? st.city : '',
                  st.state,
                  st.zone && st.zone !== 'Indian Railways' ? st.zone : '',
                ]
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <button
                    key={st.code}
                    type="button"
                    onClick={() => {
                      onSelect(st);
                      onClose();
                    }}
                    className={`w-full text-left px-4 py-3 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      isSelected ? 'bg-[#FFF7ED]' : 'bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-[#0B1F3A] truncate">
                          {st.name}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 truncate mt-0.5">
                        {sub || 'Indian Railways'}
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 text-[11px]">
                        {(st.trainCount || 0) > 0 ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                            <Train className="w-3 h-3" />
                            {st.trainCount} train{st.trainCount === 1 ? '' : 's'}
                          </span>
                        ) : (
                          <span className="text-slate-400">Local / Passenger halt</span>
                        )}
                      </div>
                    </div>
                    <span className="font-mono text-xs font-bold text-[#0B1F3A] bg-slate-100 px-2.5 py-1 rounded-md shrink-0">
                      {st.code}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {hasMore && !loading && (
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex justify-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => loadStations(stations.length, true)}
                className="px-5 py-2 rounded-xl border border-slate-300 bg-white hover:border-[#EA580C] hover:text-[#EA580C] text-xs font-semibold text-[#0B1F3A] transition-colors cursor-pointer disabled:opacity-60"
              >
                {loadingMore
                  ? 'Loading more stations...'
                  : `Load more stations (${(total - stations.length).toLocaleString('en-IN')} remaining)`}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Calendar,
  Compass,
  FileSearch,
  Headphones,
  Layers,
  Search,
  ShieldCheck,
  TrainFront,
} from 'lucide-react';
import { api } from '../lib/api';
import { TRAIN_MEDIA } from '../lib/media';
import { QUOTAS } from '../shared/railwayData';
import type { Announcement, QuotaCode, Train, TravelClassCode } from '../shared/types';
import type { ActivePage } from './Navbar';
import { StationInput } from './StationInput';

export interface SearchParams {
  from: string;
  to: string;
  date: string;
  returnDate: string;
  travelClass: TravelClassCode | 'ALL';
  quota: QuotaCode;
}

interface HomePageProps {
  initialSearch: SearchParams;
  onSearch: (params: SearchParams) => void;
  onQuickPnr: (pnr: string) => void;
  onQuickLiveTrain: (trainNumber: string) => void;
  onInspectTrainCoach: (train: Train, classCode: TravelClassCode) => void;
  onNavigate: (page: ActivePage) => void;
}

export const HomePage: React.FC<HomePageProps> = ({
  initialSearch,
  onSearch,
  onQuickPnr,
  onQuickLiveTrain,
  onInspectTrainCoach,
  onNavigate,
}) => {
  const [from, setFrom] = useState(initialSearch.from);
  const [to, setTo] = useState(initialSearch.to);
  const [date, setDate] = useState(initialSearch.date);
  const [includeReturn, setIncludeReturn] = useState(Boolean(initialSearch.returnDate));
  const [returnDate, setReturnDate] = useState(initialSearch.returnDate);
  const [travelClass, setTravelClass] = useState<TravelClassCode | 'ALL'>(initialSearch.travelClass);
  const [quota, setQuota] = useState<QuotaCode>(initialSearch.quota);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [pnrInput, setPnrInput] = useState('');
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [popularRoutes, setPopularRoutes] = useState<
    Array<{
      fromCode: string;
      fromName: string;
      toCode: string;
      toName: string;
      durationHint: string;
      startingFare: number;
      dailyTrains: number;
      preferredClass: TravelClassCode;
    }>
  >([]);
  const [popularTrains, setPopularTrains] = useState<Train[]>([]);

  useEffect(() => {
    Promise.all([api.getHomeBootstrap(), api.getTrains()])
      .then(([boot, trainRes]) => {
        setAnnouncements(boot.announcements);
        setPopularRoutes(boot.popularRoutes);
        setPopularTrains(trainRes.trains.filter((t) => t.popular).slice(0, 4));
      })
      .catch(() => {
        // Handled gracefully
      });
  }, []);

  const handleSwap = () => {
    setFrom(to);
    setTo(from);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!from || !to) {
      setSearchError('Please select both origin and destination stations.');
      return;
    }
    if (from === to) {
      setSearchError('Origin and destination stations cannot be the same.');
      return;
    }
    setSearchError(null);
    onSearch({
      from,
      to,
      date,
      returnDate: includeReturn ? returnDate : '',
      travelClass,
      quota,
    });
  };

  const handlePnrSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pnrInput.replace(/\D/g, '');
    if (cleaned.length > 0) {
      onQuickPnr(cleaned);
    } else {
      onNavigate('pnr-live');
    }
  };

  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <div className="min-h-screen bg-[#F8FAFC]">
      {/* Hero Section with Full-Bleed Railway Viaduct Photography */}
      <section className="relative bg-[#0B1F3A] text-white overflow-hidden">
        <div className="absolute inset-0">
          <img
            src={TRAIN_MEDIA.hero}
            alt="Modern Indian express train crossing an architectural viaduct at sunrise"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-center opacity-55"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#061326]/85 via-[#0B1F3A]/75 to-[#0B1F3A]/95" />
        </div>

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 pt-12 pb-16 lg:pt-16 lg:pb-20">
          <div className="max-w-2xl mb-8">
            <p className="text-xs font-medium text-slate-300 tracking-wide mb-3">
              Indian Railway Reservations · Interactive Coach Layouts · Authorized IRCTC Interface
            </p>
            <h1
              className="font-display font-bold tracking-tight text-white leading-[1.08]"
              style={{ fontSize: 'clamp(2.25rem, 4.2vw, 3.6rem)', textWrap: 'balance' }}
            >
              Your Journey, Your Seat.
            </h1>
            <p className="mt-4 text-base text-slate-200 leading-relaxed max-w-xl">
              Search trains across India, visually inspect authentic coach and berth layouts before you book, and manage tickets with transparent railway rules.
            </p>
          </div>

          {/* Primary Train Search Form Card */}
          <form
            onSubmit={handleSubmit}
            className="bg-white text-[#0B1F3A] rounded-2xl border border-slate-200/90 shadow-xl p-5 sm:p-6"
          >
            {searchError && (
              <div className="mb-4 px-3.5 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700">
                {searchError}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
              <div className="md:col-span-3">
                <StationInput
                  label="From Station"
                  value={from}
                  onChange={setFrom}
                  excludeCode={to}
                  placeholder="e.g. New Delhi (NDLS)"
                />
              </div>

              <div className="md:col-span-1 flex justify-center md:pb-1">
                <button
                  type="button"
                  onClick={handleSwap}
                  title="Swap origin and destination"
                  aria-label="Swap origin and destination"
                  className="p-2.5 rounded-lg border border-slate-300 text-slate-600 hover:text-[#EA580C] hover:border-[#EA580C] transition-colors cursor-pointer"
                >
                  <ArrowLeftRight className="w-4 h-4" />
                </button>
              </div>

              <div className="md:col-span-3">
                <StationInput
                  label="To Station"
                  value={to}
                  onChange={setTo}
                  excludeCode={from}
                  placeholder="e.g. Mumbai Central (MMCT)"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Journey Date
                </label>
                <div className="relative">
                  <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="date"
                    min={todayIso}
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full pl-9 pr-3 py-2.5 text-sm font-mono text-[#0B1F3A] bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C] focus:ring-2 focus:ring-[#EA580C]/20"
                  />
                </div>
              </div>

              <div className="md:col-span-3">
                <button
                  type="submit"
                  className="w-full py-2.5 px-5 bg-[#EA580C] hover:bg-[#C2410C] text-white font-semibold text-sm rounded-lg inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Search className="w-4 h-4" />
                  Search Trains
                </button>
              </div>
            </div>

            {/* Secondary Row: Class, Quota, Optional Return Journey */}
            <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Travel Class
                </label>
                <select
                  value={travelClass}
                  onChange={(e) => setTravelClass(e.target.value as TravelClassCode | 'ALL')}
                  className="w-full px-3 py-2 text-sm font-medium text-[#0B1F3A] bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                >
                  <option value="ALL">All Classes</option>
                  <option value="1A">First AC (1A)</option>
                  <option value="2A">AC 2-Tier (2A)</option>
                  <option value="3A">AC 3-Tier (3A)</option>
                  <option value="3E">AC 3-Tier Economy (3E)</option>
                  <option value="SL">Sleeper (SL)</option>
                  <option value="CC">AC Chair Car (CC)</option>
                  <option value="EC">Executive Chair Car (EC)</option>
                  <option value="2S">Second Sitting (2S)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Quota
                </label>
                <select
                  value={quota}
                  onChange={(e) => setQuota(e.target.value as QuotaCode)}
                  className="w-full px-3 py-2 text-sm font-medium text-[#0B1F3A] bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                >
                  {QUOTAS.map((q) => (
                    <option key={q.code} value={q.code}>
                      {q.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 mb-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeReturn}
                    onChange={(e) => {
                      setIncludeReturn(e.target.checked);
                      if (e.target.checked && !returnDate) {
                        const next = new Date(new Date(date).getTime() + 3 * 86400000)
                          .toISOString()
                          .slice(0, 10);
                        setReturnDate(next);
                      }
                    }}
                    className="rounded border-slate-300 text-[#EA580C] focus:ring-[#EA580C]"
                  />
                  Add Return Journey Date
                </label>
                <input
                  type="date"
                  disabled={!includeReturn}
                  min={date}
                  value={returnDate}
                  onChange={(e) => setReturnDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono text-[#0B1F3A] bg-slate-50 border border-slate-300 rounded-lg disabled:opacity-45 focus:outline-none focus:border-[#EA580C]"
                />
              </div>

              <div className="flex items-center gap-2 text-xs text-slate-500 pb-2">
                <ShieldCheck className="w-4 h-4 text-[#0B1F3A] shrink-0" />
                <span>Supports existing IRCTC IDs · Transparent sandbox inventory</span>
              </div>
            </div>
          </form>
        </div>
      </section>

      {/* Utility Strip: Inline PNR Check, Live Train Status, Timetable, Support */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 -mt-6 relative z-10">
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
          <form onSubmit={handlePnrSubmit} className="lg:col-span-6 flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <FileSearch className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                maxLength={10}
                value={pnrInput}
                onChange={(e) => setPnrInput(e.target.value.replace(/\D/g, ''))}
                placeholder="Enter 10-digit PNR (e.g. 4521893041)"
                className="w-full pl-9 pr-3 py-2.5 text-sm font-mono text-[#0B1F3A] bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2.5 bg-[#0B1F3A] hover:bg-[#132B4C] text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Check PNR Status
            </button>
          </form>

          <div className="lg:col-span-6 flex flex-wrap items-center justify-start lg:justify-end gap-x-6 gap-y-2 text-sm font-medium text-[#0B1F3A]">
            <button
              type="button"
              onClick={() => onQuickLiveTrain('12952')}
              className="inline-flex items-center gap-1.5 hover:text-[#EA580C] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Compass className="w-4 h-4 text-[#EA580C]" />
              Live Running Status
            </button>
            <button
              type="button"
              onClick={() => onNavigate('pnr-live')}
              className="inline-flex items-center gap-1.5 hover:text-[#EA580C] transition-colors cursor-pointer whitespace-nowrap"
            >
              <TrainFront className="w-4 h-4 text-[#EA580C]" />
              Train Timetable & Fares
            </button>
            <button
              type="button"
              onClick={() => onNavigate('support')}
              className="inline-flex items-center gap-1.5 hover:text-[#EA580C] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Headphones className="w-4 h-4 text-[#EA580C]" />
              Customer Support
            </button>
          </div>
        </div>
      </section>

      {/* Core Innovation Spotlight: Visual Coach & Berth Selection */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-14 pb-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 flex flex-col justify-between">
            <div>
              <p className="text-xs font-semibold text-[#EA580C] mb-2">
                01. Visual Coach & Berth Selection
              </p>
              <h2
                className="font-display text-2xl sm:text-3xl font-bold text-[#0B1F3A] tracking-tight"
                style={{ textWrap: 'balance' }}
              >
                Explore every coach and berth before you reserve.
              </h2>
              <p className="mt-3 text-sm text-slate-600 leading-relaxed max-w-xl">
                Navigate horizontal coach consists (H1, A1, B1, M1, S1–S5, C1, E1) and inspect authentic Indian Railways floorplans for all 8 travel classes—from 1A private Cabins and 2A curtained bays to 3A, Sleeper, and Chair Car layouts.
              </p>

              {/* Compact Visual Berth Preview Diagram */}
              <div className="mt-6 p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex items-center justify-between text-xs text-slate-500 mb-3">
                  <span className="font-semibold text-[#0B1F3A]">Sleeper (SL) · Bay 1 Preview</span>
                  <span className="font-mono">Berths 1–8</span>
                </div>
                <div className="grid grid-cols-12 gap-2 items-center text-center font-mono text-xs">
                  <div className="col-span-7 grid grid-cols-3 gap-1.5">
                    <div className="py-2 rounded-md bg-emerald-50 border border-emerald-500 text-emerald-900 font-semibold">
                      1 · LB
                    </div>
                    <div className="py-2 rounded-md bg-red-50 border border-red-300 text-red-700 font-semibold">
                      2 · MB
                    </div>
                    <div className="py-2 rounded-md bg-emerald-50 border border-emerald-500 text-emerald-900 font-semibold">
                      3 · UB
                    </div>
                    <div className="py-2 rounded-md bg-[#EA580C] border border-[#C2410C] text-white font-semibold">
                      4 · LB
                    </div>
                    <div className="py-2 rounded-md bg-emerald-50 border border-emerald-500 text-emerald-900 font-semibold">
                      5 · MB
                    </div>
                    <div className="py-2 rounded-md bg-red-50 border border-red-300 text-red-700 font-semibold">
                      6 · UB
                    </div>
                  </div>
                  <div className="col-span-2 text-[10px] font-sans text-slate-400 tracking-wider">
                    AISLE
                  </div>
                  <div className="col-span-3 space-y-1.5">
                    <div className="py-2 rounded-md bg-slate-200 border border-slate-300 text-slate-600 font-semibold">
                      7 · SL
                    </div>
                    <div className="py-2 rounded-md bg-emerald-50 border border-emerald-500 text-emerald-900 font-semibold">
                      8 · SU
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-6 pt-5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-xs bg-emerald-500 inline-block" /> Available
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-xs bg-red-500 inline-block" /> Occupied
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-xs bg-[#EA580C] inline-block" /> Selected
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-xs bg-slate-400 inline-block" /> Not Available
                </span>
              </div>
              {popularTrains[1] && (
                <button
                  type="button"
                  onClick={() => onInspectTrainCoach(popularTrains[1], 'SL')}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#EA580C] hover:text-[#C2410C] cursor-pointer"
                >
                  <Layers className="w-4 h-4" />
                  Try Interactive Sleeper & 2A Coach Map
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Right Editorial Photography Card */}
          <div className="lg:col-span-5 relative rounded-2xl overflow-hidden border border-slate-200 min-h-[300px] bg-[#0B1F3A]">
            <img
              src={TRAIN_MEDIA.vande_bharat}
              alt="Modern Vande Bharat express train running along electrified tracks at twilight"
              referrerPolicy="no-referrer"
              className="w-full h-full lg:h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#061326]/90 via-[#061326]/30 to-transparent" />
            <div className="absolute bottom-0 left-0 right-0 p-6 text-white">
              <p className="text-xs text-slate-300 font-medium">
                1A · 2A · 3A · 3E · SL · CC · EC · 2S
              </p>
              <h3 className="font-display text-xl font-bold mt-1">
                Eight dedicated layouts. Zero guesswork.
              </h3>
              <p className="text-xs text-slate-200 mt-1.5 leading-relaxed">
                Every coach matches its real Indian Railways bay geometry—private 1A coupes, curtained 2A bays without middle berths, and 3+2 or 2+2 chair cars.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Popular Railway Routes */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
        <div className="flex items-end justify-between gap-4 mb-6">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#0B1F3A] tracking-tight">
              Popular Railway Routes
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              One-click search across India&apos;s busiest mainline corridors
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {popularRoutes.map((route) => (
            <button
              key={`${route.fromCode}-${route.toCode}`}
              type="button"
              onClick={() =>
                onSearch({
                  from: route.fromCode,
                  to: route.toCode,
                  date,
                  returnDate: '',
                  travelClass: 'ALL',
                  quota: 'GN',
                })
              }
              className="group text-left bg-white border border-slate-200 hover:border-[#EA580C] rounded-xl p-5 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="font-mono text-sm font-bold text-[#0B1F3A]">
                  {route.fromCode} <span className="text-[#EA580C] mx-1">→</span> {route.toCode}
                </div>
                <span className="font-mono text-sm font-bold text-[#0B1F3A] tabular-nums">
                  From ₹{route.startingFare}
                </span>
              </div>
              <div className="text-sm font-semibold text-slate-800 mt-1.5 group-hover:text-[#EA580C] transition-colors">
                {route.fromName} to {route.toName}
              </div>
              <div className="mt-2.5 text-xs text-slate-500 flex items-center gap-2 tabular-nums">
                <span>{route.durationHint}</span>
                <span aria-hidden="true">·</span>
                <span>{route.dailyTrains} trains</span>
                <span aria-hidden="true">·</span>
                <span>Popular in {route.preferredClass}</span>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Popular Trains Showcase */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
        <div className="flex items-end justify-between gap-4 mb-6">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#0B1F3A] tracking-tight">
              Featured Indian Railways Trains
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Open live coach compositions directly or inspect full route timetables
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          {popularTrains.map((train) => {
            const firstStop = train.stops[0];
            const lastStop = train.stops[train.stops.length - 1];
            const defaultClass = train.classes[train.classes.length - 1]?.classCode || '3A';
            const imgSrc = TRAIN_MEDIA[train.imageKey] || TRAIN_MEDIA.rajdhani;
            return (
              <div
                key={train.trainNumber}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
              >
                <div className="aspect-[4/3] bg-slate-100 relative overflow-hidden">
                  <img
                    src={imgSrc}
                    alt={train.trainName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-4 flex-1 flex flex-col justify-between">
                  <div>
                    <div className="text-xs text-slate-500 flex items-center gap-1.5 tabular-nums">
                      <span className="font-mono font-semibold text-[#0B1F3A]">{train.trainNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span>{train.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>{train.zone}</span>
                    </div>
                    <h3 className="font-display font-bold text-base text-[#0B1F3A] mt-1 leading-snug">
                      {train.trainName}
                    </h3>
                    <p className="text-xs text-slate-600 mt-1.5">
                      {firstStop.stationCode} ({firstStop.departureTime}) → {lastStop.stationCode} (
                      {lastStop.arrivalTime})
                    </p>
                    <p className="text-xs text-slate-500 mt-1 font-mono">
                      Classes: {train.classes.map((c) => c.classCode).join(' / ')}
                    </p>
                  </div>
                  <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onInspectTrainCoach(train, defaultClass)}
                      className="text-xs font-semibold text-[#EA580C] hover:text-[#C2410C] inline-flex items-center gap-1 cursor-pointer"
                    >
                      View Coaches
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onQuickLiveTrain(train.trainNumber)}
                      className="text-xs font-medium text-slate-600 hover:text-[#0B1F3A] cursor-pointer"
                    >
                      Running Status
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Latest Railway Announcements */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-10 pb-16">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-5 border-b border-slate-100">
            <div>
              <h2 className="font-display text-xl font-bold text-[#0B1F3A]">
                Latest Railway Announcements & Service Advisories
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Operational updates, reservation policies, and seasonal schedule notices
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('support')}
              className="text-xs font-semibold text-[#0B1F3A] hover:text-[#EA580C] cursor-pointer self-start sm:self-auto"
            >
              Railway Helpline 139 & Help Desk →
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {announcements.map((ann) => (
              <div key={ann.id} className="py-4 first:pt-5 last:pb-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-1">
                  <span className="font-semibold text-[#EA580C]">{ann.category}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{ann.publishedAt}</span>
                </div>
                <h3 className="text-sm font-semibold text-[#0B1F3A]">{ann.title}</h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">{ann.summary}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Quiet, Refined Footer */}
      <footer className="bg-[#0B1F3A] text-slate-300 border-t border-slate-800 no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 grid grid-cols-1 md:grid-cols-4 gap-8 text-xs">
          <div className="md:col-span-2 space-y-2.5">
            <div className="font-display text-lg font-bold text-white">GoSeat</div>
            <p className="text-slate-400 max-w-md leading-relaxed">
              Your Journey, Your Seat. A modern Indian Railway reservation platform designed around visual coach exploration, transparent CRIS reservation rules, and authorized IRCTC partner integration.
            </p>
            <p className="text-slate-400">
              Currently operating in clearly labelled Sandbox Reservation Mode until official IRCTC PSP &amp; Razorpay production credentials are configured.
            </p>
          </div>
          <div className="space-y-2">
            <div className="font-semibold text-white">Passenger Tools</div>
            <div className="flex flex-col items-start gap-1.5">
              <button type="button" onClick={() => onNavigate('pnr-live')} className="hover:text-white cursor-pointer">
                PNR Status Check
              </button>
              <button type="button" onClick={() => onNavigate('pnr-live')} className="hover:text-white cursor-pointer">
                Live Running Status
              </button>
              <button type="button" onClick={() => onNavigate('bookings')} className="hover:text-white cursor-pointer">
                My Bookings & Refunds
              </button>
              <button type="button" onClick={() => onNavigate('support')} className="hover:text-white cursor-pointer">
                Customer Support
              </button>
            </div>
          </div>
          <div className="space-y-2">
            <div className="font-semibold text-white">Railway Helplines</div>
            <p className="text-slate-400">RailMadad Integrated Helpline: <span className="font-mono text-white">139</span></p>
            <p className="text-slate-400">Railway Protection Force (RPF): <span className="font-mono text-white">182</span></p>
            <button type="button" onClick={() => onNavigate('admin')} className="text-slate-400 hover:text-white cursor-pointer pt-1">
              Operations &amp; API Compliance Console
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};

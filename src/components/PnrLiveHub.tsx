import React, { useEffect, useState } from 'react';
import {
  Calculator,
  Clock,
  Compass,
  FileSearch,
  MapPin,
  Search,
  TrainFront,
} from 'lucide-react';
import { api } from '../lib/api';
import { QUOTAS, STATIONS } from '../shared/railwayData';
import type { QuotaCode, Station, Train, TravelClassCode } from '../shared/types';

export type UtilityTab = 'pnr' | 'live' | 'timetable' | 'stations' | 'fare';

interface PnrLiveHubProps {
  initialTab?: UtilityTab;
  initialPnr?: string;
  initialTrainNumber?: string;
  onInspectCoach?: (train: Train, classCode: TravelClassCode) => void;
}

export const PnrLiveHub: React.FC<PnrLiveHubProps> = ({
  initialTab = 'pnr',
  initialPnr = '',
  initialTrainNumber = '12952',
  onInspectCoach,
}) => {
  const [tab, setTab] = useState<UtilityTab>(initialTab);
  const [trains, setTrains] = useState<Train[]>([]);

  // PNR state
  const [pnrQuery, setPnrQuery] = useState(initialPnr || '4521893041');
  const [pnrLoading, setPnrLoading] = useState(false);
  const [pnrError, setPnrError] = useState<string | null>(null);
  const [pnrResult, setPnrResult] = useState<Awaited<ReturnType<typeof api.lookupPnr>> | null>(null);

  // Live Status state
  const [liveTrainNo, setLiveTrainNo] = useState(initialTrainNumber || '12952');
  const [liveDate, setLiveDate] = useState(new Date().toISOString().slice(0, 10));
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [liveData, setLiveData] = useState<Awaited<ReturnType<typeof api.getLiveStatus>> | null>(
    null
  );

  // Timetable state
  const [ttTrainNo, setTtTrainNo] = useState(initialTrainNumber || '12904');
  const [selectedTrain, setSelectedTrain] = useState<Train | null>(null);

  // Station info state
  const [stationSearch, setStationSearch] = useState('');
  const [directoryStations, setDirectoryStations] = useState<Station[]>(STATIONS);
  const [stationTotal, setStationTotal] = useState<number>(8863);
  const [stationTotalDir, setStationTotalDir] = useState<number>(8863);
  const [stationHasMore, setStationHasMore] = useState<boolean>(true);
  const [stationLoading, setStationLoading] = useState<boolean>(false);

  // Fare enquiry state
  const [fareTrainNo, setFareTrainNo] = useState('12952');
  const [fareFrom, setFareFrom] = useState('NDLS');
  const [fareTo, setFareTo] = useState('MMCT');
  const [fareClass, setFareClass] = useState<TravelClassCode>('2A');
  const [fareQuota, setFareQuota] = useState<QuotaCode>('GN');
  const [fareResult, setFareResult] = useState<Awaited<ReturnType<typeof api.getFareEnquiry>> | null>(
    null
  );
  const [fareError, setFareError] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (initialPnr) {
      setPnrQuery(initialPnr);
      handlePnrLookup(initialPnr);
    }
  }, [initialPnr]);

  useEffect(() => {
    if (initialTrainNumber) {
      setLiveTrainNo(initialTrainNumber);
      setTtTrainNo(initialTrainNumber);
    }
  }, [initialTrainNumber]);

  useEffect(() => {
    api
      .getTrains()
      .then((res) => {
        setTrains(res.trains);
        const found = res.trains.find((t) => t.trainNumber === ttTrainNo) || res.trains[0];
        setSelectedTrain(found || null);
      })
      .catch(() => {});
  }, [ttTrainNo]);

  const handlePnrLookup = async (overridePnr?: string) => {
    const target = (overridePnr ?? pnrQuery).replace(/\D/g, '');
    setPnrError(null);
    setPnrLoading(true);
    try {
      const res = await api.lookupPnr(target);
      setPnrResult(res);
    } catch (err) {
      setPnrResult(null);
      setPnrError(err instanceof Error ? err.message : 'Unable to check PNR status.');
    } finally {
      setPnrLoading(false);
    }
  };

  const handleFetchLiveStatus = async (trainNo = liveTrainNo) => {
    setLiveError(null);
    setLiveLoading(true);
    try {
      const res = await api.getLiveStatus(trainNo, liveDate);
      setLiveData(res);
    } catch (err) {
      setLiveData(null);
      setLiveError(err instanceof Error ? err.message : 'Unable to fetch running status.');
    } finally {
      setLiveLoading(false);
    }
  };

  const handleCalculateFare = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setFareError(null);
    try {
      const res = await api.getFareEnquiry({
        trainNumber: fareTrainNo,
        from: fareFrom,
        to: fareTo,
        classCode: fareClass,
        quota: fareQuota,
      });
      setFareResult(res);
    } catch (err) {
      setFareResult(null);
      setFareError(err instanceof Error ? err.message : 'Unable to compute fare.');
    }
  };

  useEffect(() => {
    if (tab === 'pnr' && !pnrResult && pnrQuery.length === 10) {
      handlePnrLookup(pnrQuery);
    }
    if (tab === 'live' && !liveData) {
      handleFetchLiveStatus(liveTrainNo);
    }
    if (tab === 'fare' && !fareResult) {
      handleCalculateFare();
    }
  }, [tab]);

  const fetchDirectoryStations = async (q: string, offset: number, append: boolean) => {
    setStationLoading(true);
    try {
      const res = await api.getStations({ q, limit: 36, offset });
      setDirectoryStations((prev) => (append ? [...prev, ...res.stations] : res.stations));
      setStationTotal(res.total);
      setStationTotalDir(res.totalDirectory);
      setStationHasMore(res.hasMore);
    } catch {
      // keep previous list
    } finally {
      setStationLoading(false);
    }
  };

  useEffect(() => {
    if (tab !== 'stations') return;
    const timer = window.setTimeout(() => {
      fetchDirectoryStations(stationSearch, 0, false);
    }, stationSearch ? 150 : 0);
    return () => window.clearTimeout(timer);
  }, [tab, stationSearch]);

  const fareSelectedTrain = trains.find((t) => t.trainNumber === fareTrainNo);

  return (
    <div className="min-h-screen bg-[#F8FAFC] pb-16">
      <div className="bg-[#0B1F3A] text-white border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            PNR Status, Live Running &amp; Railway Enquiry
          </h1>
          <p className="text-sm text-slate-300 mt-1.5">
            Verify reservation PNR status, track trains station-by-station, inspect timetables, station facilities, and calculate fares.
          </p>

          <div className="mt-6 flex flex-wrap gap-1.5">
            {(
              [
                ['pnr', 'PNR Status', FileSearch],
                ['live', 'Live Running Status', Compass],
                ['timetable', 'Train Timetable', TrainFront],
                ['stations', 'Station Info', MapPin],
                ['fare', 'Fare Enquiry', Calculator],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  tab === id
                    ? 'bg-[#EA580C] text-white'
                    : 'bg-white/10 text-slate-200 hover:bg-white/15'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-8">
        {/* TAB 1: PNR STATUS */}
        {tab === 'pnr' && (
          <div className="max-w-4xl space-y-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-6">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handlePnrLookup();
                }}
                className="flex flex-col sm:flex-row gap-3"
              >
                <input
                  type="text"
                  maxLength={10}
                  value={pnrQuery}
                  onChange={(e) => setPnrQuery(e.target.value.replace(/\D/g, ''))}
                  placeholder="Enter 10-digit PNR number"
                  className="flex-1 px-4 py-3 text-base font-mono font-bold tracking-widest border border-slate-300 rounded-xl focus:outline-none focus:border-[#EA580C]"
                />
                <button
                  type="submit"
                  disabled={pnrLoading}
                  className="px-6 py-3 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <Search className="w-4 h-4" />
                  {pnrLoading ? 'Checking...' : 'Check PNR'}
                </button>
              </form>

              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span>Sample active PNRs in GoSeat:</span>
                {['4521893041', '8190442715', '2641980332'].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => {
                      setPnrQuery(sample);
                      handlePnrLookup(sample);
                    }}
                    className="font-mono font-semibold text-[#0B1F3A] hover:text-[#EA580C] underline underline-offset-2 cursor-pointer"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>

            {pnrError && (
              <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
                {pnrError}
              </div>
            )}

            {pnrResult && (
              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-mono text-lg font-bold text-[#0B1F3A]">
                      PNR {pnrResult.pnr}
                    </div>
                    <div className="text-xs text-slate-600 mt-0.5">
                      {pnrResult.trainNumber} · {pnrResult.trainName} · Class {pnrResult.classCode} ·
                      Quota {pnrResult.quota}
                    </div>
                  </div>
                  <div className="text-right text-xs">
                    <div
                      className={`font-mono font-bold text-sm ${
                        pnrResult.status === 'CONFIRMED'
                          ? 'text-emerald-700'
                          : pnrResult.status === 'CANCELLED'
                            ? 'text-red-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {pnrResult.status}
                    </div>
                    <div className="text-slate-500 mt-0.5">{pnrResult.chartStatus}</div>
                  </div>
                </div>

                <div className="p-6 space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs pb-4 border-b border-slate-100">
                    <div>
                      <div className="text-slate-500">From</div>
                      <div className="font-bold text-[#0B1F3A] text-sm">
                        {pnrResult.fromName} ({pnrResult.fromCode})
                      </div>
                      <div className="font-mono text-slate-600">{pnrResult.departureTime}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">Journey Date</div>
                      <div className="font-mono font-bold text-[#0B1F3A] text-sm">
                        {pnrResult.journeyDate}
                      </div>
                      <div className="font-mono text-slate-500">{pnrResult.providerReference}</div>
                    </div>
                    <div className="sm:text-right">
                      <div className="text-slate-500">To</div>
                      <div className="font-bold text-[#0B1F3A] text-sm">
                        {pnrResult.toName} ({pnrResult.toCode})
                      </div>
                      <div className="font-mono text-slate-600">{pnrResult.arrivalTime}</div>
                    </div>
                  </div>

                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="text-slate-500 border-b border-slate-200">
                        <th className="py-2 font-semibold">Passenger</th>
                        <th className="py-2 font-semibold">Booking Status</th>
                        <th className="py-2 font-semibold">Current Status</th>
                        <th className="py-2 font-semibold">Coach / Berth</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono">
                      {pnrResult.passengers.map((p, idx) => (
                        <tr key={idx}>
                          <td className="py-2.5 font-sans font-semibold text-[#0B1F3A]">
                            {p.label}
                          </td>
                          <td className="py-2.5 text-slate-600">{p.bookingStatus}</td>
                          <td
                            className={`py-2.5 font-bold ${
                              p.currentStatus.startsWith('CNF')
                                ? 'text-emerald-700'
                                : p.currentStatus.startsWith('CAN')
                                  ? 'text-red-700'
                                  : 'text-amber-700'
                            }`}
                          >
                            {p.currentStatus}
                          </td>
                          <td className="py-2.5 text-slate-800">
                            {p.berthNumber ? `${p.coach} / ${p.berthNumber} (${p.berthType})` : p.coach}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: LIVE RUNNING STATUS */}
        {tab === 'live' && (
          <div className="max-w-4xl space-y-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row gap-3 items-end">
              <div className="flex-1 w-full">
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Select Train
                </label>
                <select
                  value={liveTrainNo}
                  onChange={(e) => setLiveTrainNo(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm font-medium border border-slate-300 rounded-xl focus:outline-none focus:border-[#EA580C]"
                >
                  {trains.map((t) => (
                    <option key={t.trainNumber} value={t.trainNumber}>
                      {t.trainNumber} — {t.trainName}
                    </option>
                  ))}
                </select>
              </div>
              <div className="w-full sm:w-44">
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Start Date
                </label>
                <input
                  type="date"
                  value={liveDate}
                  onChange={(e) => setLiveDate(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm font-mono border border-slate-300 rounded-xl"
                />
              </div>
              <button
                type="button"
                disabled={liveLoading}
                onClick={() => handleFetchLiveStatus(liveTrainNo)}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] text-white text-sm font-semibold cursor-pointer whitespace-nowrap"
              >
                {liveLoading ? 'Tracking...' : 'Track Train'}
              </button>
            </div>

            {liveError && (
              <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                {liveError}
              </div>
            )}

            {liveData && (
              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-display text-lg font-bold text-[#0B1F3A]">
                      {liveData.trainNumber} · {liveData.trainName}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">{liveData.dataSourceLabel}</div>
                  </div>
                  <div className="text-right text-xs">
                    <div
                      className={`font-mono font-bold ${
                        liveData.delayMinutes === 0 ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {liveData.delayMinutes === 0
                        ? 'Running On Time'
                        : `Delayed by ${liveData.delayMinutes} min`}
                    </div>
                    <div className="text-slate-500">
                      Current: {liveData.currentStation.stationName} ({liveData.currentStation.stationCode})
                    </div>
                  </div>
                </div>

                <div className="p-6">
                  <div className="space-y-4">
                    {liveData.stops.map((stop) => (
                      <div
                        key={stop.stationCode}
                        className={`flex items-start gap-4 pb-4 border-b border-slate-100 last:border-0 last:pb-0 ${
                          stop.status === 'current' ? 'bg-[#FFF7ED] -mx-3 px-3 py-3 rounded-xl border border-orange-200' : ''
                        }`}
                      >
                        <div className="w-16 font-mono text-xs text-slate-500 shrink-0 pt-0.5 tabular-nums">
                          {stop.distanceKm} km
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="text-sm font-bold text-[#0B1F3A]">
                              {stop.stationName}{' '}
                              <span className="font-mono text-xs text-slate-500">
                                ({stop.stationCode})
                              </span>
                            </div>
                            <span className="font-mono text-xs text-slate-600">
                              PF {stop.platform} · Day {stop.day}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-3 text-xs">
                            <span className="font-mono text-slate-700">
                              Arr: {stop.arrivalTime} · Dep: {stop.departureTime}
                            </span>
                            <span
                              className={`font-medium ${
                                stop.status === 'current'
                                  ? 'text-[#EA580C] font-semibold'
                                  : stop.status === 'departed'
                                    ? 'text-slate-500'
                                    : 'text-emerald-700'
                              }`}
                            >
                              {stop.actualStatusText}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: TRAIN TIMETABLE & COACH COMPOSITION */}
        {tab === 'timetable' && (
          <div className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex-1 max-w-md">
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Select Train Timetable
                </label>
                <select
                  value={ttTrainNo}
                  onChange={(e) => {
                    setTtTrainNo(e.target.value);
                    const found = trains.find((t) => t.trainNumber === e.target.value);
                    if (found) setSelectedTrain(found);
                  }}
                  className="w-full px-3 py-2.5 text-sm font-medium border border-slate-300 rounded-xl"
                >
                  {trains.map((t) => (
                    <option key={t.trainNumber} value={t.trainNumber}>
                      {t.trainNumber} — {t.trainName}
                    </option>
                  ))}
                </select>
              </div>

              {selectedTrain && onInspectCoach && (
                <button
                  type="button"
                  onClick={() =>
                    onInspectCoach(
                      selectedTrain,
                      selectedTrain.classes[selectedTrain.classes.length - 1]?.classCode || '3A'
                    )
                  }
                  className="px-4 py-2.5 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Open Interactive Coach Map →
                </button>
              )}
            </div>

            {selectedTrain && (
              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
                  <div>
                    <h2 className="font-display text-xl font-bold text-[#0B1F3A]">
                      {selectedTrain.trainNumber} · {selectedTrain.trainName}
                    </h2>
                    <p className="text-xs text-slate-600 mt-1">
                      {selectedTrain.category} · {selectedTrain.zone} Zone · Avg Speed{' '}
                      {selectedTrain.avgSpeedKmph} km/h · Runs: {selectedTrain.runningDays.join(', ')}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs font-mono text-slate-600">
                    <Clock className="w-4 h-4 text-[#EA580C]" />
                    {selectedTrain.stops[0].stationCode} →{' '}
                    {selectedTrain.stops[selectedTrain.stops.length - 1].stationCode}
                  </div>
                </div>

                <div>
                  <div className="text-xs font-bold text-[#0B1F3A] mb-2">
                    Official Coach Composition ({selectedTrain.coachComposition.length} Units)
                  </div>
                  <div className="flex flex-wrap gap-1.5 font-mono text-xs">
                    {selectedTrain.coachComposition.map((c, idx) => (
                      <span
                        key={`${c.code}-${idx}`}
                        className={`px-2.5 py-1 rounded-md border ${
                          c.bookable
                            ? 'bg-slate-50 border-slate-300 text-[#0B1F3A] font-semibold'
                            : 'bg-slate-100 border-slate-200 text-slate-500'
                        }`}
                      >
                        {c.code} ({c.classCode})
                      </span>
                    ))}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="text-slate-500 border-b border-slate-200">
                        <th className="py-2.5 pr-3 font-semibold">#</th>
                        <th className="py-2.5 px-3 font-semibold">Station</th>
                        <th className="py-2.5 px-3 font-semibold">Arrival</th>
                        <th className="py-2.5 px-3 font-semibold">Departure</th>
                        <th className="py-2.5 px-3 font-semibold">Halt</th>
                        <th className="py-2.5 px-3 font-semibold">Day</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Distance</th>
                        <th className="py-2.5 pl-3 font-semibold text-right">Platform</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {selectedTrain.stops.map((st) => (
                        <tr key={st.stationCode}>
                          <td className="py-2.5 pr-3 text-slate-400">{st.stopNumber}</td>
                          <td className="py-2.5 px-3 font-sans font-semibold text-[#0B1F3A]">
                            {st.stationName}{' '}
                            <span className="font-mono text-slate-500">({st.stationCode})</span>
                          </td>
                          <td className="py-2.5 px-3">{st.arrivalTime}</td>
                          <td className="py-2.5 px-3">{st.departureTime}</td>
                          <td className="py-2.5 px-3 font-sans">
                            {st.haltMinutes > 0 ? `${st.haltMinutes} min` : '—'}
                          </td>
                          <td className="py-2.5 px-3">Day {st.day}</td>
                          <td className="py-2.5 px-3 text-right">{st.distanceKm} km</td>
                          <td className="py-2.5 pl-3 text-right">PF {st.platform}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: RAILWAY STATION INFORMATION */}
        {tab === 'stations' && (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="bg-white border border-slate-200 rounded-2xl p-3 flex-1 max-w-xl">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={stationSearch}
                    onChange={(e) => setStationSearch(e.target.value)}
                    placeholder="Search all Indian stations by name, code (NDLS, CBE, GHY, TVC), city, or state..."
                    className="w-full pl-10 pr-4 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
              </div>
              <div className="text-xs text-slate-600 font-mono tabular-nums">
                Showing {directoryStations.length.toLocaleString('en-IN')} of{' '}
                {stationTotal.toLocaleString('en-IN')} matches ({stationTotalDir.toLocaleString('en-IN')} stations in India)
              </div>
            </div>

            {directoryStations.length === 0 && !stationLoading ? (
              <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
                No stations found matching &ldquo;{stationSearch}&rdquo;.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {directoryStations.map((st) => (
                  <div
                    key={st.code}
                    className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-display font-bold text-base text-[#0B1F3A]">
                          {st.name}
                        </h3>
                        <div className="text-xs text-slate-500">
                          {[st.city !== st.name ? st.city : '', st.state].filter(Boolean).join(', ') ||
                            'India'}
                        </div>
                      </div>
                      <span className="font-mono text-xs font-bold text-[#0B1F3A] bg-slate-100 px-2 py-1 rounded shrink-0">
                        {st.code}
                      </span>
                    </div>

                    <div className="text-xs text-slate-600 tabular-nums">
                      {st.zone} · {st.platforms} Platforms · Grade {st.category}
                    </div>

                    <div className="pt-2 border-t border-slate-100 text-xs text-slate-500">
                      Facilities: {st.facilities.join(' · ')}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {stationHasMore && (
              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  disabled={stationLoading}
                  onClick={() => fetchDirectoryStations(stationSearch, directoryStations.length, true)}
                  className="px-6 py-2.5 rounded-xl bg-[#0B1F3A] hover:bg-[#132B4C] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {stationLoading ? 'Loading stations...' : 'Load More Indian Stations'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* TAB 5: FARE ENQUIRY */}
        {tab === 'fare' && (
          <div className="max-w-4xl space-y-6">
            <form
              onSubmit={handleCalculateFare}
              className="bg-white border border-slate-200 rounded-2xl p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 items-end"
            >
              <div className="lg:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Train</label>
                <select
                  value={fareTrainNo}
                  onChange={(e) => {
                    const nextNo = e.target.value;
                    setFareTrainNo(nextNo);
                    const found = trains.find((t) => t.trainNumber === nextNo);
                    if (found) {
                      setFareFrom(found.stops[0].stationCode);
                      setFareTo(found.stops[found.stops.length - 1].stationCode);
                      setFareClass(found.classes[0].classCode);
                    }
                  }}
                  className="w-full px-3 py-2.5 text-xs font-medium border border-slate-300 rounded-lg"
                >
                  {trains.map((t) => (
                    <option key={t.trainNumber} value={t.trainNumber}>
                      {t.trainNumber} — {t.trainName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Class</label>
                <select
                  value={fareClass}
                  onChange={(e) => setFareClass(e.target.value as TravelClassCode)}
                  className="w-full px-3 py-2.5 text-xs font-mono font-semibold border border-slate-300 rounded-lg"
                >
                  {(fareSelectedTrain?.classes || []).map((c) => (
                    <option key={c.classCode} value={c.classCode}>
                      {c.classCode}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">Quota</label>
                <select
                  value={fareQuota}
                  onChange={(e) => setFareQuota(e.target.value as QuotaCode)}
                  className="w-full px-3 py-2.5 text-xs font-mono font-semibold border border-slate-300 rounded-lg"
                >
                  {QUOTAS.map((q) => (
                    <option key={q.code} value={q.code}>
                      {q.code}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                className="py-2.5 px-4 rounded-lg bg-[#EA580C] hover:bg-[#C2410C] text-white text-xs font-semibold cursor-pointer"
              >
                Calculate Fare
              </button>
            </form>

            {fareError && (
              <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                {fareError}
              </div>
            )}

            {fareResult && (
              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
                  <div>
                    <h3 className="font-display text-lg font-bold text-[#0B1F3A]">
                      {fareResult.trainNumber} · {fareResult.trainName}
                    </h3>
                    <div className="text-xs text-slate-600">
                      {fareResult.from.stationName} ({fareResult.from.stationCode}) →{' '}
                      {fareResult.to.stationName} ({fareResult.to.stationCode}) ·{' '}
                      {fareResult.distanceKm} km
                    </div>
                  </div>
                  <div className="font-mono text-2xl font-bold text-[#0B1F3A] tabular-nums">
                    ₹{fareResult.fare.total}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs tabular-nums">
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-100">
                    <div className="text-slate-500">Base Fare (incl. Quota)</div>
                    <div className="font-mono font-bold text-[#0B1F3A] mt-0.5">
                      ₹{fareResult.fare.baseFare}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-100">
                    <div className="text-slate-500">Reservation Charge</div>
                    <div className="font-mono font-bold text-[#0B1F3A] mt-0.5">
                      ₹{fareResult.fare.reservationCharge}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-100">
                    <div className="text-slate-500">Superfast Surcharge</div>
                    <div className="font-mono font-bold text-[#0B1F3A] mt-0.5">
                      ₹{fareResult.fare.superfastCharge}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-100">
                    <div className="text-slate-500">Catering Charge</div>
                    <div className="font-mono font-bold text-[#0B1F3A] mt-0.5">
                      ₹{fareResult.fare.cateringCharge}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-100">
                    <div className="text-slate-500">GST</div>
                    <div className="font-mono font-bold text-[#0B1F3A] mt-0.5">
                      ₹{fareResult.fare.gst}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-100">
                    <div className="text-slate-500">Convenience Fee</div>
                    <div className="font-mono font-bold text-[#0B1F3A] mt-0.5">
                      ₹{fareResult.fare.convenienceFee}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

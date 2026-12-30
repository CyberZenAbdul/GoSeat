import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  DoorOpen,
  Info,
  Lock,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import { BERTH_TYPE_LABELS, CLASS_METADATA } from '../shared/coachLayouts';
import { formatDuration } from '../shared/railwayData';
import type {
  BerthCell,
  CoachItem,
  CoachLayoutResponse,
  QuotaCode,
  TrainSearchResult,
  TravelClassCode,
} from '../shared/types';

export interface SelectedBerthItem {
  coachCode: string;
  classCode: TravelClassCode;
  berthNumber: number;
  berthType: BerthCell['berthType'];
  berthTypeLabel: string;
  compartmentLabel?: string;
}

interface CoachBerthSelectorProps {
  train: TrainSearchResult;
  initialClassCode: TravelClassCode;
  initialCoachCode?: string;
  journeyDate: string;
  quota: QuotaCode;
  onBack: () => void;
  onProceed: (payload: {
    train: TrainSearchResult;
    classCode: TravelClassCode;
    coachCode: string;
    selectedBerths: SelectedBerthItem[];
    farePerPassenger: CoachLayoutResponse['farePerPassenger'];
    journeyDate: string;
    quota: QuotaCode;
  }) => void;
}

const MAX_PASSENGERS = 6;

export const CoachBerthSelector: React.FC<CoachBerthSelectorProps> = ({
  train,
  initialClassCode,
  initialCoachCode,
  journeyDate,
  quota,
  onBack,
  onProceed,
}) => {
  const defaultCoach = useMemo(() => {
    if (initialCoachCode) {
      const exact = train.coachComposition.find((c) => c.code === initialCoachCode && c.bookable);
      if (exact) return exact.code;
    }
    const byClass = train.coachComposition.find(
      (c) => c.classCode === initialClassCode && c.bookable
    );
    if (byClass) return byClass.code;
    return train.coachComposition.find((c) => c.bookable)?.code || 'S1';
  }, [train, initialClassCode, initialCoachCode]);

  const [activeCoachCode, setActiveCoachCode] = useState<string>(defaultCoach);
  const [nonBookableNotice, setNonBookableNotice] = useState<string | null>(null);
  const [layout, setLayout] = useState<CoachLayoutResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedBerths, setSelectedBerths] = useState<SelectedBerthItem[]>([]);
  const [inspectedBerth, setInspectedBerth] = useState<BerthCell | null>(null);
  const [selectionNotice, setSelectionNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .getCoachLayout({
        trainNumber: train.trainNumber,
        coachCode: activeCoachCode,
        date: journeyDate,
        from: train.fromStation.stationCode,
        to: train.toStation.stationCode,
        quota,
      })
      .then((res) => {
        if (!active) return;
        setLayout(res);
        setInspectedBerth(res.berths.find((b) => b.status === 'available') || res.berths[0] || null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load coach layout.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [train, activeCoachCode, journeyDate, quota]);

  const handleCoachClick = (coach: CoachItem) => {
    if (!coach.bookable) {
      setNonBookableNotice(
        `${coach.code} (${coach.label}) is an unreserved or railway service coach and cannot be reserved online.`
      );
      return;
    }
    setNonBookableNotice(null);
    if (layout && coach.classCode !== layout.classCode && selectedBerths.length > 0) {
      setSelectedBerths([]);
      setSelectionNotice(
        `Switched class to ${coach.classCode}. Previous selections from ${layout.classCode} were cleared.`
      );
    } else if (coach.code !== activeCoachCode && selectedBerths.length > 0) {
      // Keep selections within the same coach for unified booking
      setSelectedBerths([]);
      setSelectionNotice(`Switched to coach ${coach.code}. Select your berths in ${coach.code}.`);
    } else {
      setSelectionNotice(null);
    }
    setActiveCoachCode(coach.code);
  };

  const handleBerthTap = (cell: BerthCell) => {
    setInspectedBerth(cell);
    setSelectionNotice(null);

    if (cell.status === 'occupied') {
      setSelectionNotice(`Berth ${cell.berthNumber} (${cell.berthTypeLabel}) is already occupied.`);
      return;
    }
    if (cell.status === 'unavailable') {
      setSelectionNotice(
        `Berth ${cell.berthNumber} (${cell.berthTypeLabel}) is reserved for railway crew / quota and not open for booking.`
      );
      return;
    }

    const exists = selectedBerths.some(
      (b) => b.coachCode === activeCoachCode && b.berthNumber === cell.berthNumber
    );
    if (exists) {
      setSelectedBerths((prev) =>
        prev.filter((b) => !(b.coachCode === activeCoachCode && b.berthNumber === cell.berthNumber))
      );
      return;
    }

    if (selectedBerths.length >= MAX_PASSENGERS) {
      setSelectionNotice(
        `Maximum ${MAX_PASSENGERS} berths can be selected in a single Indian Railways reservation.`
      );
      return;
    }

    if (!layout) return;
    setSelectedBerths((prev) => [
      ...prev,
      {
        coachCode: layout.coachCode,
        classCode: layout.classCode,
        berthNumber: cell.berthNumber,
        berthType: cell.berthType,
        berthTypeLabel: cell.berthTypeLabel,
        compartmentLabel: cell.compartmentLabel,
      },
    ]);
  };

  const isSelected = (berthNumber: number) =>
    selectedBerths.some((b) => b.coachCode === activeCoachCode && b.berthNumber === berthNumber);

  const getBerthVisualClasses = (cell: BerthCell, selected: boolean) => {
    if (selected) {
      return 'bg-[#EA580C] border-[#C2410C] text-white shadow-sm ring-2 ring-[#EA580C]/25';
    }
    if (cell.status === 'available') {
      return 'bg-emerald-50 border-emerald-500 text-emerald-950 hover:bg-emerald-100 hover:border-emerald-600 cursor-pointer';
    }
    if (cell.status === 'occupied') {
      return 'bg-red-50 border-red-300 text-red-700 cursor-not-allowed';
    }
    return 'bg-slate-100 border-slate-300 text-slate-500 cursor-not-allowed';
  };

  const getStateCode = (cell: BerthCell, selected: boolean) => {
    if (selected) return 'SEL';
    if (cell.status === 'available') return 'AVL';
    if (cell.status === 'occupied') return 'BKD';
    return 'N/A';
  };

  const renderBerthTile = (cell: BerthCell, compact = false) => {
    const selected = isSelected(cell.berthNumber);
    const inspected = inspectedBerth?.berthNumber === cell.berthNumber;
    return (
      <button
        key={cell.berthNumber}
        type="button"
        onClick={() => handleBerthTap(cell)}
        aria-label={`Berth ${cell.berthNumber}, ${cell.berthTypeLabel}, ${selected ? 'Selected' : cell.status}`}
        className={`relative flex flex-col items-center justify-center rounded-lg border-2 transition-all duration-150 select-none ${
          compact ? 'px-1.5 py-2 min-h-[54px]' : 'px-2.5 py-2.5 min-h-[64px]'
        } ${getBerthVisualClasses(cell, selected)} ${
          inspected && !selected ? 'ring-2 ring-[#0B1F3A]/40' : ''
        }`}
      >
        <div className="flex items-center justify-between w-full text-[10px] font-mono opacity-80 leading-none">
          <span>{cell.berthType}</span>
          <span>{getStateCode(cell, selected)}</span>
        </div>
        <div className="font-mono text-base font-bold leading-tight mt-1 tabular-nums">
          {cell.berthNumber}
        </div>
      </button>
    );
  };

  // Group berths by bayNumber for authentic coach geometry rendering
  const bays = useMemo(() => {
    if (!layout) return [];
    const map = new Map<number, BerthCell[]>();
    for (const cell of layout.berths) {
      const arr = map.get(cell.bayNumber) || [];
      arr.push(cell);
      map.set(cell.bayNumber, arr);
    }
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  }, [layout]);

  const classMeta = layout ? CLASS_METADATA[layout.classCode] : null;
  const totalEstimatedFare = layout
    ? layout.farePerPassenger.total * Math.max(1, selectedBerths.length)
    : 0;

  return (
    <div className="min-h-screen bg-[#F8FAFC] pb-16">
      {/* Top Journey Context Header */}
      <div className="bg-[#0B1F3A] text-white border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300 hover:text-white mb-3 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Train Search Results
          </button>

          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <div className="text-xs text-slate-300 font-mono">
                {train.trainNumber} · {train.category} · {journeyDate} · Quota {quota}
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-0.5">
                {train.trainName}
              </h1>
              <div className="text-xs text-slate-300 mt-1.5 flex flex-wrap items-center gap-2 tabular-nums">
                <span>
                  {train.fromStation.stationName} ({train.fromStation.stationCode}){' '}
                  <strong className="font-mono text-white">{train.fromStation.departureTime}</strong>
                </span>
                <span aria-hidden="true">→</span>
                <span>
                  {train.toStation.stationName} ({train.toStation.stationCode}){' '}
                  <strong className="font-mono text-white">{train.toStation.arrivalTime}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{formatDuration(train.durationMinutes)}</span>
              </div>
            </div>

            {layout && (
              <div className="text-left md:text-right">
                <div className="text-xs text-slate-300">
                  Selected Coach: <strong className="font-mono text-white">{layout.coachCode}</strong> (
                  {CLASS_METADATA[layout.classCode].name})
                </div>
                <div className="font-mono text-lg font-bold text-[#FB923C] tabular-nums mt-0.5">
                  ₹{layout.farePerPassenger.total} / passenger
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        {/* A. Horizontal Coach Consist Selector */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3.5">
            <div>
              <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                Train Coach Composition ({train.coachComposition.length} units)
              </h2>
              <p className="text-xs text-slate-500">
                Tap any reserved coach below to open its authentic class-specific berth layout
              </p>
            </div>
            <div className="text-xs font-mono text-slate-500">
              Engine Front → Guard Rear
            </div>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-2 coach-scroll">
            {train.coachComposition.map((coach, index) => {
              const isActive = coach.code === activeCoachCode;
              const isEngine = coach.classCode === 'ENG';
              return (
                <React.Fragment key={`${coach.code}-${index}`}>
                  <button
                    type="button"
                    onClick={() => handleCoachClick(coach)}
                    className={`shrink-0 min-w-[74px] px-3 py-2.5 rounded-xl border-2 text-center transition-all cursor-pointer ${
                      isActive
                        ? 'bg-[#EA580C] border-[#C2410C] text-white shadow-sm'
                        : coach.bookable
                          ? 'bg-white border-slate-200 text-[#0B1F3A] hover:border-[#0B1F3A]'
                          : isEngine
                            ? 'bg-[#0B1F3A] border-[#0B1F3A] text-white opacity-90'
                            : 'bg-slate-100 border-slate-200 text-slate-500 hover:bg-slate-200/70'
                    }`}
                  >
                    <div className="font-mono text-sm font-bold leading-none">{coach.code}</div>
                    <div
                      className={`text-[10px] font-medium mt-1 leading-none ${
                        isActive ? 'text-orange-100' : isEngine ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      {coach.classCode}
                    </div>
                  </button>
                  {index < train.coachComposition.length - 1 && (
                    <div className="w-2.5 h-1 bg-slate-300 rounded-full shrink-0" aria-hidden="true" />
                  )}
                </React.Fragment>
              );
            })}
          </div>

          {nonBookableNotice && (
            <div className="mt-3 px-3.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 flex items-center gap-2">
              <Info className="w-4 h-4 text-[#0B1F3A] shrink-0" />
              <span>{nonBookableNotice}</span>
            </div>
          )}
        </section>

        {/* Main Workspace: Visual Coach Floorplan + Inspector & Fare Sidebar */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Coach Visual Layout Canvas */}
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
            {loading ? (
              <div className="py-20 text-center text-sm text-slate-500">
                Loading authentic layout for coach <span className="font-mono font-bold">{activeCoachCode}</span>...
              </div>
            ) : error || !layout || !classMeta ? (
              <div className="py-12 text-center text-sm text-red-700">{error || 'Coach unavailable.'}</div>
            ) : (
              <>
                {/* Coach Title + Legend Bar */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-slate-200">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-lg font-bold text-[#0B1F3A]">
                        Coach {layout.coachCode}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="text-sm font-semibold text-[#EA580C]">
                        {classMeta.name} ({layout.classCode})
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1 max-w-xl">
                      {classMeta.layoutDescription}
                    </p>
                  </div>

                  <div className="text-xs font-mono text-slate-600 shrink-0 tabular-nums">
                    <span className="text-emerald-700 font-bold">{layout.availableCount} AVL</span>
                    <span className="mx-1.5 text-slate-300">/</span>
                    <span className="text-red-700">{layout.occupiedCount} BKD</span>
                    <span className="mx-1.5 text-slate-300">/</span>
                    <span>{layout.totalBerths} Total</span>
                  </div>
                </div>

                {/* Berth Legend */}
                <div className="py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                      <span className="w-4 h-4 rounded-sm bg-emerald-50 border-2 border-emerald-500 inline-block" />
                      Available (AVL)
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                      <span className="w-4 h-4 rounded-sm bg-red-50 border-2 border-red-300 inline-block" />
                      Occupied (BKD)
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                      <span className="w-4 h-4 rounded-sm bg-[#EA580C] border-2 border-[#C2410C] inline-block" />
                      Selected (SEL)
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                      <span className="w-4 h-4 rounded-sm bg-slate-100 border-2 border-slate-300 inline-block" />
                      Not Available (N/A)
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-slate-500">
                    {classMeta.isChairCar
                      ? 'WS: Window · MS: Middle · AS: Aisle'
                      : layout.classCode === '2A'
                        ? 'LB: Lower · UB: Upper · SL: Side Lower · SU: Side Upper'
                        : layout.classCode === '1A'
                          ? 'LB: Lower Berth · UB: Upper Berth (Private Cabins/Coupes)'
                          : 'LB: Lower · MB: Middle · UB: Upper · SL: Side Lower · SU: Side Upper'}
                  </span>
                </div>

                {/* Indian Railways Berth Allocation Rule Notice */}
                <div className="mt-4 px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-start gap-2.5 text-xs text-slate-700">
                  <ShieldAlert className="w-4 h-4 text-[#0B1F3A] shrink-0 mt-0.5" />
                  <span>{layout.allocationNotice}</span>
                </div>

                {selectionNotice && (
                  <div className="mt-3 px-3.5 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs font-medium text-amber-900">
                    {selectionNotice}
                  </div>
                )}

                {/* Authentic Class-Specific Coach Chassis */}
                <div className="mt-5 rounded-2xl border-2 border-slate-300 bg-slate-50/70 overflow-hidden">
                  {/* Coach Front Entry Vestibule */}
                  <div className="px-4 py-2.5 bg-slate-200/80 border-b border-slate-300 flex items-center justify-between text-[11px] font-semibold text-slate-700">
                    <span className="inline-flex items-center gap-1.5">
                      <DoorOpen className="w-3.5 h-3.5" /> Entry Door · Washroom
                    </span>
                    <span className="font-mono text-[#0B1F3A]">
                      {layout.coachCode} ({layout.classCode}) FRONT
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      Washroom · Entry Door <DoorOpen className="w-3.5 h-3.5" />
                    </span>
                  </div>

                  {/* FLOORPLAN 1: First AC (1A) Private Cabins & Coupes */}
                  {layout.classCode === '1A' && (
                    <div className="p-4 sm:p-5 space-y-3">
                      <div className="grid grid-cols-12 text-[11px] font-semibold text-slate-500 px-2">
                        <div className="col-span-9">Private Lockable Cabins &amp; Coupes</div>
                        <div className="col-span-3 text-center">Side Corridor</div>
                      </div>
                      {bays.map(([bayNum, cells]) => {
                        const label = cells[0]?.compartmentLabel || `Cabin ${bayNum}`;
                        const isCoupe = cells.length === 2;
                        return (
                          <div
                            key={bayNum}
                            className="grid grid-cols-12 gap-3 items-stretch bg-white border border-slate-200 rounded-xl p-3"
                          >
                            <div className="col-span-9">
                              <div className="flex items-center justify-between mb-2">
                                <span className="text-xs font-bold text-[#0B1F3A] inline-flex items-center gap-1.5">
                                  <Lock className="w-3.5 h-3.5 text-[#EA580C]" />
                                  {label} ({isCoupe ? '2-Berth Coupe' : '4-Berth Cabin'})
                                </span>
                                <span className="text-[11px] text-slate-400">Sliding Door</span>
                              </div>
                              <div className={`grid gap-2 ${isCoupe ? 'grid-cols-2 max-w-xs' : 'grid-cols-2 sm:grid-cols-4'}`}>
                                {cells.map((cell) => renderBerthTile(cell))}
                              </div>
                            </div>
                            <div className="col-span-3 border-l-2 border-dashed border-slate-200 flex flex-col items-center justify-center text-[11px] text-slate-400 font-mono">
                              <span>CORRIDOR</span>
                              <span className="text-[10px] mt-0.5">Window Side</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* FLOORPLAN 2: AC 2-Tier (2A) — 2+2 Facing Main Bay (No Middle Berth) + Side Lower/Upper */}
                  {layout.classCode === '2A' && (
                    <div className="p-4 sm:p-5 space-y-3">
                      <div className="grid grid-cols-12 text-[11px] font-semibold text-slate-500 px-2">
                        <div className="col-span-7">Main Bay (Lower &amp; Upper · Privacy Curtains)</div>
                        <div className="col-span-2 text-center">Aisle</div>
                        <div className="col-span-3 text-center">Side Berths</div>
                      </div>
                      {bays.map(([bayNum, cells]) => {
                        const mainLeft = cells.filter((c) => c.section === 'main_left');
                        const mainRight = cells.filter((c) => c.section === 'main_right');
                        const side = cells.filter((c) => c.section === 'side');
                        return (
                          <div
                            key={bayNum}
                            className="bg-white border border-slate-200 rounded-xl p-3.5"
                          >
                            <div className="flex items-center justify-between text-[11px] text-slate-500 mb-2">
                              <span className="font-semibold text-[#0B1F3A]">Bay {bayNum} · Curtained 2-Tier</span>
                              <span className="font-mono">
                                Berths {cells[0]?.berthNumber}–{cells[cells.length - 1]?.berthNumber}
                              </span>
                            </div>
                            <div className="grid grid-cols-12 gap-2.5 items-center">
                              <div className="col-span-7 space-y-2">
                                <div className="grid grid-cols-2 gap-2">
                                  {mainLeft.map((c) => renderBerthTile(c))}
                                </div>
                                <div className="border-t border-dashed border-slate-200 my-1" />
                                <div className="grid grid-cols-2 gap-2">
                                  {mainRight.map((c) => renderBerthTile(c))}
                                </div>
                              </div>
                              <div className="col-span-2 flex flex-col items-center justify-center text-[10px] font-mono text-slate-400 py-4 border-x border-dashed border-slate-200">
                                <span>AISLE</span>
                              </div>
                              <div className="col-span-3 space-y-2">
                                {side.map((c) => renderBerthTile(c))}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* FLOORPLAN 3: Sleeper (SL), AC 3-Tier (3A), AC 3-Tier Economy (3E) — 3+3 Facing + Side Lower/Upper */}
                  {(layout.classCode === 'SL' ||
                    layout.classCode === '3A' ||
                    layout.classCode === '3E') && (
                    <div className="p-4 sm:p-5 space-y-3">
                      <div className="grid grid-cols-12 text-[11px] font-semibold text-slate-500 px-2">
                        <div className="col-span-7">
                          Main Compartment (Lower · Middle · Upper Facing)
                        </div>
                        <div className="col-span-2 text-center">Corridor</div>
                        <div className="col-span-3 text-center">Side (SL · SU)</div>
                      </div>
                      {bays.map(([bayNum, cells]) => {
                        const mainLeft = cells.filter((c) => c.section === 'main_left');
                        const mainRight = cells.filter((c) => c.section === 'main_right');
                        const side = cells.filter((c) => c.section === 'side');
                        return (
                          <div
                            key={bayNum}
                            className="bg-white border border-slate-200 rounded-xl p-3.5"
                          >
                            <div className="flex items-center justify-between text-[11px] text-slate-500 mb-2">
                              <span className="font-semibold text-[#0B1F3A]">
                                Bay {bayNum}
                                {layout.classCode === '3E'
                                  ? ' · Economy AC Vent'
                                  : layout.classCode === '3A'
                                    ? ' · LHB AC 3-Tier'
                                    : ' · Sleeper Bay'}
                              </span>
                              <span className="font-mono">
                                Berths {cells[0]?.berthNumber}–{cells[cells.length - 1]?.berthNumber}
                              </span>
                            </div>
                            <div className="grid grid-cols-12 gap-2 items-center">
                              <div className="col-span-7 space-y-2">
                                <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                                  {mainLeft.map((c) => renderBerthTile(c, true))}
                                </div>
                                <div className="border-t border-dashed border-slate-200" />
                                <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                                  {mainRight.map((c) => renderBerthTile(c, true))}
                                </div>
                              </div>
                              <div className="col-span-2 flex flex-col items-center justify-center text-[10px] font-mono text-slate-400 py-5 border-x border-dashed border-slate-200">
                                <span>AISLE</span>
                              </div>
                              <div className="col-span-3 space-y-2">
                                {side.map((c) => renderBerthTile(c, true))}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* FLOORPLAN 4: Chair Car Classes — CC (3+2), EC (2+2), 2S (3+3) */}
                  {(layout.classCode === 'CC' ||
                    layout.classCode === 'EC' ||
                    layout.classCode === '2S') && (
                    <div className="p-4 sm:p-5 space-y-2.5">
                      <div className="grid grid-cols-12 text-[11px] font-semibold text-slate-500 px-2">
                        <div className="col-span-5 text-center">
                          Left Wing ({layout.classCode === 'EC' ? '2 Seats' : '3 Seats'})
                        </div>
                        <div className="col-span-2 text-center">Aisle</div>
                        <div className="col-span-5 text-center">
                          Right Wing ({layout.classCode === '2S' ? '3 Seats' : '2 Seats'})
                        </div>
                      </div>
                      {bays.map(([rowNum, cells]) => {
                        const left = cells.filter((c) => c.section === 'row_left');
                        const right = cells.filter((c) => c.section === 'row_right');
                        return (
                          <div
                            key={rowNum}
                            className="bg-white border border-slate-200 rounded-xl px-3 py-2.5 grid grid-cols-12 gap-2 items-center"
                          >
                            <div
                              className={`col-span-5 grid gap-1.5 ${
                                left.length === 2 ? 'grid-cols-2' : 'grid-cols-3'
                              }`}
                            >
                              {left.map((c) => renderBerthTile(c, true))}
                            </div>
                            <div className="col-span-2 text-center font-mono text-[10px] text-slate-400">
                              Row {rowNum}
                            </div>
                            <div
                              className={`col-span-5 grid gap-1.5 ${
                                right.length === 2 ? 'grid-cols-2' : 'grid-cols-3'
                              }`}
                            >
                              {right.map((c) => renderBerthTile(c, true))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Coach Rear Entry Vestibule */}
                  <div className="px-4 py-2.5 bg-slate-200/80 border-t border-slate-300 flex items-center justify-between text-[11px] font-semibold text-slate-700">
                    <span>Rear Exit Door · Bio-Toilet</span>
                    <span className="font-mono text-[#0B1F3A]">{layout.coachCode} REAR</span>
                    <span>Bio-Toilet · Rear Exit Door</span>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Right Sticky Inspector & Booking Summary Panel */}
          <aside className="lg:col-span-4 space-y-4 lg:sticky lg:top-20">
            {/* Inspected Berth Detail Card */}
            {inspectedBerth && layout && (
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500">Berth Inspector</span>
                  <span className="font-mono text-xs font-bold text-[#0B1F3A]">
                    {layout.coachCode} / #{inspectedBerth.berthNumber}
                  </span>
                </div>
                <div className="flex items-baseline justify-between">
                  <div>
                    <div className="font-display text-lg font-bold text-[#0B1F3A]">
                      {inspectedBerth.berthTypeLabel}
                    </div>
                    <div className="text-xs text-slate-500">
                      {inspectedBerth.compartmentLabel} · Code{' '}
                      <span className="font-mono font-semibold">{inspectedBerth.berthType}</span>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-mono font-bold ${
                      isSelected(inspectedBerth.berthNumber)
                        ? 'text-[#EA580C]'
                        : inspectedBerth.status === 'available'
                          ? 'text-emerald-700'
                          : inspectedBerth.status === 'occupied'
                            ? 'text-red-700'
                            : 'text-slate-500'
                    }`}
                  >
                    {isSelected(inspectedBerth.berthNumber)
                      ? 'Selected'
                      : inspectedBerth.status === 'available'
                        ? 'Available'
                        : inspectedBerth.status === 'occupied'
                          ? 'Occupied'
                          : 'Not Available'}
                  </span>
                </div>
                {inspectedBerth.deckNote && (
                  <p className="text-xs text-slate-600 pt-2 border-t border-slate-100">
                    {inspectedBerth.deckNote}
                  </p>
                )}
              </div>
            )}

            {/* Selected Berths & Fare Summary */}
            {layout && (
              <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-base font-bold text-[#0B1F3A]">
                    Selected Berths ({selectedBerths.length}/{MAX_PASSENGERS})
                  </h3>
                  {selectedBerths.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedBerths([])}
                      className="text-xs font-semibold text-slate-500 hover:text-red-600 cursor-pointer"
                    >
                      Clear All
                    </button>
                  )}
                </div>

                {selectedBerths.length === 0 ? (
                  <div className="p-4 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-xs text-slate-600 text-center space-y-1">
                    <p className="font-medium text-[#0B1F3A]">No berths selected yet</p>
                    <p>Tap any green berth on the coach floorplan to select seats for your journey.</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {selectedBerths.map((item, idx) => (
                      <div
                        key={`${item.coachCode}-${item.berthNumber}`}
                        className="flex items-center justify-between px-3 py-2.5 rounded-lg bg-[#FFF7ED] border border-orange-200"
                      >
                        <div>
                          <div className="text-xs font-bold text-[#0B1F3A] font-mono">
                            Passenger {idx + 1}: {item.coachCode}-{item.berthNumber} ({item.berthType})
                          </div>
                          <div className="text-[11px] text-slate-600">
                            {BERTH_TYPE_LABELS[item.berthType]} · {item.compartmentLabel}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedBerths((prev) =>
                              prev.filter((b) => b.berthNumber !== item.berthNumber)
                            )
                          }
                          aria-label={`Remove berth ${item.berthNumber}`}
                          className="p-1 text-slate-500 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Fare Breakdown */}
                <div className="pt-3 border-t border-slate-200 space-y-1.5 text-xs tabular-nums">
                  <div className="flex justify-between text-slate-600">
                    <span>
                      Base Fare ({Math.max(1, selectedBerths.length)} × ₹
                      {layout.farePerPassenger.baseFare})
                    </span>
                    <span className="font-mono">
                      ₹{layout.farePerPassenger.baseFare * Math.max(1, selectedBerths.length)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Reservation &amp; Superfast Charges</span>
                    <span className="font-mono">
                      ₹
                      {(layout.farePerPassenger.reservationCharge +
                        layout.farePerPassenger.superfastCharge +
                        layout.farePerPassenger.cateringCharge) *
                        Math.max(1, selectedBerths.length)}
                    </span>
                  </div>
                  {layout.farePerPassenger.gst > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>GST (5% AC Class)</span>
                      <span className="font-mono">
                        ₹{layout.farePerPassenger.gst * Math.max(1, selectedBerths.length)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-600">
                    <span>GoSeat Convenience Fee</span>
                    <span className="font-mono">
                      ₹{layout.farePerPassenger.convenienceFee * Math.max(1, selectedBerths.length)}
                    </span>
                  </div>
                  <div className="pt-2 border-t border-slate-200 flex justify-between items-baseline text-sm font-bold text-[#0B1F3A]">
                    <span>Total Fare</span>
                    <span className="font-mono text-lg text-[#0B1F3A]">₹{totalEstimatedFare}</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onProceed({
                      train,
                      classCode: layout.classCode,
                      coachCode: layout.coachCode,
                      selectedBerths,
                      farePerPassenger: layout.farePerPassenger,
                      journeyDate,
                      quota,
                    })
                  }
                  className="w-full py-3 px-4 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  {selectedBerths.length > 0
                    ? `Continue with ${selectedBerths.length} Selected Berth${selectedBerths.length > 1 ? 's' : ''}`
                    : 'Continue with Berth Preference'}
                  <ArrowRight className="w-4 h-4" />
                </button>

                <p className="text-[11px] text-slate-500 flex items-start gap-1.5 leading-relaxed">
                  <Sparkles className="w-3.5 h-3.5 text-[#0B1F3A] shrink-0 mt-0.5" />
                  <span>
                    Need more than 1 passenger? Tap up to 6 green berths together, or add passengers on the next step.
                  </span>
                </p>
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Calendar,
  FileText,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import { BERTH_TYPE_LABELS } from '../shared/coachLayouts';
import type {
  BerthTypeCode,
  BookingRecord,
  FavouriteRoute,
  SavedPassenger,
  TravelClassCode,
  UserProfile,
} from '../shared/types';
import { ETicketView } from './ETicketView';
import type { SearchParams } from './HomePage';

interface MyBookingsDashboardProps {
  user: UserProfile | null;
  onOpenAuth: () => void;
  onQuickSearchRoute: (params: SearchParams) => void;
}

export const MyBookingsDashboard: React.FC<MyBookingsDashboardProps> = ({
  user,
  onOpenAuth,
  onQuickSearchRoute,
}) => {
  const [tab, setTab] = useState<'upcoming' | 'previous' | 'cancelled' | 'passengers' | 'routes'>(
    'upcoming'
  );
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [savedPassengers, setSavedPassengers] = useState<SavedPassenger[]>([]);
  const [favouriteRoutes, setFavouriteRoutes] = useState<FavouriteRoute[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<string | null>(null);

  const [activeTicket, setActiveTicket] = useState<BookingRecord | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  // New saved passenger form
  const [spName, setSpName] = useState('');
  const [spAge, setSpAge] = useState(30);
  const [spGender, setSpGender] = useState<SavedPassenger['gender']>('Male');
  const [spBerth, setSpBerth] = useState<BerthTypeCode>('LB');

  const loadDashboard = async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const [bRes, spRes, favRes] = await Promise.all([
        api.getMyBookings(),
        api.getSavedPassengers(),
        api.getFavouriteRoutes(),
      ]);
      setBookings(bRes.bookings);
      setSavedPassengers(spRes.passengers);
      setFavouriteRoutes(favRes.routes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load your dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, [user]);

  const todayIso = new Date().toISOString().slice(0, 10);

  const { upcoming, previous, cancelled } = useMemo(() => {
    const up: BookingRecord[] = [];
    const prev: BookingRecord[] = [];
    const can: BookingRecord[] = [];
    for (const b of bookings) {
      if (b.status === 'CANCELLED') {
        can.push(b);
      } else if (b.journeyDate >= todayIso) {
        up.push(b);
      } else {
        prev.push(b);
      }
    }
    return { upcoming: up, previous: prev, cancelled: can };
  }, [bookings, todayIso]);

  const handleCancelBooking = async (booking: BookingRecord) => {
    setCancellingId(booking.id);
    setActionBanner(null);
    try {
      const res = await api.cancelBooking(booking.id);
      setBookings((prev) => prev.map((b) => (b.id === booking.id ? res.booking : b)));
      setActionBanner(
        `PNR ${booking.pnr} cancelled. Refund of ₹${res.refundDetails.refundAmount} initiated (Cancellation charge ₹${res.refundDetails.cancellationFee}). ${res.refundDetails.policyNote}`
      );
      setTab('cancelled');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancellation failed.');
    } finally {
      setCancellingId(null);
    }
  };

  const handleAddSavedPassenger = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await api.addSavedPassenger({
        fullName: spName,
        age: spAge,
        gender: spGender,
        berthPreference: spBerth,
        nationality: 'India',
      });
      setSavedPassengers((prev) => [...prev, res.passenger]);
      setSpName('');
      setSpAge(30);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save passenger.');
    }
  };

  const handleDeleteSavedPassenger = async (id: string) => {
    await api.deleteSavedPassenger(id);
    setSavedPassengers((prev) => prev.filter((p) => p.id !== id));
  };

  const handleDeleteRoute = async (id: string) => {
    await api.deleteFavouriteRoute(id);
    setFavouriteRoutes((prev) => prev.filter((r) => r.id !== id));
  };

  if (!user) {
    return (
      <div className="min-h-[75vh] bg-[#F8FAFC] flex items-center justify-center px-4 py-16">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md w-full text-center space-y-4">
          <h1 className="font-display text-2xl font-bold text-[#0B1F3A]">My Bookings Dashboard</h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            Sign in to view upcoming train journeys, download Electronic Reservation Slips, track cancellation refunds, and manage saved passenger profiles.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="w-full py-3 px-5 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] text-white text-sm font-semibold cursor-pointer"
          >
            Sign In or Try Demo Passenger Account
          </button>
        </div>
      </div>
    );
  }

  const displayedList = tab === 'upcoming' ? upcoming : tab === 'previous' ? previous : cancelled;

  return (
    <div className="min-h-screen bg-[#F8FAFC] pb-16">
      {/* Header */}
      <div className="bg-[#0B1F3A] text-white border-b border-slate-800 no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
                {user.fullName}&apos;s Journeys
              </h1>
              <p className="text-xs text-slate-300 mt-1 flex flex-wrap items-center gap-2">
                <span>{user.email}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">+91 {user.mobile}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  {user.irctcLinked
                    ? `IRCTC Linked (${user.irctcUserId})`
                    : 'IRCTC Not Linked'}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenAuth}
              className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white cursor-pointer self-start sm:self-auto"
            >
              Manage IRCTC Account
            </button>
          </div>

          {/* Dashboard Tabs */}
          <div className="mt-6 flex flex-wrap gap-1.5">
            {(
              [
                ['upcoming', `Upcoming (${upcoming.length})`],
                ['previous', `Previous (${previous.length})`],
                ['cancelled', `Cancelled & Refunds (${cancelled.length})`],
                ['passengers', `Saved Passengers (${savedPassengers.length})`],
                ['routes', `Favourite Routes (${favouriteRoutes.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  tab === id
                    ? 'bg-[#EA580C] text-white'
                    : 'bg-white/10 text-slate-200 hover:bg-white/15'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 space-y-5">
        {error && (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}
        {actionBanner && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-medium">
            {actionBanner}
          </div>
        )}

        {/* Active E-Ticket Full View */}
        {activeTicket && (
          <div className="mb-6">
            <ETicketView booking={activeTicket} onClose={() => setActiveTicket(null)} />
          </div>
        )}

        {/* Bookings Tabs */}
        {(tab === 'upcoming' || tab === 'previous' || tab === 'cancelled') && (
          <div className="space-y-4 no-print">
            {loading ? (
              <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
                Loading your reservations...
              </div>
            ) : displayedList.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
                <div className="font-display text-lg font-bold text-[#0B1F3A]">
                  No {tab} train bookings yet
                </div>
                <p className="text-xs text-slate-500">
                  Your reservations and refund history will appear here immediately after booking.
                </p>
              </div>
            ) : (
              displayedList.map((b) => (
                <article
                  key={b.id}
                  className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono font-bold text-[#0B1F3A]">PNR {b.pnr}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{b.bookingRef}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{b.journeyDate}</span>
                      </div>
                      <h2 className="font-display text-lg font-bold text-[#0B1F3A] mt-0.5">
                        {b.trainNumber} · {b.trainName}
                      </h2>
                    </div>

                    <div className="text-left sm:text-right">
                      <div
                        className={`font-mono text-sm font-bold ${
                          b.status === 'CONFIRMED'
                            ? 'text-emerald-700'
                            : b.status === 'CANCELLED'
                              ? 'text-red-700'
                              : 'text-amber-700'
                        }`}
                      >
                        {b.status}
                      </div>
                      <div className="font-mono text-xs text-slate-600 tabular-nums mt-0.5">
                        Total Paid: ₹{b.totalFare} ({b.classCode} / {b.quota})
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center text-xs">
                    <div className="md:col-span-5">
                      <div className="font-bold text-[#0B1F3A] text-sm">
                        {b.fromName} ({b.fromCode}) → {b.toName} ({b.toCode})
                      </div>
                      <div className="font-mono text-slate-500 mt-1">
                        Dep {b.departureTime} · Arr {b.arrivalTime} · Coach {b.coachCode}
                      </div>
                    </div>

                    <div className="md:col-span-4 space-y-1">
                      {b.passengers.map((p, idx) => (
                        <div key={p.id || idx} className="text-slate-700">
                          <span className="font-semibold text-[#0B1F3A]">{p.fullName}</span>{' '}
                          <span className="font-mono text-[11px] text-slate-500">
                            ({p.currentStatus})
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="md:col-span-3 flex flex-wrap md:justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveTicket(b)}
                        className="px-3.5 py-2 rounded-lg bg-[#0B1F3A] hover:bg-[#132B4C] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        View E-Ticket
                      </button>

                      {tab === 'upcoming' && b.status !== 'CANCELLED' && (
                        <button
                          type="button"
                          disabled={cancellingId === b.id}
                          onClick={() => handleCancelBooking(b)}
                          className="px-3.5 py-2 rounded-lg border border-red-300 text-red-700 hover:bg-red-50 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          {cancellingId === b.id ? 'Cancelling...' : 'Cancel Ticket'}
                        </button>
                      )}
                    </div>
                  </div>

                  {b.status === 'CANCELLED' && (
                    <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                        <RotateCcw className="w-3.5 h-3.5" />
                        Refund Tracking: {b.refundStatus || 'REFUND_INITIATED'}
                      </span>
                      <span className="font-mono font-bold text-[#0B1F3A] tabular-nums">
                        Refund Amount: ₹{b.refundAmount}
                      </span>
                    </div>
                  )}
                </article>
              ))
            )}
          </div>
        )}

        {/* Saved Passengers Tab */}
        {tab === 'passengers' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start no-print">
            <form
              onSubmit={handleAddSavedPassenger}
              className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
            >
              <div className="flex items-center gap-2 font-display text-base font-bold text-[#0B1F3A]">
                <UserPlus className="w-4 h-4 text-[#EA580C]" />
                Add Saved Passenger Profile
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={spName}
                  onChange={(e) => setSpName(e.target.value)}
                  placeholder="e.g. Kavita Nair"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Age</label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={120}
                    value={spAge}
                    onChange={(e) => setSpAge(Number(e.target.value) || 1)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Gender</label>
                  <select
                    value={spGender}
                    onChange={(e) => setSpGender(e.target.value as SavedPassenger['gender'])}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Transgender">Transgender</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Default Berth Preference
                </label>
                <select
                  value={spBerth}
                  onChange={(e) => setSpBerth(e.target.value as BerthTypeCode)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  {(['LB', 'MB', 'UB', 'SL', 'SU', 'WS', 'NO_PREF'] as BerthTypeCode[]).map((b) => (
                    <option key={b} value={b}>
                      {BERTH_TYPE_LABELS[b]} ({b})
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                className="w-full py-2.5 px-4 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Save Passenger Profile
              </button>
            </form>

            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
              <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                Master Passenger List ({savedPassengers.length})
              </h2>
              {savedPassengers.length === 0 ? (
                <p className="text-xs text-slate-500">No saved passengers yet.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {savedPassengers.map((sp) => (
                    <div
                      key={sp.id}
                      className="py-3 flex items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <div className="font-bold text-[#0B1F3A] text-sm">{sp.fullName}</div>
                        <div className="text-slate-500 mt-0.5">
                          {sp.age} yrs · {sp.gender} · Pref:{' '}
                          <span className="font-mono">{sp.berthPreference}</span> · {sp.nationality}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteSavedPassenger(sp.id)}
                        className="p-2 text-slate-400 hover:text-red-600 cursor-pointer"
                        aria-label={`Remove ${sp.fullName}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Favourite Routes Tab */}
        {tab === 'routes' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 no-print">
            {favouriteRoutes.length === 0 ? (
              <div className="md:col-span-3 bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
                No favourite routes saved yet. Click &quot;Save Route&quot; on any train search results page.
              </div>
            ) : (
              favouriteRoutes.map((r) => (
                <div
                  key={r.id}
                  className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-sm font-bold text-[#0B1F3A]">
                        {r.fromCode} → {r.toCode}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteRoute(r.id)}
                        className="text-slate-400 hover:text-red-600 cursor-pointer"
                        aria-label="Remove favourite route"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="text-sm font-semibold text-slate-700 mt-1">
                      {r.fromName} to {r.toName}
                    </div>
                    <div className="text-xs text-slate-500 mt-1 flex items-center gap-1.5">
                      <Bookmark className="w-3.5 h-3.5 text-[#EA580C]" />
                      Preferred Class: <span className="font-mono">{r.preferredClass}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onQuickSearchRoute({
                        from: r.fromCode,
                        to: r.toCode,
                        date: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
                        returnDate: '',
                        travelClass: r.preferredClass as TravelClassCode,
                        quota: 'GN',
                      })
                    }
                    className="w-full py-2 px-3 rounded-lg bg-[#0B1F3A] hover:bg-[#132B4C] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Calendar className="w-3.5 h-3.5" />
                    Search Tomorrow&apos;s Trains
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
};

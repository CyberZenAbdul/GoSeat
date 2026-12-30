import React, { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  ClipboardList,
  Lock,
  Megaphone,
  Server,
  ShieldCheck,
  TrainFront,
  Users,
} from 'lucide-react';
import { api, setAuthToken } from '../lib/api';
import { PAYMENT_METHODS } from '../shared/paymentMethods';
import type { PaymentMethodId, SupportTicket, TravelClassCode, UserProfile } from '../shared/types';

interface AdminDashboardProps {
  user: UserProfile | null;
  onUserChange: (user: UserProfile | null) => void;
}

type AdminTab = 'overview' | 'bookings' | 'trains' | 'passengers' | 'support' | 'integrations' | 'audit';

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ user, onUserChange }) => {
  const [bootstrap, setBootstrap] = useState<{
    configuredViaEnv: boolean;
    claimed: boolean;
    requiresFirstRunClaim: boolean;
  } | null>(null);

  const [claimName, setClaimName] = useState('GoSeat Operations Admin');
  const [claimEmail, setClaimEmail] = useState('admin@goseat.in');
  const [passwordInput, setPasswordInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  const [tab, setTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<Awaited<ReturnType<typeof api.getAdminOverview>> | null>(
    null
  );
  const [loadingData, setLoadingData] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Announcement publish form
  const [annTitle, setAnnTitle] = useState('');
  const [annCategory, setAnnCategory] = useState('Service');
  const [annSummary, setAnnSummary] = useState('');

  // Support ticket inline response drafts
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  // Public UPI & Custom Payment Gateway config (non-secret fields only)
  const [pgUpiVpa, setPgUpiVpa] = useState('');
  const [pgUpiName, setPgUpiName] = useState('');
  const [pgCustomName, setPgCustomName] = useState('');
  const [pgCustomUrl, setPgCustomUrl] = useState('');
  const [pgYoupiUrl, setPgYoupiUrl] = useState('');
  const [pgYoupiMerchantId, setPgYoupiMerchantId] = useState('');
  const [pgEnabledMethods, setPgEnabledMethods] = useState<PaymentMethodId[]>(
    PAYMENT_METHODS.map((m) => m.id)
  );
  const [pgSaving, setPgSaving] = useState(false);
  const [webhookSample, setWebhookSample] = useState<{
    webhookUrl: string;
    callbackUrl: string;
    samplePayload: string;
    signature: string;
    usingLiveSecret: boolean;
    curlCommand: string;
  } | null>(null);
  const [copiedCurl, setCopiedCurl] = useState(false);

  const isAdmin = user?.role === 'admin';

  useEffect(() => {
    api
      .getAdminBootstrapStatus()
      .then(setBootstrap)
      .catch(() => {});
  }, []);

  const loadOverview = async () => {
    if (!isAdmin) return;
    setLoadingData(true);
    try {
      const data = await api.getAdminOverview();
      setOverview(data);
      if (data.paymentConfig) {
        setPgUpiVpa(data.paymentConfig.merchantUpiVpa);
        setPgUpiName(data.paymentConfig.merchantUpiName);
        setPgYoupiUrl(data.paymentConfig.youpiApiUrl || '');
        setPgYoupiMerchantId(data.paymentConfig.youpiMerchantId || '');
        setPgCustomName(data.paymentConfig.customGatewayName);
        setPgCustomUrl(data.paymentConfig.customGatewayCheckoutUrl);
        setPgEnabledMethods(data.paymentConfig.enabledMethods);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to load admin metrics.');
    } finally {
      setLoadingData(false);
    }
  };

  useEffect(() => {
    if (isAdmin) {
      loadOverview();
    }
  }, [isAdmin]);

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      const res = await api.claimAdmin({
        fullName: claimName,
        email: claimEmail,
        password: passwordInput,
      });
      setAuthToken(res.token);
      onUserChange(res.user);
      setPasswordInput('');
      setBootstrap({ configuredViaEnv: false, claimed: true, requiresFirstRunClaim: false });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Admin claim failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      const res = await api.adminLogin(passwordInput);
      setAuthToken(res.token);
      onUserChange(res.user);
      setPasswordInput('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Invalid admin passcode.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleToggleTrainActive = async (trainNumber: string, active: boolean) => {
    setStatusMsg(null);
    await api.adminUpdateTrain(trainNumber, { active });
    setStatusMsg(`Updated train ${trainNumber} operational status.`);
    await loadOverview();
  };

  const handleAdjustAvailability = async (
    trainNumber: string,
    classCode: TravelClassCode,
    availableCount: number
  ) => {
    setStatusMsg(null);
    await api.adminUpdateTrain(trainNumber, { classCode, availableCount });
    setStatusMsg(`Updated ${trainNumber} (${classCode}) sandbox inventory to ${availableCount} seats.`);
    await loadOverview();
  };

  const handleResolveTicket = async (
    ticketId: string,
    status: SupportTicket['status'],
    response: string
  ) => {
    setStatusMsg(null);
    await api.adminUpdateSupport(ticketId, { status, adminResponse: response });
    setStatusMsg(`Support ticket updated to ${status}.`);
    await loadOverview();
  };

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    await api.adminPublishAnnouncement({
      title: annTitle,
      category: annCategory,
      summary: annSummary,
    });
    setAnnTitle('');
    setAnnSummary('');
    setStatusMsg('New railway announcement published to homepage.');
    await loadOverview();
  };

  // Unauthenticated or Non-Admin Gate
  if (!isAdmin) {
    return (
      <div className="min-h-[80vh] bg-[#F8FAFC] flex items-center justify-center px-4 py-14">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md w-full space-y-5">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[#0B1F3A] text-white flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold text-[#0B1F3A]">
                {bootstrap?.requiresFirstRunClaim
                  ? 'First-Run Admin Setup'
                  : 'Admin Operations Sign In'}
              </h1>
              <p className="text-xs text-slate-500">
                Role-based access control protected console
              </p>
            </div>
          </div>

          {authError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {authError}
            </div>
          )}

          {bootstrap?.requiresFirstRunClaim ? (
            <form onSubmit={handleClaimAdmin} className="space-y-4">
              <p className="text-xs text-slate-600 bg-slate-50 p-3 rounded-lg border border-slate-200 leading-relaxed">
                No <span className="font-mono">ADMIN_PASSCODE</span> environment variable is set yet. Claim this instance by creating your first administrator password (hashed server-side with scrypt; one-time setup locks automatically).
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Admin Name</label>
                <input
                  type="text"
                  required
                  value={claimName}
                  onChange={(e) => setClaimName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Admin Email</label>
                <input
                  type="email"
                  required
                  value={claimEmail}
                  onChange={(e) => setClaimEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Set Admin Password (min 8 chars)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="Choose a strong admin password"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                />
              </div>
              <button
                type="submit"
                disabled={authLoading}
                className="w-full py-2.5 px-4 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] text-white text-sm font-semibold cursor-pointer"
              >
                {authLoading ? 'Claiming Admin Console...' : 'Claim Administrator Access'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleAdminLogin} className="space-y-4">
              <p className="text-xs text-slate-600">
                Enter your configured administrator passcode to access booking telemetry, train fleet management, API compliance status, and audit logs.
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Administrator Passcode
                </label>
                <input
                  type="password"
                  required
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="Enter admin passcode"
                  className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                />
              </div>
              <button
                type="submit"
                disabled={authLoading}
                className="w-full py-2.5 px-4 rounded-xl bg-[#0B1F3A] hover:bg-[#132B4C] text-white text-sm font-semibold cursor-pointer"
              >
                {authLoading ? 'Verifying...' : 'Sign In as Administrator'}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] pb-16">
      <div className="bg-[#0B1F3A] text-white border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-7">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs text-slate-300 font-mono">
                RBAC Protected · Signed in as {user.email}
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-0.5">
                GoSeat Operations &amp; Railway Integration Console
              </h1>
            </div>
            <button
              type="button"
              onClick={loadOverview}
              className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white cursor-pointer"
            >
              Refresh Metrics
            </button>
          </div>

          <div className="mt-5 flex flex-wrap gap-1.5">
            {(
              [
                ['overview', 'Analytics', Activity],
                ['bookings', 'Bookings & Refunds', ClipboardList],
                ['trains', 'Train Fleet', TrainFront],
                ['passengers', 'Passengers', Users],
                ['support', 'Support Desk', Megaphone],
                ['integrations', 'IRCTC / API Status', Server],
                ['audit', 'Audit Logs', ShieldCheck],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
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

      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 space-y-6">
        {statusMsg && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-900">
            {statusMsg}
          </div>
        )}

        {loadingData || !overview ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
            Loading operations console...
          </div>
        ) : (
          <>
            {/* OVERVIEW TAB */}
            {tab === 'overview' && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  {[
                    ['Gross Confirmed Fare', `₹${overview.metrics.grossRevenue.toLocaleString('en-IN')}`],
                    ['Total Bookings', String(overview.metrics.totalBookings)],
                    ['Registered Passengers', String(overview.metrics.totalPassengers)],
                    ['Active Trains', String(overview.metrics.activeTrains)],
                    ['Confirmed Tickets', String(overview.metrics.confirmedBookings)],
                    ['Cancelled Tickets', String(overview.metrics.cancelledBookings)],
                    ['Refunds Issued', `₹${overview.metrics.totalRefunds.toLocaleString('en-IN')}`],
                    ['Open Support Tickets', String(overview.metrics.openSupportTickets)],
                  ].map(([label, val]) => (
                    <div key={label} className="bg-white border border-slate-200 rounded-xl p-5">
                      <div className="text-xs text-slate-500 font-medium">{label}</div>
                      <div className="font-mono text-2xl font-bold text-[#0B1F3A] mt-1.5 tabular-nums">
                        {val}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Publish Announcement */}
                <form
                  onSubmit={handlePublishAnnouncement}
                  className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 max-w-2xl"
                >
                  <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                    Publish Homepage Service Announcement
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <input
                        type="text"
                        required
                        value={annTitle}
                        onChange={(e) => setAnnTitle(e.target.value)}
                        placeholder="Announcement headline"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <select
                      value={annCategory}
                      onChange={(e) => setAnnCategory(e.target.value)}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    >
                      <option value="Service">Service</option>
                      <option value="Advisory">Advisory</option>
                      <option value="New Train">New Train</option>
                      <option value="Safety">Safety</option>
                    </select>
                  </div>
                  <textarea
                    rows={2}
                    required
                    value={annSummary}
                    onChange={(e) => setAnnSummary(e.target.value)}
                    placeholder="Operational details visible to passengers..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-[#0B1F3A] hover:bg-[#132B4C] text-white text-xs font-semibold cursor-pointer"
                  >
                    Publish Announcement
                  </button>
                </form>
              </div>
            )}

            {/* BOOKINGS & TRANSACTIONS TAB */}
            {tab === 'bookings' && (
              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 font-display text-base font-bold text-[#0B1F3A]">
                  Booking &amp; Payment Transaction Ledger ({overview.bookings.length})
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-4 font-semibold">PNR / Ref</th>
                        <th className="py-2.5 px-4 font-semibold">Train &amp; Route</th>
                        <th className="py-2.5 px-4 font-semibold">Date / Class</th>
                        <th className="py-2.5 px-4 font-semibold">Status</th>
                        <th className="py-2.5 px-4 font-semibold">Payment</th>
                        <th className="py-2.5 px-4 font-semibold text-right">Fare / Refund</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {overview.bookings.map((b) => (
                        <tr key={b.id} className="hover:bg-slate-50">
                          <td className="py-3 px-4">
                            <div className="font-bold text-[#0B1F3A]">{b.pnr}</div>
                            <div className="text-[11px] text-slate-500">{b.bookingRef}</div>
                          </td>
                          <td className="py-3 px-4 font-sans">
                            <div className="font-semibold text-[#0B1F3A]">
                              {b.trainNumber} · {b.trainName}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {b.fromCode} → {b.toCode} ({b.passengers.length} pax)
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div>{b.journeyDate}</div>
                            <div className="text-[11px] text-slate-500">
                              {b.classCode} / {b.coachCode} / {b.quota}
                            </div>
                          </td>
                          <td className="py-3 px-4 font-bold">{b.status}</td>
                          <td className="py-3 px-4">
                            <div>{b.paymentStatus}</div>
                            <div className="text-[11px] text-slate-500">{b.paymentOrderId}</div>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="font-bold text-[#0B1F3A]">₹{b.totalFare}</div>
                            {b.refundAmount > 0 && (
                              <div className="text-[11px] text-emerald-700">
                                Refund ₹{b.refundAmount}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* TRAIN FLEET MANAGEMENT TAB */}
            {tab === 'trains' && (
              <div className="space-y-4">
                {overview.trains.map((t) => (
                  <div
                    key={t.trainNumber}
                    className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <span className="font-mono font-bold text-[#0B1F3A] text-sm">
                          {t.trainNumber}
                        </span>
                        <span className="mx-2 text-slate-300">·</span>
                        <span className="font-display font-bold text-base text-[#0B1F3A]">
                          {t.trainName}
                        </span>
                        <span className="ml-2 text-xs text-slate-500">
                          ({t.category} · {t.zone})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggleTrainActive(t.trainNumber, !t.active)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                          t.active
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-slate-100 text-slate-600 border border-slate-300'
                        }`}
                      >
                        {t.active ? 'Active in Search (Click to Pause)' : 'Paused (Click to Activate)'}
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 text-xs">
                      {t.classes.map((c) => (
                        <div
                          key={c.classCode}
                          className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2"
                        >
                          <div className="flex justify-between font-mono font-bold text-[#0B1F3A]">
                            <span>{c.classCode}</span>
                            <span>₹{c.baseFare}</span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-slate-600">AVL {c.availableCount}</span>
                            <div className="flex gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  handleAdjustAvailability(
                                    t.trainNumber,
                                    c.classCode,
                                    Math.max(0, c.availableCount - 5)
                                  )
                                }
                                className="px-2 py-0.5 bg-white border border-slate-300 rounded font-mono cursor-pointer"
                              >
                                -5
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleAdjustAvailability(
                                    t.trainNumber,
                                    c.classCode,
                                    c.availableCount + 5
                                  )
                                }
                                className="px-2 py-0.5 bg-white border border-slate-300 rounded font-mono cursor-pointer"
                              >
                                +5
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* PASSENGERS DIRECTORY TAB */}
            {tab === 'passengers' && (
              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 font-display text-base font-bold text-[#0B1F3A]">
                  Registered Users ({overview.users.length})
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-4 font-semibold">Name</th>
                        <th className="py-2.5 px-4 font-semibold">Email &amp; Mobile</th>
                        <th className="py-2.5 px-4 font-semibold">Role</th>
                        <th className="py-2.5 px-4 font-semibold">IRCTC Link</th>
                        <th className="py-2.5 px-4 font-semibold">Joined</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {overview.users.map((u) => (
                        <tr key={u.id}>
                          <td className="py-3 px-4 font-semibold text-[#0B1F3A]">{u.fullName}</td>
                          <td className="py-3 px-4">
                            <div>{u.email}</div>
                            <div className="font-mono text-slate-500">+91 {u.mobile}</div>
                          </td>
                          <td className="py-3 px-4 font-mono">{u.role}</td>
                          <td className="py-3 px-4 font-mono">
                            {u.irctcLinked ? u.irctcUserId : 'Not Linked'}
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-500">
                            {u.createdAt.slice(0, 10)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* SUPPORT DESK TAB */}
            {tab === 'support' && (
              <div className="space-y-4">
                {overview.supportTickets.map((t) => (
                  <div
                    key={t.id}
                    className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono font-bold text-[#0B1F3A]">{t.ticketNumber}</span>
                        <span className="mx-2 text-slate-300">·</span>
                        <span className="font-semibold text-slate-800">{t.subject}</span>
                        {t.pnr && <span className="ml-2 font-mono text-slate-500">PNR {t.pnr}</span>}
                      </div>
                      <span className="font-mono font-bold text-[#EA580C]">{t.status}</span>
                    </div>
                    <p className="text-slate-600">
                      <strong>{t.userEmail}:</strong> {t.message}
                    </p>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={replyDrafts[t.id] ?? t.adminResponse ?? ''}
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))
                        }
                        placeholder="Write support response..."
                        className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          handleResolveTicket(
                            t.id,
                            'RESOLVED',
                            replyDrafts[t.id] ?? t.adminResponse ?? 'Resolved by GoSeat Support.'
                          )
                        }
                        className="px-4 py-2 rounded-lg bg-[#0B1F3A] text-white font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Mark Resolved
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* OFFICIAL IRCTC / CRIS / RAZORPAY INTEGRATION STATUS TAB */}
            {tab === 'integrations' && (
              <div className="space-y-6">
                <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-display text-lg font-bold text-[#0B1F3A]">
                        Indian Railways (IRCTC PSP / CRIS / NTES) &amp; Razorpay Status
                      </h2>
                      <p className="text-xs text-slate-600 mt-1">
                        {overview.integrationStatus.exactBerthSelectionNotice}
                      </p>
                    </div>
                    <span className="font-mono text-xs font-bold text-[#EA580C]">
                      MODE: {overview.integrationStatus.mode.toUpperCase()}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                    {overview.integrationStatus.complianceChecklist.map((c) => (
                      <div
                        key={c.item}
                        className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-[#0B1F3A]">{c.item}</span>
                          <span
                            className={`font-mono font-semibold shrink-0 ${
                              c.status === 'implemented' ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {c.status === 'implemented' ? 'Ready' : 'Needs Credentials'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 leading-relaxed">{c.detail}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Public Merchant UPI & Custom Payment Gateway Settings (No Secret Inputs) */}
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setPgSaving(true);
                    setStatusMsg(null);
                    try {
                      const res = await api.adminUpdatePaymentConfig({
                        merchantUpiVpa: pgUpiVpa.trim(),
                        merchantUpiName: pgUpiName.trim(),
                        youpiApiUrl: pgYoupiUrl.trim(),
                        youpiMerchantId: pgYoupiMerchantId.trim(),
                        customGatewayName: pgCustomName.trim(),
                        customGatewayCheckoutUrl: pgCustomUrl.trim(),
                        enabledMethods: pgEnabledMethods,
                      });
                      setPgUpiVpa(res.paymentConfig.merchantUpiVpa);
                      setPgUpiName(res.paymentConfig.merchantUpiName);
                      setPgYoupiUrl(res.paymentConfig.youpiApiUrl || '');
                      setPgYoupiMerchantId(res.paymentConfig.youpiMerchantId || '');
                      setPgCustomName(res.paymentConfig.customGatewayName);
                      setPgCustomUrl(res.paymentConfig.customGatewayCheckoutUrl);
                      setPgEnabledMethods(res.paymentConfig.enabledMethods);
                      setStatusMsg('Payment gateway preferences saved successfully.');
                    } catch (err) {
                      setStatusMsg(
                        err instanceof Error ? err.message : 'Unable to save payment configuration.'
                      );
                    } finally {
                      setPgSaving(false);
                    }
                  }}
                  className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5"
                >
                  <div>
                    <h2 className="font-display text-lg font-bold text-[#0B1F3A]">
                      UPI &amp; Custom Payment Gateway Settings
                    </h2>
                    <p className="text-xs text-slate-600 mt-1">
                      Configure your public Merchant UPI ID (for Live QR &amp; PhonePe/GPay/Paytm/BHIM intents), custom gateway checkout URL, and active checkout methods. Keep private gateway API keys &amp; webhook secrets exclusively in server environment variables.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Merchant UPI ID (VPA)
                      </label>
                      <input
                        type="text"
                        value={pgUpiVpa}
                        onChange={(e) => setPgUpiVpa(e.target.value)}
                        placeholder="yourbusiness@icici"
                        className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Merchant Display Name
                      </label>
                      <input
                        type="text"
                        value={pgUpiName}
                        onChange={(e) => setPgUpiName(e.target.value)}
                        placeholder="GoSeat Railways"
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Custom Payment Gateway Name
                      </label>
                      <input
                        type="text"
                        value={pgCustomName}
                        onChange={(e) => setPgCustomName(e.target.value)}
                        placeholder="My Own Payment Gateway"
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Custom Gateway Checkout URL (HTTPS only)
                      </label>
                      <input
                        type="url"
                        value={pgCustomUrl}
                        onChange={(e) => setPgCustomUrl(e.target.value)}
                        placeholder="https://pay.yourdomain.com/checkout"
                        className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        YouPI-PG Server URL (HTTPS only)
                      </label>
                      <input
                        type="url"
                        value={pgYoupiUrl}
                        onChange={(e) => setPgYoupiUrl(e.target.value)}
                        placeholder="https://your-youpi-pg.onrender.com"
                        className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        YouPI-PG Merchant ID (X-Merchant-Id UUID)
                      </label>
                      <input
                        type="text"
                        value={pgYoupiMerchantId}
                        onChange={(e) => setPgYoupiMerchantId(e.target.value)}
                        placeholder="your-youpi-merchant-uuid"
                        className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 font-mono">
                    YouPI-PG webhook endpoint: POST /api/payments/youpi-webhook · Header: X-Gateway-Signature: sha256=&lt;hmac&gt; · Set YOUPI_WEBHOOK_SECRET in server Secrets
                  </div>

                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-700">
                      Enabled Checkout Methods ({pgEnabledMethods.length}/{PAYMENT_METHODS.length})
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                      {PAYMENT_METHODS.map((pm) => {
                        const checked = pgEnabledMethods.includes(pm.id);
                        return (
                          <label
                            key={pm.id}
                            className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                              checked
                                ? 'border-[#EA580C] bg-[#FFF7ED] text-[#0B1F3A] font-semibold'
                                : 'border-slate-200 bg-white text-slate-600'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setPgEnabledMethods((prev) =>
                                  prev.includes(pm.id)
                                    ? prev.filter((id) => id !== pm.id)
                                    : [...prev, pm.id]
                                )
                              }
                              className="accent-[#EA580C]"
                            />
                            <span className="truncate">{pm.shortLabel}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="text-[11px] text-slate-500 font-mono">
                        Webhook: POST /api/payments/custom-webhook
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const sample = await api.adminTestWebhookSignature();
                            setWebhookSample(sample);
                          } catch (err) {
                            setStatusMsg(
                              err instanceof Error ? err.message : 'Unable to generate test webhook.'
                            );
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:border-[#0B1F3A] text-[11px] font-semibold text-[#0B1F3A] cursor-pointer"
                      >
                        Generate Test Webhook &amp; Curl
                      </button>
                    </div>
                    <button
                      type="submit"
                      disabled={pgSaving}
                      className="px-5 py-2.5 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] text-white text-xs font-bold transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      {pgSaving ? 'Saving...' : 'Save Payment Settings'}
                    </button>
                  </div>

                  {webhookSample && (
                    <div className="p-4 rounded-xl bg-[#0B1F3A] text-slate-100 space-y-2 text-[11px] font-mono">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-orange-300">
                          {webhookSample.usingLiveSecret
                            ? 'Signed with live CUSTOM_PG_WEBHOOK_SECRET'
                            : 'Sample preview (set CUSTOM_PG_WEBHOOK_SECRET in server Secrets for live verification)'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(webhookSample.curlCommand).catch(() => {});
                            setCopiedCurl(true);
                            window.setTimeout(() => setCopiedCurl(false), 1600);
                          }}
                          className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-white font-sans font-semibold cursor-pointer"
                        >
                          {copiedCurl ? 'Copied' : 'Copy Curl'}
                        </button>
                      </div>
                      <div className="text-slate-300 break-all">
                        Callback pattern: {webhookSample.callbackUrl}
                      </div>
                      <pre className="p-3 rounded-lg bg-slate-950/60 overflow-x-auto text-[11px] leading-relaxed text-emerald-300">
                        {webhookSample.curlCommand}
                      </pre>
                    </div>
                  )}
                </form>

                <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-200 font-display text-base font-bold text-[#0B1F3A]">
                    Required Server Environment Variables (.env.example)
                  </div>
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-4 font-semibold">Variable</th>
                        <th className="py-2.5 px-4 font-semibold">Purpose</th>
                        <th className="py-2.5 px-4 font-semibold text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {overview.integrationStatus.requiredEnvVars.map((ev) => (
                        <tr key={ev.name}>
                          <td className="py-2.5 px-4 font-mono font-semibold text-[#0B1F3A]">
                            {ev.name}
                          </td>
                          <td className="py-2.5 px-4 text-slate-600">{ev.purpose}</td>
                          <td className="py-2.5 px-4 text-right font-mono">
                            {ev.configured ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Configured
                              </span>
                            ) : (
                              <span className="text-slate-500">Not Set (Sandbox)</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* SECURITY AUDIT LOGS TAB */}
            {tab === 'audit' && (
              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 font-display text-base font-bold text-[#0B1F3A]">
                  Security &amp; Operations Audit Trail ({overview.auditLogs.length})
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-4 font-semibold">Timestamp</th>
                        <th className="py-2.5 px-4 font-semibold">Action</th>
                        <th className="py-2.5 px-4 font-semibold">Actor</th>
                        <th className="py-2.5 px-4 font-semibold">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {overview.auditLogs.map((log) => (
                        <tr key={log.id}>
                          <td className="py-2.5 px-4 font-mono text-slate-500 whitespace-nowrap">
                            {log.createdAt.replace('T', ' ').slice(0, 19)}
                          </td>
                          <td className="py-2.5 px-4 font-mono font-bold text-[#0B1F3A]">
                            {log.action}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-slate-600">
                            {log.actorEmail || 'anonymous'}
                          </td>
                          <td className="py-2.5 px-4 text-slate-700">{log.details}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

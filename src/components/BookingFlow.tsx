import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Plus,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { api } from '../lib/api';
import { BERTH_TYPE_LABELS, CLASS_METADATA, getAllowedBerthPreferences } from '../shared/coachLayouts';
import { formatDuration } from '../shared/railwayData';
import type {
  BerthTypeCode,
  BookingRecord,
  CoachLayoutResponse,
  PassengerInput,
  PaymentGatewaySession,
  PaymentMethodId,
  QuotaCode,
  SavedPassenger,
  TrainSearchResult,
  TravelClassCode,
  UserProfile,
} from '../shared/types';
import type { SelectedBerthItem } from './CoachBerthSelector';
import { ETicketView } from './ETicketView';
import { PaymentCheckoutPanel } from './PaymentCheckoutPanel';

export interface BookingDraft {
  train: TrainSearchResult;
  classCode: TravelClassCode;
  coachCode: string;
  selectedBerths: SelectedBerthItem[];
  farePerPassenger: CoachLayoutResponse['farePerPassenger'];
  journeyDate: string;
  returnDate?: string;
  quota: QuotaCode;
}

interface BookingFlowProps {
  draft: BookingDraft;
  user: UserProfile | null;
  onOpenAuth: () => void;
  onBackToCoach: () => void;
  onGoToBookings: () => void;
}

export const BookingFlow: React.FC<BookingFlowProps> = ({
  draft,
  user,
  onOpenAuth,
  onBackToCoach,
  onGoToBookings,
}) => {
  const [step, setStep] = useState<'passengers' | 'review-pay' | 'confirmed'>('passengers');

  const allowedBerths = getAllowedBerthPreferences(draft.classCode);

  const [passengers, setPassengers] = useState<PassengerInput[]>(() => {
    if (draft.selectedBerths.length > 0) {
      return draft.selectedBerths.map((b, idx) => ({
        id: `pax_${idx + 1}`,
        fullName: idx === 0 && user ? user.fullName : '',
        age: idx === 0 ? 32 : 28,
        gender: 'Male',
        berthPreference: b.berthType,
        nationality: 'India',
        seniorCitizenEligible: false,
        selectedCoach: b.coachCode,
        selectedBerthNumber: b.berthNumber,
        selectedBerthType: b.berthType,
      }));
    }
    return [
      {
        id: 'pax_1',
        fullName: user ? user.fullName : '',
        age: 32,
        gender: 'Male',
        berthPreference: 'NO_PREF',
        nationality: 'India',
        seniorCitizenEligible: false,
        selectedCoach: draft.coachCode,
      },
    ];
  });

  const [contactMobile, setContactMobile] = useState(user?.mobile || '');
  const [contactEmail, setContactEmail] = useState(user?.email || '');
  const [savedPassengers, setSavedPassengers] = useState<SavedPassenger[]>([]);
  const [validationError, setValidationError] = useState<string | null>(null);

  // Payment & Two-Phase Provider Confirmation State
  const [initiatedBooking, setInitiatedBooking] = useState<BookingRecord | null>(null);
  const [paymentGateway, setPaymentGateway] = useState<PaymentGatewaySession | null>(null);
  const [processingStage, setProcessingStage] = useState<string | null>(null);
  const [confirmedBooking, setConfirmedBooking] = useState<BookingRecord | null>(null);
  const [verificationStages, setVerificationStages] = useState<
    Array<{ stage: string; completed: boolean; reference: string }>
  >([]);

  useEffect(() => {
    if (user) {
      if (!contactMobile) setContactMobile(user.mobile);
      if (!contactEmail) setContactEmail(user.email);
      api
        .getSavedPassengers()
        .then((res) => setSavedPassengers(res.passengers))
        .catch(() => {});
    }
  }, [user, contactMobile, contactEmail]);

  const updatePassenger = (idx: number, patch: Partial<PassengerInput>) => {
    setPassengers((prev) =>
      prev.map((p, i) => {
        if (i !== idx) return p;
        const next = { ...p, ...patch };
        next.seniorCitizenEligible =
          (next.gender === 'Male' && next.age >= 60) ||
          (next.gender === 'Female' && next.age >= 58);
        return next;
      })
    );
  };

  const handleAddPassenger = () => {
    if (passengers.length >= 6) {
      setValidationError('Maximum 6 passengers allowed per Indian Railways booking.');
      return;
    }
    setValidationError(null);
    setPassengers((prev) => [
      ...prev,
      {
        id: `pax_${Date.now()}`,
        fullName: '',
        age: 26,
        gender: 'Female',
        berthPreference: 'NO_PREF',
        nationality: 'India',
        seniorCitizenEligible: false,
        selectedCoach: draft.coachCode,
      },
    ]);
  };

  const handleRemovePassenger = (idx: number) => {
    if (passengers.length <= 1) return;
    setPassengers((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleApplySavedPassenger = (sp: SavedPassenger) => {
    // Fill first empty passenger slot or append if <6
    const emptyIdx = passengers.findIndex((p) => p.fullName.trim() === '');
    const pref = allowedBerths.includes(sp.berthPreference) ? sp.berthPreference : 'NO_PREF';
    const senior =
      (sp.gender === 'Male' && sp.age >= 60) || (sp.gender === 'Female' && sp.age >= 58);

    if (emptyIdx !== -1) {
      updatePassenger(emptyIdx, {
        fullName: sp.fullName,
        age: sp.age,
        gender: sp.gender,
        berthPreference: passengers[emptyIdx].selectedBerthNumber
          ? passengers[emptyIdx].berthPreference
          : pref,
        nationality: sp.nationality,
        seniorCitizenEligible: senior,
      });
    } else if (passengers.length < 6) {
      setPassengers((prev) => [
        ...prev,
        {
          id: `pax_${Date.now()}`,
          fullName: sp.fullName,
          age: sp.age,
          gender: sp.gender,
          berthPreference: pref,
          nationality: sp.nationality,
          seniorCitizenEligible: senior,
          selectedCoach: draft.coachCode,
        },
      ]);
    }
  };

  const handleProceedToReview = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    if (!user) {
      onOpenAuth();
      return;
    }

    for (let i = 0; i < passengers.length; i++) {
      const p = passengers[i];
      if (p.fullName.trim().length < 2) {
        setValidationError(`Passenger ${i + 1}: Please enter full name as printed on ID.`);
        return;
      }
      if (!Number.isInteger(p.age) || p.age < 1 || p.age > 120) {
        setValidationError(`Passenger ${i + 1}: Enter a valid age between 1 and 120.`);
        return;
      }
    }

    const digits = contactMobile.replace(/\D/g, '');
    if (!/^[6-9]\d{9}$/.test(digits)) {
      setValidationError('Enter a valid 10-digit Indian mobile number for SMS ticket alerts.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(contactEmail.trim())) {
      setValidationError('Enter a valid email address for your Electronic Reservation Slip (ERS).');
      return;
    }

    setProcessingStage('Creating reservation order & locking fare...');
    try {
      const res = await api.initiateBooking({
        trainNumber: draft.train.trainNumber,
        fromCode: draft.train.fromStation.stationCode,
        toCode: draft.train.toStation.stationCode,
        journeyDate: draft.journeyDate,
        returnDate: draft.returnDate || null,
        classCode: draft.classCode,
        quota: draft.quota,
        coachCode: draft.coachCode,
        contactMobile: digits,
        contactEmail: contactEmail.trim(),
        passengers,
      });
      setInitiatedBooking(res.booking);
      setPaymentGateway(res.paymentGateway);
      setStep('review-pay');
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Unable to initiate booking.');
    } finally {
      setProcessingStage(null);
    }
  };

  const handlePayAndConfirm = async (payload: {
    paymentMethod: PaymentMethodId;
    upiVpa?: string;
    utrReference?: string;
  }) => {
    if (!initiatedBooking || !paymentGateway) return;
    setValidationError(null);

    setProcessingStage('1/2 Verifying payment signature with gateway...');
    await new Promise((r) => setTimeout(r, 450));

    setProcessingStage('2/2 Awaiting Railway Provider (CRIS/IRCTC) berth confirmation...');
    try {
      const tokens = paymentGateway.sandboxCheckoutTokens;
      if (!tokens) {
        setValidationError(
          'Live Razorpay keys are configured on the server. Complete Razorpay Checkout popup to obtain a payment signature.'
        );
        setProcessingStage(null);
        return;
      }

      const res = await api.confirmBookingPayment(initiatedBooking.id, {
        paymentId: tokens.paymentId,
        paymentSignature: tokens.signature,
        paymentMethod: payload.paymentMethod,
        upiVpa: payload.upiVpa,
        utrReference: payload.utrReference,
      });
      setConfirmedBooking(res.booking);
      setVerificationStages(res.verificationStages);
      setStep('confirmed');
    } catch (err) {
      setValidationError(
        err instanceof Error ? err.message : 'Provider confirmation failed. Refund initiated if debited.'
      );
    } finally {
      setProcessingStage(null);
    }
  };

  const perPax = draft.farePerPassenger;
  const paxCount = passengers.length;
  const totalFare = perPax.total * paxCount;

  return (
    <div className="min-h-screen bg-[#F8FAFC] pb-16">
      {/* Stepper Header */}
      <div className="bg-[#0B1F3A] text-white border-b border-slate-800 no-print">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs font-mono text-slate-300">
                {draft.train.trainNumber} · {draft.train.trainName} · Coach {draft.coachCode} (
                {draft.classCode})
              </div>
              <h1 className="font-display text-2xl font-bold text-white mt-0.5">
                {step === 'passengers'
                  ? 'Passenger Details'
                  : step === 'review-pay'
                    ? 'Review Booking & Payment'
                    : 'Booking Confirmed'}
              </h1>
            </div>

            <div className="flex items-center gap-3 text-xs font-semibold">
              {[
                ['1. Coach & Seats', true],
                ['2. Passengers', step === 'passengers' || step === 'review-pay' || step === 'confirmed'],
                ['3. Review & Pay', step === 'review-pay' || step === 'confirmed'],
                ['4. E-Ticket', step === 'confirmed'],
              ].map(([label, active], idx) => (
                <span
                  key={String(label)}
                  className={`whitespace-nowrap ${
                    active ? 'text-[#FB923C]' : 'text-slate-400'
                  }`}
                >
                  {label}
                  {idx < 3 && <span className="ml-3 text-slate-600">/</span>}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6">
        {validationError && (
          <div className="mb-5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
            {validationError}
          </div>
        )}

        {/* STEP 1: PASSENGER DETAILS */}
        {step === 'passengers' && (
          <form onSubmit={handleProceedToReview} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 space-y-5">
              {/* Sign-in / IRCTC Notice */}
              {!user ? (
                <div className="bg-white border border-orange-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-bold text-[#0B1F3A]">
                      Sign in required to confirm your reservation
                    </div>
                    <p className="text-xs text-slate-600 mt-1">
                      Sign in or use the Demo Passenger account to associate your IRCTC ID and access your booking history.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenAuth}
                    className="px-4 py-2.5 rounded-lg bg-[#EA580C] hover:bg-[#C2410C] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Sign In / Connect IRCTC
                  </button>
                </div>
              ) : (
                <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2 text-slate-700">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      Signed in as <strong>{user.fullName}</strong> ({user.email})
                      {user.irctcLinked ? (
                        <>
                          {' '}· IRCTC ID: <strong className="font-mono text-[#0B1F3A]">{user.irctcUserId}</strong>
                        </>
                      ) : (
                        <> · IRCTC account not linked yet</>
                      )}
                    </span>
                  </div>
                  {!user.irctcLinked && (
                    <button
                      type="button"
                      onClick={onOpenAuth}
                      className="font-semibold text-[#EA580C] hover:underline cursor-pointer"
                    >
                      Connect Existing IRCTC ID
                    </button>
                  )}
                </div>
              )}

              {/* Saved Passenger Profiles Quick Fill */}
              {savedPassengers.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-2xl p-5">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#0B1F3A] mb-3">
                    <UserCheck className="w-4 h-4 text-[#EA580C]" />
                    Quick Fill from Saved Passenger Profiles
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {savedPassengers.map((sp) => (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() => handleApplySavedPassenger(sp)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 hover:border-[#EA580C] bg-slate-50 hover:bg-[#FFF7ED] text-xs font-medium text-[#0B1F3A] transition-colors cursor-pointer"
                      >
                        + {sp.fullName} ({sp.age}/{sp.gender[0]}, {sp.berthPreference})
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Passenger Cards */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#EA580C]" />
                    <h2 className="font-display text-lg font-bold text-[#0B1F3A]">
                      Travellers ({passengers.length}/6)
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddPassenger}
                    disabled={passengers.length >= 6}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 hover:border-[#0B1F3A] text-xs font-semibold text-[#0B1F3A] disabled:opacity-40 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Passenger
                  </button>
                </div>

                <div className="space-y-4">
                  {passengers.map((p, idx) => (
                    <div
                      key={p.id}
                      className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3.5"
                    >
                      <div className="flex items-center justify-between">
                        <div className="text-xs font-bold text-[#0B1F3A] flex items-center gap-2">
                          <span>Passenger {idx + 1}</span>
                          {p.selectedBerthNumber && (
                            <span className="font-mono text-[#EA580C]">
                              · Selected {p.selectedCoach}-{p.selectedBerthNumber} ({p.selectedBerthType})
                            </span>
                          )}
                          {p.seniorCitizenEligible && (
                            <span className="text-emerald-700 font-semibold">
                              · Senior Citizen Lower Berth Priority
                            </span>
                          )}
                        </div>
                        {passengers.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemovePassenger(idx)}
                            className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Remove
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                        <div className="sm:col-span-5">
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Full Name (as on Govt ID)
                          </label>
                          <input
                            type="text"
                            required
                            value={p.fullName}
                            onChange={(e) => updatePassenger(idx, { fullName: e.target.value })}
                            placeholder="e.g. Arjun Mehta"
                            className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Age
                          </label>
                          <input
                            type="number"
                            required
                            min={1}
                            max={120}
                            value={p.age}
                            onChange={(e) =>
                              updatePassenger(idx, { age: Number(e.target.value) || 0 })
                            }
                            className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                          />
                        </div>

                        <div className="sm:col-span-3">
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Gender
                          </label>
                          <select
                            value={p.gender}
                            onChange={(e) =>
                              updatePassenger(idx, {
                                gender: e.target.value as PassengerInput['gender'],
                              })
                            }
                            className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                          >
                            <option value="Male">Male</option>
                            <option value="Female">Female</option>
                            <option value="Transgender">Transgender</option>
                          </select>
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Nationality
                          </label>
                          <select
                            value={p.nationality}
                            onChange={(e) => updatePassenger(idx, { nationality: e.target.value })}
                            className="w-full px-2 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                          >
                            <option value="India">India</option>
                            <option value="Nepal">Nepal</option>
                            <option value="Bhutan">Bhutan</option>
                            <option value="Foreign National">Foreign</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Berth / Seat Preference
                          </label>
                          <select
                            value={p.berthPreference}
                            onChange={(e) =>
                              updatePassenger(idx, {
                                berthPreference: e.target.value as BerthTypeCode,
                              })
                            }
                            className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                          >
                            {allowedBerths.map((b) => (
                              <option key={b} value={b}>
                                {BERTH_TYPE_LABELS[b]} ({b})
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Contact Information */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
                <h2 className="font-display text-base font-bold text-[#0B1F3A] mb-1">
                  Contact Information for E-Ticket &amp; SMS Alerts
                </h2>
                <p className="text-xs text-slate-500 mb-4">
                  PNR updates, chart preparation alerts, and ERS receipt will be delivered here
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Mobile Number (+91)
                    </label>
                    <input
                      type="tel"
                      required
                      value={contactMobile}
                      onChange={(e) => setContactMobile(e.target.value)}
                      placeholder="9876543210"
                      className="w-full px-3 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Email Address
                    </label>
                    <input
                      type="email"
                      required
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={onBackToCoach}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-100 text-xs font-semibold text-[#0B1F3A] cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Back to Coach Map
                </button>
                <button
                  type="submit"
                  disabled={Boolean(processingStage)}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] text-white text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {processingStage || 'Review & Proceed to Payment'}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Right Journey & Fare Summary */}
            <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-5 space-y-4 lg:sticky lg:top-20">
              <div>
                <div className="text-xs font-mono font-bold text-[#0B1F3A]">
                  {draft.train.trainNumber} · {CLASS_METADATA[draft.classCode].name} ({draft.classCode})
                </div>
                <div className="font-display text-lg font-bold text-[#0B1F3A] mt-0.5">
                  {draft.train.trainName}
                </div>
                <div className="text-xs text-slate-600 mt-2 space-y-1">
                  <div>
                    <strong>{draft.train.fromStation.stationCode}</strong> ({draft.train.fromStation.departureTime}) →{' '}
                    <strong>{draft.train.toStation.stationCode}</strong> ({draft.train.toStation.arrivalTime})
                  </div>
                  <div className="font-mono text-slate-500">
                    {draft.journeyDate} · {formatDuration(draft.train.durationMinutes)} · Quota {draft.quota}
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 space-y-2 text-xs tabular-nums">
                <div className="flex justify-between text-slate-600">
                  <span>Base Fare ({paxCount} × ₹{perPax.baseFare})</span>
                  <span className="font-mono">₹{perPax.baseFare * paxCount}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Reservation &amp; Superfast</span>
                  <span className="font-mono">
                    ₹{(perPax.reservationCharge + perPax.superfastCharge + perPax.cateringCharge) * paxCount}
                  </span>
                </div>
                {perPax.gst > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>GST (5%)</span>
                    <span className="font-mono">₹{perPax.gst * paxCount}</span>
                  </div>
                )}
                <div className="flex justify-between text-slate-600">
                  <span>Convenience Fee</span>
                  <span className="font-mono">₹{perPax.convenienceFee * paxCount}</span>
                </div>
                <div className="pt-2.5 border-t border-slate-200 flex justify-between items-baseline text-sm font-bold text-[#0B1F3A]">
                  <span>Total Payable</span>
                  <span className="font-mono text-xl">₹{totalFare}</span>
                </div>
              </div>
            </aside>
          </form>
        )}

        {/* STEP 2: REVIEW & TWO-PHASE PAYMENT */}
        {step === 'review-pay' && initiatedBooking && paymentGateway && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 space-y-5">
              {/* Review Summary */}
              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <div>
                    <h2 className="font-display text-lg font-bold text-[#0B1F3A]">
                      Verify Journey &amp; Passenger List
                    </h2>
                    <p className="text-xs text-slate-500 font-mono mt-0.5">
                      Order Ref: {initiatedBooking.bookingRef} · Status: {initiatedBooking.status}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStep('passengers')}
                    className="text-xs font-semibold text-[#EA580C] hover:underline cursor-pointer"
                  >
                    Edit Passengers
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                  <div>
                    <div className="text-slate-500">From</div>
                    <div className="font-bold text-[#0B1F3A] text-sm">
                      {initiatedBooking.fromName} ({initiatedBooking.fromCode})
                    </div>
                    <div className="font-mono text-slate-600">{initiatedBooking.departureTime}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">To</div>
                    <div className="font-bold text-[#0B1F3A] text-sm">
                      {initiatedBooking.toName} ({initiatedBooking.toCode})
                    </div>
                    <div className="font-mono text-slate-600">{initiatedBooking.arrivalTime}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Class / Coach / Date</div>
                    <div className="font-bold text-[#0B1F3A] text-sm">
                      {initiatedBooking.classCode} · Coach {initiatedBooking.coachCode}
                    </div>
                    <div className="font-mono text-slate-600">{initiatedBooking.journeyDate}</div>
                  </div>
                </div>

                <div className="divide-y divide-slate-100 border-t border-slate-100 pt-2">
                  {initiatedBooking.passengers.map((p, idx) => (
                    <div key={p.id || idx} className="py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <span className="font-semibold text-[#0B1F3A]">
                          {idx + 1}. {p.fullName}
                        </span>
                        <span className="text-slate-500 ml-2">
                          {p.age} yrs · {p.gender} · {p.nationality}
                        </span>
                      </div>
                      <span className="font-mono text-slate-700">
                        {p.berthNumber
                          ? `Requested ${p.coach}-${p.berthNumber} (${p.berthType})`
                          : `Pref: ${BERTH_TYPE_LABELS[p.berthPreference]}`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Multi-Gateway Payment Checkout Panel */}
              <PaymentCheckoutPanel
                booking={initiatedBooking}
                paymentGateway={paymentGateway}
                processingStage={processingStage}
                onPay={handlePayAndConfirm}
              />
            </div>

            <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-5 space-y-3 text-xs tabular-nums">
              <h3 className="font-display text-base font-bold text-[#0B1F3A]">Final Fare Breakdown</h3>
              <div className="flex justify-between text-slate-600">
                <span>Base Ticket Fare</span>
                <span className="font-mono">₹{initiatedBooking.baseFareTotal}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Taxes &amp; Railway Charges</span>
                <span className="font-mono">₹{initiatedBooking.taxesAndCharges}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Convenience Fee</span>
                <span className="font-mono">₹{initiatedBooking.convenienceFee}</span>
              </div>
              <div className="pt-2.5 border-t border-slate-200 flex justify-between text-sm font-bold text-[#0B1F3A]">
                <span>Amount Due</span>
                <span className="font-mono text-lg">₹{initiatedBooking.totalFare}</span>
              </div>
            </aside>
          </div>
        )}

        {/* STEP 3: CONFIRMED E-TICKET (ERS) */}
        {step === 'confirmed' && confirmedBooking && (
          <div className="space-y-6">
            {/* Verification Stages Proof Bar */}
            <div className="bg-white border border-emerald-200 rounded-2xl p-5 no-print">
              <div className="text-xs font-bold text-emerald-800 mb-3">
                Verified Two-Phase Reservation Audit Trail
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {verificationStages.map((st) => (
                  <div key={st.stage} className="flex items-start gap-2.5 text-xs">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold text-[#0B1F3A]">{st.stage}</div>
                      <div className="font-mono text-[11px] text-slate-500">{st.reference}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <ETicketView booking={confirmedBooking} />

            <div className="flex flex-wrap items-center justify-between gap-4 no-print">
              <button
                type="button"
                onClick={onGoToBookings}
                className="px-5 py-2.5 rounded-xl bg-[#0B1F3A] hover:bg-[#132B4C] text-white text-sm font-semibold cursor-pointer"
              >
                Open My Bookings Dashboard
              </button>
              <button
                type="button"
                onClick={onBackToCoach}
                className="text-xs font-semibold text-slate-600 hover:text-[#0B1F3A] cursor-pointer"
              >
                Inspect Updated Coach Availability (Your berths are now marked Occupied) →
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

import React from 'react';
import { CheckCircle2, Download, Printer, ShieldCheck } from 'lucide-react';
import { BERTH_TYPE_LABELS, CLASS_METADATA } from '../shared/coachLayouts';
import { formatPaymentMethodLabel } from '../shared/paymentMethods';
import { formatDuration } from '../shared/railwayData';
import type { BookingRecord } from '../shared/types';

interface ETicketViewProps {
  booking: BookingRecord;
  onClose?: () => void;
}

/** Deterministic SVG matrix representing a verification barcode/QR block for the ERS */
const VerificationQrSvg: React.FC<{ value: string }> = ({ value }) => {
  const size = 9;
  const cells: Array<{ x: number; y: number }> = [];
  let hash = 5381;
  for (let i = 0; i < value.length; i++) {
    hash = ((hash << 5) + hash) ^ value.charCodeAt(i);
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const isCorner =
        (x < 3 && y < 3) || (x >= size - 3 && y < 3) || (x < 3 && y >= size - 3);
      const bit = ((hash >>> ((x * 7 + y * 13) % 24)) ^ (x * y + y)) & 1;
      if (isCorner || bit === 1) {
        cells.push({ x, y });
      }
    }
  }
  return (
    <svg
      width="84"
      height="84"
      viewBox={`0 0 ${size * 10} ${size * 10}`}
      aria-label={`Verification code for PNR ${value}`}
      className="border border-slate-200 rounded-lg bg-white p-1.5"
    >
      {cells.map((c) => (
        <rect
          key={`${c.x}-${c.y}`}
          x={c.x * 10 + 1}
          y={c.y * 10 + 1}
          width="8"
          height="8"
          rx="1"
          fill="#0B1F3A"
        />
      ))}
    </svg>
  );
};

export const ETicketView: React.FC<ETicketViewProps> = ({ booking, onClose }) => {
  const handleDownloadTextReceipt = () => {
    const lines = [
      'GOSEAT — ELECTRONIC RESERVATION SLIP (ERS)',
      '==================================================',
      `PNR Number:        ${booking.pnr}`,
      `Booking Ref:       ${booking.bookingRef}`,
      `Provider Ref:      ${booking.providerReference} (${booking.providerMode.toUpperCase()})`,
      `Booking Status:    ${booking.status}`,
      `Train:             ${booking.trainNumber} - ${booking.trainName}`,
      `From:              ${booking.fromName} (${booking.fromCode}) @ ${booking.departureTime}`,
      `To:                ${booking.toName} (${booking.toCode}) @ ${booking.arrivalTime}`,
      `Journey Date:      ${booking.journeyDate}`,
      `Class / Quota:     ${booking.classCode} (${CLASS_METADATA[booking.classCode].name}) / ${booking.quota}`,
      booking.irctcUserId ? `IRCTC User ID:     ${booking.irctcUserId}` : '',
      '',
      'PASSENGER DETAILS',
      '--------------------------------------------------',
      ...booking.passengers.map(
        (p, idx) =>
          `${idx + 1}. ${p.fullName} (${p.age}/${p.gender[0]}) | Status: ${p.currentStatus} | Coach: ${p.coach} | Berth: ${p.berthNumber ?? 'TBD'} (${BERTH_TYPE_LABELS[p.berthType]})`
      ),
      '',
      'FARE SUMMARY',
      '--------------------------------------------------',
      `Base Fare:         INR ${booking.baseFareTotal}`,
      `Taxes & Charges:   INR ${booking.taxesAndCharges}`,
      `Convenience Fee:   INR ${booking.convenienceFee}`,
      `Total Paid:        INR ${booking.totalFare}`,
      booking.refundAmount > 0 ? `Refund Amount:     INR ${booking.refundAmount}` : '',
      '',
      'Carry an original government-issued photo ID (Aadhaar, PAN, Passport, Driving Licence, or Voter ID) during travel.',
    ].filter(Boolean);

    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `GoSeat-ERS-${booking.pnr}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
      {/* Top ERS Banner */}
      <div className="bg-[#0B1F3A] text-white px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <span>
              Electronic Reservation Slip (ERS) ·{' '}
              {booking.providerMode === 'authorized' ? 'Authorized IRCTC' : 'Sandbox Confirmation'}
            </span>
          </div>
          <h2 className="font-display text-2xl font-bold mt-1">
            PNR: <span className="font-mono tracking-wider">{booking.pnr}</span>
          </h2>
          <div className="text-xs text-slate-300 mt-0.5 font-mono">
            Ref: {booking.bookingRef} · Provider: {booking.providerReference}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 no-print">
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Print Ticket
          </button>
          <button
            type="button"
            onClick={handleDownloadTextReceipt}
            className="px-3.5 py-2 rounded-lg bg-[#EA580C] hover:bg-[#C2410C] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Download ERS
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg border border-slate-600 text-slate-200 hover:bg-white/10 text-xs font-semibold cursor-pointer"
            >
              Close
            </button>
          )}
        </div>
      </div>

      {/* Main Ticket Body */}
      <div className="p-6 space-y-6">
        {/* Train & Journey Strip */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 pb-6 border-b border-slate-200">
          <div className="flex-1 space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-mono font-bold text-[#0B1F3A] text-sm">{booking.trainNumber}</span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-[#0B1F3A] text-sm">{booking.trainName}</span>
              <span aria-hidden="true">·</span>
              <span>
                {CLASS_METADATA[booking.classCode].name} ({booking.classCode})
              </span>
              <span aria-hidden="true">·</span>
              <span>Quota {booking.quota}</span>
            </div>

            <div className="grid grid-cols-3 gap-4 items-center">
              <div>
                <div className="text-[11px] text-slate-500">Boarding</div>
                <div className="font-mono text-xl font-bold text-[#0B1F3A] tabular-nums">
                  {booking.departureTime}
                </div>
                <div className="text-xs font-semibold text-slate-800">
                  {booking.fromName} ({booking.fromCode})
                </div>
                <div className="text-xs font-mono text-slate-500">{booking.journeyDate}</div>
              </div>

              <div className="text-center">
                <div className="text-xs font-mono text-slate-600 tabular-nums">
                  {formatDuration(booking.durationMinutes)}
                </div>
                <div className="my-1.5 border-t border-dashed border-slate-300" />
                <div
                  className={`text-xs font-mono font-bold ${
                    booking.status === 'CONFIRMED'
                      ? 'text-emerald-700'
                      : booking.status === 'CANCELLED'
                        ? 'text-red-700'
                        : 'text-amber-700'
                  }`}
                >
                  {booking.status}
                </div>
              </div>

              <div className="text-right">
                <div className="text-[11px] text-slate-500">Destination</div>
                <div className="font-mono text-xl font-bold text-[#0B1F3A] tabular-nums">
                  {booking.arrivalTime}
                </div>
                <div className="text-xs font-semibold text-slate-800">
                  {booking.toName} ({booking.toCode})
                </div>
                <div className="text-xs font-mono text-slate-500">
                  Coach {booking.coachCode}
                </div>
              </div>
            </div>
          </div>

          <div className="shrink-0 flex md:flex-col items-center gap-2">
            <VerificationQrSvg value={`${booking.pnr}-${booking.bookingRef}`} />
            <span className="text-[10px] font-mono text-slate-500">ERS VERIFY</span>
          </div>
        </div>

        {/* Passenger Allocation Table */}
        <div>
          <h3 className="text-xs font-bold text-[#0B1F3A] mb-3">
            Passenger &amp; Berth Allocation ({booking.passengers.length})
          </h3>
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3 font-semibold">#</th>
                  <th className="py-2.5 px-3 font-semibold">Passenger Name</th>
                  <th className="py-2.5 px-3 font-semibold">Age / Gender</th>
                  <th className="py-2.5 px-3 font-semibold">Booking Status</th>
                  <th className="py-2.5 px-3 font-semibold">Current Status</th>
                  <th className="py-2.5 px-3 font-semibold">Coach / Berth</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {booking.passengers.map((p, idx) => (
                  <tr key={p.id || idx} className="text-slate-800">
                    <td className="py-2.5 px-3 font-mono">{idx + 1}</td>
                    <td className="py-2.5 px-3 font-semibold text-[#0B1F3A]">
                      {p.fullName}
                      {p.seniorCitizenEligible && (
                        <span className="ml-2 text-[11px] font-normal text-slate-500">
                          (Sr. Citizen)
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums">
                      {p.age} · {p.gender}
                    </td>
                    <td className="py-2.5 px-3 font-mono">{p.bookingStatus}</td>
                    <td
                      className={`py-2.5 px-3 font-mono font-bold ${
                        p.currentStatus.startsWith('CNF')
                          ? 'text-emerald-700'
                          : p.currentStatus.startsWith('CAN')
                            ? 'text-red-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {p.currentStatus}
                    </td>
                    <td className="py-2.5 px-3 font-mono">
                      {p.berthNumber
                        ? `${p.coach} / ${p.berthNumber} (${BERTH_TYPE_LABELS[p.berthType]})`
                        : `${p.coach} / Allocation Pending`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Payment & Contact Footer */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2 text-xs">
          <div className="space-y-1.5 text-slate-600">
            <div className="font-bold text-[#0B1F3A]">Contact &amp; Identity Details</div>
            <div>
              Mobile: <span className="font-mono text-slate-800">+91 {booking.contactMobile}</span>
            </div>
            <div>
              Email: <span className="text-slate-800">{booking.contactEmail}</span>
            </div>
            {booking.irctcUserId && (
              <div>
                IRCTC Linked ID: <span className="font-mono font-semibold text-[#0B1F3A]">{booking.irctcUserId}</span>
              </div>
            )}
            <div className="pt-2 flex items-start gap-1.5 text-[11px] text-slate-500">
              <ShieldCheck className="w-4 h-4 text-[#0B1F3A] shrink-0" />
              <span>
                Carry one valid original government photo ID during the journey. E-ticket SMS/ERS is valid for boarding.
              </span>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-1.5 tabular-nums">
            <div className="font-bold text-[#0B1F3A] mb-2">Fare &amp; Payment Receipt</div>
            <div className="flex justify-between text-slate-600">
              <span>Base Ticket Fare</span>
              <span className="font-mono">₹{booking.baseFareTotal}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Reservation, Superfast &amp; Taxes</span>
              <span className="font-mono">₹{booking.taxesAndCharges}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Convenience Fee</span>
              <span className="font-mono">₹{booking.convenienceFee}</span>
            </div>
            <div className="pt-2 border-t border-slate-200 flex justify-between text-sm font-bold text-[#0B1F3A]">
              <span>Total Paid ({booking.paymentStatus})</span>
              <span className="font-mono">₹{booking.totalFare}</span>
            </div>
            {booking.paymentMethod && (
              <div className="flex justify-between text-[11px] text-slate-500">
                <span>Paid Via</span>
                <span className="font-semibold text-[#0B1F3A]">
                  {formatPaymentMethodLabel(booking.paymentMethod)}
                </span>
              </div>
            )}
            {booking.refundAmount > 0 && (
              <div className="pt-1 flex justify-between text-emerald-700 font-semibold">
                <span>Refund Processed / Initiated</span>
                <span className="font-mono">₹{booking.refundAmount}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

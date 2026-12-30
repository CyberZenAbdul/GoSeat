import React, { useEffect, useState } from 'react';
import { CheckCircle2, Headphones, HelpCircle, PhoneCall, Send } from 'lucide-react';
import { api } from '../lib/api';
import type { SupportTicket, UserProfile } from '../shared/types';

interface SupportPageProps {
  user: UserProfile | null;
}

const FAQS = [
  {
    q: 'How does visual coach and berth selection work with Indian Railways rules?',
    a: 'GoSeat lets you visually explore authentic class-specific coach layouts (1A, 2A, 3A, 3E, SL, CC, EC, 2S) before reserving. In Sandbox Reservation Mode, tapped open berths are reserved directly. When connected to authorized IRCTC/CRIS production APIs, your tapped berths automatically map to official IRCTC berth and coach preferences, and final berth numbers are allocated by CRIS PRS.',
  },
  {
    q: 'Does GoSeat ever store my IRCTC password?',
    a: 'Never. GoSeat connects to your existing IRCTC account strictly via an authorized partner identity linking interface and never asks for, stores, or transmits IRCTC passwords.',
  },
  {
    q: 'What happens if payment succeeds but railway confirmation fails?',
    a: 'GoSeat never marks a booking confirmed solely because payment succeeded. If the authorized railway reservation provider does not confirm your ticket, the booking enters refund handling automatically and the full amount is refunded to your original payment method within 3–5 working days.',
  },
  {
    q: 'How are cancellation charges calculated?',
    a: 'Confirmed tickets cancelled more than 48 hours before departure attract flat class-wise clerkage (₹240 for 1A/EC, ₹200 for 2A, ₹180 for 3A/3E/CC, ₹120 for SL, ₹60 for 2S). Cancellations between 12–48 hours attract 25% fare deduction, and 4–12 hours attract 50%. Convenience fees are non-refundable.',
  },
];

export const SupportPage: React.FC<SupportPageProps> = ({ user }) => {
  const [email, setEmail] = useState(user?.email || '');
  const [pnr, setPnr] = useState('');
  const [category, setCategory] = useState('Booking Assistance');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [myTickets, setMyTickets] = useState<SupportTicket[]>([]);

  useEffect(() => {
    if (user) {
      setEmail(user.email);
      api
        .getMySupportTickets()
        .then((res) => setMyTickets(res.tickets))
        .catch(() => {});
    }
  }, [user]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const res = await api.submitSupportTicket({
        userEmail: email,
        pnr: pnr || undefined,
        category,
        subject,
        message,
      });
      setSuccessMsg(
        `Support ticket ${res.ticket.ticketNumber} created. Our passenger desk will reply to ${res.ticket.userEmail}.`
      );
      setMyTickets((prev) => [res.ticket, ...prev]);
      setSubject('');
      setMessage('');
      setPnr('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit support ticket.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] pb-16">
      <div className="bg-[#0B1F3A] text-white border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Passenger Support &amp; Help Desk
          </h1>
          <p className="text-sm text-slate-300 mt-1">
            Raise a PNR-linked support request, track refund resolutions, or contact Indian Railways helplines.
          </p>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Raise Ticket Form + User's Tickets */}
        <div className="lg:col-span-7 space-y-6">
          <form
            onSubmit={handleSubmit}
            className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center gap-2 font-display text-lg font-bold text-[#0B1F3A]">
              <Headphones className="w-5 h-5 text-[#EA580C]" />
              Submit a Support Request
            </div>

            {error && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {error}
              </div>
            )}
            {successMsg && (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Your Email Address
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  10-Digit PNR (Optional)
                </label>
                <input
                  type="text"
                  maxLength={10}
                  value={pnr}
                  onChange={(e) => setPnr(e.target.value.replace(/\D/g, ''))}
                  placeholder="e.g. 4521893041"
                  className="w-full px-3 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg"
                >
                  <option>Booking Assistance</option>
                  <option>Refund &amp; Cancellation</option>
                  <option>IRCTC Account Linking</option>
                  <option>Coach &amp; Berth Query</option>
                  <option>Payment Verification</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Subject</label>
                <input
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Short summary of your issue"
                  className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Detailed Message
              </label>
              <textarea
                rows={4}
                required
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Describe your train number, travel date, or refund question..."
                className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              {submitting ? 'Submitting...' : 'Submit Ticket'}
            </button>
          </form>

          {myTickets.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <h2 className="font-display text-base font-bold text-[#0B1F3A]">
                Your Recent Support Tickets ({myTickets.length})
              </h2>
              <div className="divide-y divide-slate-100">
                {myTickets.map((t) => (
                  <div key={t.id} className="py-3.5 first:pt-0 last:pb-0 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#0B1F3A]">
                        {t.ticketNumber} {t.pnr ? `· PNR ${t.pnr}` : ''}
                      </span>
                      <span
                        className={`font-mono font-bold ${
                          t.status === 'RESOLVED'
                            ? 'text-emerald-700'
                            : t.status === 'IN_PROGRESS'
                              ? 'text-amber-700'
                              : 'text-[#EA580C]'
                        }`}
                      >
                        {t.status}
                      </span>
                    </div>
                    <div className="font-semibold text-slate-800">{t.subject}</div>
                    <p className="text-slate-600">{t.message}</p>
                    {t.adminResponse && (
                      <div className="mt-2 p-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-700">
                        <strong className="text-[#0B1F3A]">Support Resolution:</strong>{' '}
                        {t.adminResponse}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right: Official Helplines & FAQs */}
        <div className="lg:col-span-5 space-y-5">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
            <div className="flex items-center gap-2 font-display text-base font-bold text-[#0B1F3A]">
              <PhoneCall className="w-4 h-4 text-[#EA580C]" />
              24×7 Indian Railways Helplines
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              <div className="py-2.5 flex justify-between">
                <span className="text-slate-600">RailMadad (Enquiry, Medical, Cleanliness)</span>
                <span className="font-mono font-bold text-[#0B1F3A]">139</span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-slate-600">Railway Protection Force (Security)</span>
                <span className="font-mono font-bold text-[#0B1F3A]">182</span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-slate-600">IRCTC Customer Care</span>
                <span className="font-mono font-bold text-[#0B1F3A]">14646</span>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2 font-display text-base font-bold text-[#0B1F3A]">
              <HelpCircle className="w-4 h-4 text-[#EA580C]" />
              Frequently Asked Questions
            </div>
            <div className="space-y-4 divide-y divide-slate-100">
              {FAQS.map((item) => (
                <div key={item.q} className="pt-3 first:pt-0">
                  <h3 className="text-xs font-bold text-[#0B1F3A]">{item.q}</h3>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">{item.a}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

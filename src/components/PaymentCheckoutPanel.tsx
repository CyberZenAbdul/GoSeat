import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  Lock,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Wallet,
} from 'lucide-react';
import QRCode from 'qrcode';
import { api } from '../lib/api';
import { PAYMENT_METHODS, PAYMENT_METHOD_MAP } from '../shared/paymentMethods';
import type { BookingRecord, PaymentGatewaySession, PaymentMethodId } from '../shared/types';

interface PaymentCheckoutPanelProps {
  booking: BookingRecord;
  paymentGateway: PaymentGatewaySession;
  processingStage: string | null;
  onPay: (payload: {
    paymentMethod: PaymentMethodId;
    upiVpa?: string;
    utrReference?: string;
  }) => void;
}

const UPI_HANDLES = ['@okaxis', '@okhdfcbank', '@ybl', '@ibl', '@paytm', '@upi', '@fam', '@apl', '@ikwik', '@airtel'];
const BANKS = ['State Bank of India', 'HDFC Bank', 'ICICI Bank', 'Axis Bank', 'Kotak Mahindra Bank', 'Punjab National Bank'];

export const PaymentCheckoutPanel: React.FC<PaymentCheckoutPanelProps> = ({
  booking,
  paymentGateway,
  processingStage,
  onPay,
}) => {
  const enabledList = useMemo(() => {
    const allowed = new Set<PaymentMethodId>(
      paymentGateway.enabledMethods?.length
        ? paymentGateway.enabledMethods
        : PAYMENT_METHODS.map((m) => m.id)
    );
    return PAYMENT_METHODS.filter((m) => allowed.has(m.id));
  }, [paymentGateway.enabledMethods]);

  const [selectedMethod, setSelectedMethod] = useState<PaymentMethodId>(
    () => enabledList[0]?.id || 'UPI_QR'
  );
  const [upiId, setUpiId] = useState('passenger@okaxis');
  const [utrRef, setUtrRef] = useState('');
  const [cardLast4, setCardLast4] = useState('4242');
  const [selectedBank, setSelectedBank] = useState(BANKS[0]);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrSecondsLeft, setQrSecondsLeft] = useState(600);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [customSessionUrl, setCustomSessionUrl] = useState<string>('');
  const [customSessionMode, setCustomSessionMode] = useState<string>('');
  const [customLoading, setCustomLoading] = useState(false);
  const [youpiLoading, setYoupiLoading] = useState(false);
  const [youpiSession, setYoupiSession] = useState<{
    paymentId: string;
    status: string;
    settlementState?: string;
    queuePosition?: number;
    utr?: string | null;
    checkoutUrl: string;
  } | null>(null);

  const activeMeta = PAYMENT_METHOD_MAP[selectedMethod] || PAYMENT_METHODS[0];

  // Generate real scannable NPCI UPI QR code
  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(paymentGateway.upiIntentUri, {
      width: 220,
      margin: 2,
      color: {
        dark: '#0B1F3A',
        light: '#FFFFFF',
      },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [paymentGateway.upiIntentUri]);

  // Live 10-minute QR expiry countdown
  useEffect(() => {
    if (selectedMethod !== 'UPI_QR' || qrSecondsLeft <= 0) return;
    const t = window.setInterval(() => {
      setQrSecondsLeft((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(t);
  }, [selectedMethod, qrSecondsLeft]);

  const handleCopy = (label: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedField(label);
    window.setTimeout(() => setCopiedField(null), 1600);
  };

  const formatTimer = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const appDeepLink = useMemo(() => {
    if (!activeMeta.intentPrefix) return paymentGateway.upiIntentUri;
    const queryIdx = paymentGateway.upiIntentUri.indexOf('?');
    const qs = queryIdx >= 0 ? paymentGateway.upiIntentUri.slice(queryIdx + 1) : '';
    return `${activeMeta.intentPrefix}${qs}`;
  }, [activeMeta.intentPrefix, paymentGateway.upiIntentUri]);

  const qrMethods = enabledList.filter((m) => m.category === 'upi_qr');
  const upiApps = enabledList.filter((m) => m.category === 'upi_app');
  const gateways = enabledList.filter((m) => m.category === 'gateway');
  const banksAndCards = enabledList.filter((m) => m.category === 'wallet_bank');

  const handleSubmitPay = () => {
    setLocalError(null);
    if (selectedMethod === 'UPI_ID') {
      if (!/^[a-z0-9._-]{2,64}@[a-z0-9]{2,32}$/i.test(upiId.trim())) {
        setLocalError('Enter a valid UPI ID (e.g. yourname@okaxis, @ybl, or @paytm).');
        return;
      }
    }
    if (selectedMethod === 'CARD' && cardLast4.length !== 4) {
      setLocalError('Enter a 4-digit test card suffix.');
      return;
    }
    onPay({
      paymentMethod: selectedMethod,
      upiVpa: selectedMethod === 'UPI_ID' ? upiId.trim().toLowerCase() : undefined,
      utrReference: utrRef.trim() || undefined,
    });
  };

  const isSandboxMode =
    selectedMethod === 'RAZORPAY'
      ? paymentGateway.gateway !== 'razorpay'
      : selectedMethod === 'YOUPI_PG'
        ? !paymentGateway.youpiConfigured
        : selectedMethod === 'CUSTOM_GATEWAY'
          ? !paymentGateway.customGatewayConfigured
          : !paymentGateway.upiLiveConfigured;

  const isSafeHttpsUrl = (url: string) => {
    try {
      const parsed = new URL(url);
      return parsed.protocol === 'https:';
    } catch {
      return false;
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
      {/* Header */}
      <div className="px-5 sm:px-6 py-4 bg-[#0B1F3A] text-white flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-white">
            Select Payment Method &amp; Gateway
          </h2>
          <p className="text-xs text-slate-300 mt-0.5 font-mono">
            Order {paymentGateway.orderId} · ₹{booking.totalFare} INR
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
          <Lock className="w-3.5 h-3.5" />
          HMAC-SHA256 Verified
        </div>
      </div>

      <div className="p-5 sm:p-6 space-y-5">
        {/* Two-Phase Notice */}
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">
          <strong className="text-[#0B1F3A]">Two-Phase Confirmation Guarantee:</strong> Payment authorization never marks a ticket confirmed on its own. After server-side verification, GoSeat requests your berth reservation from the Railway Provider before issuing your PNR &amp; ERS.
        </div>

        {/* Section 1: Live UPI QR & Direct UPI ID */}
        {qrMethods.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <QrCode className="w-3.5 h-3.5 text-[#EA580C]" />
              Live UPI Scanner &amp; UPI ID
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {qrMethods.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setSelectedMethod(m.id);
                    setLocalError(null);
                  }}
                  className={`p-3 rounded-xl border-2 text-left flex items-center gap-3 transition-colors cursor-pointer ${
                    selectedMethod === m.id
                      ? 'border-[#EA580C] bg-[#FFF7ED]'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <span className={`w-10 h-10 rounded-lg font-mono text-xs font-extrabold flex items-center justify-center shrink-0 ${m.accentBg} ${m.accentText}`}>
                    {m.badgeText}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#0B1F3A] truncate">{m.label}</div>
                    <div className="text-[11px] text-slate-500 truncate">{m.subtitle}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Section 2: UPI Apps & Wallets */}
        {upiApps.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <Smartphone className="w-3.5 h-3.5 text-[#EA580C]" />
              UPI Apps &amp; Digital Wallets
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {upiApps.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setSelectedMethod(m.id);
                    setLocalError(null);
                  }}
                  className={`p-2.5 rounded-xl border-2 text-left flex flex-col gap-1.5 transition-colors cursor-pointer ${
                    selectedMethod === m.id
                      ? 'border-[#EA580C] bg-[#FFF7ED]'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <span className={`w-8 h-8 rounded-lg text-xs font-extrabold flex items-center justify-center ${m.accentBg} ${m.accentText}`}>
                    {m.badgeText}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#0B1F3A] truncate">{m.shortLabel}</div>
                    <div className="text-[10px] text-slate-500 truncate">{m.vpaHint || 'UPI'}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Section 3: Payment Gateways (Razorpay + My Own Payment Gateway) */}
        {gateways.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <ShieldCheck className="w-3.5 h-3.5 text-[#EA580C]" />
              Payment Gateways
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {gateways.map((m) => {
                const isCustom = m.id === 'CUSTOM_GATEWAY';
                const isYoupi = m.id === 'YOUPI_PG';
                const label = isCustom ? paymentGateway.customGatewayName : m.label;
                const live = isYoupi
                  ? paymentGateway.youpiConfigured
                  : isCustom
                    ? paymentGateway.customGatewayConfigured
                    : paymentGateway.gateway === 'razorpay';
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setSelectedMethod(m.id);
                      setLocalError(null);
                    }}
                    className={`p-3 rounded-xl border-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      selectedMethod === m.id
                        ? 'border-[#EA580C] bg-[#FFF7ED]'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className={`w-10 h-10 rounded-lg font-mono text-xs font-extrabold flex items-center justify-center shrink-0 ${m.accentBg} ${m.accentText}`}>
                        {m.badgeText}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#0B1F3A] truncate">{label}</div>
                        <div className="text-[11px] text-slate-500 truncate">{m.subtitle}</div>
                      </div>
                    </div>
                    <span
                      className={`text-[10px] font-mono font-bold shrink-0 ${
                        live ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {live ? 'LIVE' : 'SANDBOX'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Section 4: Cards & NetBanking */}
        {banksAndCards.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <Wallet className="w-3.5 h-3.5 text-[#EA580C]" />
              Cards &amp; NetBanking
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {banksAndCards.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setSelectedMethod(m.id);
                    setLocalError(null);
                  }}
                  className={`p-3 rounded-xl border-2 text-left flex items-center gap-3 transition-colors cursor-pointer ${
                    selectedMethod === m.id
                      ? 'border-[#EA580C] bg-[#FFF7ED]'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <CreditCard className="w-4 h-4 text-[#0B1F3A] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#0B1F3A] truncate">{m.label}</div>
                    <div className="text-[11px] text-slate-500 truncate">{m.subtitle}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Active Method Details Box */}
        <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-4">
          {/* LIVE UPI QR SCANNER */}
          {selectedMethod === 'UPI_QR' && (
            <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5">
              <div className="bg-white border-2 border-[#0B1F3A] rounded-2xl p-3 shrink-0 text-center">
                {qrDataUrl && qrSecondsLeft > 0 ? (
                  <img
                    src={qrDataUrl}
                    alt={`Live UPI QR Code to pay ₹${booking.totalFare}`}
                    className="w-44 h-44 mx-auto"
                  />
                ) : (
                  <div className="w-44 h-44 flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
                    <QrCode className="w-8 h-8 text-slate-400" />
                    <span>{qrSecondsLeft === 0 ? 'QR expired' : 'Generating QR...'}</span>
                    {qrSecondsLeft === 0 && (
                      <button
                        type="button"
                        onClick={() => setQrSecondsLeft(600)}
                        className="inline-flex items-center gap-1 text-[#EA580C] font-semibold cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" /> Refresh QR
                      </button>
                    )}
                  </div>
                )}
                <div className="mt-2 flex items-center justify-center gap-1 text-[11px] font-mono font-bold text-[#0B1F3A]">
                  <Clock className="w-3 h-3 text-[#EA580C]" />
                  Valid {formatTimer(qrSecondsLeft)}
                </div>
              </div>

              <div className="flex-1 space-y-3 text-xs w-full">
                <div>
                  <div className="font-display text-base font-bold text-[#0B1F3A]">
                    Scan &amp; Pay ₹{booking.totalFare}
                  </div>
                  <p className="text-slate-600 mt-0.5 leading-relaxed">
                    Open PhonePe, GPay, Paytm, BHIM, FamPay, Amazon Pay, MobiKwik, or Airtel Thanks and scan this live NPCI UPI QR code.
                  </p>
                </div>

                <div className="p-2.5 bg-white border border-slate-200 rounded-lg flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[10px] text-slate-500 uppercase font-semibold">
                      Merchant UPI ID {paymentGateway.upiLiveConfigured ? '(Live)' : '(Sandbox placeholder)'}
                    </div>
                    <div className="font-mono font-bold text-[#0B1F3A] truncate">
                      {paymentGateway.merchantUpiVpa}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy('vpa', paymentGateway.merchantUpiVpa)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-slate-100 hover:bg-slate-200 text-[#0B1F3A] font-semibold shrink-0 cursor-pointer"
                  >
                    {copiedField === 'vpa' ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedField === 'vpa' ? 'Copied' : 'Copy'}
                  </button>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    UTR / UPI Reference No. (optional for sandbox verification)
                  </label>
                  <input
                    type="text"
                    value={utrRef}
                    onChange={(e) => setUtrRef(e.target.value)}
                    placeholder="e.g. 436512345678"
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
              </div>
            </div>
          )}

          {/* DIRECT UPI ID */}
          {selectedMethod === 'UPI_ID' && (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Enter Your UPI ID / Virtual Payment Address (VPA)
                </label>
                <input
                  type="text"
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="yourname@okaxis"
                  className="w-full px-3 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {UPI_HANDLES.map((handle) => (
                  <button
                    key={handle}
                    type="button"
                    onClick={() => {
                      const prefix = upiId.split('@')[0] || 'passenger';
                      setUpiId(`${prefix}${handle}`);
                    }}
                    className="px-2 py-1 rounded-md bg-white border border-slate-200 hover:border-[#EA580C] text-[11px] font-mono text-slate-700 cursor-pointer"
                  >
                    {handle}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* UPI APPS (PhonePe, GPay, Paytm, BHIM, FamPay, Amazon Pay, MobiKwik, Airtel Pay) */}
          {activeMeta.category === 'upi_app' && (
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className={`w-10 h-10 rounded-xl text-sm font-extrabold flex items-center justify-center ${activeMeta.accentBg} ${activeMeta.accentText}`}>
                    {activeMeta.badgeText}
                  </span>
                  <div>
                    <div className="font-bold text-sm text-[#0B1F3A]">{activeMeta.label}</div>
                    <div className="text-slate-500">
                      Pay ₹{booking.totalFare} to <span className="font-mono">{paymentGateway.merchantUpiVpa}</span>
                    </div>
                  </div>
                </div>
                <a
                  href={appDeepLink}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0B1F3A] hover:bg-[#132B4C] text-white font-semibold transition-colors"
                >
                  Open {activeMeta.shortLabel} App
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Optional {activeMeta.shortLabel} UPI ID ({activeMeta.vpaHint || '@upi'})
                  </label>
                  <input
                    type="text"
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    placeholder={`yourname${activeMeta.vpaHint || '@upi'}`}
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    UTR / Transaction ID (after approving in app)
                  </label>
                  <input
                    type="text"
                    value={utrRef}
                    onChange={(e) => setUtrRef(e.target.value)}
                    placeholder="Optional in sandbox mode"
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
              </div>
            </div>
          )}

          {/* RAZORPAY CHECKOUT */}
          {selectedMethod === 'RAZORPAY' && (
            <div className="space-y-2.5 text-xs text-slate-700">
              <div className="font-bold text-sm text-[#0B1F3A]">
                Razorpay {paymentGateway.gateway === 'razorpay' ? 'Live Merchant Checkout' : 'Sandbox Checkout'}
              </div>
              <p className="leading-relaxed">
                Supports UPI, RuPay/Visa/Mastercard cards, NetBanking, wallets, and EMI with HMAC-SHA256 signature verification.
              </p>
              <div className="font-mono text-[11px] bg-white border border-slate-200 rounded-lg p-2.5">
                Key ID: <strong className="text-[#0B1F3A]">{paymentGateway.keyId}</strong> · Order:{' '}
                <strong className="text-[#0B1F3A]">{paymentGateway.orderId}</strong>
              </div>
            </div>
          )}

          {/* YOUPI-PG SELF-HOSTED 0% FEE UPI GATEWAY */}
          {selectedMethod === 'YOUPI_PG' && (
            <div className="space-y-3 text-xs text-slate-700">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-sm text-[#0B1F3A]">
                    YouPI PG — Self-Hosted 0% Fee UPI Gateway
                  </div>
                  <div className="text-slate-500 mt-0.5">
                    {paymentGateway.youpiConfigured
                      ? `Connected to ${paymentGateway.youpiApiUrl}`
                      : 'Deploy YouPI-PG separately (Render/Docker/VPS), then add YOUPI_API_URL & YOUPI_MERCHANT_ID in Admin → Integrations'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={youpiLoading || !paymentGateway.youpiConfigured}
                  onClick={async () => {
                    setLocalError(null);
                    setYoupiLoading(true);
                    try {
                      const session = await api.createYoupiSession(booking.id);
                      setYoupiSession({
                        paymentId: session.paymentId,
                        status: session.status,
                        queuePosition: session.queuePosition,
                        checkoutUrl: session.checkoutUrl,
                      });
                    } catch (err) {
                      setLocalError(
                        err instanceof Error ? err.message : 'Unable to start YouPI-PG checkout.'
                      );
                    } finally {
                      setYoupiLoading(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#065F46] hover:bg-[#047857] text-white font-semibold disabled:opacity-45 cursor-pointer"
                >
                  {youpiLoading ? 'Creating Session...' : 'Launch YouPI PG Checkout'}
                </button>
              </div>

              {youpiSession && isSafeHttpsUrl(youpiSession.checkoutUrl) && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-mono text-[11px] text-emerald-900">
                      Session <strong>{youpiSession.paymentId}</strong> · Status:{' '}
                      <strong>{youpiSession.status}</strong>
                      {youpiSession.settlementState ? ` · ${youpiSession.settlementState}` : ''}
                      {youpiSession.utr ? ` · UTR: ${youpiSession.utr}` : ''}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const st = await api.getYoupiStatus(youpiSession.paymentId);
                            setYoupiSession((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    status: st.status,
                                    settlementState: st.settlementState,
                                    utr: st.utr,
                                  }
                                : null
                            );
                          } catch (err) {
                            setLocalError(err instanceof Error ? err.message : 'Status refresh failed.');
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-emerald-300 text-emerald-900 font-semibold cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" /> Check Status
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await api.cancelYoupiSession(youpiSession.paymentId);
                            setYoupiSession((prev) => (prev ? { ...prev, status: 'CANCELLED' } : null));
                          } catch {
                            // Ignore cancel error if already completed
                          }
                        }}
                        className="px-2.5 py-1 rounded bg-white border border-slate-300 text-slate-700 font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                      <a
                        href={youpiSession.checkoutUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1 rounded bg-emerald-700 hover:bg-emerald-800 text-white font-semibold"
                      >
                        Open Checkout
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                </div>
              )}

              <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-1 text-[11px] leading-relaxed">
                <div className="font-semibold text-[#0B1F3A]">
                  Exact YouPI-PG Bank Reconciliation Rule
                </div>
                <p className="text-slate-600">
                  GoSeat follows YouPI-PG&apos;s security spec: <span className="font-mono">OBSERVED_SUCCESS</span> (SMS/email alert) holds the booking pending bank verification, and only <span className="font-mono">RECONCILED</span> (bank CSV statement matched) confirms and issues the PNR. Webhook endpoint: <span className="font-mono text-[#0B1F3A]">POST /api/payments/youpi-webhook</span>.
                </p>
              </div>
            </div>
          )}

          {/* MY OWN PAYMENT GATEWAY */}
          {selectedMethod === 'CUSTOM_GATEWAY' && (
            <div className="space-y-3 text-xs text-slate-700">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-sm text-[#0B1F3A]">
                    {paymentGateway.customGatewayName}
                  </div>
                  <div className="text-slate-500 mt-0.5">
                    {paymentGateway.customGatewayConfigured
                      ? 'Connected to your personal payment gateway HTTPS endpoint'
                      : paymentGateway.customGatewayCheckoutUrl
                        ? 'Checkout URL configured — add CUSTOM_PG_API_KEY & CUSTOM_PG_SECRET_KEY in server Secrets to go live'
                        : 'Configure your personal HTTPS Checkout URL in Admin → Integrations (or CUSTOM_PG_CHECKOUT_URL)'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={customLoading || !paymentGateway.customGatewayCheckoutUrl}
                  onClick={async () => {
                    setLocalError(null);
                    setCustomLoading(true);
                    try {
                      const session = await api.createCustomGatewaySession(booking.id);
                      setCustomSessionUrl(session.checkoutUrl);
                      setCustomSessionMode(session.mode);
                    } catch (err) {
                      setLocalError(
                        err instanceof Error ? err.message : 'Unable to create custom gateway session.'
                      );
                    } finally {
                      setCustomLoading(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0B1F3A] hover:bg-[#132B4C] text-white font-semibold disabled:opacity-45 cursor-pointer"
                >
                  {customLoading ? 'Signing Order...' : 'Generate Signed Checkout Link'}
                </button>
              </div>

              {customSessionUrl && isSafeHttpsUrl(customSessionUrl) && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-emerald-900">
                      Signed Checkout Ready ({customSessionMode === 'server_api' ? 'Server API' : customSessionMode === 'signed_redirect' ? 'Live Redirect' : 'Preview Redirect'})
                    </div>
                    <div className="font-mono text-[10px] text-emerald-700 truncate max-w-md">
                      {customSessionUrl}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCopy('customUrl', customSessionUrl)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-emerald-300 text-emerald-900 font-semibold cursor-pointer"
                    >
                      {copiedField === 'customUrl' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedField === 'customUrl' ? 'Copied' : 'Copy'}
                    </button>
                    <a
                      href={customSessionUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold"
                    >
                      Open {paymentGateway.customGatewayName}
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              )}

              <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-1.5 font-mono text-[11px]">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Order / Amount</span>
                  <span className="text-[#0B1F3A] font-semibold">
                    {paymentGateway.customGatewaySignedPayload.orderId} · ₹{booking.totalFare}
                  </span>
                </div>
                <div className="flex justify-between gap-2 items-center">
                  <span className="text-slate-500 shrink-0">Webhook URL</span>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy('webhook', paymentGateway.customGatewaySignedPayload.webhookUrl)
                    }
                    className="inline-flex items-center gap-1 text-[#EA580C] hover:underline truncate cursor-pointer"
                  >
                    <span className="truncate">{paymentGateway.customGatewaySignedPayload.webhookUrl}</span>
                    {copiedField === 'webhook' ? <Check className="w-3 h-3 shrink-0" /> : <Copy className="w-3 h-3 shrink-0" />}
                  </button>
                </div>
                <div className="flex justify-between gap-2 items-center">
                  <span className="text-slate-500 shrink-0">Callback URL</span>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy('callback', paymentGateway.customGatewaySignedPayload.callbackUrl)
                    }
                    className="inline-flex items-center gap-1 text-[#0B1F3A] hover:underline truncate cursor-pointer"
                  >
                    <span className="truncate">{paymentGateway.customGatewaySignedPayload.callbackUrl}</span>
                    {copiedField === 'callback' ? <Check className="w-3 h-3 shrink-0" /> : <Copy className="w-3 h-3 shrink-0" />}
                  </button>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 shrink-0">HMAC Signature</span>
                  <span className="text-slate-700 truncate">
                    {paymentGateway.customGatewaySignedPayload.signature.slice(0, 28)}…
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* CARD */}
          {selectedMethod === 'CARD' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Sandbox Test Card Suffix (last 4 digits)
                </label>
                <input
                  type="text"
                  maxLength={4}
                  value={cardLast4}
                  onChange={(e) => setCardLast4(e.target.value.replace(/\D/g, ''))}
                  className="w-full px-3 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Card Network
                </label>
                <div className="px-3 py-2.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-600">
                  RuPay / Visa / Mastercard
                </div>
              </div>
            </div>
          )}

          {/* NETBANKING */}
          {selectedMethod === 'NETBANKING' && (
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">Select Bank</label>
              <select
                value={selectedBank}
                onChange={(e) => setSelectedBank(e.target.value)}
                className="w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg"
              >
                {BANKS.map((bank) => (
                  <option key={bank} value={bank}>
                    {bank}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Sandbox transparency banner */}
        {isSandboxMode && (
          <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 leading-relaxed">
            <strong>Sandbox Verification Active:</strong> Live merchant credentials for {activeMeta.shortLabel} are not set on the server yet, so confirming below verifies a server-signed sandbox payment without charging real money. Configure <span className="font-mono">MERCHANT_UPI_VPA</span>, <span className="font-mono">RAZORPAY_*</span>, or <span className="font-mono">CUSTOM_PG_*</span> env vars to collect live INR payments.
          </div>
        )}

        {localError && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
            {localError}
          </div>
        )}

        <button
          type="button"
          disabled={Boolean(processingStage)}
          onClick={handleSubmitPay}
          className="w-full py-3.5 px-6 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] text-white text-sm font-bold transition-colors disabled:opacity-60 cursor-pointer"
        >
          {processingStage
            ? processingStage
            : `Pay ₹${booking.totalFare} via ${
                selectedMethod === 'CUSTOM_GATEWAY'
                  ? paymentGateway.customGatewayName
                  : activeMeta.label
              }`}
        </button>
      </div>
    </div>
  );
};

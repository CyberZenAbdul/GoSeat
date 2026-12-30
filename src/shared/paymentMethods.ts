import type { PaymentMethodId } from './types';

export interface PaymentMethodMeta {
  id: PaymentMethodId;
  label: string;
  shortLabel: string;
  category: 'upi_qr' | 'upi_app' | 'wallet_bank' | 'gateway';
  badgeText: string;
  accentBg: string;
  accentText: string;
  subtitle: string;
  vpaHint?: string;
  intentPrefix?: string;
}

export const PAYMENT_METHODS: PaymentMethodMeta[] = [
  {
    id: 'UPI_QR',
    label: 'Live UPI QR Scanner',
    shortLabel: 'UPI QR',
    category: 'upi_qr',
    badgeText: 'QR',
    accentBg: 'bg-[#0B1F3A]',
    accentText: 'text-white',
    subtitle: 'Scan with any UPI app',
  },
  {
    id: 'UPI_ID',
    label: 'UPI ID / VPA',
    shortLabel: 'UPI ID',
    category: 'upi_qr',
    badgeText: 'UPI',
    accentBg: 'bg-emerald-700',
    accentText: 'text-white',
    subtitle: 'Pay via @okaxis, @ybl, @ibl',
  },
  {
    id: 'PHONEPE',
    label: 'PhonePe',
    shortLabel: 'PhonePe',
    category: 'upi_app',
    badgeText: 'Pe',
    accentBg: 'bg-[#5F259F]',
    accentText: 'text-white',
    subtitle: 'UPI Intent & Collect',
    vpaHint: '@ybl',
    intentPrefix: 'phonepe://pay?',
  },
  {
    id: 'GPAY',
    label: 'Google Pay (GPay)',
    shortLabel: 'GPay',
    category: 'upi_app',
    badgeText: 'G',
    accentBg: 'bg-[#1A73E8]',
    accentText: 'text-white',
    subtitle: 'Instant GPay UPI',
    vpaHint: '@okaxis',
    intentPrefix: 'tez://upi/pay?',
  },
  {
    id: 'PAYTM',
    label: 'Paytm UPI & Wallet',
    shortLabel: 'Paytm',
    category: 'upi_app',
    badgeText: 'P',
    accentBg: 'bg-[#00BAF2]',
    accentText: 'text-[#002970]',
    subtitle: 'Paytm App / UPI',
    vpaHint: '@paytm',
    intentPrefix: 'paytmmp://pay?',
  },
  {
    id: 'BHIM',
    label: 'BHIM UPI',
    shortLabel: 'BHIM',
    category: 'upi_app',
    badgeText: 'B',
    accentBg: 'bg-[#FF6D00]',
    accentText: 'text-white',
    subtitle: 'NPCI Official BHIM',
    vpaHint: '@upi',
    intentPrefix: 'bhim://upi/pay?',
  },
  {
    id: 'FAMPAY',
    label: 'FamPay',
    shortLabel: 'FamPay',
    category: 'upi_app',
    badgeText: 'F',
    accentBg: 'bg-[#F59E0B]',
    accentText: 'text-[#0B1F3A]',
    subtitle: 'FamApp UPI (@fam)',
    vpaHint: '@fam',
    intentPrefix: 'upi://pay?',
  },
  {
    id: 'AMAZONPAY',
    label: 'Amazon Pay',
    shortLabel: 'Amazon Pay',
    category: 'upi_app',
    badgeText: 'a',
    accentBg: 'bg-[#232F3E]',
    accentText: 'text-[#FF9900]',
    subtitle: 'Amazon Pay UPI & Balance',
    vpaHint: '@apl',
    intentPrefix: 'upi://pay?',
  },
  {
    id: 'MOBIKWIK',
    label: 'MobiKwik',
    shortLabel: 'MobiKwik',
    category: 'upi_app',
    badgeText: 'M',
    accentBg: 'bg-[#0284C7]',
    accentText: 'text-white',
    subtitle: 'MobiKwik UPI & Wallet',
    vpaHint: '@ikwik',
    intentPrefix: 'upi://pay?',
  },
  {
    id: 'AIRTELPAY',
    label: 'Airtel Payments Bank',
    shortLabel: 'Airtel Pay',
    category: 'upi_app',
    badgeText: 'A',
    accentBg: 'bg-[#E40000]',
    accentText: 'text-white',
    subtitle: 'Airtel Thanks UPI',
    vpaHint: '@airtel',
    intentPrefix: 'upi://pay?',
  },
  {
    id: 'RAZORPAY',
    label: 'Razorpay Checkout',
    shortLabel: 'Razorpay',
    category: 'gateway',
    badgeText: 'R',
    accentBg: 'bg-[#072654]',
    accentText: 'text-[#3395FF]',
    subtitle: 'Cards, UPI, Wallets & EMI',
  },
  {
    id: 'YOUPI_PG',
    label: 'YouPI PG (0% Fee UPI)',
    shortLabel: 'YouPI PG',
    category: 'gateway',
    badgeText: 'YP',
    accentBg: 'bg-[#065F46]',
    accentText: 'text-[#6EE7B7]',
    subtitle: 'Self-hosted UPI & Reconciliation',
  },
  {
    id: 'CUSTOM_GATEWAY',
    label: 'My Own Payment Gateway',
    shortLabel: 'Custom PG',
    category: 'gateway',
    badgeText: 'PG',
    accentBg: 'bg-[#EA580C]',
    accentText: 'text-white',
    subtitle: 'Your merchant checkout & webhook',
  },
  {
    id: 'CARD',
    label: 'Credit / Debit Card',
    shortLabel: 'Card',
    category: 'wallet_bank',
    badgeText: 'CC',
    accentBg: 'bg-slate-800',
    accentText: 'text-white',
    subtitle: 'RuPay, Visa & Mastercard',
  },
  {
    id: 'NETBANKING',
    label: 'NetBanking',
    shortLabel: 'NetBanking',
    category: 'wallet_bank',
    badgeText: 'NB',
    accentBg: 'bg-slate-700',
    accentText: 'text-white',
    subtitle: 'SBI, HDFC, ICICI, Axis & more',
  },
];

export const PAYMENT_METHOD_MAP: Record<PaymentMethodId, PaymentMethodMeta> = PAYMENT_METHODS.reduce(
  (acc, m) => {
    acc[m.id] = m;
    return acc;
  },
  {} as Record<PaymentMethodId, PaymentMethodMeta>
);

export function formatPaymentMethodLabel(method?: string | null): string {
  if (!method) return 'Verified Payment';
  const found = PAYMENT_METHODS.find((m) => m.id === method.toUpperCase());
  return found ? found.label : method;
}

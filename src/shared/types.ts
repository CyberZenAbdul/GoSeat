export type TravelClassCode = '1A' | '2A' | '3A' | '3E' | 'SL' | 'CC' | 'EC' | '2S';

export type QuotaCode = 'GN' | 'TQ' | 'PT' | 'LD' | 'SS' | 'HP';

export type BerthTypeCode = 'LB' | 'MB' | 'UB' | 'SL' | 'SU' | 'WS' | 'MS' | 'AS' | 'NO_PREF';

export type BerthStatus = 'available' | 'occupied' | 'selected' | 'unavailable';

export type TrainCategory =
  | 'Vande Bharat'
  | 'Rajdhani'
  | 'Shatabdi'
  | 'Duronto'
  | 'Superfast'
  | 'Mail / Express';

export type BookingStatus =
  | 'PAYMENT_PENDING'
  | 'PAYMENT_VERIFIED_AWAITING_PROVIDER'
  | 'CONFIRMED'
  | 'RAC'
  | 'WAITLISTED'
  | 'CANCELLED'
  | 'PROVIDER_FAILED_REFUND_INITIATED';

export type PaymentStatus = 'CREATED' | 'VERIFIED' | 'FAILED' | 'REFUND_INITIATED' | 'REFUNDED';

export interface Station {
  code: string;
  name: string;
  city: string;
  state: string;
  zone: string;
  platforms: number;
  category: string;
  facilities: string[];
  latitude: number;
  longitude: number;
  trainCount?: number;
}

export interface TrainStop {
  stopNumber: number;
  stationCode: string;
  stationName: string;
  arrivalTime: string; // "SOURCE" or "HH:MM"
  departureTime: string; // "DEST" or "HH:MM"
  haltMinutes: number;
  day: number;
  distanceKm: number;
  platform: string;
}

export interface CoachItem {
  code: string; // e.g., "ENG", "GEN", "H1", "A1", "B1", "M1", "S1", "C1", "E1", "D1", "PC", "SLR"
  classCode: TravelClassCode | 'GEN' | 'ENG' | 'PC' | 'EOG' | 'SLR';
  label: string;
  position: number;
  bookable: boolean;
  totalBerths: number;
}

export interface ClassFareConfig {
  classCode: TravelClassCode;
  baseFare: number;
  reservationCharge: number;
  superfastCharge: number;
  cateringCharge: number;
  gstPercent: number;
  dynamicPricing: boolean;
  availabilityLabel: string; // e.g., "AVL 24", "RAC 8", "WL 12"
  availableCount: number;
  bookingProbability: number;
}

export interface Train {
  trainNumber: string;
  trainName: string;
  category: TrainCategory;
  zone: string;
  runningDays: string[]; // ['Mon', 'Tue', ...]
  pantryAvailable: boolean;
  avgSpeedKmph: number;
  coachComposition: CoachItem[];
  stops: TrainStop[];
  classes: ClassFareConfig[];
  imageKey: 'rajdhani' | 'vande_bharat' | 'konkan' | 'hero';
  popular?: boolean;
}

export interface TrainSearchResult {
  trainNumber: string;
  trainName: string;
  category: TrainCategory;
  zone: string;
  runningDays: string[];
  pantryAvailable: boolean;
  fromStation: TrainStop;
  toStation: TrainStop;
  durationMinutes: number;
  distanceKm: number;
  stopsBetween: TrainStop[];
  coachComposition: CoachItem[];
  classes: ClassFareConfig[];
  imageKey: Train['imageKey'];
  providerMode: 'sandbox' | 'authorized';
}

export interface BerthCell {
  berthNumber: number;
  berthType: BerthTypeCode;
  berthTypeLabel: string;
  bayNumber: number;
  compartmentLabel?: string; // e.g. "Cabin A" or "Coupe C" for 1A
  section: 'main_left' | 'main_right' | 'side' | 'cabin' | 'row_left' | 'row_right';
  status: BerthStatus;
  deckNote?: string;
}

export interface CoachLayoutResponse {
  trainNumber: string;
  coachCode: string;
  classCode: TravelClassCode;
  journeyDate: string;
  quota: QuotaCode;
  providerMode: 'sandbox' | 'authorized';
  exactBerthSelectionSupported: boolean;
  allocationNotice: string;
  totalBerths: number;
  availableCount: number;
  occupiedCount: number;
  unavailableCount: number;
  berths: BerthCell[];
  farePerPassenger: {
    baseFare: number;
    reservationCharge: number;
    superfastCharge: number;
    cateringCharge: number;
    gst: number;
    convenienceFee: number;
    total: number;
  };
}

export interface PassengerInput {
  id: string;
  fullName: string;
  age: number;
  gender: 'Male' | 'Female' | 'Transgender';
  berthPreference: BerthTypeCode;
  nationality: string;
  seniorCitizenEligible: boolean;
  selectedCoach?: string;
  selectedBerthNumber?: number;
  selectedBerthType?: BerthTypeCode;
}

export interface BookingPassenger extends PassengerInput {
  bookingStatus: string; // e.g. "CNF/S2/14/MB" or "RAC 4" or "WL 2"
  currentStatus: string;
  coach: string;
  berthNumber: number | null;
  berthType: BerthTypeCode;
  cancelled?: boolean;
}

export interface BookingRecord {
  id: string;
  bookingRef: string;
  pnr: string;
  userId: string;
  irctcUserId?: string | null;
  trainNumber: string;
  trainName: string;
  fromCode: string;
  fromName: string;
  toCode: string;
  toName: string;
  departureTime: string;
  arrivalTime: string;
  durationMinutes: number;
  journeyDate: string;
  returnDate?: string | null;
  classCode: TravelClassCode;
  quota: QuotaCode;
  coachCode: string;
  status: BookingStatus;
  paymentStatus: PaymentStatus;
  paymentOrderId: string;
  paymentId?: string | null;
  paymentMethod?: string | null;
  providerMode: 'sandbox' | 'authorized';
  providerReference: string;
  baseFareTotal: number;
  taxesAndCharges: number;
  convenienceFee: number;
  totalFare: number;
  refundAmount: number;
  refundStatus?: string | null;
  contactMobile: string;
  contactEmail: string;
  passengers: BookingPassenger[];
  createdAt: string;
  updatedAt: string;
}

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  mobile: string;
  role: 'passenger' | 'admin';
  irctcLinked: boolean;
  irctcUserId: string | null;
  irctcLinkedAt: string | null;
  createdAt: string;
}

export interface SavedPassenger {
  id: string;
  fullName: string;
  age: number;
  gender: 'Male' | 'Female' | 'Transgender';
  berthPreference: BerthTypeCode;
  nationality: string;
}

export interface FavouriteRoute {
  id: string;
  fromCode: string;
  fromName: string;
  toCode: string;
  toName: string;
  preferredClass: TravelClassCode;
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  ticketNumber: string;
  userId: string | null;
  userEmail: string;
  pnr: string | null;
  category: string;
  subject: string;
  message: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
  adminResponse: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Announcement {
  id: string;
  title: string;
  category: 'Service' | 'Advisory' | 'New Train' | 'Safety';
  summary: string;
  publishedAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  ipAddress: string;
  details: string;
  createdAt: string;
}

export type PaymentMethodId =
  | 'UPI_QR'
  | 'UPI_ID'
  | 'PHONEPE'
  | 'GPAY'
  | 'PAYTM'
  | 'BHIM'
  | 'MOBIKWIK'
  | 'FAMPAY'
  | 'AMAZONPAY'
  | 'AIRTELPAY'
  | 'RAZORPAY'
  | 'YOUPI_PG'
  | 'CUSTOM_GATEWAY'
  | 'CARD'
  | 'NETBANKING';

export interface PaymentGatewayPublicConfig {
  merchantUpiVpa: string;
  merchantUpiName: string;
  upiLiveConfigured: boolean;
  razorpayConfigured: boolean;
  youpiApiUrl: string;
  youpiMerchantId: string;
  youpiConfigured: boolean;
  customGatewayName: string;
  customGatewayCheckoutUrl: string;
  customGatewayConfigured: boolean;
  enabledMethods: PaymentMethodId[];
  customGatewayNote: string;
}

export interface PaymentGatewaySession {
  gateway: 'razorpay' | 'razorpay_sandbox';
  keyId: string;
  orderId: string;
  amountPaise: number;
  currency: string;
  merchantUpiVpa: string;
  merchantUpiName: string;
  upiLiveConfigured: boolean;
  upiIntentUri: string;
  youpiApiUrl: string;
  youpiMerchantId: string;
  youpiConfigured: boolean;
  customGatewayName: string;
  customGatewayCheckoutUrl: string;
  customGatewayConfigured: boolean;
  customGatewaySignedPayload: {
    orderId: string;
    bookingRef: string;
    amountPaise: number;
    currency: string;
    callbackUrl: string;
    webhookUrl: string;
    signature: string;
  };
  enabledMethods: PaymentMethodId[];
  sandboxCheckoutTokens: { paymentId: string; signature: string } | null;
}


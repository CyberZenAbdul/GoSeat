import type {
  Announcement,
  AuditLogEntry,
  BookingRecord,
  CoachLayoutResponse,
  FavouriteRoute,
  PassengerInput,
  PaymentGatewayPublicConfig,
  PaymentGatewaySession,
  QuotaCode,
  SavedPassenger,
  Station,
  SupportTicket,
  Train,
  TrainSearchResult,
  TravelClassCode,
  UserProfile,
} from '../shared/types';

// Session token held strictly in memory (never stored in localStorage/sessionStorage)
let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  getProviderStatus: () =>
    apiRequest<{
      mode: 'sandbox' | 'authorized';
      irctcPartnerConfigured: boolean;
      ntesLiveFeedConfigured: boolean;
      razorpayConfigured: boolean;
      exactBerthSelectionNotice: string;
      requiredEnvVars: Array<{ name: string; configured: boolean; purpose: string }>;
      complianceChecklist: Array<{
        item: string;
        status: 'implemented' | 'awaiting_credentials';
        detail: string;
      }>;
    }>('/api/provider/status'),

  getStations: (
    params:
      | {
          q?: string;
          exclude?: string;
          letter?: string;
          onlyWithTrains?: boolean;
          limit?: number;
          offset?: number;
        }
      | string = ''
  ) => {
    const opts = typeof params === 'string' ? { q: params } : params;
    const qs = new URLSearchParams();
    if (opts.q) qs.set('q', opts.q);
    if (opts.exclude) qs.set('exclude', opts.exclude);
    if (opts.letter) qs.set('letter', opts.letter);
    if (opts.onlyWithTrains) qs.set('onlyWithTrains', 'true');
    if (typeof opts.limit === 'number') qs.set('limit', String(opts.limit));
    if (typeof opts.offset === 'number') qs.set('offset', String(opts.offset));
    const queryString = qs.toString();
    return apiRequest<{
      stations: Station[];
      total: number;
      totalDirectory: number;
      hasMore: boolean;
    }>(`/api/stations${queryString ? `?${queryString}` : ''}`);
  },

  getPaymentConfig: () => apiRequest<PaymentGatewayPublicConfig>('/api/payments/config'),

  createCustomGatewaySession: (bookingId: string) =>
    apiRequest<{
      mode: 'server_api' | 'signed_redirect' | 'preview_redirect';
      gatewayName: string;
      checkoutUrl: string;
      payload: {
        orderId: string;
        bookingRef: string;
        amount: number;
        amountPaise: number;
        currency: string;
        callbackUrl: string;
        webhookUrl: string;
        timestamp: string;
        signature: string;
      };
    }>('/api/payments/custom-create-session', {
      method: 'POST',
      body: JSON.stringify({ bookingId }),
    }),

  verifyCustomGatewayCallback: (body: {
    orderId: string;
    paymentId: string;
    status: string;
    signature: string;
  }) =>
    apiRequest<{
      booking: BookingRecord;
      alreadyConfirmed?: boolean;
      verificationStages: Array<{ stage: string; completed: boolean; reference: string }>;
    }>('/api/payments/custom-verify-callback', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  createYoupiSession: (bookingId: string) =>
    apiRequest<{
      paymentId: string;
      orderId: string;
      amount: string;
      currency: string;
      status: string;
      queuePosition: number;
      checkoutUrl: string;
    }>('/api/payments/youpi/create-session', {
      method: 'POST',
      body: JSON.stringify({ bookingId }),
    }),

  getYoupiStatus: (paymentId: string) =>
    apiRequest<{
      paymentId: string;
      orderId: string;
      status: string;
      settlementState: string;
      verificationLevel: number;
      utr: string | null;
      bookingStatus: string;
      pnr: string | null;
    }>(`/api/payments/youpi/${encodeURIComponent(paymentId)}/status`),

  cancelYoupiSession: (paymentId: string) =>
    apiRequest<{ success?: boolean; status?: string }>(
      `/api/payments/youpi/${encodeURIComponent(paymentId)}/cancel`,
      { method: 'POST' }
    ),

  getStationByCode: (code: string) =>
    apiRequest<{ station: Station }>(`/api/stations/${encodeURIComponent(code)}`),

  getHomeBootstrap: () =>
    apiRequest<{
      announcements: Announcement[];
      popularRoutes: Array<{
        fromCode: string;
        fromName: string;
        toCode: string;
        toName: string;
        durationHint: string;
        startingFare: number;
        dailyTrains: number;
        preferredClass: TravelClassCode;
      }>;
    }>('/api/announcements'),

  getTrains: () => apiRequest<{ trains: Train[]; providerMode: 'sandbox' | 'authorized' }>('/api/trains'),

  searchTrains: (params: {
    from: string;
    to: string;
    date: string;
    travelClass?: TravelClassCode | 'ALL';
    quota: QuotaCode;
  }) => {
    const qs = new URLSearchParams({
      from: params.from,
      to: params.to,
      date: params.date,
      class: params.travelClass || 'ALL',
      quota: params.quota,
    });
    return apiRequest<{
      query: typeof params;
      providerMode: 'sandbox' | 'authorized';
      count: number;
      trains: TrainSearchResult[];
    }>(`/api/trains/search?${qs.toString()}`);
  },

  getTrainDetail: (trainNumber: string) =>
    apiRequest<{ train: Train; providerMode: 'sandbox' | 'authorized' }>(
      `/api/trains/${encodeURIComponent(trainNumber)}`
    ),

  getCoachLayout: (params: {
    trainNumber: string;
    coachCode: string;
    date: string;
    from: string;
    to: string;
    quota: QuotaCode;
  }) => {
    const qs = new URLSearchParams({
      date: params.date,
      from: params.from,
      to: params.to,
      quota: params.quota,
    });
    return apiRequest<CoachLayoutResponse>(
      `/api/trains/${encodeURIComponent(params.trainNumber)}/coaches/${encodeURIComponent(params.coachCode)}/layout?${qs.toString()}`
    );
  },

  getLiveStatus: (trainNumber: string, date: string) =>
    apiRequest<{
      trainNumber: string;
      trainName: string;
      category: string;
      date: string;
      providerMode: 'sandbox' | 'authorized';
      dataSourceLabel: string;
      delayMinutes: number;
      currentStation: { stationCode: string; stationName: string; actualStatusText: string; platform: string };
      nextStation: { stationCode: string; stationName: string; arrivalTime: string };
      stops: Array<{
        stopNumber: number;
        stationCode: string;
        stationName: string;
        arrivalTime: string;
        departureTime: string;
        haltMinutes: number;
        day: number;
        distanceKm: number;
        platform: string;
        status: 'departed' | 'current' | 'upcoming';
        delayMinutes: number;
        actualStatusText: string;
      }>;
      lastUpdated: string;
    }>(`/api/trains/${encodeURIComponent(trainNumber)}/live-status?date=${encodeURIComponent(date)}`),

  getFareEnquiry: (params: {
    trainNumber: string;
    from: string;
    to: string;
    classCode: TravelClassCode;
    quota: QuotaCode;
  }) => {
    const qs = new URLSearchParams({
      trainNumber: params.trainNumber,
      from: params.from,
      to: params.to,
      class: params.classCode,
      quota: params.quota,
    });
    return apiRequest<{
      trainNumber: string;
      trainName: string;
      from: { stationCode: string; stationName: string };
      to: { stationCode: string; stationName: string };
      distanceKm: number;
      classCode: TravelClassCode;
      quota: QuotaCode;
      fare: {
        baseFare: number;
        reservationCharge: number;
        superfastCharge: number;
        cateringCharge: number;
        gst: number;
        convenienceFee: number;
        total: number;
      };
      providerMode: 'sandbox' | 'authorized';
    }>(`/api/fare-enquiry?${qs.toString()}`);
  },

  lookupPnr: (pnr: string) =>
    apiRequest<{
      pnr: string;
      bookingRef: string;
      trainNumber: string;
      trainName: string;
      fromCode: string;
      fromName: string;
      toCode: string;
      toName: string;
      departureTime: string;
      arrivalTime: string;
      journeyDate: string;
      classCode: TravelClassCode;
      quota: QuotaCode;
      status: string;
      chartStatus: string;
      providerMode: 'sandbox' | 'authorized';
      providerReference: string;
      passengers: Array<{
        label: string;
        age?: number;
        gender: string;
        bookingStatus: string;
        currentStatus: string;
        coach: string;
        berthNumber: number | null;
        berthType: string;
      }>;
    }>(`/api/pnr/${encodeURIComponent(pnr)}`),

  // Auth & IRCTC
  register: (body: { fullName: string; email: string; mobile: string; password: string }) =>
    apiRequest<{ token: string; expiresAt: string; user: UserProfile }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  login: (body: { email: string; password: string }) =>
    apiRequest<{ token: string; expiresAt: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  demoLogin: () =>
    apiRequest<{ token: string; expiresAt: string; user: UserProfile }>('/api/auth/demo-login', {
      method: 'POST',
    }),

  logout: () => apiRequest<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  initiateIrctcAuth: () =>
    apiRequest<{
      state: string;
      providerMode: 'sandbox' | 'authorized';
      authorizationEndpoint: string | null;
      notice: string;
    }>('/api/auth/irctc/authorize', { method: 'POST' }),

  completeIrctcLink: (body: { state: string; irctcUserId: string; consentAccepted: boolean }) =>
    apiRequest<{ user: UserProfile }>('/api/auth/irctc/link', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  unlinkIrctc: () =>
    apiRequest<{ user: UserProfile }>('/api/auth/irctc/unlink', { method: 'POST' }),

  // Bookings
  initiateBooking: (body: {
    trainNumber: string;
    fromCode: string;
    toCode: string;
    journeyDate: string;
    returnDate?: string | null;
    classCode: TravelClassCode;
    quota: QuotaCode;
    coachCode: string;
    contactMobile: string;
    contactEmail: string;
    passengers: PassengerInput[];
  }) =>
    apiRequest<{
      booking: BookingRecord;
      paymentGateway: PaymentGatewaySession;
    }>('/api/bookings/initiate', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  confirmBookingPayment: (
    bookingId: string,
    body: {
      paymentId: string;
      paymentSignature: string;
      paymentMethod: string;
      upiVpa?: string;
      utrReference?: string;
    }
  ) =>
    apiRequest<{
      booking: BookingRecord;
      verificationStages: Array<{ stage: string; completed: boolean; reference: string }>;
    }>(`/api/bookings/${encodeURIComponent(bookingId)}/confirm-payment`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getMyBookings: () => apiRequest<{ bookings: BookingRecord[] }>('/api/bookings'),

  cancelBooking: (bookingId: string) =>
    apiRequest<{
      booking: BookingRecord;
      refundDetails: { cancellationFee: number; refundAmount: number; policyNote: string };
    }>(`/api/bookings/${encodeURIComponent(bookingId)}/cancel`, {
      method: 'POST',
    }),

  // Saved Passengers & Favourite Routes & Support
  getSavedPassengers: () => apiRequest<{ passengers: SavedPassenger[] }>('/api/saved-passengers'),

  addSavedPassenger: (body: Omit<SavedPassenger, 'id'>) =>
    apiRequest<{ passenger: SavedPassenger }>('/api/saved-passengers', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  deleteSavedPassenger: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/saved-passengers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getFavouriteRoutes: () => apiRequest<{ routes: FavouriteRoute[] }>('/api/favourite-routes'),

  addFavouriteRoute: (body: { fromCode: string; toCode: string; preferredClass: TravelClassCode }) =>
    apiRequest<{ route: FavouriteRoute }>('/api/favourite-routes', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  deleteFavouriteRoute: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/favourite-routes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getMySupportTickets: () => apiRequest<{ tickets: SupportTicket[] }>('/api/support/tickets'),

  submitSupportTicket: (body: {
    userEmail: string;
    pnr?: string;
    category: string;
    subject: string;
    message: string;
  }) =>
    apiRequest<{ ticket: SupportTicket }>('/api/support/tickets', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // Admin
  getAdminBootstrapStatus: () =>
    apiRequest<{ configuredViaEnv: boolean; claimed: boolean; requiresFirstRunClaim: boolean }>(
      '/api/admin/bootstrap-status'
    ),

  claimAdmin: (body: { fullName: string; email: string; password: string }) =>
    apiRequest<{ token: string; expiresAt: string; user: UserProfile }>('/api/admin/claim', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  adminLogin: (password: string) =>
    apiRequest<{ token: string; expiresAt: string; user: UserProfile }>('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),

  getAdminOverview: () =>
    apiRequest<{
      metrics: {
        totalPassengers: number;
        totalBookings: number;
        confirmedBookings: number;
        cancelledBookings: number;
        grossRevenue: number;
        totalRefunds: number;
        openSupportTickets: number;
        activeTrains: number;
      };
      users: UserProfile[];
      bookings: BookingRecord[];
      trains: Array<Train & { active: boolean }>;
      supportTickets: SupportTicket[];
      auditLogs: AuditLogEntry[];
      announcements: Announcement[];
      paymentConfig: PaymentGatewayPublicConfig;
      integrationStatus: {
        mode: 'sandbox' | 'authorized';
        irctcPartnerConfigured: boolean;
        ntesLiveFeedConfigured: boolean;
        razorpayConfigured: boolean;
        upiLiveConfigured?: boolean;
        customGatewayConfigured?: boolean;
        exactBerthSelectionNotice: string;
        requiredEnvVars: Array<{ name: string; configured: boolean; purpose: string }>;
        complianceChecklist: Array<{
          item: string;
          status: 'implemented' | 'awaiting_credentials';
          detail: string;
        }>;
      };
    }>('/api/admin/overview'),

  adminUpdatePaymentConfig: (body: {
    merchantUpiVpa?: string;
    merchantUpiName?: string;
    youpiApiUrl?: string;
    youpiMerchantId?: string;
    customGatewayName?: string;
    customGatewayCheckoutUrl?: string;
    customGatewayNote?: string;
    enabledMethods?: string[];
  }) =>
    apiRequest<{ paymentConfig: PaymentGatewayPublicConfig }>('/api/admin/payment-config', {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  adminTestWebhookSignature: () =>
    apiRequest<{
      webhookUrl: string;
      callbackUrl: string;
      samplePayload: string;
      signature: string;
      usingLiveSecret: boolean;
      curlCommand: string;
    }>('/api/admin/payment-config/test-signature', {
      method: 'POST',
    }),

  adminUpdateTrain: (
    trainNumber: string,
    body: { active?: boolean; classCode?: TravelClassCode; availableCount?: number; baseFare?: number }
  ) =>
    apiRequest<{ ok: boolean }>(`/api/admin/trains/${encodeURIComponent(trainNumber)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  adminUpdateSupport: (ticketId: string, body: { status: SupportTicket['status']; adminResponse: string }) =>
    apiRequest<{ ticket: SupportTicket }>(`/api/admin/support/${encodeURIComponent(ticketId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  adminPublishAnnouncement: (body: { title: string; category: string; summary: string }) =>
    apiRequest<{ announcement: Announcement }>('/api/admin/announcements', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};

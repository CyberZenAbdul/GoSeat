import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { CLASS_METADATA } from './src/shared/coachLayouts';
import { calculateFareBreakdown, calculateSegmentDurationMinutes, POPULAR_ROUTES, QUOTAS } from './src/shared/railwayData';
import type {
  BookingRecord,
  PassengerInput,
  PaymentMethodId,
  QuotaCode,
  Train,
  TravelClassCode,
  UserProfile,
} from './src/shared/types';
import {
  ALL_PAYMENT_METHODS,
  db,
  getPublicPaymentConfig,
  getStationByCode,
  initializeDatabase,
  mapAnnouncementRow,
  mapAuditLogRow,
  mapBookingRow,
  mapFavouriteRouteRow,
  mapSavedPassengerRow,
  mapSupportTicketRow,
  mapTrainRow,
  mapUserRow,
  recordAuditLog,
  resolveStationCodeAlias,
  savePublicPaymentConfig,
  searchStationsInDb,
} from './server/db';
import {
  buildLiveRunningStatus,
  calculateCancellationRefund,
  confirmWithRailwayProvider,
  generateRealisticPnr,
  getCoachLayoutForTrain,
  getIntegrationStatus,
  getProviderMode,
  isRazorpayConfigured,
  searchTrainsBetweenStations,
} from './server/providerAdapter';
import {
  createCustomGatewaySignature,
  createPaymentOrderSignature,
  createRateLimiter,
  generateSessionToken,
  getClientIp,
  hashPassword,
  hashSessionToken,
  isValidEmail,
  isValidIndianMobile,
  isValidUpiVpa,
  sanitizeText,
  signWebhookSample,
  validateExternalHttpsUrl,
  verifyCustomCallbackSignature,
  verifyCustomWebhookSignature,
  verifyPassword,
  verifyPaymentOrderSignature,
  verifyYoupiWebhookSignature,
} from './server/security';

dotenv.config();
initializeDatabase();

const app = express();
app.set('trust proxy', 1);
app.use(
  express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      (req as Request & { rawBody?: string }).rawBody = buf.toString('utf8');
    },
  })
);

// Security headers (iframe-compatible: never emit X-Frame-Options)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

interface AuthedRequest extends Request {
  user?: UserProfile;
  sessionTokenHash?: string;
}

const authRateLimiter = createRateLimiter('auth', 25, 60_000);
const bookingRateLimiter = createRateLimiter('booking', 20, 60_000);
const lookupRateLimiter = createRateLimiter('lookup', 60, 60_000);

// Ephemeral in-memory IRCTC OAuth consent states (expires in 10 min)
const irctcConsentStates = new Map<string, { userId: string; expiresAt: number }>();

function issueSession(userId: string): { token: string; expiresAt: string } {
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const now = new Date();
  const expires = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 7); // 7 days
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, userId, expires.toISOString(), now.toISOString());
  return { token, expiresAt: expires.toISOString() };
}

function attachOptionalAuth(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next();
  }
  const rawToken = authHeader.slice(7).trim();
  if (!rawToken) return next();

  const tokenHash = hashSessionToken(rawToken);
  const sessionRow = db
    .prepare(
      `SELECT s.token_hash, s.expires_at, u.*
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as Record<string, unknown> | undefined;

  if (!sessionRow) return next();

  if (new Date(String(sessionRow.expires_at)).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return next();
  }

  req.user = mapUserRow(sessionRow);
  req.sessionTokenHash = tokenHash;
  return next();
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  attachOptionalAuth(req, res, () => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
      return;
    }
    next();
  });
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  attachOptionalAuth(req, res, () => {
    if (!req.user || req.user.role !== 'admin') {
      res.status(403).json({ error: 'Administrator privileges required for this resource.' });
      return;
    }
    next();
  });
}

// ============================================================================
// PUBLIC RAILWAY DISCOVERY & UTILITY ROUTES
// ============================================================================

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'GoSeat Railway Reservation API',
    providerMode: getProviderMode(),
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/provider/status', (_req, res) => {
  res.json(getIntegrationStatus());
});

app.get('/api/stations', (req, res) => {
  const q = sanitizeText(req.query.q, 60);
  const exclude = sanitizeText(req.query.exclude, 12).toUpperCase();
  const letter = sanitizeText(req.query.letter, 2).toUpperCase();
  const onlyWithTrains = String(req.query.onlyWithTrains || '').toLowerCase() === 'true';
  const limit = Number(req.query.limit) || 40;
  const offset = Number(req.query.offset) || 0;
  const result = searchStationsInDb({
    query: q,
    excludeCode: exclude || undefined,
    letter: letter || undefined,
    onlyWithTrains,
    limit,
    offset,
  });
  res.json(result);
});

app.get('/api/payments/config', (_req, res) => {
  res.json(getPublicPaymentConfig());
});

app.post('/api/payments/custom-webhook', (req, res) => {
  const signature = String(req.headers['x-goseat-signature'] || req.headers['x-gateway-signature'] || '');
  if (!process.env.CUSTOM_PG_WEBHOOK_SECRET?.trim()) {
    res.status(503).json({
      error: 'Custom payment gateway webhook secret (CUSTOM_PG_WEBHOOK_SECRET) is not configured on the server.',
    });
    return;
  }

  const rawBody = (req as Request & { rawBody?: string }).rawBody ?? JSON.stringify(req.body || {});
  if (!verifyCustomWebhookSignature(rawBody, signature)) {
    res.status(401).json({ error: 'Invalid webhook HMAC-SHA256 signature.' });
    return;
  }

  const orderId = sanitizeText(req.body?.orderId, 80);
  const paymentId = sanitizeText(req.body?.paymentId, 80);
  const status = sanitizeText(req.body?.status, 30).toUpperCase();
  if (!orderId || !paymentId) {
    res.status(400).json({ error: 'Missing orderId or paymentId in webhook payload.' });
    return;
  }

  const bookingRow = db
    .prepare('SELECT * FROM bookings WHERE payment_order_id = ?')
    .get(orderId) as Record<string, unknown> | undefined;
  if (!bookingRow) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }

  const now = new Date().toISOString();
  const booking = mapBookingRow(bookingRow);

  if (status === 'SUCCESS' || status === 'PAID' || status === 'CAPTURED') {
    if (booking.status === 'PAYMENT_PENDING') {
      db.prepare(
        `UPDATE bookings
         SET status = 'PAYMENT_VERIFIED_AWAITING_PROVIDER', payment_status = 'VERIFIED', payment_id = ?, payment_method = 'CUSTOM_GATEWAY', updated_at = ?
         WHERE id = ?`
      ).run(paymentId, now, booking.id);

      const providerOutcome = confirmWithRailwayProvider({
        trainNumber: booking.trainNumber,
        journeyDate: booking.journeyDate,
        coachCode: booking.coachCode,
        classCode: booking.classCode,
        quota: booking.quota,
        passengers: booking.passengers,
      });

      const finalTime = new Date().toISOString();
      const commitTx = db.transaction(() => {
        db.prepare(
          `UPDATE bookings
           SET status = ?, provider_reference = ?, passengers_json = ?, updated_at = ?
           WHERE id = ?`
        ).run(
          providerOutcome.status,
          providerOutcome.providerReference,
          JSON.stringify(providerOutcome.allocatedPassengers),
          finalTime,
          booking.id
        );
        const insertBerth = db.prepare(
          'INSERT INTO booked_berths (booking_id, train_number, journey_date, coach_code, berth_number, active) VALUES (?, ?, ?, ?, ?, 1)'
        );
        for (const p of providerOutcome.allocatedPassengers) {
          if (p.berthNumber !== null) {
            insertBerth.run(booking.id, booking.trainNumber, booking.journeyDate, p.coach, p.berthNumber);
          }
        }
      });
      commitTx();

      recordAuditLog({
        actorId: null,
        actorEmail: 'custom-gateway-webhook',
        action: 'CUSTOM_PG_WEBHOOK_CONFIRMED',
        targetType: 'booking',
        targetId: booking.id,
        ipAddress: getClientIp(req),
        details: `Verified custom gateway webhook for order ${orderId}, payment ${paymentId}; confirmed PNR ${booking.pnr} (${providerOutcome.status}).`,
      });

      res.json({ received: true, orderId, pnr: booking.pnr, bookingStatus: providerOutcome.status });
      return;
    }

    res.json({ received: true, orderId, bookingStatus: booking.status, idempotent: true });
    return;
  }

  if (status === 'FAILED') {
    db.prepare(
      `UPDATE bookings
       SET payment_status = 'FAILED', updated_at = ?
       WHERE payment_order_id = ? AND payment_status = 'CREATED'`
    ).run(now, orderId);
  }

  recordAuditLog({
    actorId: null,
    actorEmail: 'custom-gateway-webhook',
    action: 'CUSTOM_PG_WEBHOOK_RECEIVED',
    targetType: 'booking',
    targetId: String(bookingRow.id),
    ipAddress: getClientIp(req),
    details: `Verified custom gateway webhook for order ${orderId}, payment ${paymentId}, status ${status}.`,
  });

  res.json({ received: true, orderId });
});

app.post('/api/payments/custom-create-session', bookingRateLimiter, requireAuth, async (req: AuthedRequest, res) => {
  const bookingId = sanitizeText(req.body?.bookingId, 40);
  if (!bookingId) {
    res.status(400).json({ error: 'bookingId is required.' });
    return;
  }

  const row = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Booking not found.' });
    return;
  }

  const booking = mapBookingRow(row);
  if (booking.userId !== req.user!.id && req.user!.role !== 'admin') {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  if (booking.status !== 'PAYMENT_PENDING') {
    res.status(409).json({ error: `Booking is already ${booking.status}.` });
    return;
  }

  const pgConfig = getPublicPaymentConfig();
  const baseCheckoutUrl = pgConfig.customGatewayCheckoutUrl;
  const appOrigin = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
  const callbackUrl = `${appOrigin}/?paymentCallback=${encodeURIComponent(booking.paymentOrderId)}`;
  const webhookUrl = `${appOrigin}/api/payments/custom-webhook`;
  const timestamp = String(Math.floor(Date.now() / 1000));
  const amountPaise = booking.totalFare * 100;
  const canonical = `${booking.paymentOrderId}|${booking.bookingRef}|${amountPaise}|INR|${timestamp}`;
  const signature = createCustomGatewaySignature(canonical);

  const payload = {
    orderId: booking.paymentOrderId,
    bookingRef: booking.bookingRef,
    amount: booking.totalFare,
    amountPaise,
    currency: 'INR',
    description: `GoSeat ${booking.trainNumber} (${booking.fromCode} to ${booking.toCode})`,
    customerName: booking.passengers[0]?.fullName || req.user!.fullName,
    customerEmail: booking.contactEmail,
    customerMobile: booking.contactMobile,
    callbackUrl,
    webhookUrl,
    timestamp,
    signature,
  };

  // Mode 1: Server-to-server create-order API if configured in env vars
  const createOrderUrlRaw = process.env.CUSTOM_PG_CREATE_ORDER_URL?.trim() || '';
  const apiKey = process.env.CUSTOM_PG_API_KEY?.trim() || '';
  if (createOrderUrlRaw && apiKey && process.env.CUSTOM_PG_SECRET_KEY?.trim()) {
    const urlCheck = validateExternalHttpsUrl(createOrderUrlRaw);
    if (!urlCheck.valid) {
      res.status(400).json({ error: urlCheck.error || 'Invalid CUSTOM_PG_CREATE_ORDER_URL.' });
      return;
    }
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const rawBody = JSON.stringify(payload);
      const gwRes = await fetch(urlCheck.normalized, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': apiKey,
          'X-GoSeat-Signature': createCustomGatewaySignature(rawBody),
        },
        body: rawBody,
        signal: controller.signal,
      });
      clearTimeout(timeout);
      const gwData = (await gwRes.json().catch(() => ({}))) as Record<string, unknown>;
      const returnedUrl = String(gwData.checkoutUrl || gwData.paymentUrl || gwData.url || '');
      if (gwRes.ok && returnedUrl) {
        const retCheck = validateExternalHttpsUrl(returnedUrl);
        if (!retCheck.valid) {
          res.status(502).json({ error: 'Custom gateway returned a non-HTTPS or disallowed checkout URL.' });
          return;
        }
        res.json({
          mode: 'server_api',
          gatewayName: pgConfig.customGatewayName,
          checkoutUrl: retCheck.normalized,
          payload,
        });
        return;
      }
      res.status(502).json({
        error: String(gwData.error || gwData.message || `Gateway API returned HTTP ${gwRes.status}`),
      });
      return;
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? `Unable to reach custom gateway API: ${err.message}` : 'Custom gateway request failed.',
      });
      return;
    }
  }

  // Mode 2: Direct signed HTTPS redirect to configured checkout URL
  if (baseCheckoutUrl) {
    const check = validateExternalHttpsUrl(baseCheckoutUrl);
    if (!check.valid) {
      res.status(400).json({ error: check.error || 'Invalid custom gateway checkout URL.' });
      return;
    }
    const target = new URL(check.normalized);
    target.searchParams.set('orderId', payload.orderId);
    target.searchParams.set('bookingRef', payload.bookingRef);
    target.searchParams.set('amount', String(payload.amount));
    target.searchParams.set('amountPaise', String(payload.amountPaise));
    target.searchParams.set('currency', payload.currency);
    target.searchParams.set('callbackUrl', payload.callbackUrl);
    target.searchParams.set('webhookUrl', payload.webhookUrl);
    target.searchParams.set('timestamp', payload.timestamp);
    target.searchParams.set('signature', payload.signature);

    res.json({
      mode: pgConfig.customGatewayConfigured ? 'signed_redirect' : 'preview_redirect',
      gatewayName: pgConfig.customGatewayName,
      checkoutUrl: target.toString(),
      payload,
    });
    return;
  }

  res.status(400).json({
    error: 'Set your Personal Payment Gateway HTTPS Checkout URL in Admin → Integrations (or CUSTOM_PG_CHECKOUT_URL on the server).',
  });
});

app.post('/api/payments/custom-verify-callback', bookingRateLimiter, requireAuth, (req: AuthedRequest, res) => {
  const orderId = sanitizeText(req.body?.orderId, 80);
  const paymentId = sanitizeText(req.body?.paymentId, 80);
  const status = sanitizeText(req.body?.status, 30).toUpperCase();
  const signature = sanitizeText(req.body?.signature, 160);

  if (!orderId) {
    res.status(400).json({ error: 'orderId is required.' });
    return;
  }

  const row = db.prepare('SELECT * FROM bookings WHERE payment_order_id = ?').get(orderId) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Booking for this payment order was not found.' });
    return;
  }

  const booking = mapBookingRow(row);
  if (booking.userId !== req.user!.id && req.user!.role !== 'admin') {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  // If webhook already confirmed the booking, return it directly
  if (booking.status !== 'PAYMENT_PENDING') {
    res.json({
      booking,
      alreadyConfirmed: true,
      verificationStages: [
        { stage: 'Payment Signature Verified', completed: true, reference: booking.paymentId || paymentId || orderId },
        { stage: 'Railway Provider Reservation Confirmed', completed: true, reference: booking.providerReference },
        { stage: 'Electronic Reservation Slip (ERS) Issued', completed: true, reference: booking.pnr },
      ],
    });
    return;
  }

  if (status !== 'SUCCESS' && status !== 'PAID' && status !== 'CAPTURED') {
    res.status(400).json({ error: `Payment status is ${status || 'PENDING'}.` });
    return;
  }

  const canonical = `${orderId}|${paymentId}|${status}`;
  if (!process.env.CUSTOM_PG_SECRET_KEY?.trim()) {
    res.status(503).json({
      error: 'Set CUSTOM_PG_SECRET_KEY on the server to verify live callback signatures, or wait for a signed webhook.',
    });
    return;
  }
  if (!verifyCustomCallbackSignature(canonical, signature)) {
    res.status(400).json({ error: 'Invalid callback HMAC-SHA256 signature.' });
    return;
  }

  const midTime = new Date().toISOString();
  db.prepare(
    `UPDATE bookings
     SET status = 'PAYMENT_VERIFIED_AWAITING_PROVIDER', payment_status = 'VERIFIED', payment_id = ?, payment_method = 'CUSTOM_GATEWAY', updated_at = ?
     WHERE id = ?`
  ).run(paymentId, midTime, booking.id);

  const providerOutcome = confirmWithRailwayProvider({
    trainNumber: booking.trainNumber,
    journeyDate: booking.journeyDate,
    coachCode: booking.coachCode,
    classCode: booking.classCode,
    quota: booking.quota,
    passengers: booking.passengers,
  });

  const finalTime = new Date().toISOString();
  const commitTx = db.transaction(() => {
    db.prepare(
      `UPDATE bookings
       SET status = ?, provider_reference = ?, passengers_json = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      providerOutcome.status,
      providerOutcome.providerReference,
      JSON.stringify(providerOutcome.allocatedPassengers),
      finalTime,
      booking.id
    );
    const insertBerth = db.prepare(
      'INSERT INTO booked_berths (booking_id, train_number, journey_date, coach_code, berth_number, active) VALUES (?, ?, ?, ?, ?, 1)'
    );
    for (const p of providerOutcome.allocatedPassengers) {
      if (p.berthNumber !== null) {
        insertBerth.run(booking.id, booking.trainNumber, booking.journeyDate, p.coach, p.berthNumber);
      }
    }
  });
  commitTx();

  const updatedRow = db.prepare('SELECT * FROM bookings WHERE id = ?').get(booking.id) as Record<
    string,
    unknown
  >;
  res.json({
    booking: mapBookingRow(updatedRow),
    verificationStages: [
      { stage: 'Custom Gateway Callback Verified', completed: true, reference: paymentId },
      { stage: 'Railway Provider Reservation Confirmed', completed: true, reference: providerOutcome.providerReference },
      { stage: 'Electronic Reservation Slip (ERS) Issued', completed: true, reference: booking.pnr },
    ],
  });
});

// ============================================================================
// YOUPI-PG SELF-HOSTED 0% FEE UPI GATEWAY INTEGRATION
// Spec: POST /api/v1/payments | GET /api/v1/payments/:id | POST /api/v1/checkout/:id/cancel
// Webhooks: X-Gateway-Event, X-Gateway-Signature (sha256=...), X-Gateway-Delivery-Id
// ============================================================================

app.post('/api/payments/youpi/create-session', bookingRateLimiter, requireAuth, async (req: AuthedRequest, res) => {
  const bookingId = sanitizeText(req.body?.bookingId, 40);
  if (!bookingId) {
    res.status(400).json({ error: 'bookingId is required.' });
    return;
  }

  const row = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Booking not found.' });
    return;
  }
  const booking = mapBookingRow(row);
  if (booking.userId !== req.user!.id && req.user!.role !== 'admin') {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  if (booking.status !== 'PAYMENT_PENDING') {
    res.status(409).json({ error: `Booking is already ${booking.status}.` });
    return;
  }

  const pgConfig = getPublicPaymentConfig();
  if (!pgConfig.youpiApiUrl || !pgConfig.youpiMerchantId) {
    res.status(503).json({
      error:
        'YouPI-PG is not connected yet. Deploy YouPI-PG (https://github.com/youpi-pg/YouPI-PG) on Render/Docker/VPS, then set YOUPI_API_URL & YOUPI_MERCHANT_ID in Admin → Integrations (or server Secrets) and YOUPI_WEBHOOK_SECRET in server Secrets.',
    });
    return;
  }

  const urlCheck = validateExternalHttpsUrl(pgConfig.youpiApiUrl);
  if (!urlCheck.valid) {
    res.status(400).json({ error: urlCheck.error || 'YOUPI_API_URL must be a public HTTPS URL.' });
    return;
  }

  const appOrigin = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
  const returnUrl = `${appOrigin}/?youpiOrder=${encodeURIComponent(booking.paymentOrderId)}`;
  const targetEndpoint = `${urlCheck.normalized.replace(/\/+$/, '')}/api/v1/payments`;

  const youpiPayload = {
    orderId: booking.paymentOrderId,
    amount: booking.totalFare.toFixed(2),
    currency: 'INR',
    customer: {
      name: booking.passengers[0]?.fullName || req.user!.fullName,
      email: booking.contactEmail,
      phoneNumber: booking.contactMobile,
    },
    description: `GoSeat ${booking.trainNumber} (${booking.fromCode} to ${booking.toCode})`,
    returnUrl,
    metadata: {
      bookingId: booking.id,
      bookingRef: booking.bookingRef,
      trainNumber: booking.trainNumber,
    },
  };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Merchant-Id': pgConfig.youpiMerchantId,
      'Idempotency-Key': booking.paymentOrderId,
    };
    const apiKey = process.env.YOUPI_API_KEY?.trim();
    if (apiKey) {
      headers['Authorization'] = `Bearer ${apiKey}`;
    }

    const youpiRes = await fetch(targetEndpoint, {
      method: 'POST',
      redirect: 'error',
      headers,
      body: JSON.stringify(youpiPayload),
      signal: controller.signal,
    });
    clearTimeout(timer);

    const data = (await youpiRes.json().catch(() => ({}))) as Record<string, unknown>;
    if (!youpiRes.ok) {
      res.status(youpiRes.status >= 400 && youpiRes.status < 500 ? youpiRes.status : 502).json({
        error: String(data.error || data.message || `YouPI-PG returned HTTP ${youpiRes.status}`),
      });
      return;
    }

    const checkoutUrlRaw = String(data.checkoutUrl || '');
    const paymentId = sanitizeText(String(data.paymentId || ''), 80);
    const checkoutCheck = validateExternalHttpsUrl(checkoutUrlRaw);
    if (!checkoutCheck.valid || !checkoutCheck.normalized) {
      res.status(502).json({ error: 'YouPI-PG returned a non-HTTPS or disallowed checkout URL.' });
      return;
    }

    if (paymentId) {
      db.prepare(
        `UPDATE bookings SET payment_id = ?, payment_method = 'YOUPI_PG', updated_at = ? WHERE id = ?`
      ).run(paymentId, new Date().toISOString(), booking.id);
    }

    res.json({
      paymentId,
      orderId: String(data.orderId || booking.paymentOrderId),
      amount: String(data.amount || booking.totalFare.toFixed(2)),
      currency: String(data.currency || 'INR'),
      status: String(data.status || 'INITIATED'),
      queuePosition: Number(data.queuePosition || 0),
      checkoutUrl: checkoutCheck.normalized,
    });
  } catch (err) {
    res.status(502).json({
      error:
        err instanceof Error
          ? `Unable to reach YouPI-PG server: ${err.message}`
          : 'Unable to reach YouPI-PG server.',
    });
  }
});

app.get('/api/payments/youpi/:paymentId/status', lookupRateLimiter, requireAuth, async (req: AuthedRequest, res) => {
  const paymentId = sanitizeText(req.params.paymentId, 80);
  if (!paymentId) {
    res.status(400).json({ error: 'paymentId is required.' });
    return;
  }

  const bookingRow = db
    .prepare('SELECT * FROM bookings WHERE payment_id = ?')
    .get(paymentId) as Record<string, unknown> | undefined;
  if (!bookingRow) {
    res.status(404).json({ error: 'Booking for this YouPI-PG payment was not found.' });
    return;
  }
  const booking = mapBookingRow(bookingRow);
  if (booking.userId !== req.user!.id && req.user!.role !== 'admin') {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  const pgConfig = getPublicPaymentConfig();
  if (!pgConfig.youpiApiUrl || !pgConfig.youpiMerchantId) {
    res.status(503).json({ error: 'YouPI-PG server URL or Merchant ID is not configured.' });
    return;
  }
  const urlCheck = validateExternalHttpsUrl(pgConfig.youpiApiUrl);
  if (!urlCheck.valid) {
    res.status(400).json({ error: 'Invalid YOUPI_API_URL.' });
    return;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const headers: Record<string, string> = { 'X-Merchant-Id': pgConfig.youpiMerchantId };
    if (process.env.YOUPI_API_KEY?.trim()) {
      headers['Authorization'] = `Bearer ${process.env.YOUPI_API_KEY.trim()}`;
    }
    const statusRes = await fetch(
      `${urlCheck.normalized.replace(/\/+$/, '')}/api/v1/payments/${encodeURIComponent(paymentId)}`,
      { redirect: 'error', headers, signal: controller.signal }
    );
    clearTimeout(timer);
    const data = (await statusRes.json().catch(() => ({}))) as Record<string, unknown>;
    if (!statusRes.ok) {
      res.status(502).json({ error: String(data.error || `YouPI-PG status returned HTTP ${statusRes.status}`) });
      return;
    }
    res.json({
      paymentId: String(data.paymentId || paymentId),
      orderId: String(data.orderId || booking.paymentOrderId),
      status: String(data.status || 'UNKNOWN'),
      settlementState: String(data.settlementState || 'NOT_RECONCILED'),
      verificationLevel: Number(data.verificationLevel || 0),
      utr: data.utr ? String(data.utr) : null,
      bookingStatus: booking.status,
      pnr: booking.status === 'CONFIRMED' || booking.status === 'RAC' ? booking.pnr : null,
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? `YouPI-PG status check failed: ${err.message}` : 'Status check failed.',
    });
  }
});

app.post('/api/payments/youpi/:paymentId/cancel', bookingRateLimiter, requireAuth, async (req: AuthedRequest, res) => {
  const paymentId = sanitizeText(req.params.paymentId, 80);
  const bookingRow = db
    .prepare('SELECT * FROM bookings WHERE payment_id = ?')
    .get(paymentId) as Record<string, unknown> | undefined;
  if (!bookingRow) {
    res.status(404).json({ error: 'Booking for this YouPI-PG payment was not found.' });
    return;
  }
  const booking = mapBookingRow(bookingRow);
  if (booking.userId !== req.user!.id && req.user!.role !== 'admin') {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  const pgConfig = getPublicPaymentConfig();
  if (!pgConfig.youpiApiUrl || !pgConfig.youpiMerchantId) {
    res.status(503).json({ error: 'YouPI-PG is not configured.' });
    return;
  }
  const urlCheck = validateExternalHttpsUrl(pgConfig.youpiApiUrl);
  if (!urlCheck.valid) {
    res.status(400).json({ error: 'Invalid YOUPI_API_URL.' });
    return;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const headers: Record<string, string> = { 'X-Merchant-Id': pgConfig.youpiMerchantId };
    if (process.env.YOUPI_API_KEY?.trim()) {
      headers['Authorization'] = `Bearer ${process.env.YOUPI_API_KEY.trim()}`;
    }
    const cancelRes = await fetch(
      `${urlCheck.normalized.replace(/\/+$/, '')}/api/v1/checkout/${encodeURIComponent(paymentId)}/cancel`,
      { method: 'POST', redirect: 'error', headers, signal: controller.signal }
    );
    clearTimeout(timer);
    const data = (await cancelRes.json().catch(() => ({}))) as Record<string, unknown>;
    res.status(cancelRes.ok ? 200 : 502).json(data);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? `Unable to cancel YouPI-PG session: ${err.message}` : 'Cancel failed.',
    });
  }
});

app.post('/api/payments/youpi-webhook', (req, res) => {
  if (!process.env.YOUPI_WEBHOOK_SECRET?.trim()) {
    res.status(503).json({
      error: 'YOUPI_WEBHOOK_SECRET is not configured on the server.',
    });
    return;
  }

  const sigHeader = String(req.headers['x-gateway-signature'] || '');
  const rawBody = (req as Request & { rawBody?: string }).rawBody ?? JSON.stringify(req.body || {});
  if (!verifyYoupiWebhookSignature(rawBody, sigHeader)) {
    res.status(401).json({ error: 'Invalid YouPI-PG webhook HMAC-SHA256 signature.' });
    return;
  }

  const deliveryId = sanitizeText(String(req.headers['x-gateway-delivery-id'] || ''), 100);
  const eventType = sanitizeText(
    String(req.headers['x-gateway-event'] || req.body?.event || ''),
    40
  ).toUpperCase();
  const orderId = sanitizeText(req.body?.orderId, 80);
  const paymentId = sanitizeText(req.body?.paymentId, 80);
  const settlementState = sanitizeText(req.body?.settlementState, 40).toUpperCase();
  const method = sanitizeText(req.body?.method, 30).toUpperCase();
  const utr = sanitizeText(req.body?.utr, 40);

  if (deliveryId) {
    const existing = db
      .prepare('SELECT delivery_id FROM webhook_deliveries WHERE delivery_id = ?')
      .get(deliveryId);
    if (existing) {
      res.json({ received: true, duplicate: true, deliveryId });
      return;
    }
    db.prepare(
      'INSERT INTO webhook_deliveries (delivery_id, provider, event_type, order_id, received_at) VALUES (?, ?, ?, ?, ?)'
    ).run(deliveryId, 'YOUPI_PG', eventType, orderId || null, new Date().toISOString());
  }

  const bookingRow = orderId
    ? (db.prepare('SELECT * FROM bookings WHERE payment_order_id = ?').get(orderId) as
        | Record<string, unknown>
        | undefined)
    : undefined;
  if (!bookingRow) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }

  const booking = mapBookingRow(bookingRow);
  const now = new Date().toISOString();

  // Strictly follow YouPI-PG MERCHANT_INTEGRATION.md:
  // Only RECONCILED (statement CSV matched) fulfills a UPI order; OBSERVED_SUCCESS waits for bank reconciliation.
  if (eventType === 'RECONCILED' && method === 'UPI' && settlementState === 'RECONCILED') {
    if (booking.status === 'PAYMENT_PENDING' || booking.status === 'PAYMENT_VERIFIED_AWAITING_PROVIDER') {
      db.prepare(
        `UPDATE bookings
         SET status = 'PAYMENT_VERIFIED_AWAITING_PROVIDER', payment_status = 'VERIFIED', payment_id = ?, payment_method = 'YOUPI_PG', updated_at = ?
         WHERE id = ?`
      ).run(paymentId || booking.paymentId, now, booking.id);

      const outcome = confirmWithRailwayProvider({
        trainNumber: booking.trainNumber,
        journeyDate: booking.journeyDate,
        coachCode: booking.coachCode,
        classCode: booking.classCode,
        quota: booking.quota,
        passengers: booking.passengers,
      });

      const commitTx = db.transaction(() => {
        db.prepare(
          `UPDATE bookings
           SET status = ?, provider_reference = ?, passengers_json = ?, updated_at = ?
           WHERE id = ?`
        ).run(
          outcome.status,
          outcome.providerReference,
          JSON.stringify(outcome.allocatedPassengers),
          new Date().toISOString(),
          booking.id
        );
        const insertBerth = db.prepare(
          'INSERT INTO booked_berths (booking_id, train_number, journey_date, coach_code, berth_number, active) VALUES (?, ?, ?, ?, ?, 1)'
        );
        for (const p of outcome.allocatedPassengers) {
          if (p.berthNumber !== null) {
            insertBerth.run(booking.id, booking.trainNumber, booking.journeyDate, p.coach, p.berthNumber);
          }
        }
      });
      commitTx();

      recordAuditLog({
        actorId: null,
        actorEmail: 'youpi-pg-webhook',
        action: 'YOUPI_RECONCILED_CONFIRMED',
        targetType: 'booking',
        targetId: booking.id,
        ipAddress: getClientIp(req),
        details: `YouPI-PG RECONCILED (UTR ${utr || 'verified'}) confirmed PNR ${booking.pnr} (${outcome.status}).`,
      });
      res.json({ received: true, event: eventType, orderId, pnr: booking.pnr, bookingStatus: outcome.status });
      return;
    }
  } else if (eventType === 'OBSERVED_SUCCESS') {
    db.prepare(
      `UPDATE bookings
       SET status = 'PAYMENT_VERIFIED_AWAITING_PROVIDER', payment_id = ?, payment_method = 'YOUPI_PG', updated_at = ?
       WHERE id = ? AND status = 'PAYMENT_PENDING'`
    ).run(paymentId || booking.paymentId, now, booking.id);
    recordAuditLog({
      actorId: null,
      actorEmail: 'youpi-pg-webhook',
      action: 'YOUPI_OBSERVED_PENDING_RECONCILIATION',
      targetType: 'booking',
      targetId: booking.id,
      ipAddress: getClientIp(req),
      details: `YouPI-PG bank alert observed for ${orderId} (UTR ${utr || 'pending'}). Awaiting bank statement RECONCILED event before fulfilling PNR.`,
    });
  } else if (eventType === 'MANUAL_REVIEW') {
    recordAuditLog({
      actorId: null,
      actorEmail: 'youpi-pg-webhook',
      action: 'YOUPI_MANUAL_REVIEW_HOLD',
      targetType: 'booking',
      targetId: booking.id,
      ipAddress: getClientIp(req),
      details: `YouPI-PG flagged ${orderId} for MANUAL_REVIEW. Order held.`,
    });
  } else if (eventType === 'FAILED' || eventType === 'EXPIRED' || eventType === 'CANCELLED') {
    db.prepare(
      `UPDATE bookings
       SET payment_status = 'FAILED', updated_at = ?
       WHERE id = ? AND status = 'PAYMENT_PENDING'`
    ).run(now, booking.id);
    recordAuditLog({
      actorId: null,
      actorEmail: 'youpi-pg-webhook',
      action: `YOUPI_${eventType}`,
      targetType: 'booking',
      targetId: booking.id,
      ipAddress: getClientIp(req),
      details: `YouPI-PG reported ${eventType} for ${orderId}.`,
    });
  }

  res.json({ received: true, event: eventType, orderId, settlementState });
});

app.get('/api/stations/:code', (req, res) => {
  const code = sanitizeText(req.params.code, 12).toUpperCase();
  const station = getStationByCode(code);
  if (!station) {
    res.status(404).json({ error: `Station ${code} not found.` });
    return;
  }
  res.json({ station });
});

app.get('/api/announcements', (_req, res) => {
  const rows = db
    .prepare('SELECT * FROM announcements ORDER BY published_at DESC LIMIT 12')
    .all() as Record<string, unknown>[];
  res.json({
    announcements: rows.map(mapAnnouncementRow),
    popularRoutes: POPULAR_ROUTES,
    quotas: QUOTAS,
  });
});

app.get('/api/trains', (req, res) => {
  const q = sanitizeText(req.query.q, 60).trim();
  const totalRow = db
    .prepare('SELECT COUNT(*) as cnt FROM trains WHERE active = 1')
    .get() as { cnt: number };

  const rows = (
    q
      ? db
          .prepare(
            `SELECT * FROM trains
             WHERE active = 1 AND (train_number LIKE ? OR LOWER(train_name) LIKE ?)
             ORDER BY popular DESC, train_number ASC
             LIMIT 60`
          )
          .all(`%${q}%`, `%${q.toLowerCase()}%`)
      : db
          .prepare(
            'SELECT * FROM trains WHERE active = 1 ORDER BY popular DESC, train_number ASC LIMIT 60'
          )
          .all()
  ) as Record<string, unknown>[];

  res.json({
    trains: rows.map(mapTrainRow),
    totalTrains: totalRow.cnt,
    providerMode: getProviderMode(),
  });
});

app.get('/api/trains/search', lookupRateLimiter, (req, res) => {
  const rawFrom = sanitizeText(req.query.from, 10).toUpperCase();
  const rawTo = sanitizeText(req.query.to, 10).toUpperCase();
  const from = resolveStationCodeAlias(rawFrom);
  const to = resolveStationCodeAlias(rawTo);
  const date = sanitizeText(req.query.date, 20) || new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const travelClass = (sanitizeText(req.query.class, 6).toUpperCase() || 'ALL') as
    | TravelClassCode
    | 'ALL';
  const quota = (sanitizeText(req.query.quota, 6).toUpperCase() || 'GN') as QuotaCode;

  if (!from || !to) {
    res.status(400).json({ error: 'Both origin (from) and destination (to) station codes are required.' });
    return;
  }
  if (from === to) {
    res.status(400).json({ error: 'Origin and destination stations must be different.' });
    return;
  }

  const results = searchTrainsBetweenStations({
    fromCode: from,
    toCode: to,
    journeyDate: date,
    travelClass,
    quota,
  });

  res.json({
    query: { from, to, date, travelClass, quota },
    providerMode: getProviderMode(),
    count: results.length,
    trains: results,
  });
});

app.get('/api/trains/:trainNumber', lookupRateLimiter, (req, res) => {
  const trainNumber = sanitizeText(req.params.trainNumber, 10);
  const row = db
    .prepare('SELECT * FROM trains WHERE train_number = ? AND active = 1')
    .get(trainNumber) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: `Train ${trainNumber} was not found in the active schedule.` });
    return;
  }
  res.json({
    train: mapTrainRow(row),
    providerMode: getProviderMode(),
  });
});

app.get('/api/trains/:trainNumber/coaches/:coachCode/layout', lookupRateLimiter, (req, res) => {
  const trainNumber = sanitizeText(req.params.trainNumber, 10);
  const coachCode = sanitizeText(req.params.coachCode, 10).toUpperCase();
  const journeyDate =
    sanitizeText(req.query.date, 20) || new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const fromCode = sanitizeText(req.query.from, 10).toUpperCase();
  const toCode = sanitizeText(req.query.to, 10).toUpperCase();
  const quota = (sanitizeText(req.query.quota, 6).toUpperCase() || 'GN') as QuotaCode;

  const layout = getCoachLayoutForTrain({
    trainNumber,
    coachCode,
    journeyDate,
    fromCode,
    toCode,
    quota,
  });

  if (!layout) {
    res.status(404).json({ error: 'Selected coach is unreserved or not available on this train.' });
    return;
  }
  res.json(layout);
});

app.get('/api/trains/:trainNumber/live-status', lookupRateLimiter, (req, res) => {
  const trainNumber = sanitizeText(req.params.trainNumber, 10);
  const dateStr = sanitizeText(req.query.date, 20) || new Date().toISOString().slice(0, 10);
  const row = db
    .prepare('SELECT * FROM trains WHERE train_number = ?')
    .get(trainNumber) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: `Train ${trainNumber} not found.` });
    return;
  }
  const train = mapTrainRow(row);
  res.json(buildLiveRunningStatus(train, dateStr));
});

app.get('/api/fare-enquiry', lookupRateLimiter, (req, res) => {
  const trainNumber = sanitizeText(req.query.trainNumber, 10);
  const fromCode = resolveStationCodeAlias(sanitizeText(req.query.from, 10).toUpperCase());
  const toCode = resolveStationCodeAlias(sanitizeText(req.query.to, 10).toUpperCase());
  const classCode = sanitizeText(req.query.class, 6).toUpperCase() as TravelClassCode;
  const quota = (sanitizeText(req.query.quota, 6).toUpperCase() || 'GN') as QuotaCode;

  const row = db.prepare('SELECT * FROM trains WHERE train_number = ?').get(trainNumber) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Train not found.' });
    return;
  }
  const train = mapTrainRow(row);
  const classConfig = train.classes.find((c) => c.classCode === classCode) || train.classes[0];
  const fromIdx = train.stops.findIndex((s) => s.stationCode === fromCode);
  const toIdx = train.stops.findIndex((s) => s.stationCode === toCode);
  const fromStop = fromIdx >= 0 ? train.stops[fromIdx] : train.stops[0];
  const toStop = toIdx > fromIdx ? train.stops[toIdx] : train.stops[train.stops.length - 1];
  const totalDist = train.stops[train.stops.length - 1].distanceKm || 1;
  const segDist = Math.max(50, toStop.distanceKm - fromStop.distanceKm);
  const isAc = CLASS_METADATA[classConfig.classCode].ac;

  const fare = calculateFareBreakdown(
    classConfig.baseFare,
    classConfig.reservationCharge,
    classConfig.superfastCharge,
    classConfig.cateringCharge,
    classConfig.gstPercent,
    segDist / totalDist,
    quota,
    isAc
  );

  res.json({
    trainNumber: train.trainNumber,
    trainName: train.trainName,
    from: fromStop,
    to: toStop,
    distanceKm: segDist,
    classCode: classConfig.classCode,
    quota,
    fare,
    providerMode: getProviderMode(),
  });
});

app.get('/api/pnr/:pnr', lookupRateLimiter, attachOptionalAuth, (req: AuthedRequest, res) => {
  const pnr = sanitizeText(req.params.pnr, 15).replace(/\D/g, '');
  if (pnr.length !== 10) {
    res.status(400).json({ error: 'Please enter a valid 10-digit Indian Railways PNR number.' });
    return;
  }

  const row = db.prepare('SELECT * FROM bookings WHERE pnr = ?').get(pnr) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    res.status(404).json({
      error: `PNR ${pnr} was not found in GoSeat reservation records. Try a booked PNR such as 4521893041 or 8190442715.`,
    });
    return;
  }

  const booking = mapBookingRow(row);
  const isOwnerOrAdmin =
    req.user && (req.user.id === booking.userId || req.user.role === 'admin');

  // Protect PII when PNR is looked up anonymously
  const passengers = booking.passengers.map((p, idx) => ({
    label: isOwnerOrAdmin ? p.fullName : `Passenger ${idx + 1}`,
    age: isOwnerOrAdmin ? p.age : undefined,
    gender: p.gender,
    bookingStatus: p.bookingStatus,
    currentStatus: p.currentStatus,
    coach: p.coach,
    berthNumber: p.berthNumber,
    berthType: p.berthType,
  }));

  const journeyMs = new Date(`${booking.journeyDate}T08:00:00Z`).getTime();
  const chartPrepared = journeyMs - Date.now() < 4 * 3600000;

  res.json({
    pnr: booking.pnr,
    bookingRef: booking.bookingRef,
    trainNumber: booking.trainNumber,
    trainName: booking.trainName,
    fromCode: booking.fromCode,
    fromName: booking.fromName,
    toCode: booking.toCode,
    toName: booking.toName,
    departureTime: booking.departureTime,
    arrivalTime: booking.arrivalTime,
    journeyDate: booking.journeyDate,
    classCode: booking.classCode,
    quota: booking.quota,
    status: booking.status,
    chartStatus: chartPrepared ? 'Chart Prepared' : 'Chart Not Prepared (Prepared 4h prior to departure)',
    providerMode: booking.providerMode,
    providerReference: booking.providerReference,
    passengers,
  });
});

// ============================================================================
// AUTHENTICATION & AUTHORIZED IRCTC IDENTITY LINKING
// ============================================================================

app.post('/api/auth/register', authRateLimiter, (req, res) => {
  const fullName = sanitizeText(req.body?.fullName, 100);
  const email = sanitizeText(req.body?.email, 120).toLowerCase();
  const mobile = sanitizeText(req.body?.mobile, 20).replace(/\D/g, '').slice(-10);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (fullName.length < 2) {
    res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
    return;
  }
  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (!isValidIndianMobile(mobile)) {
    res.status(400).json({ error: 'Please enter a valid 10-digit Indian mobile number.' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
    return;
  }

  const userId = `usr_${crypto.randomBytes(8).toString('hex')}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO users (id, full_name, email, mobile, password_hash, role, irctc_linked, created_at)
    VALUES (?, ?, ?, ?, ?, 'passenger', 0, ?)
  `).run(userId, fullName, email, mobile, hashPassword(password), now);

  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
  const { token, expiresAt } = issueSession(userId);

  recordAuditLog({
    actorId: userId,
    actorEmail: email,
    action: 'USER_REGISTERED',
    targetType: 'user',
    targetId: userId,
    ipAddress: getClientIp(req),
    details: 'Passenger registered new GoSeat account.',
  });

  res.status(201).json({
    token,
    expiresAt,
    user: mapUserRow(userRow),
  });
});

app.post('/api/auth/login', authRateLimiter, (req, res) => {
  const email = sanitizeText(req.body?.email, 120).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !password) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as
    | Record<string, unknown>
    | undefined;

  if (!row || !verifyPassword(password, String(row.password_hash))) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const user = mapUserRow(row);
  const { token, expiresAt } = issueSession(user.id);

  recordAuditLog({
    actorId: user.id,
    actorEmail: user.email,
    action: 'USER_LOGIN',
    targetType: 'session',
    targetId: user.id,
    ipAddress: getClientIp(req),
    details: 'Passenger signed in via email/password.',
  });

  res.json({ token, expiresAt, user });
});

app.post('/api/auth/demo-login', authRateLimiter, (req, res) => {
  const row = db
    .prepare('SELECT * FROM users WHERE email = ?')
    .get('arjun.mehta@goseat.in') as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Demo passenger account is unavailable.' });
    return;
  }
  const user = mapUserRow(row);
  const { token, expiresAt } = issueSession(user.id);
  recordAuditLog({
    actorId: user.id,
    actorEmail: user.email,
    action: 'DEMO_PASSENGER_LOGIN',
    targetType: 'session',
    targetId: user.id,
    ipAddress: getClientIp(req),
    details: 'Signed into seeded sandbox passenger profile (Arjun Mehta).',
  });
  res.json({ token, expiresAt, user });
});

app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
  if (req.sessionTokenHash) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(req.sessionTokenHash);
  }
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: req.user });
});

/**
 * Authorized IRCTC Account Linking Interface
 * Strictly avoids collecting or storing IRCTC passwords or mimicking IRCTC's login page.
 */
app.post('/api/auth/irctc/authorize', requireAuth, (req: AuthedRequest, res) => {
  const state = crypto.randomBytes(16).toString('hex');
  irctcConsentStates.set(state, {
    userId: req.user!.id,
    expiresAt: Date.now() + 10 * 60_000,
  });

  const providerMode = getProviderMode();
  res.json({
    state,
    providerMode,
    authorizationEndpoint:
      providerMode === 'authorized'
        ? `${process.env.IRCTC_API_BASE_URL}/oauth2/authorize?client_id=${encodeURIComponent(process.env.IRCTC_CLIENT_ID || '')}&state=${state}`
        : null,
    notice:
      providerMode === 'authorized'
        ? 'Redirect passenger to official IRCTC Partner Authorization Portal.'
        : 'Sandbox Authorized Partner Flow: Enter your existing IRCTC User ID handle (never your password) to link your passenger identity for sandbox reservations.',
  });
});

app.post('/api/auth/irctc/link', requireAuth, (req: AuthedRequest, res) => {
  const state = sanitizeText(req.body?.state, 64);
  const irctcUserId = sanitizeText(req.body?.irctcUserId, 40).toUpperCase();
  const consentAccepted = Boolean(req.body?.consentAccepted);

  const saved = irctcConsentStates.get(state);
  if (!saved || saved.userId !== req.user!.id || saved.expiresAt < Date.now()) {
    res.status(400).json({ error: 'Authorization session expired. Please initiate IRCTC linking again.' });
    return;
  }
  if (!consentAccepted) {
    res.status(400).json({ error: 'Please confirm authorization consent to link your IRCTC User ID.' });
    return;
  }
  if (!/^[A-Z0-9_]{4,30}$/.test(irctcUserId)) {
    res.status(400).json({
      error: 'IRCTC User ID must be 4–30 alphanumeric characters or underscores (never enter a password here).',
    });
    return;
  }

  irctcConsentStates.delete(state);
  const now = new Date().toISOString();
  db.prepare(
    'UPDATE users SET irctc_linked = 1, irctc_user_id = ?, irctc_linked_at = ? WHERE id = ?'
  ).run(irctcUserId, now, req.user!.id);

  const updatedRow = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as Record<
    string,
    unknown
  >;

  recordAuditLog({
    actorId: req.user!.id,
    actorEmail: req.user!.email,
    action: 'IRCTC_ACCOUNT_LINKED',
    targetType: 'user',
    targetId: req.user!.id,
    ipAddress: getClientIp(req),
    details: `Linked existing IRCTC User ID (${irctcUserId}) via authorized partner consent without storing credentials.`,
  });

  res.json({ user: mapUserRow(updatedRow) });
});

app.post('/api/auth/irctc/unlink', requireAuth, (req: AuthedRequest, res) => {
  db.prepare(
    'UPDATE users SET irctc_linked = 0, irctc_user_id = NULL, irctc_linked_at = NULL WHERE id = ?'
  ).run(req.user!.id);
  const updatedRow = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as Record<
    string,
    unknown
  >;

  recordAuditLog({
    actorId: req.user!.id,
    actorEmail: req.user!.email,
    action: 'IRCTC_ACCOUNT_UNLINKED',
    targetType: 'user',
    targetId: req.user!.id,
    ipAddress: getClientIp(req),
    details: 'Unlinked IRCTC User ID from GoSeat account.',
  });

  res.json({ user: mapUserRow(updatedRow) });
});

// ============================================================================
// BOOKINGS, TWO-PHASE PAYMENT VERIFICATION & CANCELLATION
// ============================================================================

app.post('/api/bookings/initiate', bookingRateLimiter, requireAuth, (req: AuthedRequest, res) => {
  const trainNumber = sanitizeText(req.body?.trainNumber, 10);
  const fromCode = resolveStationCodeAlias(sanitizeText(req.body?.fromCode, 10).toUpperCase());
  const toCode = resolveStationCodeAlias(sanitizeText(req.body?.toCode, 10).toUpperCase());
  const journeyDate = sanitizeText(req.body?.journeyDate, 20);
  const returnDate = req.body?.returnDate ? sanitizeText(req.body.returnDate, 20) : null;
  const classCode = sanitizeText(req.body?.classCode, 6).toUpperCase() as TravelClassCode;
  const quota = (sanitizeText(req.body?.quota, 6).toUpperCase() || 'GN') as QuotaCode;
  const coachCode = sanitizeText(req.body?.coachCode, 10).toUpperCase();
  const contactMobile = sanitizeText(req.body?.contactMobile, 20).replace(/\D/g, '').slice(-10);
  const contactEmail = sanitizeText(req.body?.contactEmail, 120).toLowerCase();
  const passengersRaw = Array.isArray(req.body?.passengers) ? req.body.passengers : [];

  if (!trainNumber || !fromCode || !toCode || !journeyDate || !classCode || !coachCode) {
    res.status(400).json({ error: 'Incomplete train, coach, or journey selection.' });
    return;
  }
  if (!isValidIndianMobile(contactMobile) || !isValidEmail(contactEmail)) {
    res.status(400).json({ error: 'Valid 10-digit Indian mobile number and email address are required.' });
    return;
  }
  if (passengersRaw.length < 1 || passengersRaw.length > 6) {
    res.status(400).json({ error: 'Indian Railways allows between 1 and 6 passengers per reservation.' });
    return;
  }

  const passengers: PassengerInput[] = [];
  for (let i = 0; i < passengersRaw.length; i++) {
    const p = passengersRaw[i];
    const fullName = sanitizeText(p?.fullName, 80);
    const age = Number(p?.age);
    const gender = p?.gender;
    if (fullName.length < 2) {
      res.status(400).json({ error: `Passenger ${i + 1}: Full name is required.` });
      return;
    }
    if (!Number.isInteger(age) || age < 1 || age > 120) {
      res.status(400).json({ error: `Passenger ${i + 1}: Age must be between 1 and 120.` });
      return;
    }
    if (!['Male', 'Female', 'Transgender'].includes(gender)) {
      res.status(400).json({ error: `Passenger ${i + 1}: Valid gender selection is required.` });
      return;
    }
    const seniorEligible = (gender === 'Male' && age >= 60) || (gender === 'Female' && age >= 58);
    passengers.push({
      id: sanitizeText(p?.id, 30) || `pax_${i + 1}`,
      fullName,
      age,
      gender,
      berthPreference: sanitizeText(p?.berthPreference, 10) as PassengerInput['berthPreference'],
      nationality: sanitizeText(p?.nationality, 40) || 'India',
      seniorCitizenEligible: seniorEligible,
      selectedCoach: coachCode,
      selectedBerthNumber:
        typeof p?.selectedBerthNumber === 'number' && p.selectedBerthNumber > 0
          ? Math.floor(p.selectedBerthNumber)
          : undefined,
      selectedBerthType: p?.selectedBerthType,
    });
  }

  const trainRow = db.prepare('SELECT * FROM trains WHERE train_number = ? AND active = 1').get(trainNumber) as
    | Record<string, unknown>
    | undefined;
  if (!trainRow) {
    res.status(404).json({ error: 'Selected train not found.' });
    return;
  }
  const train: Train = mapTrainRow(trainRow);
  const fromIdx = train.stops.findIndex((s) => s.stationCode === fromCode);
  const toIdx = train.stops.findIndex((s) => s.stationCode === toCode);
  if (fromIdx === -1 || toIdx === -1 || fromIdx >= toIdx) {
    res.status(400).json({ error: 'Invalid boarding or destination station for this train.' });
    return;
  }
  const classCfg = train.classes.find((c) => c.classCode === classCode);
  if (!classCfg) {
    res.status(400).json({ error: `Class ${classCode} is not available on train ${trainNumber}.` });
    return;
  }

  const fromStop = train.stops[fromIdx];
  const toStop = train.stops[toIdx];
  const totalDist = train.stops[train.stops.length - 1].distanceKm || 1;
  const segDist = Math.max(50, toStop.distanceKm - fromStop.distanceKm);
  const isAc = CLASS_METADATA[classCode].ac;
  const perPaxFare = calculateFareBreakdown(
    classCfg.baseFare,
    classCfg.reservationCharge,
    classCfg.superfastCharge,
    classCfg.cateringCharge,
    classCfg.gstPercent,
    segDist / totalDist,
    quota,
    isAc
  );

  const paxCount = passengers.length;
  const baseFareTotal = perPaxFare.baseFare * paxCount;
  const taxesAndCharges =
    (perPaxFare.reservationCharge +
      perPaxFare.superfastCharge +
      perPaxFare.cateringCharge +
      perPaxFare.gst) *
    paxCount;
  const convenienceFee = perPaxFare.convenienceFee * paxCount;
  const totalFare = perPaxFare.total * paxCount;
  const durationMinutes = calculateSegmentDurationMinutes(
    fromStop.departureTime === 'DEST' ? fromStop.arrivalTime : fromStop.departureTime,
    fromStop.day,
    toStop.arrivalTime === 'SOURCE' ? toStop.departureTime : toStop.arrivalTime,
    toStop.day
  );

  const bookingId = `bkg_${crypto.randomBytes(8).toString('hex')}`;
  const bookingRef = `GS-${new Date().getFullYear()}-${crypto.randomInt(10000, 99999)}`;
  const pnr = generateRealisticPnr();
  const paymentOrderId = `order_GS${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();

  const pendingPassengers = passengers.map((p) => ({
    ...p,
    bookingStatus: 'PENDING_PAYMENT',
    currentStatus: 'PENDING_PAYMENT',
    coach: coachCode,
    berthNumber: p.selectedBerthNumber ?? null,
    berthType: p.selectedBerthType || p.berthPreference,
  }));

  db.prepare(`
    INSERT INTO bookings (
      id, booking_ref, pnr, user_id, irctc_user_id, train_number, train_name,
      from_code, from_name, to_code, to_name, departure_time, arrival_time,
      duration_minutes, journey_date, return_date, class_code, quota, coach_code,
      status, payment_status, payment_order_id, payment_id, provider_mode,
      provider_reference, base_fare_total, taxes_and_charges, convenience_fee,
      total_fare, refund_amount, refund_status, contact_mobile, contact_email,
      passengers_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?, ?, ?, ?)
  `).run(
    bookingId,
    bookingRef,
    pnr,
    req.user!.id,
    req.user!.irctcUserId,
    train.trainNumber,
    train.trainName,
    fromStop.stationCode,
    fromStop.stationName,
    toStop.stationCode,
    toStop.stationName,
    fromStop.departureTime === 'DEST' ? fromStop.arrivalTime : fromStop.departureTime,
    toStop.arrivalTime === 'SOURCE' ? toStop.departureTime : toStop.arrivalTime,
    durationMinutes,
    journeyDate,
    returnDate,
    classCode,
    quota,
    coachCode,
    'PAYMENT_PENDING',
    'CREATED',
    paymentOrderId,
    getProviderMode(),
    'AWAITING_PAYMENT_VERIFICATION',
    baseFareTotal,
    taxesAndCharges,
    convenienceFee,
    totalFare,
    contactMobile,
    contactEmail,
    JSON.stringify(pendingPassengers),
    now,
    now
  );

  // In sandbox mode, generate a server-signed sandbox payment authorization handle
  const sandboxPaymentId = `pay_SBX${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  const sandboxSignature = createPaymentOrderSignature(paymentOrderId, sandboxPaymentId);

  recordAuditLog({
    actorId: req.user!.id,
    actorEmail: req.user!.email,
    action: 'BOOKING_INITIATED',
    targetType: 'booking',
    targetId: bookingId,
    ipAddress: getClientIp(req),
    details: `Initiated reservation ${bookingRef} for train ${train.trainNumber} (${fromCode}->${toCode}, ${paxCount} pax, INR ${totalFare}).`,
  });

  const createdRow = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId) as Record<
    string,
    unknown
  >;

  const pgConfig = getPublicPaymentConfig();
  const amountRupees = totalFare.toFixed(2);
  const note = encodeURIComponent(`GoSeat ${bookingRef} ${train.trainNumber}`);
  const upiIntentUri = `upi://pay?pa=${encodeURIComponent(pgConfig.merchantUpiVpa)}&pn=${encodeURIComponent(pgConfig.merchantUpiName)}&tr=${encodeURIComponent(paymentOrderId)}&tn=${note}&am=${amountRupees}&cu=INR`;

  const appOrigin = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
  const callbackUrl = `${appOrigin}/?paymentCallback=${encodeURIComponent(paymentOrderId)}`;
  const webhookUrl = `${appOrigin}/api/payments/custom-webhook`;
  const customCanonical = `${paymentOrderId}|${bookingRef}|${totalFare * 100}|INR`;
  const customSignature = createCustomGatewaySignature(customCanonical);

  res.status(201).json({
    booking: mapBookingRow(createdRow),
    paymentGateway: {
      gateway: isRazorpayConfigured() ? 'razorpay' : 'razorpay_sandbox',
      keyId: isRazorpayConfigured() ? process.env.RAZORPAY_KEY_ID : 'rzp_test_sandbox_placeholder',
      orderId: paymentOrderId,
      amountPaise: totalFare * 100,
      currency: 'INR',
      merchantUpiVpa: pgConfig.merchantUpiVpa,
      merchantUpiName: pgConfig.merchantUpiName,
      upiLiveConfigured: pgConfig.upiLiveConfigured,
      upiIntentUri,
      youpiApiUrl: pgConfig.youpiApiUrl,
      youpiMerchantId: pgConfig.youpiMerchantId,
      youpiConfigured: pgConfig.youpiConfigured,
      customGatewayName: pgConfig.customGatewayName,
      customGatewayCheckoutUrl: pgConfig.customGatewayCheckoutUrl,
      customGatewayConfigured: pgConfig.customGatewayConfigured,
      customGatewaySignedPayload: {
        orderId: paymentOrderId,
        bookingRef,
        amountPaise: totalFare * 100,
        currency: 'INR',
        callbackUrl,
        webhookUrl,
        signature: customSignature,
      },
      enabledMethods: pgConfig.enabledMethods,
      sandboxCheckoutTokens: isRazorpayConfigured()
        ? null
        : {
            paymentId: sandboxPaymentId,
            signature: sandboxSignature,
          },
    },
  });
});

app.post('/api/bookings/:id/confirm-payment', bookingRateLimiter, requireAuth, (req: AuthedRequest, res) => {
  const bookingId = sanitizeText(req.params.id, 40);
  const paymentId = sanitizeText(req.body?.paymentId, 60);
  const paymentSignature = sanitizeText(req.body?.paymentSignature, 140);
  const rawMethod = sanitizeText(req.body?.paymentMethod, 30).toUpperCase();
  const paymentMethod = ALL_PAYMENT_METHODS.includes(rawMethod as PaymentMethodId)
    ? rawMethod
    : 'UPI_QR';
  const utrReference = sanitizeText(req.body?.utrReference, 60);
  const upiVpa = sanitizeText(req.body?.upiVpa, 80);

  if (paymentMethod === 'UPI_ID' && upiVpa && !isValidUpiVpa(upiVpa)) {
    res.status(400).json({ error: 'Enter a valid UPI ID (e.g. name@okaxis or name@ybl).' });
    return;
  }

  const row = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Booking record not found.' });
    return;
  }

  const booking = mapBookingRow(row);
  if (booking.userId !== req.user!.id && req.user!.role !== 'admin') {
    res.status(403).json({ error: 'You do not have permission to confirm this booking.' });
    return;
  }
  if (booking.status !== 'PAYMENT_PENDING') {
    res.json({ booking, note: 'Booking already processed.' });
    return;
  }

  // Step 1: Server-side HMAC payment signature verification
  const sigValid = verifyPaymentOrderSignature(booking.paymentOrderId, paymentId, paymentSignature);
  if (!sigValid) {
    db.prepare(
      'UPDATE bookings SET payment_status = ?, updated_at = ? WHERE id = ?'
    ).run('FAILED', new Date().toISOString(), bookingId);
    res.status(400).json({ error: 'Payment signature verification failed. Booking was not confirmed.' });
    return;
  }

  const midTime = new Date().toISOString();
  // Step 2: Explicitly transition to PAYMENT_VERIFIED_AWAITING_PROVIDER before calling railway provider
  db.prepare(
    `UPDATE bookings
     SET status = 'PAYMENT_VERIFIED_AWAITING_PROVIDER', payment_status = 'VERIFIED', payment_id = ?, payment_method = ?, updated_at = ?
     WHERE id = ?`
  ).run(paymentId, paymentMethod, midTime, bookingId);

  // Step 3: Request reservation confirmation & berth allocation from Railway Provider Adapter
  const providerOutcome = confirmWithRailwayProvider({
    trainNumber: booking.trainNumber,
    journeyDate: booking.journeyDate,
    coachCode: booking.coachCode,
    classCode: booking.classCode,
    quota: booking.quota,
    passengers: booking.passengers,
  });

  const finalTime = new Date().toISOString();
  const commitTx = db.transaction(() => {
    db.prepare(
      `UPDATE bookings
       SET status = ?, provider_reference = ?, passengers_json = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      providerOutcome.status,
      providerOutcome.providerReference,
      JSON.stringify(providerOutcome.allocatedPassengers),
      finalTime,
      bookingId
    );

    const insertBerth = db.prepare(
      'INSERT INTO booked_berths (booking_id, train_number, journey_date, coach_code, berth_number, active) VALUES (?, ?, ?, ?, ?, 1)'
    );
    for (const p of providerOutcome.allocatedPassengers) {
      if (p.berthNumber !== null) {
        insertBerth.run(bookingId, booking.trainNumber, booking.journeyDate, p.coach, p.berthNumber);
      }
    }
  });
  commitTx();

  recordAuditLog({
    actorId: req.user!.id,
    actorEmail: req.user!.email,
    action: 'BOOKING_CONFIRMED_BY_PROVIDER',
    targetType: 'booking',
    targetId: bookingId,
    ipAddress: getClientIp(req),
    details: `Payment ${paymentId} (${paymentMethod}${utrReference ? ` · Ref ${utrReference}` : ''}) verified; provider confirmed PNR ${booking.pnr} with status ${providerOutcome.status}.`,
  });

  const updatedRow = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId) as Record<
    string,
    unknown
  >;

  res.json({
    booking: mapBookingRow(updatedRow),
    verificationStages: [
      { stage: 'Payment Signature Verified', completed: true, reference: paymentId },
      { stage: 'Railway Provider Reservation Confirmed', completed: true, reference: providerOutcome.providerReference },
      { stage: 'Electronic Reservation Slip (ERS) Issued', completed: true, reference: booking.pnr },
    ],
  });
});

app.get('/api/bookings', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM bookings WHERE user_id = ? ORDER BY created_at DESC')
    .all(req.user!.id) as Record<string, unknown>[];
  res.json({ bookings: rows.map(mapBookingRow) });
});

app.get('/api/bookings/:id', requireAuth, (req: AuthedRequest, res) => {
  const bookingId = sanitizeText(req.params.id, 40);
  const row = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Booking not found.' });
    return;
  }
  const booking = mapBookingRow(row);
  if (booking.userId !== req.user!.id && req.user!.role !== 'admin') {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  res.json({ booking });
});

app.post('/api/bookings/:id/cancel', requireAuth, (req: AuthedRequest, res) => {
  const bookingId = sanitizeText(req.params.id, 40);
  const row = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Booking not found.' });
    return;
  }
  const booking = mapBookingRow(row);
  if (booking.userId !== req.user!.id && req.user!.role !== 'admin') {
    res.status(403).json({ error: 'You do not have permission to cancel this booking.' });
    return;
  }
  if (booking.status === 'CANCELLED') {
    res.status(400).json({ error: 'This ticket has already been cancelled.' });
    return;
  }

  const refundCalc = calculateCancellationRefund({
    totalFare: booking.totalFare,
    convenienceFee: booking.convenienceFee,
    classCode: booking.classCode,
    passengerCount: booking.passengers.length,
    journeyDate: booking.journeyDate,
    bookingStatus: booking.status,
  });

  const cancelledPassengers = booking.passengers.map((p) => ({
    ...p,
    currentStatus: 'CAN/MOD',
    cancelled: true,
  }));

  const now = new Date().toISOString();
  const cancelTx = db.transaction(() => {
    db.prepare(
      `UPDATE bookings
       SET status = 'CANCELLED', payment_status = 'REFUND_INITIATED', refund_amount = ?,
           refund_status = 'REFUND_INITIATED_3_TO_5_WORKING_DAYS', passengers_json = ?, updated_at = ?
       WHERE id = ?`
    ).run(refundCalc.refundAmount, JSON.stringify(cancelledPassengers), now, bookingId);

    // Release reserved berths back to coach inventory
    db.prepare('UPDATE booked_berths SET active = 0 WHERE booking_id = ?').run(bookingId);
  });
  cancelTx();

  recordAuditLog({
    actorId: req.user!.id,
    actorEmail: req.user!.email,
    action: 'BOOKING_CANCELLED',
    targetType: 'booking',
    targetId: bookingId,
    ipAddress: getClientIp(req),
    details: `Cancelled PNR ${booking.pnr}. Refund INR ${refundCalc.refundAmount}, cancellation charge INR ${refundCalc.cancellationFee}.`,
  });

  const updatedRow = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId) as Record<
    string,
    unknown
  >;
  res.json({
    booking: mapBookingRow(updatedRow),
    refundDetails: refundCalc,
  });
});

// ============================================================================
// SAVED PASSENGERS, FAVOURITE ROUTES & CUSTOMER SUPPORT
// ============================================================================

app.get('/api/saved-passengers', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM saved_passengers WHERE user_id = ? ORDER BY full_name ASC')
    .all(req.user!.id) as Record<string, unknown>[];
  res.json({ passengers: rows.map(mapSavedPassengerRow) });
});

app.post('/api/saved-passengers', requireAuth, (req: AuthedRequest, res) => {
  const fullName = sanitizeText(req.body?.fullName, 80);
  const age = Number(req.body?.age);
  const gender = req.body?.gender;
  const berthPreference = sanitizeText(req.body?.berthPreference, 12) || 'NO_PREF';
  const nationality = sanitizeText(req.body?.nationality, 40) || 'India';

  if (fullName.length < 2 || !Number.isInteger(age) || age < 1 || age > 120) {
    res.status(400).json({ error: 'Valid full name and age (1–120) are required.' });
    return;
  }
  if (!['Male', 'Female', 'Transgender'].includes(gender)) {
    res.status(400).json({ error: 'Valid gender is required.' });
    return;
  }

  const id = `sp_${crypto.randomBytes(6).toString('hex')}`;
  db.prepare(
    `INSERT INTO saved_passengers (id, user_id, full_name, age, gender, berth_preference, nationality)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, req.user!.id, fullName, age, gender, berthPreference, nationality);

  const row = db.prepare('SELECT * FROM saved_passengers WHERE id = ?').get(id) as Record<
    string,
    unknown
  >;
  res.status(201).json({ passenger: mapSavedPassengerRow(row) });
});

app.delete('/api/saved-passengers/:id', requireAuth, (req: AuthedRequest, res) => {
  const id = sanitizeText(req.params.id, 40);
  db.prepare('DELETE FROM saved_passengers WHERE id = ? AND user_id = ?').run(id, req.user!.id);
  res.json({ ok: true });
});

app.get('/api/favourite-routes', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM favourite_routes WHERE user_id = ? ORDER BY created_at DESC')
    .all(req.user!.id) as Record<string, unknown>[];
  res.json({ routes: rows.map(mapFavouriteRouteRow) });
});

app.post('/api/favourite-routes', requireAuth, (req: AuthedRequest, res) => {
  const fromCode = sanitizeText(req.body?.fromCode, 10).toUpperCase();
  const toCode = sanitizeText(req.body?.toCode, 10).toUpperCase();
  const preferredClass = (sanitizeText(req.body?.preferredClass, 6).toUpperCase() || '3A') as TravelClassCode;

  const fromSt = getStationByCode(fromCode);
  const toSt = getStationByCode(toCode);
  if (!fromSt || !toSt || fromCode === toCode) {
    res.status(400).json({ error: 'Valid distinct origin and destination stations are required.' });
    return;
  }

  const existing = db
    .prepare('SELECT id FROM favourite_routes WHERE user_id = ? AND from_code = ? AND to_code = ?')
    .get(req.user!.id, fromCode, toCode);
  if (existing) {
    res.status(409).json({ error: 'This route is already in your favourites.' });
    return;
  }

  const id = `fav_${crypto.randomBytes(6).toString('hex')}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO favourite_routes (id, user_id, from_code, from_name, to_code, to_name, preferred_class, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, req.user!.id, fromSt.code, fromSt.name, toSt.code, toSt.name, preferredClass, now);

  const row = db.prepare('SELECT * FROM favourite_routes WHERE id = ?').get(id) as Record<
    string,
    unknown
  >;
  res.status(201).json({ route: mapFavouriteRouteRow(row) });
});

app.delete('/api/favourite-routes/:id', requireAuth, (req: AuthedRequest, res) => {
  const id = sanitizeText(req.params.id, 40);
  db.prepare('DELETE FROM favourite_routes WHERE id = ? AND user_id = ?').run(id, req.user!.id);
  res.json({ ok: true });
});

app.get('/api/support/tickets', requireAuth, (req: AuthedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM support_tickets WHERE user_id = ? ORDER BY created_at DESC')
    .all(req.user!.id) as Record<string, unknown>[];
  res.json({ tickets: rows.map(mapSupportTicketRow) });
});

app.post('/api/support/tickets', attachOptionalAuth, (req: AuthedRequest, res) => {
  const userEmail = req.user?.email || sanitizeText(req.body?.userEmail, 120).toLowerCase();
  const pnr = req.body?.pnr ? sanitizeText(req.body.pnr, 15).replace(/\D/g, '') : null;
  const category = sanitizeText(req.body?.category, 60) || 'Booking Assistance';
  const subject = sanitizeText(req.body?.subject, 140);
  const message = sanitizeText(req.body?.message, 1000);

  if (!isValidEmail(userEmail)) {
    res.status(400).json({ error: 'A valid email address is required so support can respond.' });
    return;
  }
  if (subject.length < 4 || message.length < 10) {
    res.status(400).json({ error: 'Please provide a clear subject and description (at least 10 characters).' });
    return;
  }

  const id = `tkt_${crypto.randomBytes(6).toString('hex')}`;
  const ticketNumber = `GS-SUP-${crypto.randomInt(1000, 9999)}`;
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO support_tickets (
      id, ticket_number, user_id, user_email, pnr, category, subject, message, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?)
  `).run(id, ticketNumber, req.user?.id || null, userEmail, pnr || null, category, subject, message, now, now);

  recordAuditLog({
    actorId: req.user?.id || null,
    actorEmail: userEmail,
    action: 'SUPPORT_TICKET_CREATED',
    targetType: 'support_ticket',
    targetId: ticketNumber,
    ipAddress: getClientIp(req),
    details: `Support ticket submitted under ${category}.`,
  });

  const row = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(id) as Record<
    string,
    unknown
  >;
  res.status(201).json({ ticket: mapSupportTicketRow(row) });
});

// ============================================================================
// ADMIN RBAC BOOTSTRAP, AUTH & MONITORING CONSOLE
// ============================================================================

function getAdminConfigState() {
  const envPasscode = process.env.ADMIN_PASSCODE?.trim() || '';
  const claimedRow = db
    .prepare("SELECT value FROM system_config WHERE key = 'admin_password_hash'")
    .get() as { value: string } | undefined;
  return {
    configuredViaEnv: envPasscode.length > 0,
    claimed: Boolean(claimedRow),
    envPasscode,
    claimedHash: claimedRow?.value || null,
  };
}

app.get('/api/admin/bootstrap-status', (_req, res) => {
  const state = getAdminConfigState();
  res.json({
    configuredViaEnv: state.configuredViaEnv,
    claimed: state.claimed,
    requiresFirstRunClaim: !state.configuredViaEnv && !state.claimed,
  });
});

app.post('/api/admin/claim', authRateLimiter, (req, res) => {
  const state = getAdminConfigState();
  if (state.configuredViaEnv || state.claimed) {
    res.status(409).json({
      error: 'Administrator access is already configured. Please sign in with the admin passcode.',
    });
    return;
  }

  const email = sanitizeText(req.body?.email, 120).toLowerCase() || 'admin@goseat.in';
  const fullName = sanitizeText(req.body?.fullName, 80) || 'GoSeat Operations Admin';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Please provide a valid administrator email address.' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Admin password must be at least 8 characters long.' });
    return;
  }

  const hashed = hashPassword(password);
  const now = new Date().toISOString();

  let adminUserId = 'usr_admin_root';
  const existingEmail = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as
    | { id: string }
    | undefined;

  const claimTx = db.transaction(() => {
    // Atomic lock check
    const doubleCheck = db
      .prepare("SELECT value FROM system_config WHERE key = 'admin_password_hash'")
      .get();
    if (doubleCheck) {
      throw new Error('ALREADY_CLAIMED');
    }

    db.prepare(
      "INSERT INTO system_config (key, value, updated_at) VALUES ('admin_password_hash', ?, ?)"
    ).run(hashed, now);

    if (existingEmail) {
      adminUserId = existingEmail.id;
      db.prepare("UPDATE users SET role = 'admin', password_hash = ? WHERE id = ?").run(
        hashed,
        adminUserId
      );
    } else {
      db.prepare(`
        INSERT INTO users (id, full_name, email, mobile, password_hash, role, irctc_linked, created_at)
        VALUES (?, ?, ?, '9000000139', ?, 'admin', 0, ?)
      `).run(adminUserId, fullName, email, hashed, now);
    }
  });

  try {
    claimTx();
  } catch (err) {
    if (err instanceof Error && err.message === 'ALREADY_CLAIMED') {
      res.status(409).json({ error: 'Admin account was already claimed.' });
      return;
    }
    throw err;
  }

  const adminRow = db.prepare('SELECT * FROM users WHERE id = ?').get(adminUserId) as Record<
    string,
    unknown
  >;
  const { token, expiresAt } = issueSession(adminUserId);

  recordAuditLog({
    actorId: adminUserId,
    actorEmail: email,
    action: 'ADMIN_ACCOUNT_CLAIMED',
    targetType: 'system',
    targetId: adminUserId,
    ipAddress: getClientIp(req),
    details: 'First-run administrator password claimed and locked.',
  });

  res.status(201).json({
    token,
    expiresAt,
    user: mapUserRow(adminRow),
  });
});

app.post('/api/admin/login', authRateLimiter, (req, res) => {
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const state = getAdminConfigState();

  if (!state.configuredViaEnv && !state.claimed) {
    res.status(400).json({ error: 'Admin account has not been claimed yet. Complete first-run setup.' });
    return;
  }

  let verified = false;
  if (state.configuredViaEnv) {
    const a = Buffer.from(password);
    const b = Buffer.from(state.envPasscode);
    verified = a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
  } else if (state.claimedHash) {
    verified = verifyPassword(password, state.claimedHash);
  }

  if (!verified) {
    res.status(401).json({ error: 'Invalid administrator credentials.' });
    return;
  }

  let adminRow = db.prepare("SELECT * FROM users WHERE role = 'admin' LIMIT 1").get() as
    | Record<string, unknown>
    | undefined;

  if (!adminRow) {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO users (id, full_name, email, mobile, password_hash, role, irctc_linked, created_at)
      VALUES ('usr_admin_root', 'GoSeat Operations Admin', 'admin@goseat.in', '9000000139', ?, 'admin', 0, ?)
    `).run(hashPassword(password), now);
    adminRow = db.prepare("SELECT * FROM users WHERE id = 'usr_admin_root'").get() as Record<
      string,
      unknown
    >;
  }

  const adminUser = mapUserRow(adminRow);
  const { token, expiresAt } = issueSession(adminUser.id);

  recordAuditLog({
    actorId: adminUser.id,
    actorEmail: adminUser.email,
    action: 'ADMIN_LOGIN',
    targetType: 'session',
    targetId: adminUser.id,
    ipAddress: getClientIp(req),
    details: 'Administrator signed into RBAC operations console.',
  });

  res.json({ token, expiresAt, user: adminUser });
});

app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  const usersRows = db.prepare('SELECT * FROM users ORDER BY created_at DESC').all() as Record<
    string,
    unknown
  >[];
  const bookingsRows = db.prepare('SELECT * FROM bookings ORDER BY created_at DESC').all() as Record<
    string,
    unknown
  >[];
  const activeTrainCountRow = db
    .prepare('SELECT COUNT(*) as cnt FROM trains WHERE active = 1')
    .get() as { cnt: number };
  const trainsRows = db
    .prepare('SELECT * FROM trains ORDER BY popular DESC, train_number ASC LIMIT 50')
    .all() as Record<string, unknown>[];
  const ticketsRows = db
    .prepare('SELECT * FROM support_tickets ORDER BY created_at DESC')
    .all() as Record<string, unknown>[];
  const logsRows = db
    .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 80')
    .all() as Record<string, unknown>[];
  const annRows = db
    .prepare('SELECT * FROM announcements ORDER BY published_at DESC')
    .all() as Record<string, unknown>[];

  const bookings: BookingRecord[] = bookingsRows.map(mapBookingRow);
  const confirmedBookings = bookings.filter((b) => b.status === 'CONFIRMED' || b.status === 'RAC');
  const cancelledBookings = bookings.filter((b) => b.status === 'CANCELLED');
  const grossRevenue = confirmedBookings.reduce((sum, b) => sum + b.totalFare, 0);
  const totalRefunds = cancelledBookings.reduce((sum, b) => sum + b.refundAmount, 0);

  res.json({
    metrics: {
      totalPassengers: usersRows.filter((u) => u.role !== 'admin').length,
      totalBookings: bookings.length,
      confirmedBookings: confirmedBookings.length,
      cancelledBookings: cancelledBookings.length,
      grossRevenue,
      totalRefunds,
      openSupportTickets: ticketsRows.filter((t) => t.status !== 'RESOLVED').length,
      activeTrains: activeTrainCountRow.cnt,
    },
    users: usersRows.map(mapUserRow),
    bookings,
    trains: trainsRows.map((r) => ({ ...mapTrainRow(r), active: Boolean(r.active) })),
    supportTickets: ticketsRows.map(mapSupportTicketRow),
    auditLogs: logsRows.map(mapAuditLogRow),
    announcements: annRows.map(mapAnnouncementRow),
    paymentConfig: getPublicPaymentConfig(),
    integrationStatus: getIntegrationStatus(),
  });
});

app.patch('/api/admin/payment-config', requireAdmin, (req: AuthedRequest, res) => {
  const merchantUpiVpa =
    typeof req.body?.merchantUpiVpa === 'string'
      ? sanitizeText(req.body.merchantUpiVpa, 80).toLowerCase()
      : undefined;
  const merchantUpiName =
    typeof req.body?.merchantUpiName === 'string'
      ? sanitizeText(req.body.merchantUpiName, 60)
      : undefined;
  const customGatewayName =
    typeof req.body?.customGatewayName === 'string'
      ? sanitizeText(req.body.customGatewayName, 60)
      : undefined;
  const rawCheckoutUrl =
    typeof req.body?.customGatewayCheckoutUrl === 'string'
      ? req.body.customGatewayCheckoutUrl.trim()
      : undefined;
  const customGatewayNote =
    typeof req.body?.customGatewayNote === 'string'
      ? sanitizeText(req.body.customGatewayNote, 200)
      : undefined;
  const rawYoupiUrl =
    typeof req.body?.youpiApiUrl === 'string'
      ? req.body.youpiApiUrl.trim()
      : undefined;
  const youpiMerchantId =
    typeof req.body?.youpiMerchantId === 'string'
      ? sanitizeText(req.body.youpiMerchantId, 80)
      : undefined;

  if (merchantUpiVpa && !isValidUpiVpa(merchantUpiVpa)) {
    res.status(400).json({ error: 'Enter a valid Merchant UPI ID (e.g. yourbusiness@icici).' });
    return;
  }

  let validatedCheckoutUrl: string | undefined;
  if (rawCheckoutUrl !== undefined) {
    const check = validateExternalHttpsUrl(rawCheckoutUrl);
    if (!check.valid) {
      res.status(400).json({ error: check.error || 'Invalid checkout URL.' });
      return;
    }
    validatedCheckoutUrl = check.normalized;
  }

  let validatedYoupiUrl: string | undefined;
  if (rawYoupiUrl !== undefined) {
    const check = validateExternalHttpsUrl(rawYoupiUrl);
    if (!check.valid) {
      res.status(400).json({ error: check.error || 'YouPI-PG URL must be a public HTTPS URL.' });
      return;
    }
    validatedYoupiUrl = check.normalized;
  }

  const enabledMethods = Array.isArray(req.body?.enabledMethods)
    ? req.body.enabledMethods.filter((m: unknown): m is PaymentMethodId =>
        ALL_PAYMENT_METHODS.includes(String(m) as PaymentMethodId)
      )
    : undefined;

  if (enabledMethods && enabledMethods.length === 0) {
    res.status(400).json({ error: 'Enable at least one payment method.' });
    return;
  }

  const updated = savePublicPaymentConfig({
    merchantUpiVpa,
    merchantUpiName,
    youpiApiUrl: validatedYoupiUrl,
    youpiMerchantId,
    customGatewayName,
    customGatewayCheckoutUrl: validatedCheckoutUrl,
    customGatewayNote,
    enabledMethods,
  });

  recordAuditLog({
    actorId: req.user!.id,
    actorEmail: req.user!.email,
    action: 'ADMIN_PAYMENT_CONFIG_UPDATED',
    targetType: 'payment_config',
    targetId: 'public_payment_gateway_config',
    ipAddress: getClientIp(req),
    details: `Updated public payment config (UPI VPA: ${updated.merchantUpiVpa}, Custom PG: ${updated.customGatewayName}, Methods: ${updated.enabledMethods.length}).`,
  });

  res.json({ paymentConfig: updated });
});

app.post('/api/admin/payment-config/test-signature', requireAdmin, (req, res) => {
  const appOrigin = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
  const webhookUrl = `${appOrigin}/api/payments/custom-webhook`;
  const callbackUrl = `${appOrigin}/?paymentCallback=<orderId>&paymentId=<paymentId>&status=SUCCESS&signature=<hmac>`;
  const samplePayload = JSON.stringify({
    orderId: 'order_GS_SAMPLE_001',
    paymentId: 'pay_CUSTOM_001',
    status: 'SUCCESS',
  });
  const signed = signWebhookSample(samplePayload);
  const curlCommand = `curl -X POST "${webhookUrl}" \\\n  -H "Content-Type: application/json" \\\n  -H "X-GoSeat-Signature: ${signed.signature}" \\\n  -d '${samplePayload}'`;
  res.json({
    webhookUrl,
    callbackUrl,
    samplePayload,
    signature: signed.signature,
    usingLiveSecret: signed.usingLiveSecret,
    curlCommand,
  });
});

app.patch('/api/admin/trains/:trainNumber', requireAdmin, (req: AuthedRequest, res) => {
  const trainNumber = sanitizeText(req.params.trainNumber, 10);
  const row = db.prepare('SELECT * FROM trains WHERE train_number = ?').get(trainNumber) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Train not found.' });
    return;
  }

  const train = mapTrainRow(row);
  const nextActive = typeof req.body?.active === 'boolean' ? (req.body.active ? 1 : 0) : Number(row.active);

  if (req.body?.classCode && typeof req.body?.availableCount === 'number') {
    const classCode = sanitizeText(req.body.classCode, 6).toUpperCase();
    const avail = Math.max(0, Math.min(400, Math.floor(req.body.availableCount)));
    train.classes = train.classes.map((c) =>
      c.classCode === classCode
        ? {
            ...c,
            availableCount: avail,
            availabilityLabel: avail > 0 ? `AVL ${avail}` : 'WL 4',
            baseFare:
              typeof req.body?.baseFare === 'number' && req.body.baseFare >= 60
                ? Math.round(req.body.baseFare)
                : c.baseFare,
          }
        : c
    );
  }

  db.prepare('UPDATE trains SET active = ?, classes_json = ? WHERE train_number = ?').run(
    nextActive,
    JSON.stringify(train.classes),
    trainNumber
  );

  recordAuditLog({
    actorId: req.user!.id,
    actorEmail: req.user!.email,
    action: 'ADMIN_TRAIN_UPDATED',
    targetType: 'train',
    targetId: trainNumber,
    ipAddress: getClientIp(req),
    details: `Updated train ${trainNumber} (active=${Boolean(nextActive)}).`,
  });

  res.json({ ok: true, train: { ...train, active: Boolean(nextActive) } });
});

app.patch('/api/admin/support/:id', requireAdmin, (req: AuthedRequest, res) => {
  const ticketId = sanitizeText(req.params.id, 40);
  const status = sanitizeText(req.body?.status, 20);
  const adminResponse = sanitizeText(req.body?.adminResponse, 600);

  if (!['OPEN', 'IN_PROGRESS', 'RESOLVED'].includes(status)) {
    res.status(400).json({ error: 'Invalid ticket status.' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(
    'UPDATE support_tickets SET status = ?, admin_response = ?, updated_at = ? WHERE id = ?'
  ).run(status, adminResponse || null, now, ticketId);

  recordAuditLog({
    actorId: req.user!.id,
    actorEmail: req.user!.email,
    action: 'ADMIN_SUPPORT_UPDATED',
    targetType: 'support_ticket',
    targetId: ticketId,
    ipAddress: getClientIp(req),
    details: `Updated ticket ${ticketId} status to ${status}.`,
  });

  const updated = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(ticketId) as Record<
    string,
    unknown
  >;
  res.json({ ticket: mapSupportTicketRow(updated) });
});

app.post('/api/admin/announcements', requireAdmin, (req: AuthedRequest, res) => {
  const title = sanitizeText(req.body?.title, 140);
  const category = sanitizeText(req.body?.category, 30) || 'Service';
  const summary = sanitizeText(req.body?.summary, 500);

  if (title.length < 5 || summary.length < 10) {
    res.status(400).json({ error: 'Announcement title and summary are required.' });
    return;
  }

  const id = `ann_${crypto.randomBytes(6).toString('hex')}`;
  const publishedAt = new Date().toISOString().slice(0, 10);
  db.prepare(
    'INSERT INTO announcements (id, title, category, summary, published_at) VALUES (?, ?, ?, ?, ?)'
  ).run(id, title, category, summary, publishedAt);

  recordAuditLog({
    actorId: req.user!.id,
    actorEmail: req.user!.email,
    action: 'ADMIN_ANNOUNCEMENT_PUBLISHED',
    targetType: 'announcement',
    targetId: id,
    ipAddress: getClientIp(req),
    details: `Published announcement: ${title}`,
  });

  res.status(201).json({
    announcement: { id, title, category, summary, publishedAt },
  });
});

// ============================================================================
// VITE DEV MIDDLEWARE & PRODUCTION STATIC SERVING (PORT 3000)
// ============================================================================

async function startServer() {
  const port = Number(process.env.PORT) || 3000;
  const distDir = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`GoSeat full-stack server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start GoSeat server:', err);
  process.exit(1);
});

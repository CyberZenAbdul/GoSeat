import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';

const SESSION_SIGNING_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const SANDBOX_PAYMENT_SECRET = crypto.randomBytes(32).toString('hex');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashSessionToken(token: string): string {
  return crypto.createHmac('sha256', SESSION_SIGNING_SECRET).update(token).digest('hex');
}

export function createPaymentOrderSignature(orderId: string, paymentId: string): string {
  const secret =
    process.env.RAZORPAY_KEY_SECRET && process.env.RAZORPAY_KEY_SECRET.trim().length > 0
      ? process.env.RAZORPAY_KEY_SECRET.trim()
      : SANDBOX_PAYMENT_SECRET;
  return crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
}

export function verifyPaymentOrderSignature(
  orderId: string,
  paymentId: string,
  providedSignature: string
): boolean {
  const expected = createPaymentOrderSignature(orderId, paymentId);
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(providedSignature || '', 'hex');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

export function isValidIndianMobile(mobile: string): boolean {
  const digits = mobile.replace(/\D/g, '');
  return /^[6-9]\d{9}$/.test(digits) || /^91[6-9]\d{9}$/.test(digits);
}

export function sanitizeText(value: unknown, maxLen = 180): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[<>]/g, '').trim().slice(0, maxLen);
}

export function isValidUpiVpa(vpa: string): boolean {
  const cleaned = vpa.trim().toLowerCase();
  if (cleaned.length < 5 || cleaned.length > 80) return false;
  return /^[a-z0-9._-]{2,64}@[a-z0-9]{2,32}$/.test(cleaned);
}

export function validateExternalHttpsUrl(rawUrl: string): { valid: boolean; normalized: string; error?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { valid: true, normalized: '' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, normalized: '', error: 'Enter a valid URL starting with https://.' };
  }
  if (parsed.protocol !== 'https:') {
    return { valid: false, normalized: '', error: 'Custom payment gateway URL must use HTTPS.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '169.254.169.254' ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    /^169\.254\./.test(host)
  ) {
    return {
      valid: false,
      normalized: '',
      error: 'Custom payment gateway URL must point to a public HTTPS domain.',
    };
  }
  return { valid: true, normalized: parsed.toString() };
}

export function createCustomGatewaySignature(payloadText: string): string {
  const secret =
    process.env.CUSTOM_PG_SECRET_KEY && process.env.CUSTOM_PG_SECRET_KEY.trim().length > 0
      ? process.env.CUSTOM_PG_SECRET_KEY.trim()
      : SANDBOX_PAYMENT_SECRET;
  return crypto.createHmac('sha256', secret).update(payloadText).digest('hex');
}

export function verifyCustomWebhookSignature(rawBody: string, providedSignature: string): boolean {
  const secret = process.env.CUSTOM_PG_WEBHOOK_SECRET?.trim();
  if (!secret || !providedSignature) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(providedSignature.trim().toLowerCase(), 'hex');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

export function verifyCustomCallbackSignature(
  canonicalPayload: string,
  providedSignature: string
): boolean {
  const secret = process.env.CUSTOM_PG_SECRET_KEY?.trim();
  if (!secret || !providedSignature) return false;
  const expected = crypto.createHmac('sha256', secret).update(canonicalPayload).digest('hex');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(providedSignature.trim().toLowerCase(), 'hex');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

export function signWebhookSample(rawBody: string): { signature: string; usingLiveSecret: boolean } {
  const liveSecret = process.env.CUSTOM_PG_WEBHOOK_SECRET?.trim();
  const key = liveSecret || 'sample_preview_secret_replace_in_env';
  return {
    signature: crypto.createHmac('sha256', key).update(rawBody).digest('hex'),
    usingLiveSecret: Boolean(liveSecret),
  };
}

export function verifyYoupiWebhookSignature(rawBody: string, headerSignature: string): boolean {
  const secret = process.env.YOUPI_WEBHOOK_SECRET?.trim();
  if (!secret || !headerSignature) return false;
  const normalizedHex = headerSignature.trim().replace(/^sha256=/i, '').toLowerCase();
  const expectedHex = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(expectedHex, 'hex');
  const b = Buffer.from(normalizedHex, 'hex');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || '127.0.0.1';
}

interface RateBucket {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, RateBucket>();

export function createRateLimiter(bucketName: string, maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = getClientIp(req);
    const key = `${bucketName}:${ip}`;
    const now = Date.now();
    const existing = rateBuckets.get(key);
    if (!existing || existing.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (existing.count >= maxRequests) {
      const retrySec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      return res.status(429).json({
        error: 'Too many requests. Please wait briefly before trying again.',
        retryAfterSeconds: retrySec,
      });
    }
    existing.count += 1;
    return next();
  };
}

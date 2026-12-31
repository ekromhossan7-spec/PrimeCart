import crypto from "node:crypto";

export type OtpChannel = "email" | "phone";
export type OtpPurpose = "register" | "password_reset";

export const OTP_LENGTH = 6;
export const OTP_TTL_SECONDS = 5 * 60; // 5 minutes
export const OTP_RESEND_COOLDOWN_SECONDS = 60; // 60 seconds
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_MAX_RESENDS = 5;
export const OTP_MAX_SENDS_PER_HOUR = 5;
export const RESET_TOKEN_TTL_MINUTES = 15;

export interface NormalizedIdentifier {
  channel: OtpChannel;
  value: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const BD_LOCAL_PHONE_RE = /^01[3-9]\d{8}$/;
const BD_CC_PHONE_RE = /^8801[3-9]\d{8}$/;
const E164_PHONE_RE = /^\+[1-9]\d{7,14}$/;

export function normalizeEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  if (!email || email.length > 200 || !EMAIL_RE.test(email)) return null;
  return email;
}

export function normalizePhone(raw: string): string | null {
  const cleaned = raw.trim().replace(/[\s\-().]/g, "");
  if (!cleaned) return null;
  if (BD_LOCAL_PHONE_RE.test(cleaned)) {
    return `+880${cleaned.slice(1)}`;
  }
  if (BD_CC_PHONE_RE.test(cleaned)) {
    return `+${cleaned}`;
  }
  if (E164_PHONE_RE.test(cleaned)) {
    return cleaned;
  }
  return null;
}

export function normalizeIdentifier(raw: string, preferredChannel?: OtpChannel): NormalizedIdentifier | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (preferredChannel === "email") {
    const email = normalizeEmail(trimmed);
    return email ? { channel: "email", value: email } : null;
  }
  if (preferredChannel === "phone") {
    const phone = normalizePhone(trimmed);
    return phone ? { channel: "phone", value: phone } : null;
  }

  if (trimmed.includes("@")) {
    const email = normalizeEmail(trimmed);
    return email ? { channel: "email", value: email } : null;
  }
  const phone = normalizePhone(trimmed);
  return phone ? { channel: "phone", value: phone } : null;
}

export function maskIdentifier(channel: OtpChannel, value: string): string {
  if (channel === "email") {
    const [local, domain] = value.split("@");
    if (!local || !domain) return "***";
    if (local.length <= 2) return `${local[0] || "*"}***@${domain}`;
    return `${local.slice(0, 2)}${"*".repeat(Math.min(4, Math.max(2, local.length - 2)))}@${domain}`;
  }
  if (value.length <= 6) return "****";
  return `${value.slice(0, 6)}****${value.slice(-3)}`;
}

// Synthetic internal DB key for phone-only accounts so existing users.email NOT NULL UNIQUE constraint stays intact
const PHONE_EMAIL_PREFIX = "__phone__:";

export function makePhoneOnlyEmailPlaceholder(normalizedPhone: string): string {
  return `${PHONE_EMAIL_PREFIX}${normalizedPhone}`;
}

export function isPlaceholderEmail(email: string | null | undefined): boolean {
  return typeof email === "string" && email.startsWith(PHONE_EMAIL_PREFIX);
}

export function publicEmail(email: unknown): string | null {
  if (typeof email !== "string") return null;
  const trimmed = email.trim();
  if (!trimmed || isPlaceholderEmail(trimmed)) return null;
  return trimmed;
}

export function generateOtpCode(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

export function hashOtpCode(code: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const digest = crypto.scryptSync(code, salt, 32).toString("hex");
  return `${salt}:${digest}`;
}

export function verifyOtpCode(code: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const computed = crypto.scryptSync(code, salt, 32);
    const expected = Buffer.from(expectedHex, "hex");
    if (computed.length !== expected.length) return false;
    return crypto.timingSafeEqual(computed, expected);
  } catch {
    return false;
  }
}

export function extractClientIp(headers: Record<string, string | string[] | undefined>, fallbackIp?: string): string {
  const forwarded = headers["x-forwarded-for"];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  if (raw) {
    const first = raw.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  return (fallbackIp || "unknown").slice(0, 64);
}

interface Bucket {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, Bucket>();

// Opportunistic cleanup so memory stays bounded
function cleanupRateBuckets(now: number) {
  if (rateBuckets.size < 5000) return;
  for (const [k, v] of rateBuckets.entries()) {
    if (v.resetAt <= now) rateBuckets.delete(k);
  }
}

export function checkRateLimit(key: string, maxRequests: number, windowMs: number): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  cleanupRateBuckets(now);
  const existing = rateBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSeconds: 0 };
  }
  if (existing.count >= maxRequests) {
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)) };
  }
  existing.count += 1;
  return { allowed: true, retryAfterSeconds: 0 };
}

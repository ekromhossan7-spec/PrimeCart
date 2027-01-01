import { scryptSync, timingSafeEqual } from "node:crypto";
import { hashPasswordEdge, isPbkdf2Hash, verifyPasswordEdge } from "../edge/auth.ts";
import { bytesToHex, hexToBytes, randomHex, randomOtp6, timingSafeEqualBytes } from "../edge/crypto.ts";

export type OtpChannel = "email" | "phone";

export const OTP_TTL_SECONDS = 5 * 60;
export const OTP_RESEND_COOLDOWN_SECONDS = 60;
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
const PHONE_EMAIL_PREFIX = "__phone__:";

export function normalizeEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  if (!email || email.length > 200 || !EMAIL_RE.test(email)) return null;
  return email;
}

export function normalizePhone(raw: string): string | null {
  const cleaned = raw.trim().replace(/[\s\-().]/g, "");
  if (!cleaned) return null;
  if (BD_LOCAL_PHONE_RE.test(cleaned)) return `+880${cleaned.slice(1)}`;
  if (BD_CC_PHONE_RE.test(cleaned)) return `+${cleaned}`;
  if (E164_PHONE_RE.test(cleaned)) return cleaned;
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

export function makePhoneOnlyEmailPlaceholder(normalizedPhone: string): string {
  return `${PHONE_EMAIL_PREFIX}${normalizedPhone}`;
}

export function publicEmail(email: unknown): string | null {
  if (typeof email !== "string") return null;
  const trimmed = email.trim();
  if (!trimmed || trimmed.startsWith(PHONE_EMAIL_PREFIX)) return null;
  return trimmed;
}

export function verifyLegacyScrypt(password: string, storedHash: string, saltHex: string, keyLen = 64): boolean {
  try {
    const computed = scryptSync(password, saltHex, keyLen);
    const expected = hexToBytes(storedHash);
    if (computed.length !== expected.length) return false;
    return timingSafeEqual(computed, expected);
  } catch {
    return false;
  }
}

export async function verifyPasswordCompat(
  password: string,
  storedHash: string,
  saltHex: string
): Promise<{ valid: boolean; needsRehash: boolean }> {
  return verifyPasswordEdge(password, storedHash, saltHex, (pw, hash, salt) =>
    verifyLegacyScrypt(pw, hash, salt, 64)
  );
}

export async function hashPasswordWorker(password: string): Promise<{ hash: string; salt: string }> {
  return hashPasswordEdge(password);
}

export function generateOtpCode(): string {
  return randomOtp6();
}

export async function hashOtpCodeWorker(code: string): Promise<string> {
  const { hash, salt } = await hashPasswordEdge(code);
  return `${salt}:${hash}`;
}

export async function verifyOtpCodeCompat(code: string, stored: string): Promise<boolean> {
  const idx = stored.indexOf(":");
  if (idx <= 0) return false;
  const salt = stored.slice(0, idx);
  const hashPart = stored.slice(idx + 1);
  if (!salt || !hashPart) return false;
  if (isPbkdf2Hash(hashPart)) {
    const res = await verifyPasswordEdge(code, hashPart, salt);
    return res.valid;
  }
  try {
    const computed = scryptSync(code, salt, 32);
    const expected = hexToBytes(hashPart);
    if (computed.length !== expected.length) return false;
    return timingSafeEqualBytes(new Uint8Array(computed), expected);
  } catch {
    return false;
  }
}

export function generateShortHex(byteLength = 2): string {
  return bytesToHex(hexToBytes(randomHex(byteLength)));
}

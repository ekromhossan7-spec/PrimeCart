import { scryptSync, timingSafeEqual } from "node:crypto";
import { hashPasswordEdge, verifyPasswordEdge } from "../edge/auth.ts";
import { bytesToHex, hexToBytes, randomHex } from "../edge/crypto.ts";

export type IdentifierChannel = "email" | "phone";

export const RESET_TOKEN_TTL_MINUTES = 30;

export interface NormalizedIdentifier {
  channel: IdentifierChannel;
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

export function normalizeIdentifier(raw: string, preferredChannel?: IdentifierChannel): NormalizedIdentifier | null {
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

export function generateShortHex(byteLength = 2): string {
  return bytesToHex(hexToBytes(randomHex(byteLength)));
}

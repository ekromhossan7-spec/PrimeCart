// Pure Web Crypto API helpers for Cloudflare Workers & Next.js Edge runtimes.
// Byte-for-byte compatible with the existing Node AES-256-GCM format: "v1:<iv_b64>:<tag_b64>:<ciphertext_b64>".

import { readEnv, type CloudflareEnv } from "./config.ts";

const PREFIX = "v1";
const GCM_TAG_BYTES = 16;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export class EdgeHttpError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) {
    throw new Error("Invalid hex string.");
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function randomBytes(length: number): Uint8Array {
  const buf = new Uint8Array(length);
  crypto.getRandomValues(buf);
  return buf;
}

export function randomHex(byteLength: number): string {
  return bytesToHex(randomBytes(byteLength));
}

export function randomOtp6(): string {
  // Unbiased 6-digit OTP generation in [100000, 999999]
  const range = 900000;
  const maxValid = Math.floor(0xffffffff / range) * range;
  const buf = new Uint32Array(1);
  while (true) {
    crypto.getRandomValues(buf);
    if (buf[0] < maxValid) {
      return String(100000 + (buf[0] % range));
    }
  }
}

export async function sha256Bytes(input: string | Uint8Array): Promise<Uint8Array> {
  const data = typeof input === "string" ? encoder.encode(input) : input;
  const digest = await crypto.subtle.digest("SHA-256", toArrayBuffer(data));
  return new Uint8Array(digest);
}

export async function sha256Hex(input: string): Promise<string> {
  return bytesToHex(await sha256Bytes(input));
}

export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function importAesKey(env?: CloudflareEnv): Promise<CryptoKey> {
  const raw = readEnv(env, "CREDENTIAL_ENCRYPTION_KEY");
  if (raw.length < 16) {
    throw new EdgeHttpError(
      503,
      "Server encryption key is not configured. Set CREDENTIAL_ENCRYPTION_KEY (32+ characters) before saving delivery credentials."
    );
  }
  const keyBytes = await sha256Bytes(raw);
  return crypto.subtle.importKey("raw", toArrayBuffer(keyBytes), { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export function isEncryptionConfiguredEdge(env?: CloudflareEnv): boolean {
  return readEnv(env, "CREDENTIAL_ENCRYPTION_KEY").length >= 16;
}

export async function encryptSecretEdge(plaintext: string, env?: CloudflareEnv): Promise<string> {
  const value = String(plaintext || "").trim();
  if (!value) return "";
  const key = await importAesKey(env);
  const iv = randomBytes(12);
  const combined = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: toArrayBuffer(iv), tagLength: 128 },
      key,
      toArrayBuffer(encoder.encode(value))
    )
  );
  // Web Crypto appends the 16-byte auth tag to the ciphertext; split to match Node format
  const ciphertext = combined.slice(0, combined.length - GCM_TAG_BYTES);
  const tag = combined.slice(combined.length - GCM_TAG_BYTES);
  return `${PREFIX}:${bytesToBase64(iv)}:${bytesToBase64(tag)}:${bytesToBase64(ciphertext)}`;
}

export async function decryptSecretEdge(payload: string | null | undefined, env?: CloudflareEnv): Promise<string> {
  const raw = String(payload || "").trim();
  if (!raw) return "";
  const parts = raw.split(":");
  if (parts.length !== 4 || parts[0] !== PREFIX) {
    throw new EdgeHttpError(500, "Stored credential format is invalid.");
  }
  const key = await importAesKey(env);
  const iv = base64ToBytes(parts[1]);
  const tag = base64ToBytes(parts[2]);
  const ciphertext = base64ToBytes(parts[3]);
  const combined = new Uint8Array(ciphertext.length + tag.length);
  combined.set(ciphertext, 0);
  combined.set(tag, ciphertext.length);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: toArrayBuffer(iv), tagLength: 128 },
    key,
    toArrayBuffer(combined)
  );
  return decoder.decode(plain);
}

export function maskSecretValue(plaintext: string): string {
  const v = String(plaintext || "").trim();
  if (!v) return "";
  if (v.length <= 4) return "••••";
  return `••••${v.slice(-4)}`;
}

export async function safeMaskEncryptedEdge(
  payload: string | null | undefined,
  env?: CloudflareEnv
): Promise<string> {
  if (!payload || !String(payload).trim()) return "";
  try {
    return maskSecretValue(await decryptSecretEdge(payload, env));
  } catch {
    return "••••••••";
  }
}

export function redactSecrets(message: string, secrets: Array<string | null | undefined>): string {
  let out = String(message || "");
  for (const s of secrets) {
    const val = String(s || "").trim();
    if (val.length >= 4) {
      out = out.split(val).join("[REDACTED]");
    }
  }
  return out;
}

function isPrivateHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    h === "localhost" ||
    h === "0.0.0.0" ||
    h === "::1" ||
    h.endsWith(".localhost") ||
    h.endsWith(".local") ||
    h.endsWith(".internal")
  ) {
    return true;
  }
  const ipv4Match = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  if (h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80:")) {
    return true;
  }
  return false;
}

export function validateExternalBaseUrl(raw?: string | null): string | null {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new EdgeHttpError(400, "API Base URL must be a valid HTTPS URL.");
  }
  if (parsed.protocol !== "https:") {
    throw new EdgeHttpError(400, "API Base URL must use HTTPS for secure credential transmission.");
  }
  if (parsed.username || parsed.password) {
    throw new EdgeHttpError(400, "API Base URL must not embed credentials.");
  }
  if (isPrivateHostname(parsed.hostname)) {
    throw new EdgeHttpError(400, "API Base URL cannot target private or local network addresses.");
  }
  return parsed.href.replace(/\/+$/, "");
}

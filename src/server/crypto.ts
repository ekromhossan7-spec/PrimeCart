import crypto from "crypto";

const PREFIX = "v1";

export class HttpError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

function getEncryptionKey(): Buffer {
  const raw = process.env.CREDENTIAL_ENCRYPTION_KEY?.trim() || "";
  if (raw.length < 16) {
    throw new HttpError(
      503,
      "Server encryption key is not configured. Set CREDENTIAL_ENCRYPTION_KEY (32+ random characters) in app Secrets (and matching value in Cloudflare Workers → Settings → Variables and Secrets if sharing a database). Do not enter it in Additional Configuration Fields."
    );
  }
  return crypto.createHash("sha256").update(raw, "utf8").digest();
}

export function isEncryptionConfigured(): boolean {
  return (process.env.CREDENTIAL_ENCRYPTION_KEY?.trim() || "").length >= 16;
}

export function encryptSecret(plaintext: string): string {
  const value = String(plaintext || "").trim();
  if (!value) return "";
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptSecret(payload: string | null | undefined): string {
  const raw = String(payload || "").trim();
  if (!raw) return "";
  const parts = raw.split(":");
  if (parts.length !== 4 || parts[0] !== PREFIX) {
    throw new HttpError(500, "Stored credential format is invalid.");
  }
  const key = getEncryptionKey();
  const iv = Buffer.from(parts[1], "base64");
  const tag = Buffer.from(parts[2], "base64");
  const encrypted = Buffer.from(parts[3], "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}

export function maskSecretValue(plaintext: string): string {
  const v = String(plaintext || "").trim();
  if (!v) return "";
  if (v.length <= 4) return "••••";
  return `••••${v.slice(-4)}`;
}

export function safeMaskEncrypted(payload: string | null | undefined): string {
  if (!payload || !String(payload).trim()) return "";
  try {
    return maskSecretValue(decryptSecret(payload));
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
  // IPv4 private / link-local / loopback / metadata ranges
  const ipv4Match = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  // IPv6 ULA / link-local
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
    throw new HttpError(400, "API Base URL must be a valid HTTPS URL.");
  }
  if (parsed.protocol !== "https:") {
    throw new HttpError(400, "API Base URL must use HTTPS for secure credential transmission.");
  }
  if (parsed.username || parsed.password) {
    throw new HttpError(400, "API Base URL must not embed credentials.");
  }
  if (isPrivateHostname(parsed.hostname)) {
    throw new HttpError(400, "API Base URL cannot target private or local network addresses.");
  }
  return parsed.href.replace(/\/+$/, "");
}

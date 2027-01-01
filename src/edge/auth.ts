// Cloudflare Workers & Next.js Edge compatible authentication and RBAC helpers.
// Uses Web Crypto PBKDF2-SHA256 (100,000 iterations, within Cloudflare Workers native CPU budget)
// with a versioned format so legacy Node scrypt hashes remain verifiable during transition.

import { edgeQuery, nowIso, toBool, parseJson } from "./db.ts";
import { bytesToHex, hexToBytes, randomBytes, randomHex, sha256Hex, timingSafeEqualBytes, toArrayBuffer } from "./crypto.ts";
import type { CloudflareEnv } from "./config.ts";
import {
  ALL_PERMISSION_KEYS,
  sanitizePermissions,
  permissionGranted,
  anyPermissionGranted,
} from "../lib/permissions.ts";

export const PBKDF2_PREFIX = "pbkdf2_v1";
const PBKDF2_DEFAULT_ITERATIONS = 100_000;
const SESSION_DAYS = 14;
export const SESSION_COOKIE_NAME = "pc_session";

const encoder = new TextEncoder();

export interface EdgeCustomRoleSummary {
  id: string;
  name: string;
}

export interface EdgeAuthUser {
  id: string;
  email: string | null;
  full_name: string | null;
  phone: string | null;
  avatar_url: string | null;
  email_verified: boolean;
  phone_verified: boolean;
  roles: string[];
  customRoles: EdgeCustomRoleSummary[];
  permissions: string[];
  isAdmin: boolean;
  hasAdminAccess: boolean;
}

function publicEmail(raw: unknown): string | null {
  const email = typeof raw === "string" ? raw.trim() : "";
  if (!email || email.startsWith("__phone__:") || email.endsWith("@phone.local")) return null;
  return email;
}

export async function hashPasswordEdge(
  password: string,
  saltHex?: string,
  iterations = PBKDF2_DEFAULT_ITERATIONS
): Promise<{ hash: string; salt: string }> {
  const actualSaltHex = saltHex || bytesToHex(randomBytes(16));
  const saltBytes = hexToBytes(actualSaltHex);
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(encoder.encode(password)),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: toArrayBuffer(saltBytes),
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    256
  );
  return {
    hash: `${PBKDF2_PREFIX}$${iterations}$${bytesToHex(new Uint8Array(bits))}`,
    salt: actualSaltHex,
  };
}

export function isPbkdf2Hash(storedHash: string): boolean {
  return storedHash.startsWith(`${PBKDF2_PREFIX}$`);
}

export async function verifyPasswordEdge(
  password: string,
  storedHash: string,
  saltHex: string,
  legacyVerifier?: (password: string, storedHash: string, saltHex: string) => boolean | Promise<boolean>
): Promise<{ valid: boolean; needsRehash: boolean }> {
  if (isPbkdf2Hash(storedHash)) {
    const parts = storedHash.split("$");
    if (parts.length !== 3) return { valid: false, needsRehash: false };
    const iterations = Number(parts[1]);
    const expectedHex = parts[2];
    if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 500_000) {
      return { valid: false, needsRehash: false };
    }
    const { hash: computedEncoded } = await hashPasswordEdge(password, saltHex, iterations);
    const computedHex = computedEncoded.split("$")[2] || "";
    const valid = timingSafeEqualBytes(hexToBytes(computedHex), hexToBytes(expectedHex));
    return { valid, needsRehash: valid && iterations < PBKDF2_DEFAULT_ITERATIONS };
  }

  if (legacyVerifier) {
    const valid = await legacyVerifier(password, storedHash, saltHex);
    return { valid, needsRehash: valid };
  }

  return { valid: false, needsRehash: false };
}

export async function createSessionEdge(
  env: CloudflareEnv | undefined,
  userId: string
): Promise<{ token: string; expiresAt: string }> {
  const token = randomHex(32);
  const tokenHash = await sha256Hex(token);
  const createdAt = nowIso();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  await edgeQuery(
    env,
    "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
    [tokenHash, userId, expiresAt, createdAt]
  );
  return { token, expiresAt };
}

export async function deleteSessionEdge(env: CloudflareEnv | undefined, rawToken: string): Promise<void> {
  await edgeQuery(env, "DELETE FROM sessions WHERE token_hash = ?", [await sha256Hex(rawToken)]);
}

export async function revokeAllUserSessionsEdge(env: CloudflareEnv | undefined, userId: string): Promise<void> {
  await edgeQuery(env, "DELETE FROM sessions WHERE user_id = ?", [userId]);
}

export async function getUserAccessEdge(env: CloudflareEnv | undefined, userId: string) {
  const rolesRes = await edgeQuery(env, "SELECT role FROM user_roles WHERE user_id = ?", [userId]);
  const roles = rolesRes.rows.map((r) => String(r.role));
  const isAdmin = roles.includes("admin");

  const customRes = await edgeQuery(
    env,
    `SELECT cr.id, cr.name, cr.permissions
     FROM user_custom_roles ucr
     INNER JOIN custom_roles cr ON cr.id = ucr.role_id
     WHERE ucr.user_id = ?
     ORDER BY cr.name ASC`,
    [userId]
  );

  const customRoles: EdgeCustomRoleSummary[] = [];
  const permSet = new Set<string>();
  for (const r of customRes.rows) {
    customRoles.push({ id: String(r.id), name: String(r.name) });
    const parsedPerms = sanitizePermissions(parseJson<string[]>(r.permissions, []));
    for (const p of parsedPerms) permSet.add(p);
  }

  const permissions = isAdmin ? ALL_PERMISSION_KEYS.slice() : Array.from(permSet);
  return {
    roles,
    customRoles,
    permissions,
    isAdmin,
    hasAdminAccess: isAdmin || permissions.length > 0,
  };
}

export function extractBearerToken(req: Request): string | undefined {
  const header = req.headers.get("authorization");
  if (!header || !header.startsWith("Bearer ")) return undefined;
  const token = header.slice("Bearer ".length).trim();
  return token || undefined;
}

export function extractCookieToken(req: Request, cookieName = SESSION_COOKIE_NAME): string | undefined {
  const cookieHeader = req.headers.get("cookie");
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === cookieName) {
      const value = rest.join("=").trim();
      return value ? decodeURIComponent(value) : undefined;
    }
  }
  return undefined;
}

export function extractSessionToken(req: Request): string | undefined {
  return extractBearerToken(req) || extractCookieToken(req);
}

export async function resolveAuthUserEdge(
  env: CloudflareEnv | undefined,
  rawToken?: string
): Promise<EdgeAuthUser | null> {
  if (!rawToken) return null;
  const tokenHash = await sha256Hex(rawToken);
  const res = await edgeQuery(
    env,
    `SELECT u.id, u.email, u.full_name, u.phone, u.avatar_url, u.email_verified, u.phone_verified, s.expires_at
     FROM sessions s
     INNER JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?`,
    [tokenHash]
  );
  const row = res.rows[0];
  if (!row) return null;
  if (new Date(String(row.expires_at)).getTime() <= Date.now()) {
    await edgeQuery(env, "DELETE FROM sessions WHERE token_hash = ?", [tokenHash]);
    return null;
  }
  const userId = String(row.id);
  const access = await getUserAccessEdge(env, userId);
  return {
    id: userId,
    email: publicEmail(row.email),
    full_name: row.full_name ? String(row.full_name) : null,
    phone: row.phone ? String(row.phone) : null,
    avatar_url: row.avatar_url ? String(row.avatar_url) : null,
    email_verified: toBool(row.email_verified),
    phone_verified: toBool(row.phone_verified),
    ...access,
  };
}

export function jsonResponse(body: unknown, status = 200, headers?: HeadersInit): Response {
  const outHeaders = new Headers(headers);
  outHeaders.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(body), { status, headers: outHeaders });
}

export function buildSessionCookieHeader(token: string, expiresAtIso: string): string {
  const maxAge = Math.max(0, Math.floor((new Date(expiresAtIso).getTime() - Date.now()) / 1000));
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=None; Partitioned`;
}

export function buildClearSessionCookieHeader(): string {
  return `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`;
}

export async function requireAuthEdge(
  req: Request,
  env?: CloudflareEnv
): Promise<{ user: EdgeAuthUser; token: string } | { errorResponse: Response }> {
  const token = extractSessionToken(req);
  if (!token) {
    return { errorResponse: jsonResponse({ error: "Please sign in to continue." }, 401) };
  }
  const user = await resolveAuthUserEdge(env, token);
  if (!user) {
    return { errorResponse: jsonResponse({ error: "Session expired. Please sign in again." }, 401) };
  }
  return { user, token };
}

export async function requirePermissionEdge(
  req: Request,
  permission: string,
  env?: CloudflareEnv
): Promise<{ user: EdgeAuthUser; token: string } | { errorResponse: Response }> {
  const auth = await requireAuthEdge(req, env);
  if ("errorResponse" in auth) return auth;
  if (!permissionGranted(auth.user.permissions, auth.user.isAdmin, permission)) {
    return {
      errorResponse: jsonResponse({ error: "You do not have permission to perform this action." }, 403),
    };
  }
  return auth;
}

export async function requireAnyPermissionEdge(
  req: Request,
  permissions: string[],
  env?: CloudflareEnv
): Promise<{ user: EdgeAuthUser; token: string } | { errorResponse: Response }> {
  const auth = await requireAuthEdge(req, env);
  if ("errorResponse" in auth) return auth;
  if (!anyPermissionGranted(auth.user.permissions, auth.user.isAdmin, permissions)) {
    return {
      errorResponse: jsonResponse({ error: "You do not have permission to perform this action." }, 403),
    };
  }
  return auth;
}

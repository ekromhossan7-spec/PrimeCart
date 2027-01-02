import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { query, nowIso, toBool, parseJson } from "./db.ts";
import { publicEmail } from "./authHelpers.ts";
import {
  ALL_PERMISSION_KEYS,
  sanitizePermissions,
  permissionGranted,
  anyPermissionGranted,
} from "../lib/permissions.ts";

export interface CustomRoleSummary {
  id: string;
  name: string;
}

export interface AuthUser {
  id: string;
  email: string | null;
  full_name: string | null;
  phone: string | null;
  avatar_url: string | null;
  email_verified: boolean;
  phone_verified: boolean;
  roles: string[];
  customRoles: CustomRoleSummary[];
  permissions: string[];
  isAdmin: boolean;
  hasAdminAccess: boolean;
}

export interface AuthRequest extends Request {
  authUser?: AuthUser;
  sessionToken?: string;
}

const SESSION_DAYS = 14;

export function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const actualSalt = salt || crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, actualSalt, 64).toString("hex");
  return { hash, salt: actualSalt };
}

const PBKDF2_PREFIX = "pbkdf2_v1";
const HEX_RE = /^[0-9a-f]+$/i;

function isEvenHex(value: string): boolean {
  return value.length > 0 && value.length % 2 === 0 && HEX_RE.test(value);
}

export function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  if (!storedHash || !salt) return false;

  // Match Cloudflare Worker Web Crypto PBKDF2-SHA256 format (src/edge/auth.ts)
  if (storedHash.startsWith(`${PBKDF2_PREFIX}$`)) {
    const parts = storedHash.split("$");
    if (parts.length !== 3) return false;
    const iterations = Number(parts[1]);
    const expectedHex = parts[2];
    if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 500_000) {
      return false;
    }
    if (!isEvenHex(expectedHex) || !isEvenHex(salt)) return false;
    try {
      const saltBytes = Buffer.from(salt, "hex");
      const computed = crypto.pbkdf2Sync(password, saltBytes, iterations, 32, "sha256");
      const expected = Buffer.from(expectedHex, "hex");
      if (computed.length !== expected.length) return false;
      return crypto.timingSafeEqual(computed, expected);
    } catch {
      return false;
    }
  }

  // Legacy Node scrypt hash format
  if (!isEvenHex(storedHash)) return false;
  try {
    const computed = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(storedHash, "hex");
    if (computed.length !== expected.length) return false;
    return crypto.timingSafeEqual(computed, expected);
  } catch {
    return false;
  }
}

export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export async function createSession(userId: string): Promise<{ token: string; expiresAt: string }> {
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(token);
  const createdAt = nowIso();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  await query(
    "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
    [tokenHash, userId, expiresAt, createdAt]
  );
  return { token, expiresAt };
}

export async function deleteSession(rawToken: string): Promise<void> {
  await query("DELETE FROM sessions WHERE token_hash = ?", [hashToken(rawToken)]);
}

export async function getUserRoles(userId: string): Promise<string[]> {
  const res = await query("SELECT role FROM user_roles WHERE user_id = ?", [userId]);
  return res.rows.map((r) => String(r.role));
}

export async function getUserAccess(userId: string): Promise<{
  roles: string[];
  customRoles: CustomRoleSummary[];
  permissions: string[];
  isAdmin: boolean;
  hasAdminAccess: boolean;
}> {
  const roles = await getUserRoles(userId);
  const isAdmin = roles.includes("admin");

  const customRes = await query(
    `SELECT cr.id, cr.name, cr.permissions
     FROM user_custom_roles ucr
     INNER JOIN custom_roles cr ON cr.id = ucr.role_id
     WHERE ucr.user_id = ?
     ORDER BY cr.name ASC`,
    [userId]
  );

  const customRoles: CustomRoleSummary[] = [];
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

export async function resolveAuthUser(rawToken?: string): Promise<AuthUser | null> {
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const res = await query(
    `SELECT u.id, u.email, u.full_name, u.phone, u.avatar_url, u.email_verified, u.phone_verified, s.expires_at
     FROM sessions s
     INNER JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?`,
    [tokenHash]
  );
  const row = res.rows[0];
  if (!row) return null;
  if (new Date(String(row.expires_at)).getTime() <= Date.now()) {
    await query("DELETE FROM sessions WHERE token_hash = ?", [tokenHash]);
    return null;
  }
  const userId = String(row.id);
  const access = await getUserAccess(userId);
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

function extractBearer(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) return undefined;
  const token = header.slice("Bearer ".length).trim();
  return token || undefined;
}

export async function attachAuth(req: AuthRequest, _res: Response, next: NextFunction) {
  try {
    const token = extractBearer(req);
    if (token) {
      const user = await resolveAuthUser(token);
      if (user) {
        req.authUser = user;
        req.sessionToken = token;
      }
    }
    next();
  } catch (err) {
    console.error("Auth resolution error:", err);
    next();
  }
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const token = extractBearer(req);
  if (!token) {
    res.status(401).json({ error: "Please sign in to continue." });
    return;
  }
  try {
    const user = await resolveAuthUser(token);
    if (!user) {
      res.status(401).json({ error: "Session expired. Please sign in again." });
      return;
    }
    req.authUser = user;
    req.sessionToken = token;
    next();
  } catch (err) {
    console.error("Auth check failed:", err);
    res.status(500).json({ error: "Authentication check failed." });
  }
}

export async function requireAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  await requireAuth(req, res, () => {
    if (!req.authUser?.isAdmin) {
      res.status(403).json({ error: "Administrator access required." });
      return;
    }
    next();
  });
}

export async function requireAdminAccess(req: AuthRequest, res: Response, next: NextFunction) {
  await requireAuth(req, res, () => {
    if (!req.authUser?.hasAdminAccess) {
      res.status(403).json({ error: "Staff or administrator access required." });
      return;
    }
    next();
  });
}

export function requirePermission(permission: string) {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    await requireAuth(req, res, () => {
      if (!permissionGranted(req.authUser?.permissions, req.authUser?.isAdmin, permission)) {
        res.status(403).json({ error: "You do not have permission to perform this action." });
        return;
      }
      next();
    });
  };
}

export function requireAnyPermission(...permissions: string[]) {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    await requireAuth(req, res, () => {
      if (!anyPermissionGranted(req.authUser?.permissions, req.authUser?.isAdmin, permissions)) {
        res.status(403).json({ error: "You do not have permission to perform this action." });
        return;
      }
      next();
    });
  };
}

export function userHasPermission(user: AuthUser | undefined, permission: string): boolean {
  return permissionGranted(user?.permissions, user?.isAdmin, permission);
}

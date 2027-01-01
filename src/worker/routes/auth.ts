import { z } from "zod";
import { readEnv } from "../../edge/config.ts";
import {
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  createSessionEdge,
  deleteSessionEdge,
  getUserAccessEdge,
  hashPasswordEdge,
  jsonResponse,
  revokeAllUserSessionsEdge,
} from "../../edge/auth.ts";
import { randomHex, sha256Hex } from "../../edge/crypto.ts";
import {
  checkRateLimit,
  extractClientIp,
  formatOrder,
  formatReview,
  getSettingValue,
  newId,
  nowIso,
  parseJson,
  queryDb,
  readJson,
  requireAuth,
  toBool,
  toNum,
  type RouteContext,
  type WorkerEnv,
  type WorkerRouter,
} from "../env.ts";
import {
  hashPasswordWorker,
  normalizeEmail,
  normalizeIdentifier,
  normalizePhone,
  publicEmail,
  RESET_TOKEN_TTL_MINUTES,
  verifyPasswordCompat,
} from "../crypto-compat.ts";
import {
  isEmailConfiguredWorker,
  sendPasswordChangedEmailWorker,
  sendPasswordResetEmailWorker,
} from "../email-edge.ts";

const registerSchema = z.object({
  full_name: z.string().trim().min(1, "Full name is required.").max(120),
  email: z.string().trim().email("Please enter a valid email address.").max(200),
  phone: z.string().trim().max(30).optional(),
  password: z.string().min(6, "Password must be at least 6 characters.").max(128),
  confirm_password: z.string().max(128).optional(),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().min(3, "Please enter your registered email address.").max(200),
});

const resetPasswordSchema = z.object({
  token: z.string().trim().min(16, "Reset link is invalid or incomplete.").max(256),
  password: z.string().min(6, "Password must be at least 6 characters.").max(128),
  confirm_password: z.string().max(128).optional(),
});

const loginSchema = z.object({
  identifier: z.string().trim().min(3).max(200).optional(),
  email: z.string().trim().min(3).max(200).optional(),
  password: z.string().min(1).max(128),
});

const changePasswordSchema = z.object({
  current_password: z.string().min(1, "Current password is required.").max(128),
  new_password: z.string().min(6, "New password must be at least 6 characters.").max(128),
  confirm_password: z.string().min(1, "Please confirm your new password.").max(128),
});

const changePwAttempts = new Map<string, { count: number; resetAt: number }>();

const GENERIC_FORGOT_MESSAGE =
  "If an account exists for that email address, we've sent a password reset link. It expires in 30 minutes.";

function formatAuthUserPayload(row: Record<string, unknown>, access: Awaited<ReturnType<typeof getUserAccessEdge>>) {
  return {
    id: String(row.id),
    email: publicEmail(row.email),
    full_name: row.full_name ? String(row.full_name) : null,
    phone: row.phone ? String(row.phone) : null,
    avatar_url: row.avatar_url ? String(row.avatar_url) : null,
    email_verified: toBool(row.email_verified),
    phone_verified: toBool(row.phone_verified),
    ...access,
  };
}

function resolveOriginFromRequest(request: Request): string {
  const url = new URL(request.url);
  const host = url.hostname.toLowerCase();
  const isLocal = host === "localhost" || host === "127.0.0.1";
  if (!isLocal && url.protocol !== "https:") {
    return `https://${url.host}`;
  }
  return url.origin;
}

async function loadEmailBrandingWorker(env: WorkerEnv, origin: string) {
  const [header, theme, footer] = await Promise.all([
    getSettingValue<Record<string, unknown>>(env, "header_settings", {}),
    getSettingValue<Record<string, unknown>>(env, "theme_settings", {}),
    getSettingValue<Record<string, unknown>>(env, "footer_settings", {}),
  ]);
  const rawLogo = typeof header?.logo_url === "string" ? header.logo_url.trim() : "";
  const logoUrl = rawLogo.startsWith("/") ? `${origin}${rawLogo}` : rawLogo;
  const brandName = typeof header?.brand_name === "string" && header.brand_name.trim() ? header.brand_name.trim() : "Prime Cart";
  const primaryColor = typeof theme?.primary_color === "string" ? theme.primary_color.trim() : "#700151";
  const supportEmail =
    (typeof footer?.contact_email === "string" && footer.contact_email.trim()) ||
    (typeof footer?.email === "string" && footer.email.trim()) ||
    "";
  return { logoUrl, brandName, primaryColor, supportEmail };
}

export function registerAuthRoutes(router: WorkerRouter) {
  router.get("/api/auth/setup-status", async (rc: RouteContext) => {
    const r = await queryDb(rc.env, "SELECT COUNT(*) as cnt FROM user_roles WHERE role = 'admin'");
    return jsonResponse({
      hasAdmin: toNum(r.rows[0]?.cnt, 0) > 0,
      adminEmailConfigured: Boolean(readEnv(rc.env, "ADMIN_EMAIL")),
      emailConfigured: isEmailConfiguredWorker(rc.env),
    });
  });

  router.post("/api/auth/register", async (rc: RouteContext) => {
    const ip = extractClientIp(rc.request);
    if (!checkRateLimit(`register:${ip}`, 15, 15 * 60 * 1000).allowed) {
      return jsonResponse({ error: "Too many registration attempts. Please try again later." }, 429);
    }

    const parsed = registerSchema.safeParse(await readJson(rc.request));
    if (!parsed.success) {
      return jsonResponse({ error: parsed.error.issues[0]?.message || "Invalid registration details." }, 400);
    }

    const email = normalizeEmail(parsed.data.email);
    if (!email) {
      return jsonResponse({ error: "Please enter a valid email address." }, 400);
    }

    if (parsed.data.confirm_password !== undefined && parsed.data.confirm_password !== parsed.data.password) {
      return jsonResponse({ error: "Password and confirm password do not match." }, 400);
    }

    const rawPhone = (parsed.data.phone || "").trim();
    let phoneNormalized: string | null = null;
    if (rawPhone) {
      phoneNormalized = normalizePhone(rawPhone);
      if (!phoneNormalized) {
        return jsonResponse({ error: "Please enter a valid mobile number (e.g. 017XXXXXXXX or +88017XXXXXXXX)." }, 400);
      }
      const dupPhone = await queryDb(rc.env, "SELECT id FROM users WHERE phone_normalized = ?", [phoneNormalized]);
      if (dupPhone.rows.length > 0) {
        return jsonResponse({ error: "An account with this mobile number already exists. Please sign in instead." }, 409);
      }
    }

    const existingEmail = await queryDb(rc.env, "SELECT id FROM users WHERE email = ?", [email]);
    if (existingEmail.rows.length > 0) {
      return jsonResponse({ error: "An account with this email already exists. Please sign in or reset your password." }, 409);
    }

    const { hash, salt } = await hashPasswordWorker(parsed.data.password);
    const now = nowIso();
    const userId = newId();

    await queryDb(
      rc.env,
      `INSERT INTO users (id, email, password_hash, salt, full_name, phone, phone_normalized, email_verified, phone_verified, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
      [userId, email, hash, salt, parsed.data.full_name, rawPhone || null, phoneNormalized, now, now]
    );

    const adminEmail = readEnv(rc.env, "ADMIN_EMAIL").toLowerCase();
    const existingAdmin = await queryDb(rc.env, "SELECT COUNT(*) as cnt FROM user_roles WHERE role = 'admin'");
    const roleToAssign = toNum(existingAdmin.rows[0]?.cnt, 0) === 0 || (adminEmail && email === adminEmail) ? "admin" : "user";
    await queryDb(rc.env, "INSERT OR IGNORE INTO user_roles (id, user_id, role, created_at) VALUES (?, ?, ?, ?)", [
      newId(),
      userId,
      roleToAssign,
      now,
    ]);

    const session = await createSessionEdge(rc.env, userId);
    const access = await getUserAccessEdge(rc.env, userId);
    const userRow = (await queryDb(rc.env, "SELECT * FROM users WHERE id = ?", [userId])).rows[0] as Record<string, unknown>;
    return jsonResponse(
      { token: session.token, expiresAt: session.expiresAt, user: formatAuthUserPayload(userRow, access) },
      201,
      { "Set-Cookie": buildSessionCookieHeader(session.token, session.expiresAt) }
    );
  });

  router.post("/api/auth/login", async (rc: RouteContext) => {
    const ip = extractClientIp(rc.request);
    if (!checkRateLimit(`login:${ip}`, 25, 15 * 60 * 1000).allowed) {
      return jsonResponse({ error: "Too many sign-in attempts. Please wait a few minutes and try again." }, 429);
    }
    const parsed = loginSchema.safeParse(await readJson(rc.request));
    if (!parsed.success) return jsonResponse({ error: "Please enter your email or mobile number and password." }, 400);

    const rawIdentifier = (parsed.data.identifier || parsed.data.email || "").trim();
    const normalized = normalizeIdentifier(rawIdentifier);
    if (!normalized) return jsonResponse({ error: "Please enter a valid email address or mobile number." }, 400);

    const found = normalized.channel === "email"
      ? await queryDb(rc.env, "SELECT * FROM users WHERE email = ?", [normalized.value])
      : await queryDb(rc.env, "SELECT * FROM users WHERE phone_normalized = ?", [normalized.value]);
    const row = found.rows[0];
    if (!row) {
      await hashPasswordEdge(parsed.data.password);
      return jsonResponse({ error: "Invalid email/mobile number or password." }, 401);
    }

    const check = await verifyPasswordCompat(parsed.data.password, String(row.password_hash), String(row.salt));
    if (!check.valid) {
      return jsonResponse({ error: "Invalid email/mobile number or password." }, 401);
    }

    const userId = String(row.id);
    if (check.needsRehash) {
      const upgraded = await hashPasswordEdge(parsed.data.password);
      await queryDb(rc.env, "UPDATE users SET password_hash = ?, salt = ?, updated_at = ? WHERE id = ?", [
        upgraded.hash,
        upgraded.salt,
        nowIso(),
        userId,
      ]);
    }

    const session = await createSessionEdge(rc.env, userId);
    const access = await getUserAccessEdge(rc.env, userId);
    return jsonResponse(
      { token: session.token, expiresAt: session.expiresAt, user: formatAuthUserPayload(row as Record<string, unknown>, access) },
      200,
      { "Set-Cookie": buildSessionCookieHeader(session.token, session.expiresAt) }
    );
  });

  router.post("/api/auth/logout", async (rc: RouteContext) => {
    if (rc.sessionToken) {
      try {
        await deleteSessionEdge(rc.env, rc.sessionToken);
      } catch {
        // ignore cleanup failure
      }
    }
    return jsonResponse({ ok: true }, 200, { "Set-Cookie": buildClearSessionCookieHeader() });
  });

  router.get("/api/auth/me", (rc: RouteContext) => jsonResponse({ user: rc.authUser || null }));

  router.post("/api/auth/forgot-password", async (rc: RouteContext) => {
    const ip = extractClientIp(rc.request);
    const ipLimit = checkRateLimit(`forgot-ip:${ip}`, 10, 15 * 60 * 1000);
    if (!ipLimit.allowed) {
      return jsonResponse(
        { error: `Too many password reset requests. Please wait ${ipLimit.retryAfterSeconds} seconds and try again.` },
        429
      );
    }

    const parsed = forgotPasswordSchema.safeParse(await readJson(rc.request));
    if (!parsed.success) {
      return jsonResponse({ error: parsed.error.issues[0]?.message || "Please enter a valid email address." }, 400);
    }

    const email = normalizeEmail(parsed.data.email);
    if (!email) {
      return jsonResponse({ error: "Please enter a valid email address." }, 400);
    }

    const emailLimit = checkRateLimit(`forgot-email:${email}`, 5, 15 * 60 * 1000);
    if (!emailLimit.allowed) {
      return jsonResponse(
        { error: `Too many password reset requests for this email. Please wait ${emailLimit.retryAfterSeconds} seconds and try again.` },
        429
      );
    }

    if (!isEmailConfiguredWorker(rc.env)) {
      return jsonResponse(
        { error: "Password reset email service is not configured yet. Please contact the store administrator." },
        503
      );
    }

    const found = await queryDb(rc.env, "SELECT id, email FROM users WHERE email = ?", [email]);
    const userRow = found.rows[0];
    const recipientEmail = userRow ? publicEmail(userRow.email) : null;

    if (userRow && recipientEmail) {
      const rawToken = randomHex(32);
      const tokenHash = await sha256Hex(rawToken);
      const now = nowIso();
      const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MINUTES * 60 * 1000).toISOString();

      await queryDb(rc.env, "DELETE FROM password_resets WHERE user_id = ? OR expires_at < ?", [
        String(userRow.id),
        now,
      ]);
      await queryDb(
        rc.env,
        "INSERT INTO password_resets (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
        [tokenHash, String(userRow.id), expiresAt, now]
      );

      const origin = resolveOriginFromRequest(rc.request);
      const resetUrl = `${origin}/reset-password?token=${encodeURIComponent(rawToken)}`;
      const branding = await loadEmailBrandingWorker(rc.env, origin);

      const sendResult = await sendPasswordResetEmailWorker(rc.env, {
        to: recipientEmail,
        resetUrl,
        expiresMinutes: RESET_TOKEN_TTL_MINUTES,
        logoUrl: branding.logoUrl,
        brandName: branding.brandName,
        primaryColor: branding.primaryColor,
      });

      if (!sendResult.sent) {
        // Delete the unusable token so orphaned records aren't left behind
        await queryDb(rc.env, "DELETE FROM password_resets WHERE token_hash = ?", [tokenHash]);
      }
    }

    return jsonResponse({ ok: true, message: GENERIC_FORGOT_MESSAGE });
  });

  router.post("/api/auth/reset-password", async (rc: RouteContext) => {
    const ip = extractClientIp(rc.request);
    if (!checkRateLimit(`reset-pw:${ip}`, 20, 15 * 60 * 1000).allowed) {
      return jsonResponse({ error: "Too many reset attempts. Please wait a few minutes and try again." }, 429);
    }

    const parsed = resetPasswordSchema.safeParse(await readJson(rc.request));
    if (!parsed.success) {
      return jsonResponse({ error: parsed.error.issues[0]?.message || "Invalid password reset request." }, 400);
    }

    if (parsed.data.confirm_password !== undefined && parsed.data.confirm_password !== parsed.data.password) {
      return jsonResponse({ error: "New password and confirmation do not match." }, 400);
    }

    const tokenHash = await sha256Hex(parsed.data.token);
    const found = await queryDb(rc.env, "SELECT * FROM password_resets WHERE token_hash = ?", [tokenHash]);
    const row = found.rows[0];
    if (!row || new Date(String(row.expires_at)).getTime() <= Date.now()) {
      if (row) await queryDb(rc.env, "DELETE FROM password_resets WHERE token_hash = ?", [tokenHash]);
      return jsonResponse({ error: "This password reset link is invalid or has expired. Please request a new one." }, 400);
    }

    // Atomically delete token before updating password so it is strictly single-use
    const delRes = await queryDb(rc.env, "DELETE FROM password_resets WHERE token_hash = ?", [tokenHash]);
    if (delRes.rowsAffected === 0) {
      return jsonResponse({ error: "This password reset link has already been used. Please request a new one." }, 400);
    }

    const userId = String(row.user_id);
    const { hash, salt } = await hashPasswordWorker(parsed.data.password);
    await queryDb(rc.env, "UPDATE users SET password_hash = ?, salt = ?, updated_at = ? WHERE id = ?", [
      hash,
      salt,
      nowIso(),
      userId,
    ]);
    await revokeAllUserSessionsEdge(rc.env, userId);

    const userRes = await queryDb(rc.env, "SELECT email FROM users WHERE id = ?", [userId]);
    const recipientEmail = publicEmail(userRes.rows[0]?.email);
    if (recipientEmail && isEmailConfiguredWorker(rc.env)) {
      const origin = resolveOriginFromRequest(rc.request);
      const notifyTask = (async () => {
        const branding = await loadEmailBrandingWorker(rc.env, origin);
        await sendPasswordChangedEmailWorker(rc.env, {
          to: recipientEmail,
          supportEmail: branding.supportEmail,
          logoUrl: branding.logoUrl,
          brandName: branding.brandName,
          primaryColor: branding.primaryColor,
        });
      })().catch(() => {});
      if (rc.ctx?.waitUntil) rc.ctx.waitUntil(notifyTask);
    }

    return jsonResponse({
      ok: true,
      message: "Your password has been reset successfully. Please sign in with your new password.",
    });
  });

  router.get("/api/account/profile", async (rc: RouteContext) => {
    const user = requireAuth(rc);
    if (user instanceof Response) return user;
    const r = await queryDb(
      rc.env,
      "SELECT id, email, full_name, phone, avatar_url, address, email_verified, phone_verified, created_at FROM users WHERE id = ?",
      [user.id]
    );
    const row = r.rows[0];
    if (!row) return jsonResponse({ error: "Profile not found." }, 404);
    return jsonResponse({
      ...row,
      email: publicEmail(row.email),
      email_verified: toBool(row.email_verified),
      phone_verified: toBool(row.phone_verified),
      address: parseJson(row.address, {}),
    });
  });

  router.put("/api/account/profile", async (rc: RouteContext) => {
    const user = requireAuth(rc);
    if (user instanceof Response) return user;
    const body = await readJson(rc.request);
    const fullName = String(body?.full_name || "").trim().slice(0, 120);
    const rawPhone = String(body?.phone || "").trim().slice(0, 30);
    const address = body?.address ? JSON.stringify(body.address) : null;

    const currentRes = await queryDb(rc.env, "SELECT phone, phone_normalized, phone_verified FROM users WHERE id = ?", [user.id]);
    const currentRow = currentRes.rows[0];
    let nextPhoneNormalized: string | null = currentRow?.phone_normalized ? String(currentRow.phone_normalized) : null;
    const nextPhoneVerified = toBool(currentRow?.phone_verified) ? 1 : 0;
    const nextPhone: string | null = nextPhoneVerified
      ? (currentRow?.phone ? String(currentRow.phone) : nextPhoneNormalized)
      : (rawPhone || null);

    if (!nextPhoneVerified) {
      if (rawPhone) {
        const normalized = normalizePhone(rawPhone);
        if (!normalized) {
          return jsonResponse({ error: "Please enter a valid mobile number (e.g. 017XXXXXXXX or +88017XXXXXXXX)." }, 400);
        }
        const dup = await queryDb(rc.env, "SELECT id FROM users WHERE phone_normalized = ? AND id != ?", [normalized, user.id]);
        if (dup.rows.length > 0) {
          return jsonResponse({ error: "This mobile number is already linked to another account." }, 409);
        }
        nextPhoneNormalized = normalized;
      } else {
        nextPhoneNormalized = null;
      }
    }

    await queryDb(
      rc.env,
      "UPDATE users SET full_name = ?, phone = ?, phone_normalized = ?, phone_verified = ?, address = COALESCE(?, address), updated_at = ? WHERE id = ?",
      [fullName, nextPhone, nextPhoneNormalized, nextPhoneVerified, address, nowIso(), user.id]
    );
    return jsonResponse({ ok: true });
  });

  router.post("/api/account/change-password", async (rc: RouteContext) => {
    const user = requireAuth(rc);
    if (user instanceof Response) return user;
    const now = Date.now();
    const attempt = changePwAttempts.get(user.id);
    if (attempt && attempt.resetAt <= now) changePwAttempts.delete(user.id);
    else if (attempt && attempt.count >= 5) {
      const mins = Math.max(1, Math.ceil((attempt.resetAt - now) / 60000));
      return jsonResponse({ error: `Too many incorrect attempts. Please wait ${mins} minute${mins === 1 ? "" : "s"} and try again.` }, 429);
    }

    const parsed = changePasswordSchema.safeParse(await readJson(rc.request));
    if (!parsed.success) return jsonResponse({ error: parsed.error.issues[0]?.message || "Invalid password change request." }, 400);
    const { current_password, new_password, confirm_password } = parsed.data;
    if (new_password !== confirm_password) return jsonResponse({ error: "New password and confirmation do not match." }, 400);
    if (new_password === current_password) return jsonResponse({ error: "New password must be different from your current password." }, 400);

    const userRes = await queryDb(rc.env, "SELECT id, password_hash, salt FROM users WHERE id = ? LIMIT 1", [user.id]);
    const row = userRes.rows[0];
    if (!row) return jsonResponse({ error: "Account not found." }, 404);

    const check = await verifyPasswordCompat(current_password, String(row.password_hash), String(row.salt));
    if (!check.valid) {
      const existing = changePwAttempts.get(user.id);
      if (!existing || existing.resetAt <= now) changePwAttempts.set(user.id, { count: 1, resetAt: now + 15 * 60 * 1000 });
      else existing.count += 1;
      return jsonResponse({ error: "Current password is incorrect." }, 400);
    }

    changePwAttempts.delete(user.id);
    const { hash, salt } = await hashPasswordWorker(new_password);
    await queryDb(rc.env, "UPDATE users SET password_hash = ?, salt = ?, updated_at = ? WHERE id = ?", [hash, salt, nowIso(), user.id]);
    await revokeAllUserSessionsEdge(rc.env, user.id);
    const { token, expiresAt } = await createSessionEdge(rc.env, user.id);
    return jsonResponse(
      { ok: true, token, message: "Password updated successfully. Other active sessions have been signed out." },
      200,
      { "Set-Cookie": buildSessionCookieHeader(token, expiresAt) }
    );
  });

  router.get("/api/account/orders", async (rc: RouteContext) => {
    const user = requireAuth(rc);
    if (user instanceof Response) return user;
    const r = await queryDb(rc.env, "SELECT * FROM orders WHERE user_id = ? AND trashed_at IS NULL ORDER BY created_at DESC", [user.id]);
    return jsonResponse(r.rows.map((row) => formatOrder(row as Record<string, unknown>)));
  });

  router.get("/api/account/reviews", async (rc: RouteContext) => {
    const user = requireAuth(rc);
    if (user instanceof Response) return user;
    const r = await queryDb(rc.env, "SELECT * FROM reviews WHERE user_id = ? ORDER BY created_at DESC", [user.id]);
    return jsonResponse(r.rows.map((row) => formatReview(row as Record<string, unknown>)));
  });
}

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
  generateOtpCode,
  hashOtpCodeWorker,
  hashPasswordWorker,
  makePhoneOnlyEmailPlaceholder,
  maskIdentifier,
  normalizeIdentifier,
  normalizePhone,
  OTP_MAX_ATTEMPTS,
  OTP_MAX_SENDS_PER_HOUR,
  publicEmail,
  RESET_TOKEN_TTL_MINUTES,
  verifyOtpCodeCompat,
  verifyPasswordCompat,
  type OtpChannel,
} from "../crypto-compat.ts";
import {
  deliverOtpEdge,
  OTP_SETTINGS_KEY,
  resolveOtpRuntimeConfigEdge,
  type StoredOtpSettings,
} from "../otp-edge.ts";

const registerOtpRequestSchema = z.object({
  full_name: z.string().trim().min(1, "Full name is required.").max(120),
  identifier: z.string().trim().min(3, "Enter a valid email or mobile number.").max(200),
  channel: z.enum(["email", "phone"]).optional(),
  password: z.string().min(6, "Password must be at least 6 characters.").max(128),
});

const otpVerifySchema = z.object({
  challenge_id: z.string().uuid("Invalid verification session."),
  otp: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit verification code."),
});

const otpResendSchema = z.object({
  challenge_id: z.string().uuid("Invalid verification session."),
});

const forgotRequestSchema = z.object({
  identifier: z.string().trim().min(3, "Enter your registered email or mobile number.").max(200),
  channel: z.enum(["email", "phone"]).optional(),
});

const resetWithTokenSchema = z.object({
  reset_token: z.string().trim().min(16, "Invalid or expired reset session.").max(256),
  password: z.string().min(6, "Password must be at least 6 characters.").max(128),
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

async function loadOtpConfig(env: WorkerEnv) {
  const stored = await getSettingValue<StoredOtpSettings>(env, OTP_SETTINGS_KEY, {});
  return resolveOtpRuntimeConfigEdge(stored, env);
}

async function countRecentOtpSends(env: WorkerEnv, identifier: string, purpose: "register" | "password_reset"): Promise<number> {
  const cutoff = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const r = await queryDb(
    env,
    "SELECT COUNT(*) as cnt FROM otp_challenges WHERE identifier = ? AND purpose = ? AND created_at >= ?",
    [identifier, purpose, cutoff]
  );
  return toNum(r.rows[0]?.cnt, 0);
}

async function findLastOtpSentAt(env: WorkerEnv, identifier: string, purpose: "register" | "password_reset"): Promise<number> {
  const r = await queryDb(
    env,
    "SELECT last_sent_at FROM otp_challenges WHERE identifier = ? AND purpose = ? ORDER BY last_sent_at DESC LIMIT 1",
    [identifier, purpose]
  );
  const raw = r.rows[0]?.last_sent_at;
  if (!raw) return 0;
  const ms = new Date(String(raw)).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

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

async function consumeResetToken(env: WorkerEnv, rawToken: string, newPassword: string): Promise<Response> {
  const tokenHash = await sha256Hex(rawToken);
  const found = await queryDb(env, "SELECT * FROM password_resets WHERE token_hash = ?", [tokenHash]);
  const row = found.rows[0];
  if (!row || new Date(String(row.expires_at)).getTime() <= Date.now()) {
    if (row) await queryDb(env, "DELETE FROM password_resets WHERE token_hash = ?", [tokenHash]);
    return jsonResponse({ error: "Reset session is invalid or expired. Please verify with a new OTP." }, 400);
  }
  const delRes = await queryDb(env, "DELETE FROM password_resets WHERE token_hash = ?", [tokenHash]);
  if (delRes.rowsAffected === 0) {
    return jsonResponse({ error: "Reset session was already used." }, 400);
  }
  const { hash, salt } = await hashPasswordWorker(newPassword);
  await queryDb(env, "UPDATE users SET password_hash = ?, salt = ?, updated_at = ? WHERE id = ?", [
    hash,
    salt,
    nowIso(),
    String(row.user_id),
  ]);
  await revokeAllUserSessionsEdge(env, String(row.user_id));
  return jsonResponse({ ok: true, message: "Password updated successfully. Please sign in with your new password." });
}

export function registerAuthRoutes(router: WorkerRouter) {
  router.get("/api/auth/setup-status", async (rc: RouteContext) => {
    const r = await queryDb(rc.env, "SELECT COUNT(*) as cnt FROM user_roles WHERE role = 'admin'");
    const otpCfg = await loadOtpConfig(rc.env);
    return jsonResponse({
      hasAdmin: toNum(r.rows[0]?.cnt, 0) > 0,
      adminEmailConfigured: Boolean(readEnv(rc.env, "ADMIN_EMAIL")),
      otpDelivery: { email: otpCfg.email.configured, phone: otpCfg.sms.configured },
    });
  });

  router.post("/api/auth/register", () =>
    jsonResponse({ error: "Registration requires OTP verification. Please use the sign-up form to request a verification code." }, 400)
  );

  router.post("/api/auth/register/request-otp", async (rc: RouteContext) => {
    const ip = extractClientIp(rc.request);
    const ipLimit = checkRateLimit(`otp-reg-send:${ip}`, 20, 15 * 60 * 1000);
    if (!ipLimit.allowed) {
      return jsonResponse({ error: `Too many verification requests. Please wait ${ipLimit.retryAfterSeconds} seconds and try again.` }, 429);
    }
    const body = await readJson(rc.request);
    const parsed = registerOtpRequestSchema.safeParse(body);
    if (!parsed.success) return jsonResponse({ error: parsed.error.issues[0]?.message || "Invalid registration details." }, 400);

    const normalized = normalizeIdentifier(parsed.data.identifier, parsed.data.channel);
    if (!normalized) {
      return jsonResponse({
        error: parsed.data.channel === "phone"
          ? "Please enter a valid mobile number (e.g. 017XXXXXXXX or +88017XXXXXXXX)."
          : parsed.data.channel === "email"
          ? "Please enter a valid email address."
          : "Please enter a valid email address or mobile number.",
      }, 400);
    }
    const { channel, value } = normalized;
    const otpCfg = await loadOtpConfig(rc.env);
    if (!(channel === "email" ? otpCfg.email.configured : otpCfg.sms.configured)) {
      return jsonResponse({
        error: channel === "email"
          ? "Email OTP delivery is not configured yet. Ask the store administrator to configure it in Admin → OTP & Recovery Settings."
          : "SMS OTP delivery is not configured yet. Ask the store administrator to configure it in Admin → OTP & Recovery Settings.",
      }, 503);
    }

    const existing = channel === "email"
      ? await queryDb(rc.env, "SELECT id FROM users WHERE email = ?", [value])
      : await queryDb(rc.env, "SELECT id FROM users WHERE phone_normalized = ?", [value]);
    if (existing.rows.length > 0) {
      return jsonResponse({
        error: channel === "email"
          ? "An account with this email already exists. Please sign in or reset your password."
          : "An account with this mobile number already exists. Please sign in or reset your password.",
      }, 409);
    }

    const lastSentMs = await findLastOtpSentAt(rc.env, value, "register");
    const elapsedSec = Math.floor((Date.now() - lastSentMs) / 1000);
    if (lastSentMs > 0 && elapsedSec < otpCfg.resendCooldownSeconds) {
      const waitSec = otpCfg.resendCooldownSeconds - elapsedSec;
      return jsonResponse({ error: `Please wait ${waitSec} seconds before requesting another code.`, retryAfterSeconds: waitSec }, 429);
    }
    const recentCount = await countRecentOtpSends(rc.env, value, "register");
    if (recentCount >= OTP_MAX_SENDS_PER_HOUR) {
      return jsonResponse({ error: "Too many verification codes requested. Please try again later." }, 429);
    }

    const code = generateOtpCode();
    const codeHash = await hashOtpCodeWorker(code);
    const { hash: passwordHash, salt: passwordSalt } = await hashPasswordWorker(parsed.data.password);
    const delivery = await deliverOtpEdge(channel, value, "register", code, otpCfg.ttlSeconds, otpCfg);
    if (!delivery.delivered) {
      return jsonResponse({ error: delivery.error || "Could not send verification code. Please try again." }, 502);
    }

    const now = nowIso();
    const expiresAt = new Date(Date.now() + otpCfg.ttlSeconds * 1000).toISOString();
    const challengeId = newId();
    await queryDb(rc.env, "UPDATE otp_challenges SET consumed_at = ? WHERE identifier = ? AND purpose = 'register' AND consumed_at IS NULL", [now, value]);
    await queryDb(
      rc.env,
      `INSERT INTO otp_challenges (
        id, purpose, channel, identifier, full_name, password_hash, password_salt, code_hash,
        attempts, max_attempts, resend_count, max_resends, last_sent_at, expires_at, created_at
      ) VALUES (?, 'register', ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, ?, ?, ?)`,
      [challengeId, channel, value, parsed.data.full_name, passwordHash, passwordSalt, codeHash, otpCfg.maxAttempts, otpCfg.maxResends, now, expiresAt, now]
    );
    return jsonResponse({
      challengeId,
      channel,
      maskedIdentifier: maskIdentifier(channel, value),
      expiresInSeconds: otpCfg.ttlSeconds,
      resendCooldownSeconds: otpCfg.resendCooldownSeconds,
      message: channel === "email"
        ? "We sent a 6-digit verification code to your email address."
        : "We sent a 6-digit verification code to your mobile number.",
    });
  });

  router.post("/api/auth/register/resend-otp", async (rc: RouteContext) => {
    const ip = extractClientIp(rc.request);
    if (!checkRateLimit(`otp-reg-send:${ip}`, 20, 15 * 60 * 1000).allowed) {
      return jsonResponse({ error: "Too many requests. Please wait a moment and try again." }, 429);
    }
    const parsed = otpResendSchema.safeParse(await readJson(rc.request));
    if (!parsed.success) return jsonResponse({ error: "Invalid verification session." }, 400);

    const found = await queryDb(rc.env, "SELECT * FROM otp_challenges WHERE id = ? AND purpose = 'register'", [parsed.data.challenge_id]);
    const row = found.rows[0];
    if (!row || row.consumed_at || row.verified_at) {
      return jsonResponse({ error: "This verification session has expired. Please start again." }, 400);
    }
    const otpCfg = await loadOtpConfig(rc.env);
    if (toNum(row.resend_count, 0) >= toNum(row.max_resends, otpCfg.maxResends)) {
      return jsonResponse({ error: "Maximum resend limit reached. Please start registration again." }, 429);
    }
    const lastSentMs = new Date(String(row.last_sent_at)).getTime();
    const elapsedSec = Math.floor((Date.now() - lastSentMs) / 1000);
    if (elapsedSec < otpCfg.resendCooldownSeconds) {
      const waitSec = otpCfg.resendCooldownSeconds - elapsedSec;
      return jsonResponse({ error: `Please wait ${waitSec} seconds before resending the code.`, retryAfterSeconds: waitSec }, 429);
    }

    const channel = String(row.channel) as OtpChannel;
    const identifier = String(row.identifier);
    const code = generateOtpCode();
    const codeHash = await hashOtpCodeWorker(code);
    const delivery = await deliverOtpEdge(channel, identifier, "register", code, otpCfg.ttlSeconds, otpCfg);
    if (!delivery.delivered) return jsonResponse({ error: delivery.error || "Could not resend verification code." }, 502);

    const now = nowIso();
    const expiresAt = new Date(Date.now() + otpCfg.ttlSeconds * 1000).toISOString();
    await queryDb(
      rc.env,
      `UPDATE otp_challenges SET code_hash = ?, attempts = 0, resend_count = resend_count + 1, last_sent_at = ?, expires_at = ?
       WHERE id = ? AND consumed_at IS NULL AND verified_at IS NULL`,
      [codeHash, now, expiresAt, parsed.data.challenge_id]
    );
    return jsonResponse({
      challengeId: parsed.data.challenge_id,
      channel,
      maskedIdentifier: maskIdentifier(channel, identifier),
      expiresInSeconds: otpCfg.ttlSeconds,
      resendCooldownSeconds: otpCfg.resendCooldownSeconds,
      message: "A new verification code has been sent.",
    });
  });

  router.post("/api/auth/register/verify-otp", async (rc: RouteContext) => {
    const ip = extractClientIp(rc.request);
    if (!checkRateLimit(`otp-verify:${ip}`, 30, 15 * 60 * 1000).allowed) {
      return jsonResponse({ error: "Too many verification attempts. Please try again later." }, 429);
    }
    const parsed = otpVerifySchema.safeParse(await readJson(rc.request));
    if (!parsed.success) return jsonResponse({ error: parsed.error.issues[0]?.message || "Invalid verification code." }, 400);

    const found = await queryDb(rc.env, "SELECT * FROM otp_challenges WHERE id = ? AND purpose = 'register'", [parsed.data.challenge_id]);
    const row = found.rows[0];
    if (!row || row.consumed_at || row.verified_at) return jsonResponse({ error: "Verification code is invalid or already used." }, 400);
    if (new Date(String(row.expires_at)).getTime() <= Date.now()) return jsonResponse({ error: "Verification code has expired. Please request a new code." }, 400);

    const attempts = toNum(row.attempts, 0);
    const maxAttempts = toNum(row.max_attempts, OTP_MAX_ATTEMPTS);
    if (attempts >= maxAttempts) return jsonResponse({ error: "Too many invalid attempts. Please start again." }, 429);

    const inc = await queryDb(
      rc.env,
      "UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = ? AND consumed_at IS NULL AND verified_at IS NULL AND attempts < max_attempts",
      [parsed.data.challenge_id]
    );
    if (inc.rowsAffected === 0) return jsonResponse({ error: "Verification attempt limit reached." }, 429);

    const isValid = await verifyOtpCodeCompat(parsed.data.otp, String(row.code_hash));
    if (!isValid) {
      const remaining = Math.max(0, maxAttempts - (attempts + 1));
      return jsonResponse({
        error: remaining > 0 ? `Incorrect verification code. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining.` : "Too many incorrect attempts. Please request a new code.",
        attemptsRemaining: remaining,
      }, 400);
    }

    const now = nowIso();
    const consume = await queryDb(
      rc.env,
      "UPDATE otp_challenges SET verified_at = ?, consumed_at = ? WHERE id = ? AND consumed_at IS NULL AND verified_at IS NULL",
      [now, now, parsed.data.challenge_id]
    );
    if (consume.rowsAffected === 0) return jsonResponse({ error: "Verification code was already used." }, 400);

    const channel = String(row.channel) as OtpChannel;
    const identifier = String(row.identifier);
    const dbEmail = channel === "email" ? identifier : makePhoneOnlyEmailPlaceholder(identifier);
    const dbPhone = channel === "phone" ? identifier : null;
    const userId = newId();
    await queryDb(
      rc.env,
      `INSERT INTO users (id, email, password_hash, salt, full_name, phone, phone_normalized, email_verified, phone_verified, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [userId, dbEmail, String(row.password_hash), String(row.password_salt), row.full_name ? String(row.full_name) : null, dbPhone, dbPhone, channel === "email" ? 1 : 0, channel === "phone" ? 1 : 0, now, now]
    );
    const adminEmail = readEnv(rc.env, "ADMIN_EMAIL").toLowerCase();
    const existingAdmin = await queryDb(rc.env, "SELECT COUNT(*) as cnt FROM user_roles WHERE role = 'admin'");
    const roleToAssign = toNum(existingAdmin.rows[0]?.cnt, 0) === 0 || (channel === "email" && adminEmail && identifier === adminEmail) ? "admin" : "user";
    await queryDb(rc.env, "INSERT OR IGNORE INTO user_roles (id, user_id, role, created_at) VALUES (?, ?, ?, ?)", [newId(), userId, roleToAssign, now]);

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
      // Equalize timing slightly on non-existent users
      await hashPasswordEdge(parsed.data.password);
      return jsonResponse({ error: "Invalid email/mobile number or password." }, 401);
    }

    const check = await verifyPasswordCompat(parsed.data.password, String(row.password_hash), String(row.salt));
    if (!check.valid) {
      return jsonResponse({ error: "Invalid email/mobile number or password." }, 401);
    }

    const userId = String(row.id);
    // Seamlessly upgrade legacy Node scrypt hashes to Web Crypto PBKDF2-SHA256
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

  router.post("/api/auth/forgot-password", () =>
    jsonResponse({ message: "Please use the Forgot Password OTP verification flow to reset your password." })
  );

  router.post("/api/auth/forgot-password/request-otp", async (rc: RouteContext) => {
    const ip = extractClientIp(rc.request);
    const ipLimit = checkRateLimit(`otp-reset-send:${ip}`, 20, 15 * 60 * 1000);
    if (!ipLimit.allowed) {
      return jsonResponse({ error: `Too many password reset requests. Please wait ${ipLimit.retryAfterSeconds} seconds and try again.` }, 429);
    }
    const parsed = forgotRequestSchema.safeParse(await readJson(rc.request));
    if (!parsed.success) return jsonResponse({ error: parsed.error.issues[0]?.message || "Enter your registered email or mobile number." }, 400);

    const normalized = normalizeIdentifier(parsed.data.identifier, parsed.data.channel);
    if (!normalized) {
      return jsonResponse({
        error: parsed.data.channel === "phone"
          ? "Please enter a valid mobile number (e.g. 017XXXXXXXX or +88017XXXXXXXX)."
          : parsed.data.channel === "email"
          ? "Please enter a valid email address."
          : "Please enter a valid email address or mobile number.",
      }, 400);
    }

    const { channel, value } = normalized;
    const otpCfg = await loadOtpConfig(rc.env);
    const lastSentMs = await findLastOtpSentAt(rc.env, value, "password_reset");
    const elapsedSec = Math.floor((Date.now() - lastSentMs) / 1000);
    if (lastSentMs > 0 && elapsedSec < otpCfg.resendCooldownSeconds) {
      const waitSec = otpCfg.resendCooldownSeconds - elapsedSec;
      return jsonResponse({ error: `Please wait ${waitSec} seconds before requesting another reset code.`, retryAfterSeconds: waitSec }, 429);
    }
    if ((await countRecentOtpSends(rc.env, value, "password_reset")) >= OTP_MAX_SENDS_PER_HOUR) {
      return jsonResponse({ error: "Too many reset codes requested. Please try again later." }, 429);
    }
    if (!(channel === "email" ? otpCfg.email.configured : otpCfg.sms.configured)) {
      return jsonResponse({
        error: channel === "email"
          ? "Email OTP delivery is not configured yet. Please configure it in Admin → OTP & Recovery Settings (or Worker Secrets)."
          : "SMS OTP delivery is not configured yet. Please configure it in Admin → OTP & Recovery Settings (or Worker Secrets).",
      }, 503);
    }

    const found = channel === "email"
      ? await queryDb(rc.env, "SELECT id FROM users WHERE email = ?", [value])
      : await queryDb(rc.env, "SELECT id FROM users WHERE phone_normalized = ?", [value]);
    const userRow = found.rows[0];
    const challengeId = newId();
    const now = nowIso();
    const expiresAt = new Date(Date.now() + otpCfg.ttlSeconds * 1000).toISOString();

    if (userRow) {
      const code = generateOtpCode();
      const codeHash = await hashOtpCodeWorker(code);
      const delivery = await deliverOtpEdge(channel, value, "password_reset", code, otpCfg.ttlSeconds, otpCfg);
      if (!delivery.delivered) return jsonResponse({ error: delivery.error || "Could not send reset code. Please try again." }, 502);
      await queryDb(rc.env, "UPDATE otp_challenges SET consumed_at = ? WHERE identifier = ? AND purpose = 'password_reset' AND consumed_at IS NULL", [now, value]);
      await queryDb(
        rc.env,
        `INSERT INTO otp_challenges (
          id, purpose, channel, identifier, user_id, code_hash,
          attempts, max_attempts, resend_count, max_resends, last_sent_at, expires_at, created_at
        ) VALUES (?, 'password_reset', ?, ?, ?, ?, 0, ?, 0, ?, ?, ?, ?)`,
        [challengeId, channel, value, String(userRow.id), codeHash, otpCfg.maxAttempts, otpCfg.maxResends, now, expiresAt, now]
      );
    } else {
      const decoyHash = await hashOtpCodeWorker(randomHex(24));
      await queryDb(
        rc.env,
        `INSERT INTO otp_challenges (
          id, purpose, channel, identifier, user_id, code_hash,
          attempts, max_attempts, resend_count, max_resends, last_sent_at, expires_at, created_at
        ) VALUES (?, 'password_reset', ?, ?, NULL, ?, 0, ?, 0, ?, ?, ?, ?)`,
        [challengeId, channel, value, decoyHash, otpCfg.maxAttempts, otpCfg.maxResends, now, expiresAt, now]
      );
    }

    return jsonResponse({
      challengeId,
      channel,
      maskedIdentifier: maskIdentifier(channel, value),
      expiresInSeconds: otpCfg.ttlSeconds,
      resendCooldownSeconds: otpCfg.resendCooldownSeconds,
      message: channel === "email"
        ? "If an account exists for that email address, a 6-digit reset code has been sent."
        : "If an account exists for that mobile number, a 6-digit reset code has been sent.",
    });
  });

  router.post("/api/auth/forgot-password/resend-otp", async (rc: RouteContext) => {
    const ip = extractClientIp(rc.request);
    if (!checkRateLimit(`otp-reset-send:${ip}`, 20, 15 * 60 * 1000).allowed) {
      return jsonResponse({ error: "Too many requests. Please wait a moment and try again." }, 429);
    }
    const parsed = otpResendSchema.safeParse(await readJson(rc.request));
    if (!parsed.success) return jsonResponse({ error: "Invalid verification session." }, 400);

    const found = await queryDb(rc.env, "SELECT * FROM otp_challenges WHERE id = ? AND purpose = 'password_reset'", [parsed.data.challenge_id]);
    const row = found.rows[0];
    if (!row || row.consumed_at || row.verified_at) return jsonResponse({ error: "This reset session has expired. Please start again." }, 400);

    const otpCfg = await loadOtpConfig(rc.env);
    if (toNum(row.resend_count, 0) >= toNum(row.max_resends, otpCfg.maxResends)) {
      return jsonResponse({ error: "Maximum resend limit reached. Please start again." }, 429);
    }
    const lastSentMs = new Date(String(row.last_sent_at)).getTime();
    const elapsedSec = Math.floor((Date.now() - lastSentMs) / 1000);
    if (elapsedSec < otpCfg.resendCooldownSeconds) {
      const waitSec = otpCfg.resendCooldownSeconds - elapsedSec;
      return jsonResponse({ error: `Please wait ${waitSec} seconds before resending the code.`, retryAfterSeconds: waitSec }, 429);
    }
    const channel = String(row.channel) as OtpChannel;
    const identifier = String(row.identifier);
    let nextCodeHash: string;
    if (row.user_id) {
      const code = generateOtpCode();
      nextCodeHash = await hashOtpCodeWorker(code);
      const delivery = await deliverOtpEdge(channel, identifier, "password_reset", code, otpCfg.ttlSeconds, otpCfg);
      if (!delivery.delivered) return jsonResponse({ error: delivery.error || "Could not resend reset code." }, 502);
    } else {
      nextCodeHash = await hashOtpCodeWorker(randomHex(24));
    }
    const now = nowIso();
    const expiresAt = new Date(Date.now() + otpCfg.ttlSeconds * 1000).toISOString();
    await queryDb(
      rc.env,
      `UPDATE otp_challenges SET code_hash = ?, attempts = 0, resend_count = resend_count + 1, last_sent_at = ?, expires_at = ?
       WHERE id = ? AND consumed_at IS NULL AND verified_at IS NULL`,
      [nextCodeHash, now, expiresAt, parsed.data.challenge_id]
    );
    return jsonResponse({
      challengeId: parsed.data.challenge_id,
      channel,
      maskedIdentifier: maskIdentifier(channel, identifier),
      expiresInSeconds: otpCfg.ttlSeconds,
      resendCooldownSeconds: otpCfg.resendCooldownSeconds,
      message: "If an account exists for that contact, a new reset code has been sent.",
    });
  });

  router.post("/api/auth/forgot-password/verify-otp", async (rc: RouteContext) => {
    const ip = extractClientIp(rc.request);
    if (!checkRateLimit(`otp-verify:${ip}`, 30, 15 * 60 * 1000).allowed) {
      return jsonResponse({ error: "Too many verification attempts. Please try again later." }, 429);
    }
    const parsed = otpVerifySchema.safeParse(await readJson(rc.request));
    if (!parsed.success) return jsonResponse({ error: parsed.error.issues[0]?.message || "Invalid verification code." }, 400);

    const found = await queryDb(rc.env, "SELECT * FROM otp_challenges WHERE id = ? AND purpose = 'password_reset'", [parsed.data.challenge_id]);
    const row = found.rows[0];
    if (!row || row.consumed_at || row.verified_at) return jsonResponse({ error: "Verification code is invalid or already used." }, 400);
    if (new Date(String(row.expires_at)).getTime() <= Date.now()) return jsonResponse({ error: "Verification code has expired. Please request a new code." }, 400);

    const attempts = toNum(row.attempts, 0);
    const maxAttempts = toNum(row.max_attempts, OTP_MAX_ATTEMPTS);
    if (attempts >= maxAttempts) return jsonResponse({ error: "Too many invalid attempts. Please request a new reset code." }, 429);

    const inc = await queryDb(
      rc.env,
      "UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = ? AND consumed_at IS NULL AND verified_at IS NULL AND attempts < max_attempts",
      [parsed.data.challenge_id]
    );
    if (inc.rowsAffected === 0) return jsonResponse({ error: "Verification attempt limit reached or code already used." }, 429);

    const isValid = Boolean(row.user_id) && (await verifyOtpCodeCompat(parsed.data.otp, String(row.code_hash)));
    if (!isValid) {
      const remaining = Math.max(0, maxAttempts - (attempts + 1));
      return jsonResponse({
        error: remaining > 0 ? `Incorrect verification code. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining.` : "Too many incorrect attempts. Please request a new reset code.",
        attemptsRemaining: remaining,
      }, 400);
    }
    const now = nowIso();
    const consume = await queryDb(
      rc.env,
      "UPDATE otp_challenges SET verified_at = ?, consumed_at = ? WHERE id = ? AND consumed_at IS NULL AND verified_at IS NULL",
      [now, now, parsed.data.challenge_id]
    );
    if (consume.rowsAffected === 0) return jsonResponse({ error: "Verification code was already used." }, 400);

    const resetToken = randomHex(32);
    const tokenHash = await sha256Hex(resetToken);
    const resetExpiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MINUTES * 60 * 1000).toISOString();
    await queryDb(rc.env, "DELETE FROM password_resets WHERE user_id = ?", [String(row.user_id)]);
    await queryDb(rc.env, "INSERT INTO password_resets (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)", [
      tokenHash,
      String(row.user_id),
      resetExpiresAt,
      now,
    ]);
    return jsonResponse({
      resetToken,
      expiresInMinutes: RESET_TOKEN_TTL_MINUTES,
      message: "Verification successful. You can now set a new password.",
    });
  });

  router.post("/api/auth/forgot-password/reset", async (rc: RouteContext) => {
    const parsed = resetWithTokenSchema.safeParse(await readJson(rc.request));
    if (!parsed.success) return jsonResponse({ error: parsed.error.issues[0]?.message || "Invalid reset request." }, 400);
    return consumeResetToken(rc.env, parsed.data.reset_token, parsed.data.password);
  });

  router.post("/api/auth/reset-password", async (rc: RouteContext) => {
    const body = await readJson(rc.request);
    const token = String(body?.token || body?.reset_token || "").trim();
    const newPassword = String(body?.password || "");
    if (!token || newPassword.length < 6 || newPassword.length > 128) {
      return jsonResponse({ error: "Valid reset token and password (min 6 characters) are required." }, 400);
    }
    return consumeResetToken(rc.env, token, newPassword);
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
        if (normalized) {
          const dup = await queryDb(rc.env, "SELECT id FROM users WHERE phone_normalized = ? AND id != ?", [normalized, user.id]);
          if (dup.rows.length > 0) return jsonResponse({ error: "This mobile number is already linked to another account." }, 409);
        }
      }
      nextPhoneNormalized = null;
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

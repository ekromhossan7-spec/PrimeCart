import "dotenv/config";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import express, { type Request, type Response } from "express";
import multer from "multer";
import { z } from "zod";
import {
  ensureSchema,
  query,
  newId,
  nowIso,
  parseJson,
  toBool,
  toNum,
  formatProduct,
  formatCategory,
  formatOrder,
  formatCoupon,
  formatReview,
  formatAbandoned,
  formatLandingPage,
} from "./src/server/db.ts";
import {
  attachAuth,
  requireAuth,
  requireAdminAccess,
  requirePermission,
  requireAnyPermission,
  hashPassword,
  verifyPassword,
  createSession,
  deleteSession,
  hashToken,
  getUserAccess,
  userHasPermission,
  type AuthRequest,
} from "./src/server/auth.ts";
import {
  PERMISSION_MODULES,
  sanitizePermissions,
  permissionGranted,
} from "./src/lib/permissions.ts";
import {
  HttpError,
  encryptSecret,
  decryptSecret,
  safeMaskEncrypted,
  isEncryptionConfigured,
  validateExternalBaseUrl,
} from "./src/server/crypto.ts";
import {
  DEFAULT_BASE_URLS,
  hydrateProvider,
  verifyProviderCredentials,
  dispatchOrdersToProvider,
  fetchTrackingStatus,
  type DecryptedProvider,
  type ProviderType,
} from "./src/server/deliveryProviders.ts";
import {
  attachChatWebSocket,
  broadcastChatMessage,
  broadcastRoomUpdate,
} from "./src/server/ws.ts";
import {
  OTP_TTL_SECONDS,
  OTP_RESEND_COOLDOWN_SECONDS,
  OTP_MAX_ATTEMPTS,
  OTP_MAX_RESENDS,
  OTP_MAX_SENDS_PER_HOUR,
  RESET_TOKEN_TTL_MINUTES,
  normalizeIdentifier,
  normalizePhone,
  maskIdentifier,
  makePhoneOnlyEmailPlaceholder,
  publicEmail,
  generateOtpCode,
  hashOtpCode,
  verifyOtpCode,
  extractClientIp,
  checkRateLimit,
  type OtpChannel,
} from "./src/server/otp.ts";
import { deliverOtp, getOtpDeliveryStatus } from "./src/server/otpDelivery.ts";
import {
  OTP_SETTINGS_KEY,
  buildMaskedOtpSettingsResponse,
  mergeOtpSettings,
  resolveOtpRuntimeConfig,
  type StoredOtpSettings,
} from "./src/server/otpConfig.ts";
import {
  getRawTrackingSettings,
  getPublicTrackingSettings,
  getAdminTrackingSettings,
  sendMetaCapiEvent,
  classifyTrafficSource,
  escapeHtmlServer,
  readPagePixelOverride,
} from "./src/server/metaCapi.ts";
import { slugifyLanding } from "./src/lib/landingPages.ts";

const PORT = Number(process.env.PORT || 3000);
const UPLOADS_DIR = path.resolve(process.cwd(), "data", "uploads");
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const ALLOWED_IMAGE_MIME = new Map<string, string>([
  ["image/jpeg", ".jpg"],
  ["image/jpg", ".jpg"],
  ["image/png", ".png"],
  ["image/webp", ".webp"],
  ["image/gif", ".gif"],
  ["image/avif", ".avif"],
]);

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = ALLOWED_IMAGE_MIME.get(file.mimetype) || ".png";
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage: uploadStorage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_IMAGE_MIME.has(file.mimetype)) cb(null, true);
    else cb(new Error("Only JPG, PNG, WebP, GIF, and AVIF images are allowed."));
  },
});

function safeSlug(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || `item-${crypto.randomBytes(3).toString("hex")}`;
}

async function getSettingValue<T>(key: string, fallback: T): Promise<T> {
  const res = await query("SELECT value FROM site_settings WHERE key = ?", [key]);
  const row = res.rows[0];
  if (!row) return fallback;
  return parseJson<T>(row.value, fallback);
}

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

// Per-user throttle for incorrect current-password attempts (5 attempts per 15 minutes)
const CHANGE_PW_MAX_ATTEMPTS = 5;
const CHANGE_PW_WINDOW_MS = 15 * 60 * 1000;
const changePasswordAttempts = new Map<string, { count: number; resetAt: number }>();

// Precomputed dummy scrypt hash to equalize login timing on non-existent accounts
const DUMMY_PASSWORD_CRED = hashPassword(crypto.randomBytes(24).toString("hex"));

const orderItemSchema = z.object({
  id: z.string().optional(),
  product_id: z.string().optional(),
  name: z.string().min(1).max(200),
  slug: z.string().optional(),
  price: z.number().nonnegative(),
  quantity: z.number().int().positive().max(999),
  image: z.string().optional().nullable(),
  color: z.string().optional().nullable(),
  size: z.string().optional().nullable(),
});

const createOrderSchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().min(6).max(30),
  email: z.string().email().optional().or(z.literal("")).nullable(),
  address: z.string().trim().min(3).max(400),
  city: z.string().trim().max(80).optional().default("Dhaka"),
  area: z.string().trim().max(80).optional().default("inside_dhaka"),
  notes: z.string().max(500).optional().default(""),
  coupon_code: z.string().max(60).optional().nullable(),
  session_id: z.string().max(120).optional().nullable(),
  landing_page_id: z.string().max(120).optional().nullable(),
  visitor_id: z.string().max(120).optional().nullable(),
  utm_source: z.string().max(120).optional().nullable(),
  utm_medium: z.string().max(120).optional().nullable(),
  utm_campaign: z.string().max(160).optional().nullable(),
  utm_content: z.string().max(160).optional().nullable(),
  referrer: z.string().max(500).optional().nullable(),
  fbclid: z.string().max(250).optional().nullable(),
  gclid: z.string().max(250).optional().nullable(),
  event_id: z.string().max(120).optional().nullable(),
  fbp: z.string().max(200).optional().nullable(),
  fbc: z.string().max(200).optional().nullable(),
  event_source_url: z.string().max(500).optional().nullable(),
  items: z.array(orderItemSchema).min(1),
});

function computeDiscount(
  coupon: ReturnType<typeof formatCoupon>,
  items: Array<{ id?: string; product_id?: string; price: number; quantity: number }>,
  subtotal: number
): number {
  if (!coupon.active) return 0;
  if (coupon.min_order_amount && subtotal < coupon.min_order_amount) return 0;
  if (coupon.max_uses && coupon.used_count >= coupon.max_uses) return 0;
  const now = Date.now();
  if (coupon.starts_at && new Date(coupon.starts_at).getTime() > now) return 0;
  if (coupon.expires_at && new Date(coupon.expires_at).getTime() < now) return 0;

  let eligibleTotal = subtotal;
  if (coupon.applies_to === "specific" && coupon.product_ids.length > 0) {
    eligibleTotal = items
      .filter((item) => coupon.product_ids.includes(String(item.product_id || item.id || "")))
      .reduce((sum, item) => sum + item.price * item.quantity, 0);
    if (eligibleTotal <= 0) return 0;
  }

  if (coupon.discount_type === "percentage") {
    return Math.min(eligibleTotal, Math.round((eligibleTotal * coupon.discount_value) / 100));
  }
  return Math.min(eligibleTotal, Math.round(coupon.discount_value));
}

async function startServer() {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "2mb" }));
  app.use("/uploads", express.static(UPLOADS_DIR, { dotfiles: "deny", index: false }));
  app.use(attachAuth);

  // ==================== AUTH ROUTES ====================

  async function pruneExpiredAuthRows() {
    const now = nowIso();
    try {
      await query("DELETE FROM otp_challenges WHERE expires_at < ? AND consumed_at IS NULL", [
        new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
      ]);
      await query("DELETE FROM password_resets WHERE expires_at < ?", [now]);
    } catch {
      // non-fatal background cleanup
    }
  }

  async function countRecentOtpSends(identifier: string, purpose: "register" | "password_reset"): Promise<number> {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const res = await query(
      "SELECT COUNT(*) as cnt FROM otp_challenges WHERE identifier = ? AND purpose = ? AND created_at >= ?",
      [identifier, purpose, oneHourAgo]
    );
    return toNum(res.rows[0]?.cnt, 0);
  }

  async function findLastOtpSentAt(identifier: string, purpose: "register" | "password_reset"): Promise<number> {
    const res = await query(
      "SELECT last_sent_at FROM otp_challenges WHERE identifier = ? AND purpose = ? ORDER BY last_sent_at DESC LIMIT 1",
      [identifier, purpose]
    );
    const val = res.rows[0]?.last_sent_at;
    return val ? new Date(String(val)).getTime() : 0;
  }

  function formatAuthUserPayload(
    row: Record<string, unknown>,
    access: Awaited<ReturnType<typeof getUserAccess>>
  ) {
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

  async function loadStoredOtpSettings(): Promise<StoredOtpSettings> {
    return getSettingValue<StoredOtpSettings>(OTP_SETTINGS_KEY, {});
  }

  async function loadOtpConfig() {
    return resolveOtpRuntimeConfig(await loadStoredOtpSettings());
  }

  app.get("/api/auth/setup-status", async (_req: Request, res: Response) => {
    try {
      const [r, otpCfg] = await Promise.all([
        query("SELECT COUNT(*) as cnt FROM user_roles WHERE role = 'admin'"),
        loadOtpConfig(),
      ]);
      const count = toNum(r.rows[0]?.cnt, 0);
      res.json({ hasAdmin: count > 0, delivery: getOtpDeliveryStatus(otpCfg) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Failed to check setup status." });
    }
  });

  // Disabled direct unverified registration so OTP verification cannot be bypassed
  app.post("/api/auth/register", (_req: Request, res: Response) => {
    res.status(400).json({
      error: "OTP verification is required to complete registration. Please request a verification code first.",
    });
  });

  app.post("/api/auth/register/request-otp", async (req: Request, res: Response) => {
    try {
      const ip = extractClientIp(req.headers, req.ip);
      const ipLimit = checkRateLimit(`otp-send:${ip}`, 20, 15 * 60 * 1000);
      if (!ipLimit.allowed) {
        res.status(429).json({
          error: `Too many verification requests. Please wait ${ipLimit.retryAfterSeconds} seconds and try again.`,
        });
        return;
      }

      const parsed = registerOtpRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid registration details." });
        return;
      }

      const normalized = normalizeIdentifier(parsed.data.identifier, parsed.data.channel);
      if (!normalized) {
        res.status(400).json({
          error:
            parsed.data.channel === "phone"
              ? "Please enter a valid mobile number (e.g. 017XXXXXXXX or +88017XXXXXXXX)."
              : parsed.data.channel === "email"
              ? "Please enter a valid email address."
              : "Please enter a valid email address or mobile number.",
        });
        return;
      }

      const { channel, value } = normalized;
      const existing =
        channel === "email"
          ? await query("SELECT id FROM users WHERE email = ?", [value])
          : await query("SELECT id FROM users WHERE phone_normalized = ?", [value]);
      if (existing.rows.length > 0) {
        res.status(409).json({
          error:
            channel === "email"
              ? "An account with this email address already exists."
              : "An account with this mobile number already exists.",
        });
        return;
      }

      // Enforce per-identifier cooldown & hourly cap
      const otpCfg = await loadOtpConfig();
      const lastSentMs = await findLastOtpSentAt(value, "register");
      const elapsedSec = Math.floor((Date.now() - lastSentMs) / 1000);
      if (lastSentMs > 0 && elapsedSec < otpCfg.resendCooldownSeconds) {
        const waitSec = otpCfg.resendCooldownSeconds - elapsedSec;
        res.status(429).json({
          error: `Please wait ${waitSec} seconds before requesting another verification code.`,
          retryAfterSeconds: waitSec,
        });
        return;
      }
      const recentCount = await countRecentOtpSends(value, "register");
      if (recentCount >= OTP_MAX_SENDS_PER_HOUR) {
        res.status(429).json({
          error: "Too many verification codes requested for this contact. Please try again later.",
        });
        return;
      }

      // Verify delivery channel is configured before creating challenge
      const deliveryStatus = getOtpDeliveryStatus(otpCfg);
      if (!deliveryStatus[channel]) {
        res.status(503).json({
          error:
            channel === "email"
              ? "Email verification is not configured yet. Please configure it in Admin → OTP & Recovery Settings (or server Secrets)."
              : "SMS verification is not configured yet. Please configure it in Admin → OTP & Recovery Settings (or server Secrets).",
        });
        return;
      }

      const code = generateOtpCode();
      const codeHash = hashOtpCode(code);
      const { hash: passwordHash, salt: passwordSalt } = hashPassword(parsed.data.password);
      const challengeId = newId();
      const now = nowIso();
      const expiresAt = new Date(Date.now() + otpCfg.ttlSeconds * 1000).toISOString();

      const delivery = await deliverOtp(channel, value, "register", code, otpCfg.ttlSeconds, otpCfg);
      if (!delivery.delivered) {
        res.status(502).json({ error: delivery.error || "Could not send verification code. Please try again." });
        return;
      }

      // Invalidate any prior unconsumed registration OTPs for the same identifier
      await query(
        "UPDATE otp_challenges SET consumed_at = ? WHERE identifier = ? AND purpose = 'register' AND consumed_at IS NULL",
        [now, value]
      );

      await query(
        `INSERT INTO otp_challenges (
          id, purpose, channel, identifier, user_id, full_name, password_hash, password_salt,
          code_hash, attempts, max_attempts, resend_count, max_resends, last_sent_at, expires_at, created_at
        ) VALUES (?, 'register', ?, ?, NULL, ?, ?, ?, ?, 0, ?, 0, ?, ?, ?, ?)`,
        [
          challengeId,
          channel,
          value,
          parsed.data.full_name,
          passwordHash,
          passwordSalt,
          codeHash,
          otpCfg.maxAttempts,
          otpCfg.maxResends,
          now,
          expiresAt,
          now,
        ]
      );

      void pruneExpiredAuthRows();

      res.status(200).json({
        challengeId,
        channel,
        maskedIdentifier: maskIdentifier(channel, value),
        expiresInSeconds: otpCfg.ttlSeconds,
        resendCooldownSeconds: otpCfg.resendCooldownSeconds,
        message:
          channel === "email"
            ? "A 6-digit verification code has been sent to your email."
            : "A 6-digit verification code has been sent to your mobile number.",
      });
    } catch (err) {
      console.error("Register OTP request error:", err);
      res.status(500).json({ error: "Could not start account verification." });
    }
  });

  app.post("/api/auth/register/resend-otp", async (req: Request, res: Response) => {
    try {
      const ip = extractClientIp(req.headers, req.ip);
      const ipLimit = checkRateLimit(`otp-send:${ip}`, 20, 15 * 60 * 1000);
      if (!ipLimit.allowed) {
        res.status(429).json({
          error: `Too many requests. Please wait ${ipLimit.retryAfterSeconds} seconds and try again.`,
        });
        return;
      }

      const parsed = otpResendSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid verification session." });
        return;
      }

      const found = await query(
        "SELECT * FROM otp_challenges WHERE id = ? AND purpose = 'register'",
        [parsed.data.challenge_id]
      );
      const row = found.rows[0];
      if (!row || row.consumed_at || row.verified_at) {
        res.status(400).json({ error: "This verification session has expired. Please start registration again." });
        return;
      }

      const otpCfg = await loadOtpConfig();
      const resendCount = toNum(row.resend_count, 0);
      const maxResends = toNum(row.max_resends, otpCfg.maxResends);
      if (resendCount >= maxResends) {
        res.status(429).json({ error: "Maximum resend limit reached. Please start registration again." });
        return;
      }

      const lastSentMs = new Date(String(row.last_sent_at)).getTime();
      const elapsedSec = Math.floor((Date.now() - lastSentMs) / 1000);
      if (elapsedSec < otpCfg.resendCooldownSeconds) {
        const waitSec = otpCfg.resendCooldownSeconds - elapsedSec;
        res.status(429).json({
          error: `Please wait ${waitSec} seconds before resending the code.`,
          retryAfterSeconds: waitSec,
        });
        return;
      }

      const channel = String(row.channel) as OtpChannel;
      const identifier = String(row.identifier);
      const code = generateOtpCode();
      const codeHash = hashOtpCode(code);
      const now = nowIso();
      const expiresAt = new Date(Date.now() + otpCfg.ttlSeconds * 1000).toISOString();

      const delivery = await deliverOtp(channel, identifier, "register", code, otpCfg.ttlSeconds, otpCfg);
      if (!delivery.delivered) {
        res.status(502).json({ error: delivery.error || "Could not resend verification code." });
        return;
      }

      await query(
        `UPDATE otp_challenges
         SET code_hash = ?, attempts = 0, resend_count = resend_count + 1, last_sent_at = ?, expires_at = ?
         WHERE id = ? AND consumed_at IS NULL AND verified_at IS NULL`,
        [codeHash, now, expiresAt, parsed.data.challenge_id]
      );

      res.json({
        challengeId: parsed.data.challenge_id,
        channel,
        maskedIdentifier: maskIdentifier(channel, identifier),
        expiresInSeconds: otpCfg.ttlSeconds,
        resendCooldownSeconds: otpCfg.resendCooldownSeconds,
        message: "A new verification code has been sent.",
      });
    } catch (err) {
      console.error("Register OTP resend error:", err);
      res.status(500).json({ error: "Could not resend verification code." });
    }
  });

  app.post("/api/auth/register/verify-otp", async (req: Request, res: Response) => {
    try {
      const ip = extractClientIp(req.headers, req.ip);
      const ipLimit = checkRateLimit(`otp-verify:${ip}`, 30, 15 * 60 * 1000);
      if (!ipLimit.allowed) {
        res.status(429).json({ error: "Too many verification attempts. Please try again later." });
        return;
      }

      const parsed = otpVerifySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid verification code." });
        return;
      }

      const found = await query(
        "SELECT * FROM otp_challenges WHERE id = ? AND purpose = 'register'",
        [parsed.data.challenge_id]
      );
      const row = found.rows[0];
      if (!row || row.consumed_at || row.verified_at) {
        res.status(400).json({ error: "Verification code is invalid or already used. Please request a new one." });
        return;
      }

      if (new Date(String(row.expires_at)).getTime() <= Date.now()) {
        res.status(400).json({ error: "Verification code has expired. Please request a new code." });
        return;
      }

      const attempts = toNum(row.attempts, 0);
      const maxAttempts = toNum(row.max_attempts, OTP_MAX_ATTEMPTS);
      if (attempts >= maxAttempts) {
        res.status(429).json({ error: "Too many invalid attempts. Please start registration again." });
        return;
      }

      // Increment attempt counter before comparing to prevent parallel brute-force races
      const incRes = await query(
        `UPDATE otp_challenges SET attempts = attempts + 1
         WHERE id = ? AND consumed_at IS NULL AND verified_at IS NULL AND attempts < max_attempts`,
        [parsed.data.challenge_id]
      );
      if (incRes.rowsAffected === 0) {
        res.status(429).json({ error: "Verification attempt limit reached or code already used." });
        return;
      }

      const isValid = verifyOtpCode(parsed.data.otp, String(row.code_hash));
      if (!isValid) {
        const remaining = Math.max(0, maxAttempts - (attempts + 1));
        res.status(400).json({
          error:
            remaining > 0
              ? `Incorrect verification code. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining.`
              : "Too many incorrect attempts. Please request a new verification code.",
          attemptsRemaining: remaining,
        });
        return;
      }

      const now = nowIso();
      // Atomically mark OTP single-use consumed
      const consumeRes = await query(
        `UPDATE otp_challenges SET verified_at = ?, consumed_at = ?
         WHERE id = ? AND consumed_at IS NULL AND verified_at IS NULL`,
        [now, now, parsed.data.challenge_id]
      );
      if (consumeRes.rowsAffected === 0) {
        res.status(400).json({ error: "Verification code was already used." });
        return;
      }

      const channel = String(row.channel) as OtpChannel;
      const identifier = String(row.identifier);
      const fullName = String(row.full_name || "Customer");
      const passwordHash = String(row.password_hash || "");
      const passwordSalt = String(row.password_salt || "");

      if (!passwordHash || !passwordSalt) {
        res.status(400).json({ error: "Registration session is incomplete. Please register again." });
        return;
      }

      // Double-check uniqueness right before inserting
      const dup =
        channel === "email"
          ? await query("SELECT id FROM users WHERE email = ?", [identifier])
          : await query("SELECT id FROM users WHERE phone_normalized = ?", [identifier]);
      if (dup.rows.length > 0) {
        res.status(409).json({
          error:
            channel === "email"
              ? "An account with this email address already exists."
              : "An account with this mobile number already exists.",
        });
        return;
      }

      const userId = newId();
      const dbEmail = channel === "email" ? identifier : makePhoneOnlyEmailPlaceholder(identifier);
      const dbPhone = channel === "phone" ? identifier : null;
      const dbPhoneNormalized = channel === "phone" ? identifier : null;
      const emailVerified = channel === "email" ? 1 : 0;
      const phoneVerified = channel === "phone" ? 1 : 0;

      await query(
        `INSERT INTO users (
          id, email, password_hash, salt, full_name, phone, phone_normalized,
          email_verified, phone_verified, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          userId,
          dbEmail,
          passwordHash,
          passwordSalt,
          fullName,
          dbPhone,
          dbPhoneNormalized,
          emailVerified,
          phoneVerified,
          now,
          now,
        ]
      );

      // Grant admin role ONLY if matching verified ADMIN_EMAIL or if no admin exists yet
      const configuredAdmin = process.env.ADMIN_EMAIL?.trim().toLowerCase();
      const adminCountRes = await query("SELECT COUNT(*) as cnt FROM user_roles WHERE role = 'admin'");
      const hasAdmin = toNum(adminCountRes.rows[0]?.cnt, 0) > 0;
      const shouldBeAdmin = (channel === "email" && configuredAdmin && identifier === configuredAdmin) || !hasAdmin;

      await query(
        "INSERT OR IGNORE INTO user_roles (id, user_id, role, created_at) VALUES (?, ?, ?, ?)",
        [newId(), userId, shouldBeAdmin ? "admin" : "user", now]
      );

      const session = await createSession(userId);
      const access = await getUserAccess(userId);
      res.status(201).json({
        token: session.token,
        expiresAt: session.expiresAt,
        user: {
          id: userId,
          email: channel === "email" ? identifier : null,
          full_name: fullName,
          phone: dbPhone,
          avatar_url: null,
          email_verified: emailVerified === 1,
          phone_verified: phoneVerified === 1,
          ...access,
        },
      });
    } catch (err) {
      const msg = String(err instanceof Error ? err.cause || err.message : err).toLowerCase();
      if (msg.includes("unique")) {
        res.status(409).json({ error: "An account with this email or mobile number already exists." });
        return;
      }
      console.error("Register OTP verify error:", err);
      res.status(500).json({ error: "Could not complete registration." });
    }
  });

  app.post("/api/auth/login", async (req: Request, res: Response) => {
    try {
      const ip = extractClientIp(req.headers, req.ip);
      const ipLimit = checkRateLimit(`login:${ip}`, 25, 15 * 60 * 1000);
      if (!ipLimit.allowed) {
        res.status(429).json({ error: "Too many sign-in attempts. Please wait a few minutes and try again." });
        return;
      }

      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Please enter your email or mobile number and password." });
        return;
      }
      const rawIdentifier = (parsed.data.identifier || parsed.data.email || "").trim();
      const normalized = normalizeIdentifier(rawIdentifier);
      if (!normalized) {
        res.status(400).json({ error: "Please enter a valid email address or mobile number." });
        return;
      }

      const found =
        normalized.channel === "email"
          ? await query("SELECT * FROM users WHERE email = ?", [normalized.value])
          : await query("SELECT * FROM users WHERE phone_normalized = ?", [normalized.value]);
      const row = found.rows[0];
      const passwordOk = row
        ? verifyPassword(parsed.data.password, String(row.password_hash), String(row.salt))
        : (verifyPassword(parsed.data.password, DUMMY_PASSWORD_CRED.hash, DUMMY_PASSWORD_CRED.salt), false);

      if (!row || !passwordOk) {
        res.status(401).json({ error: "Invalid email/mobile number or password." });
        return;
      }
      const userId = String(row.id);
      const session = await createSession(userId);
      const access = await getUserAccess(userId);
      res.json({
        token: session.token,
        expiresAt: session.expiresAt,
        user: formatAuthUserPayload(row as Record<string, unknown>, access),
      });
    } catch (err) {
      console.error("Login error:", err);
      res.status(500).json({ error: "Could not sign in." });
    }
  });

  app.post("/api/auth/logout", async (req: AuthRequest, res: Response) => {
    try {
      if (req.sessionToken) {
        await deleteSession(req.sessionToken);
      }
      res.json({ ok: true });
    } catch {
      res.json({ ok: true });
    }
  });

  app.get("/api/auth/me", async (req: AuthRequest, res: Response) => {
    res.json({ user: req.authUser || null });
  });

  // Legacy endpoint kept safe (does not reveal accounts or bypass OTP)
  app.post("/api/auth/forgot-password", async (_req: Request, res: Response) => {
    res.json({
      message: "Please use the Forgot Password OTP verification flow to reset your password.",
    });
  });

  app.post("/api/auth/forgot-password/request-otp", async (req: Request, res: Response) => {
    try {
      const ip = extractClientIp(req.headers, req.ip);
      const ipLimit = checkRateLimit(`otp-reset-send:${ip}`, 20, 15 * 60 * 1000);
      if (!ipLimit.allowed) {
        res.status(429).json({
          error: `Too many password reset requests. Please wait ${ipLimit.retryAfterSeconds} seconds and try again.`,
        });
        return;
      }

      const parsed = forgotRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Enter your registered email or mobile number." });
        return;
      }

      const normalized = normalizeIdentifier(parsed.data.identifier, parsed.data.channel);
      if (!normalized) {
        res.status(400).json({
          error:
            parsed.data.channel === "phone"
              ? "Please enter a valid mobile number (e.g. 017XXXXXXXX or +88017XXXXXXXX)."
              : parsed.data.channel === "email"
              ? "Please enter a valid email address."
              : "Please enter a valid email address or mobile number.",
        });
        return;
      }

      const { channel, value } = normalized;

      const otpCfg = await loadOtpConfig();
      const lastSentMs = await findLastOtpSentAt(value, "password_reset");
      const elapsedSec = Math.floor((Date.now() - lastSentMs) / 1000);
      if (lastSentMs > 0 && elapsedSec < otpCfg.resendCooldownSeconds) {
        const waitSec = otpCfg.resendCooldownSeconds - elapsedSec;
        res.status(429).json({
          error: `Please wait ${waitSec} seconds before requesting another reset code.`,
          retryAfterSeconds: waitSec,
        });
        return;
      }

      const recentCount = await countRecentOtpSends(value, "password_reset");
      if (recentCount >= OTP_MAX_SENDS_PER_HOUR) {
        res.status(429).json({
          error: "Too many reset codes requested. Please try again later.",
        });
        return;
      }

      const deliveryStatus = getOtpDeliveryStatus(otpCfg);
      if (!deliveryStatus[channel]) {
        res.status(503).json({
          error:
            channel === "email"
              ? "Email OTP delivery is not configured yet. Please configure it in Admin → OTP & Recovery Settings (or server Secrets)."
              : "SMS OTP delivery is not configured yet. Please configure it in Admin → OTP & Recovery Settings (or server Secrets).",
        });
        return;
      }

      const found =
        channel === "email"
          ? await query("SELECT id FROM users WHERE email = ?", [value])
          : await query("SELECT id FROM users WHERE phone_normalized = ?", [value]);
      const userRow = found.rows[0];

      const challengeId = newId();
      const now = nowIso();
      const expiresAt = new Date(Date.now() + otpCfg.ttlSeconds * 1000).toISOString();

      if (userRow) {
        const code = generateOtpCode();
        const codeHash = hashOtpCode(code);
        const delivery = await deliverOtp(channel, value, "password_reset", code, otpCfg.ttlSeconds, otpCfg);
        if (!delivery.delivered) {
          res.status(502).json({ error: delivery.error || "Could not send reset code. Please try again." });
          return;
        }
        await query(
          "UPDATE otp_challenges SET consumed_at = ? WHERE identifier = ? AND purpose = 'password_reset' AND consumed_at IS NULL",
          [now, value]
        );
        await query(
          `INSERT INTO otp_challenges (
            id, purpose, channel, identifier, user_id, code_hash,
            attempts, max_attempts, resend_count, max_resends, last_sent_at, expires_at, created_at
          ) VALUES (?, 'password_reset', ?, ?, ?, ?, 0, ?, 0, ?, ?, ?, ?)`,
          [
            challengeId,
            channel,
            value,
            String(userRow.id),
            codeHash,
            otpCfg.maxAttempts,
            otpCfg.maxResends,
            now,
            expiresAt,
            now,
          ]
        );
      } else {
        // Insert an unmatchable decoy challenge so non-existent accounts return the exact same response shape (anti-enumeration)
        const decoyHash = hashOtpCode(crypto.randomBytes(24).toString("hex"));
        await query(
          `INSERT INTO otp_challenges (
            id, purpose, channel, identifier, user_id, code_hash,
            attempts, max_attempts, resend_count, max_resends, last_sent_at, expires_at, created_at
          ) VALUES (?, 'password_reset', ?, ?, NULL, ?, 0, ?, 0, ?, ?, ?, ?)`,
          [
            challengeId,
            channel,
            value,
            decoyHash,
            otpCfg.maxAttempts,
            otpCfg.maxResends,
            now,
            expiresAt,
            now,
          ]
        );
      }

      void pruneExpiredAuthRows();

      res.json({
        challengeId,
        channel,
        maskedIdentifier: maskIdentifier(channel, value),
        expiresInSeconds: otpCfg.ttlSeconds,
        resendCooldownSeconds: otpCfg.resendCooldownSeconds,
        message:
          channel === "email"
            ? "If an account exists for that email address, a 6-digit reset code has been sent."
            : "If an account exists for that mobile number, a 6-digit reset code has been sent.",
      });
    } catch (err) {
      console.error("Forgot password OTP request error:", err);
      res.status(500).json({ error: "Could not process password reset request." });
    }
  });

  app.post("/api/auth/forgot-password/resend-otp", async (req: Request, res: Response) => {
    try {
      const ip = extractClientIp(req.headers, req.ip);
      const ipLimit = checkRateLimit(`otp-reset-send:${ip}`, 20, 15 * 60 * 1000);
      if (!ipLimit.allowed) {
        res.status(429).json({
          error: `Too many requests. Please wait ${ipLimit.retryAfterSeconds} seconds and try again.`,
        });
        return;
      }

      const parsed = otpResendSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid verification session." });
        return;
      }

      const found = await query(
        "SELECT * FROM otp_challenges WHERE id = ? AND purpose = 'password_reset'",
        [parsed.data.challenge_id]
      );
      const row = found.rows[0];
      if (!row || row.consumed_at || row.verified_at) {
        res.status(400).json({ error: "This reset session has expired. Please start again." });
        return;
      }

      const otpCfg = await loadOtpConfig();
      const resendCount = toNum(row.resend_count, 0);
      const maxResends = toNum(row.max_resends, otpCfg.maxResends);
      if (resendCount >= maxResends) {
        res.status(429).json({ error: "Maximum resend limit reached. Please start again." });
        return;
      }

      const lastSentMs = new Date(String(row.last_sent_at)).getTime();
      const elapsedSec = Math.floor((Date.now() - lastSentMs) / 1000);
      if (elapsedSec < otpCfg.resendCooldownSeconds) {
        const waitSec = otpCfg.resendCooldownSeconds - elapsedSec;
        res.status(429).json({
          error: `Please wait ${waitSec} seconds before resending the code.`,
          retryAfterSeconds: waitSec,
        });
        return;
      }

      const channel = String(row.channel) as OtpChannel;
      const identifier = String(row.identifier);
      const now = nowIso();
      const expiresAt = new Date(Date.now() + otpCfg.ttlSeconds * 1000).toISOString();

      let nextCodeHash: string;
      if (row.user_id) {
        const code = generateOtpCode();
        nextCodeHash = hashOtpCode(code);
        const delivery = await deliverOtp(channel, identifier, "password_reset", code, otpCfg.ttlSeconds, otpCfg);
        if (!delivery.delivered) {
          res.status(502).json({ error: delivery.error || "Could not resend reset code." });
          return;
        }
      } else {
        nextCodeHash = hashOtpCode(crypto.randomBytes(24).toString("hex"));
      }

      await query(
        `UPDATE otp_challenges
         SET code_hash = ?, attempts = 0, resend_count = resend_count + 1, last_sent_at = ?, expires_at = ?
         WHERE id = ? AND consumed_at IS NULL AND verified_at IS NULL`,
        [nextCodeHash, now, expiresAt, parsed.data.challenge_id]
      );

      res.json({
        challengeId: parsed.data.challenge_id,
        channel,
        maskedIdentifier: maskIdentifier(channel, identifier),
        expiresInSeconds: otpCfg.ttlSeconds,
        resendCooldownSeconds: otpCfg.resendCooldownSeconds,
        message: "If an account exists for that contact, a new reset code has been sent.",
      });
    } catch (err) {
      console.error("Forgot password OTP resend error:", err);
      res.status(500).json({ error: "Could not resend reset code." });
    }
  });

  app.post("/api/auth/forgot-password/verify-otp", async (req: Request, res: Response) => {
    try {
      const ip = extractClientIp(req.headers, req.ip);
      const ipLimit = checkRateLimit(`otp-verify:${ip}`, 30, 15 * 60 * 1000);
      if (!ipLimit.allowed) {
        res.status(429).json({ error: "Too many verification attempts. Please try again later." });
        return;
      }

      const parsed = otpVerifySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid verification code." });
        return;
      }

      const found = await query(
        "SELECT * FROM otp_challenges WHERE id = ? AND purpose = 'password_reset'",
        [parsed.data.challenge_id]
      );
      const row = found.rows[0];
      if (!row || row.consumed_at || row.verified_at) {
        res.status(400).json({ error: "Verification code is invalid or already used." });
        return;
      }

      if (new Date(String(row.expires_at)).getTime() <= Date.now()) {
        res.status(400).json({ error: "Verification code has expired. Please request a new code." });
        return;
      }

      const attempts = toNum(row.attempts, 0);
      const maxAttempts = toNum(row.max_attempts, OTP_MAX_ATTEMPTS);
      if (attempts >= maxAttempts) {
        res.status(429).json({ error: "Too many invalid attempts. Please request a new reset code." });
        return;
      }

      const incRes = await query(
        `UPDATE otp_challenges SET attempts = attempts + 1
         WHERE id = ? AND consumed_at IS NULL AND verified_at IS NULL AND attempts < max_attempts`,
        [parsed.data.challenge_id]
      );
      if (incRes.rowsAffected === 0) {
        res.status(429).json({ error: "Verification attempt limit reached or code already used." });
        return;
      }

      const isValid = Boolean(row.user_id) && verifyOtpCode(parsed.data.otp, String(row.code_hash));
      if (!isValid) {
        const remaining = Math.max(0, maxAttempts - (attempts + 1));
        res.status(400).json({
          error:
            remaining > 0
              ? `Incorrect verification code. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining.`
              : "Too many incorrect attempts. Please request a new reset code.",
          attemptsRemaining: remaining,
        });
        return;
      }

      const now = nowIso();
      const consumeRes = await query(
        `UPDATE otp_challenges SET verified_at = ?, consumed_at = ?
         WHERE id = ? AND consumed_at IS NULL AND verified_at IS NULL`,
        [now, now, parsed.data.challenge_id]
      );
      if (consumeRes.rowsAffected === 0) {
        res.status(400).json({ error: "Verification code was already used." });
        return;
      }

      // Issue a single-use short-lived reset token for setting the new password
      const resetToken = crypto.randomBytes(32).toString("hex");
      const tokenHash = hashToken(resetToken);
      const resetExpiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MINUTES * 60 * 1000).toISOString();
      await query("DELETE FROM password_resets WHERE user_id = ?", [String(row.user_id)]);
      await query(
        "INSERT INTO password_resets (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
        [tokenHash, String(row.user_id), resetExpiresAt, now]
      );

      res.json({
        resetToken,
        expiresInMinutes: RESET_TOKEN_TTL_MINUTES,
        message: "Verification successful. You can now set a new password.",
      });
    } catch (err) {
      console.error("Forgot password OTP verify error:", err);
      res.status(500).json({ error: "Could not verify reset code." });
    }
  });

  async function consumeResetTokenAndChangePassword(rawToken: string, newPassword: string, res: Response) {
    const tokenHash = hashToken(rawToken);
    const found = await query("SELECT * FROM password_resets WHERE token_hash = ?", [tokenHash]);
    const row = found.rows[0];
    if (!row || new Date(String(row.expires_at)).getTime() <= Date.now()) {
      if (row) await query("DELETE FROM password_resets WHERE token_hash = ?", [tokenHash]);
      res.status(400).json({ error: "Reset session is invalid or expired. Please verify with a new OTP." });
      return;
    }
    // Atomically delete token first so it can never be replayed concurrently
    const delRes = await query("DELETE FROM password_resets WHERE token_hash = ?", [tokenHash]);
    if (delRes.rowsAffected === 0) {
      res.status(400).json({ error: "Reset session was already used." });
      return;
    }
    const { hash, salt } = hashPassword(newPassword);
    await query(
      "UPDATE users SET password_hash = ?, salt = ?, updated_at = ? WHERE id = ?",
      [hash, salt, nowIso(), String(row.user_id)]
    );
    // Revoke all existing sessions so any unauthorized device is signed out immediately
    await query("DELETE FROM sessions WHERE user_id = ?", [String(row.user_id)]);
    res.json({ ok: true, message: "Password updated successfully. Please sign in with your new password." });
  }

  app.post("/api/auth/forgot-password/reset", async (req: Request, res: Response) => {
    try {
      const parsed = resetWithTokenSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid reset request." });
        return;
      }
      await consumeResetTokenAndChangePassword(parsed.data.reset_token, parsed.data.password, res);
    } catch (err) {
      console.error("Password reset error:", err);
      res.status(500).json({ error: "Could not reset password." });
    }
  });

  app.post("/api/auth/reset-password", async (req: Request, res: Response) => {
    try {
      const token = String(req.body?.token || req.body?.reset_token || "").trim();
      const newPassword = String(req.body?.password || "");
      if (!token || newPassword.length < 6 || newPassword.length > 128) {
        res.status(400).json({ error: "Valid reset token and password (min 6 characters) are required." });
        return;
      }
      await consumeResetTokenAndChangePassword(token, newPassword, res);
    } catch {
      res.status(500).json({ error: "Could not reset password." });
    }
  });

  // ==================== PROFILE & ACCOUNT ====================

  app.get("/api/account/profile", requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const r = await query(
        "SELECT id, email, full_name, phone, avatar_url, address, email_verified, phone_verified, created_at FROM users WHERE id = ?",
        [req.authUser!.id]
      );
      const row = r.rows[0];
      if (!row) {
        res.status(404).json({ error: "Profile not found." });
        return;
      }
      res.json({
        ...row,
        email: publicEmail(row.email),
        email_verified: toBool(row.email_verified),
        phone_verified: toBool(row.phone_verified),
        address: parseJson(row.address, {}),
      });
    } catch {
      res.status(500).json({ error: "Failed to load profile." });
    }
  });

  app.put("/api/account/profile", requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const fullName = String(req.body?.full_name || "").trim().slice(0, 120);
      const rawPhone = String(req.body?.phone || "").trim().slice(0, 30);
      const address = req.body?.address ? JSON.stringify(req.body.address) : null;

      // Prevent hijacking another user's verified phone number through profile update
      const currentRes = await query("SELECT phone, phone_normalized, phone_verified FROM users WHERE id = ?", [req.authUser!.id]);
      const currentRow = currentRes.rows[0];
      let nextPhoneNormalized: string | null = currentRow?.phone_normalized ? String(currentRow.phone_normalized) : null;
      const nextPhoneVerified = toBool(currentRow?.phone_verified) ? 1 : 0;
      let nextPhone: string | null = nextPhoneVerified
        ? (currentRow?.phone ? String(currentRow.phone) : nextPhoneNormalized)
        : (rawPhone || null);

      if (!nextPhoneVerified) {
        if (rawPhone) {
          const normalized = normalizePhone(rawPhone);
          if (normalized) {
            const dup = await query(
              "SELECT id FROM users WHERE phone_normalized = ? AND id != ?",
              [normalized, req.authUser!.id]
            );
            if (dup.rows.length > 0) {
              res.status(409).json({ error: "This mobile number is already linked to another account." });
              return;
            }
          }
        }
        nextPhoneNormalized = null;
      }

      await query(
        "UPDATE users SET full_name = ?, phone = ?, phone_normalized = ?, phone_verified = ?, address = COALESCE(?, address), updated_at = ? WHERE id = ?",
        [fullName, nextPhone, nextPhoneNormalized, nextPhoneVerified, address, nowIso(), req.authUser!.id]
      );
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "Failed to update profile." });
    }
  });

  app.post("/api/account/change-password", requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const userId = req.authUser!.id;
      const now = Date.now();
      const attempt = changePasswordAttempts.get(userId);
      if (attempt && attempt.resetAt <= now) {
        changePasswordAttempts.delete(userId);
      } else if (attempt && attempt.count >= CHANGE_PW_MAX_ATTEMPTS) {
        const retryMinutes = Math.max(1, Math.ceil((attempt.resetAt - now) / 60000));
        res.status(429).json({
          error: `Too many incorrect attempts. Please wait ${retryMinutes} minute${retryMinutes === 1 ? "" : "s"} and try again.`,
        });
        return;
      }

      const parsed = changePasswordSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid password change request." });
        return;
      }
      const { current_password, new_password, confirm_password } = parsed.data;

      if (new_password !== confirm_password) {
        res.status(400).json({ error: "New password and confirmation do not match." });
        return;
      }
      if (new_password === current_password) {
        res.status(400).json({ error: "New password must be different from your current password." });
        return;
      }

      const userRes = await query("SELECT id, password_hash, salt FROM users WHERE id = ? LIMIT 1", [userId]);
      const row = userRes.rows[0];
      if (!row) {
        res.status(404).json({ error: "Account not found." });
        return;
      }

      const matches = verifyPassword(current_password, String(row.password_hash), String(row.salt));
      if (!matches) {
        const existing = changePasswordAttempts.get(userId);
        if (!existing || existing.resetAt <= now) {
          changePasswordAttempts.set(userId, { count: 1, resetAt: now + CHANGE_PW_WINDOW_MS });
        } else {
          existing.count += 1;
        }
        res.status(400).json({ error: "Current password is incorrect." });
        return;
      }

      changePasswordAttempts.delete(userId);
      const { hash, salt } = hashPassword(new_password);
      await query(
        "UPDATE users SET password_hash = ?, salt = ?, updated_at = ? WHERE id = ?",
        [hash, salt, nowIso(), userId]
      );

      // Invalidate all existing sessions for this user and issue a fresh token for the current device
      await query("DELETE FROM sessions WHERE user_id = ?", [userId]);
      const { token } = await createSession(userId);

      res.json({
        ok: true,
        token,
        message: "Password updated successfully. Other active sessions have been signed out.",
      });
    } catch (err) {
      console.error("Change password error:", err instanceof Error ? err.message : "unknown");
      res.status(500).json({ error: "Failed to update password." });
    }
  });

  app.get("/api/account/orders", requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const r = await query("SELECT * FROM orders WHERE user_id = ? AND trashed_at IS NULL ORDER BY created_at DESC", [req.authUser!.id]);
      res.json(r.rows.map((row) => formatOrder(row as Record<string, unknown>)));
    } catch {
      res.status(500).json({ error: "Failed to load orders." });
    }
  });

  app.get("/api/account/reviews", requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const r = await query("SELECT * FROM reviews WHERE user_id = ? ORDER BY created_at DESC", [req.authUser!.id]);
      res.json(r.rows.map((row) => formatReview(row as Record<string, unknown>)));
    } catch {
      res.status(500).json({ error: "Failed to load reviews." });
    }
  });

  // ==================== PUBLIC CATALOG & CMS ====================

  app.get("/api/categories", async (_req: Request, res: Response) => {
    try {
      const r = await query("SELECT * FROM categories ORDER BY sort_order ASC, name ASC");
      res.json(r.rows.map((row) => formatCategory(row as Record<string, unknown>)));
    } catch {
      res.status(500).json({ error: "Failed to load categories." });
    }
  });

  app.get("/api/products", async (req: Request, res: Response) => {
    try {
      const featured = req.query.featured === "true";
      const categorySlug = typeof req.query.category === "string" ? req.query.category.trim() : "";
      const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
      const limit = Math.min(Math.max(Number(req.query.limit || 200), 1), 500);

      let sql = `SELECT p.* FROM products p`;
      const args: (string | number)[] = [];
      const where: string[] = [];

      if (categorySlug) {
        sql += ` INNER JOIN categories c ON c.id = p.category_id`;
        where.push(`c.slug = ?`);
        args.push(categorySlug);
      }
      if (featured) {
        where.push(`p.featured = 1`);
      }
      if (search) {
        where.push(`(LOWER(p.name) LIKE ? OR LOWER(COALESCE(p.short_description, '')) LIKE ? OR LOWER(COALESCE(p.sku, '')) LIKE ?)`);
        const like = `%${search}%`;
        args.push(like, like, like);
      }
      if (where.length > 0) sql += ` WHERE ${where.join(" AND ")}`;
      sql += ` ORDER BY p.created_at DESC LIMIT ?`;
      args.push(limit);

      const r = await query(sql, args);
      res.json(r.rows.map((row) => formatProduct(row as Record<string, unknown>)));
    } catch {
      res.status(500).json({ error: "Failed to load products." });
    }
  });

  app.get("/api/products/:slug", async (req: Request, res: Response) => {
    try {
      const slug = String(req.params.slug || "");
      const r = await query("SELECT * FROM products WHERE slug = ?", [slug]);
      const row = r.rows[0];
      if (!row) {
        res.status(404).json({ error: "Product not found." });
        return;
      }
      const product = formatProduct(row as Record<string, unknown>);
      const reviewsRes = await query(
        "SELECT * FROM reviews WHERE product_id = ? AND approved = 1 ORDER BY created_at DESC",
        [product.id]
      );
      res.json({
        product,
        reviews: reviewsRes.rows.map((rv) => formatReview(rv as Record<string, unknown>)),
      });
    } catch {
      res.status(500).json({ error: "Failed to load product." });
    }
  });

  app.get("/api/products/:id/reviews", async (req: Request, res: Response) => {
    try {
      const r = await query(
        "SELECT * FROM reviews WHERE product_id = ? AND approved = 1 ORDER BY created_at DESC",
        [String(req.params.id)]
      );
      res.json(r.rows.map((row) => formatReview(row as Record<string, unknown>)));
    } catch {
      res.status(500).json({ error: "Failed to load reviews." });
    }
  });

  app.post("/api/reviews", async (req: AuthRequest, res: Response) => {
    try {
      const productId = String(req.body?.product_id || "").trim();
      const reviewerName = String(req.body?.reviewer_name || req.authUser?.full_name || "Customer").trim().slice(0, 100);
      const rating = Math.min(5, Math.max(1, Math.round(Number(req.body?.rating || 5))));
      const comment = String(req.body?.comment || "").trim().slice(0, 1000);
      if (!productId || !reviewerName) {
        res.status(400).json({ error: "Product and name are required." });
        return;
      }
      const id = newId();
      const createdAt = nowIso();
      await query(
        `INSERT INTO reviews (id, product_id, user_id, reviewer_name, rating, comment, approved, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
        [id, productId, req.authUser?.id || null, reviewerName, rating, comment, createdAt]
      );
      res.status(201).json({ id, product_id: productId, reviewer_name: reviewerName, rating, comment, approved: true, created_at: createdAt });
    } catch {
      res.status(500).json({ error: "Failed to submit review." });
    }
  });

  app.get("/api/sliders", async (_req: Request, res: Response) => {
    try {
      const r = await query("SELECT * FROM hero_sliders WHERE active = 1 ORDER BY sort_order ASC, created_at DESC");
      res.json(
        r.rows.map((row) => ({
          id: String(row.id),
          image_url: String(row.image_url),
          link_url: row.link_url ? String(row.link_url) : null,
          sort_order: toNum(row.sort_order),
          active: Boolean(row.active),
        }))
      );
    } catch {
      res.status(500).json({ error: "Failed to load sliders." });
    }
  });

  app.get("/api/settings", async (req: Request, res: Response) => {
    try {
      const keysParam = typeof req.query.keys === "string" ? req.query.keys.split(",").map((k) => k.trim()).filter(Boolean) : [];
      const blockedKeys = new Set(["payment_settings", "moneyback_settings", OTP_SETTINGS_KEY]);
      const safeKeys = keysParam.filter((k) => !blockedKeys.has(k));

      if (keysParam.length > 0 && safeKeys.length === 0) {
        res.json({});
        return;
      }

      let rows;
      if (safeKeys.length > 0) {
        const placeholders = safeKeys.map(() => "?").join(",");
        rows = (await query(`SELECT key, value, updated_at FROM site_settings WHERE key IN (${placeholders})`, safeKeys)).rows;
      } else {
        rows = (await query("SELECT key, value, updated_at FROM site_settings")).rows.filter((r) => !blockedKeys.has(String(r.key)));
      }
      const map: Record<string, unknown> = {};
      for (const r of rows) {
        map[String(r.key)] = parseJson(r.value, {});
      }
      res.json(map);
    } catch {
      res.status(500).json({ error: "Failed to load settings." });
    }
  });

  // ==================== COUPONS ====================

  app.post("/api/coupons/validate", async (req: Request, res: Response) => {
    try {
      const code = String(req.body?.code || "").trim().toUpperCase();
      const items = Array.isArray(req.body?.items) ? req.body.items : [];
      const subtotal = toNum(req.body?.subtotal, 0);
      if (!code) {
        res.status(400).json({ error: "Enter a coupon code." });
        return;
      }
      const r = await query("SELECT * FROM coupons WHERE UPPER(code) = ? LIMIT 1", [code]);
      const row = r.rows[0];
      if (!row) {
        res.status(404).json({ error: "Invalid coupon code." });
        return;
      }
      const coupon = formatCoupon(row as Record<string, unknown>);
      if (!coupon.active) {
        res.status(400).json({ error: "This coupon is no longer active." });
        return;
      }
      if (coupon.max_uses && coupon.used_count >= coupon.max_uses) {
        res.status(400).json({ error: "This coupon has reached its usage limit." });
        return;
      }
      const now = Date.now();
      if (coupon.starts_at && new Date(coupon.starts_at).getTime() > now) {
        res.status(400).json({ error: "This coupon is not active yet." });
        return;
      }
      if (coupon.expires_at && new Date(coupon.expires_at).getTime() < now) {
        res.status(400).json({ error: "This coupon has expired." });
        return;
      }
      if (coupon.min_order_amount && subtotal < coupon.min_order_amount) {
        res.status(400).json({ error: `Minimum order of ৳${coupon.min_order_amount.toLocaleString()} required.` });
        return;
      }
      const discount = computeDiscount(coupon, items, subtotal);
      if (discount <= 0) {
        res.status(400).json({ error: "This coupon does not apply to the items in your cart." });
        return;
      }
      res.json({ coupon, discount });
    } catch {
      res.status(500).json({ error: "Could not validate coupon." });
    }
  });

  // ==================== DIRECT ORDERS (NO PAYMENT) ====================

  app.post("/api/orders", async (req: AuthRequest, res: Response) => {
    try {
      const parsed = createOrderSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Please complete all required order fields." });
        return;
      }
      const data = parsed.data;

      // Recalculate prices from authoritative DB products where IDs match
      let subtotal = 0;
      const normalizedItems: Array<Record<string, unknown>> = [];
      for (const item of data.items) {
        const pid = item.product_id || item.id;
        let unitPrice = item.price;
        if (pid) {
          const pr = await query("SELECT id, name, price, in_stock, stock_quantity, slug, images FROM products WHERE id = ?", [pid]);
          const prow = pr.rows[0];
          if (prow) {
            if (!Boolean(prow.in_stock)) {
              res.status(400).json({ error: `"${String(prow.name)}" is currently out of stock.` });
              return;
            }
            const qtyAvail = toNum(prow.stock_quantity, 0);
            if (qtyAvail > 0 && item.quantity > qtyAvail) {
              res.status(400).json({ error: `Only ${qtyAvail} left in stock for "${String(prow.name)}".` });
              return;
            }
            unitPrice = toNum(prow.price, item.price);
          }
        }
        subtotal += unitPrice * item.quantity;
        normalizedItems.push({
          id: pid || newId(),
          product_id: pid || null,
          name: item.name,
          slug: item.slug || null,
          price: unitPrice,
          quantity: item.quantity,
          image: item.image || null,
          color: item.color || null,
          size: item.size || null,
        });
      }

      // Coupon calculation on server
      let discountAmount = 0;
      let appliedCouponId: string | null = null;
      let appliedCouponCode: string | null = null;
      if (data.coupon_code && data.coupon_code.trim()) {
        const cr = await query("SELECT * FROM coupons WHERE UPPER(code) = ? LIMIT 1", [data.coupon_code.trim().toUpperCase()]);
        const crow = cr.rows[0];
        if (crow) {
          const coupon = formatCoupon(crow as Record<string, unknown>);
          const d = computeDiscount(coupon, normalizedItems as Array<{ id?: string; product_id?: string; price: number; quantity: number }>, subtotal);
          if (d > 0) {
            discountAmount = d;
            appliedCouponId = coupon.id;
            appliedCouponCode = coupon.code;
          }
        }
      }

      const rates = await getSettingValue<{ inside_dhaka: number; outside_dhaka: number }>("shipping_rates", {
        inside_dhaka: 70,
        outside_dhaka: 130,
      });
      const freeDelivery = await getSettingValue<{ enabled: boolean; min_amount: number }>("free_delivery", {
        enabled: false,
        min_amount: 3000,
      });

      const discountedSubtotal = Math.max(0, subtotal - discountAmount);
      const isFree = freeDelivery.enabled && discountedSubtotal >= toNum(freeDelivery.min_amount, 0);
      const deliveryCharge = isFree ? 0 : data.area === "outside_dhaka" ? toNum(rates.outside_dhaka, 130) : toNum(rates.inside_dhaka, 70);
      const total = discountedSubtotal + deliveryCharge;

      const orderId = newId();
      const orderNumber = `PC-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
      const now = nowIso();
      const shippingAddress = {
        name: data.name,
        phone: data.phone,
        email: data.email || null,
        address: data.address,
        city: data.city,
        area: data.area,
      };

      // Verify landing page attribution server-side (never trust client labels blindly)
      let sourceType = "general_shop";
      let verifiedLandingPageId: string | null = null;
      let sourceLabel = "General Shop";
      let landingPagePixelOverride: string | null = null;
      let landingPageTrackingEnabled = true;

      if (data.landing_page_id) {
        const lpRes = await query("SELECT * FROM landing_pages WHERE id = ? LIMIT 1", [data.landing_page_id]);
        if (lpRes.rows[0]) {
          const lpRow = lpRes.rows[0] as Record<string, unknown>;
          sourceType = "landing_page";
          verifiedLandingPageId = String(lpRow.id);
          const lpCampaign = lpRow.campaign_name ? String(lpRow.campaign_name).trim() : "";
          const lpTitle = String(lpRow.title || "Landing Page").trim();
          sourceLabel = `Landing Page – ${lpCampaign || lpTitle}`;
          const po = readPagePixelOverride(lpRow);
          landingPageTrackingEnabled = po.enabled;
          landingPagePixelOverride = po.pixelId;
        }
      }

      const utmSource = (data.utm_source || "").trim().slice(0, 120) || null;
      const utmMedium = (data.utm_medium || "").trim().slice(0, 120) || null;
      const utmCampaign = (data.utm_campaign || "").trim().slice(0, 160) || null;
      const utmContent = (data.utm_content || "").trim().slice(0, 160) || null;
      const cleanReferrer = (data.referrer || "").trim().slice(0, 500) || null;
      const trafficSource = classifyTrafficSource({
        utmSource,
        utmMedium,
        referrer: cleanReferrer,
        fbclid: data.fbclid,
        gclid: data.gclid,
      });
      const metaEventId = (data.event_id || "").trim().slice(0, 120) || `purchase_${orderId}`;

      await query(
        `INSERT INTO orders (
          id, order_number, user_id, guest_email, guest_phone, shipping_address, items,
          subtotal, delivery_charge, discount_amount, coupon_code, total, order_status, notes,
          source_type, landing_page_id, source_label, traffic_source,
          utm_source, utm_medium, utm_campaign, utm_content, meta_event_id,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          orderId,
          orderNumber,
          req.authUser?.id || null,
          data.email || null,
          data.phone,
          JSON.stringify(shippingAddress),
          JSON.stringify(normalizedItems),
          subtotal,
          deliveryCharge,
          discountAmount,
          appliedCouponCode,
          total,
          data.notes || "",
          sourceType,
          verifiedLandingPageId,
          sourceLabel,
          trafficSource,
          utmSource,
          utmMedium,
          utmCampaign,
          utmContent,
          metaEventId,
          now,
          now,
        ]
      );

      // Record deduplicated purchase event for analytics
      try {
        await query(
          `INSERT OR IGNORE INTO tracking_events (
            id, event_id, event_name, landing_page_id, product_id, order_id,
            visitor_id, session_id, path, referrer, traffic_source,
            utm_source, utm_medium, utm_campaign, utm_content, value, currency, created_at
          ) VALUES (?, ?, 'purchase', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'BDT', ?)`,
          [
            newId(),
            metaEventId,
            verifiedLandingPageId,
            normalizedItems[0]?.product_id ? String(normalizedItems[0].product_id) : null,
            orderId,
            (data.visitor_id || "").slice(0, 120) || null,
            (data.session_id || "").slice(0, 120) || null,
            verifiedLandingPageId ? `/landing/${verifiedLandingPageId}` : "/checkout",
            cleanReferrer,
            trafficSource,
            utmSource,
            utmMedium,
            utmCampaign,
            utmContent,
            total,
            now,
          ]
        );
      } catch (trackErr) {
        console.error("Tracking purchase log error:", trackErr);
      }

      if (appliedCouponId) {
        await query("UPDATE coupons SET used_count = used_count + 1, updated_at = ? WHERE id = ?", [now, appliedCouponId]);
      }

      if (data.session_id) {
        await query(
          `UPDATE abandoned_checkouts
           SET status = 'recovered', recovered_order_id = ?, recovered_at = ?, updated_at = ?
           WHERE session_id = ? AND status = 'abandoned'`,
          [orderId, now, now, data.session_id]
        );
      }

      // Send Meta CAPI Purchase event asynchronously (non-blocking)
      if (landingPageTrackingEnabled) {
        const clientIp = extractClientIp(req.headers, req.ip);
        const userAgent = String(req.headers["user-agent"] || "");
        const contentIds = normalizedItems.map((i) => String(i.product_id || i.id || "")).filter(Boolean);
        const numItems = normalizedItems.reduce((sum, i) => sum + Number(i.quantity || 1), 0);
        void sendMetaCapiEvent({
          eventName: "Purchase",
          eventId: metaEventId,
          eventSourceUrl: data.event_source_url || null,
          pixelIdOverride: landingPagePixelOverride,
          clientIp,
          userAgent,
          email: data.email || null,
          phone: data.phone,
          fbp: data.fbp || null,
          fbc: data.fbc || null,
          value: total,
          currency: "BDT",
          contentIds,
          contentName: normalizedItems[0]?.name ? String(normalizedItems[0].name) : orderNumber,
          numItems,
          orderId: orderNumber,
        });
      }

      const createdRes = await query("SELECT * FROM orders WHERE id = ?", [orderId]);
      res.status(201).json(formatOrder(createdRes.rows[0] as Record<string, unknown>));
    } catch (err) {
      console.error("Create order error:", err);
      res.status(500).json({ error: "Could not place order. Please try again." });
    }
  });

  app.get("/api/orders/lookup", async (req: Request, res: Response) => {
    try {
      const orderNumber = String(req.query.order || "").trim().toUpperCase();
      const phone = String(req.query.phone || "").trim();
      if (!orderNumber && !phone) {
        res.status(400).json({ error: "Provide an order number or phone number." });
        return;
      }
      if (orderNumber) {
        const r = await query("SELECT * FROM orders WHERE UPPER(order_number) = ? AND trashed_at IS NULL LIMIT 1", [orderNumber]);
        if (!r.rows[0]) {
          res.status(404).json({ error: "Order not found." });
          return;
        }
        res.json([formatOrder(r.rows[0] as Record<string, unknown>)]);
        return;
      }
      const r = await query(
        "SELECT * FROM orders WHERE guest_phone LIKE ? AND trashed_at IS NULL ORDER BY created_at DESC LIMIT 10",
        [`%${phone}%`]
      );
      res.json(r.rows.map((row) => formatOrder(row as Record<string, unknown>)));
    } catch {
      res.status(500).json({ error: "Failed to track order." });
    }
  });

  // ==================== ABANDONED CHECKOUT & TRACKING ====================

  app.post("/api/abandoned-checkouts", async (req: AuthRequest, res: Response) => {
    try {
      const sessionId = String(req.body?.session_id || "").trim().slice(0, 120);
      if (!sessionId) {
        res.status(400).json({ error: "Session ID required." });
        return;
      }
      const now = nowIso();
      const existing = await query("SELECT id FROM abandoned_checkouts WHERE session_id = ? AND status = 'abandoned' LIMIT 1", [sessionId]);
      const itemsJson = JSON.stringify(Array.isArray(req.body?.items) ? req.body.items : []);
      const name = String(req.body?.name || "").slice(0, 120) || null;
      const phone = String(req.body?.phone || "").slice(0, 30) || null;
      const email = String(req.body?.email || "").slice(0, 200) || null;
      const address = String(req.body?.address || "").slice(0, 400) || null;
      const area = String(req.body?.area || "").slice(0, 80) || null;
      const city = String(req.body?.city || "").slice(0, 80) || null;
      const notes = String(req.body?.notes || "").slice(0, 400) || null;
      const subtotal = toNum(req.body?.subtotal, 0);
      const deliveryCharge = toNum(req.body?.delivery_charge, 0);
      const total = toNum(req.body?.total, subtotal + deliveryCharge);

      if (existing.rows[0]) {
        await query(
          `UPDATE abandoned_checkouts
           SET name = ?, phone = ?, email = ?, address = ?, area = ?, city = ?, notes = ?,
               items = ?, subtotal = ?, delivery_charge = ?, total = ?, updated_at = ?
           WHERE id = ?`,
          [name, phone, email, address, area, city, notes, itemsJson, subtotal, deliveryCharge, total, now, String(existing.rows[0].id)]
        );
        res.json({ id: String(existing.rows[0].id) });
      } else {
        const id = newId();
        await query(
          `INSERT INTO abandoned_checkouts (
            id, session_id, user_id, name, phone, email, address, area, city, notes,
            items, subtotal, delivery_charge, total, status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'abandoned', ?, ?)`,
          [id, sessionId, req.authUser?.id || null, name, phone, email, address, area, city, notes, itemsJson, subtotal, deliveryCharge, total, now, now]
        );
        res.status(201).json({ id });
      }
    } catch {
      res.status(500).json({ error: "Failed to save checkout draft." });
    }
  });

  app.post("/api/page-views", async (req: AuthRequest, res: Response) => {
    try {
      const visitorId = String(req.body?.visitor_id || "").trim().slice(0, 120);
      const pagePath = String(req.body?.path || "/").trim().slice(0, 300);
      if (!visitorId) {
        res.status(204).end();
        return;
      }
      await query(
        "INSERT INTO page_views (id, visitor_id, user_id, path, referrer, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [
          newId(),
          visitorId,
          req.authUser?.id || null,
          pagePath,
          req.body?.referrer ? String(req.body.referrer).slice(0, 400) : null,
          req.headers["user-agent"] ? String(req.headers["user-agent"]).slice(0, 300) : null,
          nowIso(),
        ]
      );
      res.status(201).json({ ok: true });
    } catch {
      res.status(204).end();
    }
  });

  // ==================== LIVE CHAT (PUBLIC VISITOR + WS) ====================

  app.get("/api/chat/room", async (req: Request, res: Response) => {
    try {
      const sessionId = String(req.query.session_id || "").trim();
      if (!sessionId) {
        res.status(400).json({ error: "session_id required" });
        return;
      }
      const r = await query("SELECT * FROM chat_rooms WHERE session_id = ? LIMIT 1", [sessionId]);
      const room = r.rows[0] || null;
      if (!room) {
        res.json({ room: null, messages: [] });
        return;
      }
      const msgs = await query("SELECT * FROM chat_messages WHERE room_id = ? ORDER BY created_at ASC", [String(room.id)]);
      res.json({ room, messages: msgs.rows });
    } catch {
      res.status(500).json({ error: "Failed to load chat room." });
    }
  });

  app.post("/api/chat/room", async (req: Request, res: Response) => {
    try {
      const sessionId = String(req.body?.session_id || "").trim().slice(0, 120);
      const visitorName = String(req.body?.visitor_name || "Visitor").trim().slice(0, 100);
      const visitorEmail = req.body?.visitor_email ? String(req.body.visitor_email).trim().slice(0, 200) : null;
      if (!sessionId) {
        res.status(400).json({ error: "session_id required" });
        return;
      }
      const existing = await query("SELECT * FROM chat_rooms WHERE session_id = ? LIMIT 1", [sessionId]);
      if (existing.rows[0]) {
        res.json({ room: existing.rows[0] });
        return;
      }
      const id = newId();
      const now = nowIso();
      await query(
        `INSERT INTO chat_rooms (id, session_id, visitor_name, visitor_email, status, unread_admin, unread_visitor, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'open', 0, 0, ?, ?)`,
        [id, sessionId, visitorName, visitorEmail, now, now]
      );
      const created = (await query("SELECT * FROM chat_rooms WHERE id = ?", [id])).rows[0];
      if (created) broadcastRoomUpdate(created as Record<string, unknown>);
      res.status(201).json({ room: created });
    } catch {
      res.status(500).json({ error: "Failed to create chat room." });
    }
  });

  app.post("/api/chat/messages", async (req: Request, res: Response) => {
    try {
      const roomId = String(req.body?.room_id || "").trim();
      const senderName = String(req.body?.sender_name || "Visitor").trim().slice(0, 100);
      const text = String(req.body?.message || "").trim().slice(0, 2000);
      if (!roomId || !text) {
        res.status(400).json({ error: "Message text is required." });
        return;
      }
      const roomRes = await query("SELECT * FROM chat_rooms WHERE id = ?", [roomId]);
      if (!roomRes.rows[0]) {
        res.status(404).json({ error: "Chat room not found." });
        return;
      }
      const id = newId();
      const now = nowIso();
      await query(
        `INSERT INTO chat_messages (id, room_id, sender_type, sender_name, message, read, created_at)
         VALUES (?, ?, 'visitor', ?, ?, 0, ?)`,
        [id, roomId, senderName, text, now]
      );
      await query(
        `UPDATE chat_rooms
         SET last_message = ?, last_message_at = ?, unread_admin = unread_admin + 1, status = 'open', updated_at = ?
         WHERE id = ?`,
        [text, now, now, roomId]
      );
      const msg = (await query("SELECT * FROM chat_messages WHERE id = ?", [id])).rows[0] as Record<string, unknown>;
      const updatedRoom = (await query("SELECT * FROM chat_rooms WHERE id = ?", [roomId])).rows[0] as Record<string, unknown>;
      broadcastChatMessage(roomId, msg, updatedRoom);
      res.status(201).json(msg);
    } catch {
      res.status(500).json({ error: "Failed to send message." });
    }
  });

  // ==================== ADMIN ROUTES ====================

  app.get("/api/admin/dashboard", requirePermission("dashboard.view"), async (_req: AuthRequest, res: Response) => {
    try {
      const [ordersRes, productsCount, usersCount, pendingReviews] = await Promise.all([
        query("SELECT * FROM orders WHERE trashed_at IS NULL ORDER BY created_at DESC"),
        query("SELECT COUNT(*) as cnt FROM products"),
        query("SELECT COUNT(*) as cnt FROM users"),
        query("SELECT COUNT(*) as cnt FROM reviews WHERE approved = 0"),
      ]);
      const orders = ordersRes.rows.map((r) => formatOrder(r as Record<string, unknown>));
      res.json({
        orders,
        productCount: toNum(productsCount.rows[0]?.cnt, 0),
        customerCount: toNum(usersCount.rows[0]?.cnt, 0),
        pendingReviews: toNum(pendingReviews.rows[0]?.cnt, 0),
      });
    } catch {
      res.status(500).json({ error: "Failed to load dashboard." });
    }
  });

  // Admin Uploads
  app.post("/api/admin/uploads", requireAnyPermission("products.create", "products.edit", "categories.create", "categories.edit", "pages.create", "pages.edit", "settings.edit", "landing_pages.create", "landing_pages.edit"), upload.single("file"), (req: AuthRequest, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: "Please select a valid image file." });
      return;
    }
    res.status(201).json({ url: `/uploads/${req.file.filename}`, filename: req.file.filename });
  });

  app.delete("/api/admin/uploads/:filename", requireAnyPermission("products.edit", "products.delete", "categories.edit", "pages.edit", "settings.edit"), (req: AuthRequest, res: Response) => {
    const filename = path.basename(String(req.params.filename || ""));
    const resolved = path.resolve(UPLOADS_DIR, filename);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ error: "Invalid filename." });
      return;
    }
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
    res.json({ ok: true });
  });

  // Admin Products
  app.get("/api/admin/products", requireAnyPermission("products.view", "orders.create", "orders.edit", "reports.view", "coupons.create", "coupons.edit", "landing_pages.view", "landing_pages.create", "landing_pages.edit"), async (_req: AuthRequest, res: Response) => {
    try {
      const r = await query("SELECT * FROM products ORDER BY created_at DESC");
      res.json(r.rows.map((row) => formatProduct(row as Record<string, unknown>)));
    } catch {
      res.status(500).json({ error: "Failed to load products." });
    }
  });

  app.post("/api/admin/products", requirePermission("products.create"), async (req: AuthRequest, res: Response) => {
    try {
      const b = req.body || {};
      const name = String(b.name || "").trim();
      if (!name) {
        res.status(400).json({ error: "Product name is required." });
        return;
      }
      const slug = safeSlug(b.slug || name);
      const id = newId();
      const now = nowIso();
      await query(
        `INSERT INTO products (
          id, name, slug, description, short_description, price, compare_price, purchase_price,
          category_id, images, color_variants, sizes, specifications, tags, sku,
          in_stock, stock_quantity, featured, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          name,
          slug,
          b.description ?? null,
          b.short_description ?? null,
          toNum(b.price, 0),
          b.compare_price !== undefined && b.compare_price !== "" && b.compare_price !== null ? toNum(b.compare_price) : null,
          b.purchase_price !== undefined && b.purchase_price !== "" && b.purchase_price !== null ? toNum(b.purchase_price) : null,
          b.category_id || null,
          JSON.stringify(Array.isArray(b.images) ? b.images : []),
          JSON.stringify(Array.isArray(b.color_variants) ? b.color_variants : []),
          JSON.stringify(Array.isArray(b.sizes) ? b.sizes : []),
          JSON.stringify(b.specifications && typeof b.specifications === "object" ? b.specifications : {}),
          JSON.stringify(Array.isArray(b.tags) ? b.tags : []),
          b.sku || null,
          b.in_stock === false ? 0 : 1,
          toNum(b.stock_quantity, 0),
          b.featured ? 1 : 0,
          now,
          now,
        ]
      );
      const created = (await query("SELECT * FROM products WHERE id = ?", [id])).rows[0];
      res.status(201).json(formatProduct(created as Record<string, unknown>));
    } catch (err) {
      console.error("Create product error:", err);
      res.status(400).json({ error: "Could not create product. Check that the slug is unique." });
    }
  });

  app.put("/api/admin/products/:id", requirePermission("products.edit"), async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id);
      const b = req.body || {};
      const name = String(b.name || "").trim();
      if (!name) {
        res.status(400).json({ error: "Product name is required." });
        return;
      }
      const slug = safeSlug(b.slug || name);
      await query(
        `UPDATE products SET
          name = ?, slug = ?, description = ?, short_description = ?, price = ?, compare_price = ?, purchase_price = ?,
          category_id = ?, images = ?, color_variants = ?, sizes = ?, specifications = ?, tags = ?, sku = ?,
          in_stock = ?, stock_quantity = ?, featured = ?, updated_at = ?
         WHERE id = ?`,
        [
          name,
          slug,
          b.description ?? null,
          b.short_description ?? null,
          toNum(b.price, 0),
          b.compare_price !== undefined && b.compare_price !== "" && b.compare_price !== null ? toNum(b.compare_price) : null,
          b.purchase_price !== undefined && b.purchase_price !== "" && b.purchase_price !== null ? toNum(b.purchase_price) : null,
          b.category_id || null,
          JSON.stringify(Array.isArray(b.images) ? b.images : []),
          JSON.stringify(Array.isArray(b.color_variants) ? b.color_variants : []),
          JSON.stringify(Array.isArray(b.sizes) ? b.sizes : []),
          JSON.stringify(b.specifications && typeof b.specifications === "object" ? b.specifications : {}),
          JSON.stringify(Array.isArray(b.tags) ? b.tags : []),
          b.sku || null,
          b.in_stock === false ? 0 : 1,
          toNum(b.stock_quantity, 0),
          b.featured ? 1 : 0,
          nowIso(),
          id,
        ]
      );
      const updated = (await query("SELECT * FROM products WHERE id = ?", [id])).rows[0];
      res.json(updated ? formatProduct(updated as Record<string, unknown>) : { ok: true });
    } catch {
      res.status(400).json({ error: "Could not update product." });
    }
  });

  app.delete("/api/admin/products/:id", requirePermission("products.delete"), async (req: AuthRequest, res: Response) => {
    try {
      await query("DELETE FROM products WHERE id = ?", [String(req.params.id)]);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "Could not delete product." });
    }
  });

  // Admin Categories
  app.post("/api/admin/categories", requirePermission("categories.create"), async (req: AuthRequest, res: Response) => {
    try {
      const b = req.body || {};
      const name = String(b.name || "").trim();
      if (!name) {
        res.status(400).json({ error: "Category name is required." });
        return;
      }
      const id = newId();
      await query(
        "INSERT INTO categories (id, name, slug, description, image_url, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [id, name, safeSlug(b.slug || name), b.description || null, b.image_url || null, toNum(b.sort_order, 0), nowIso()]
      );
      const row = (await query("SELECT * FROM categories WHERE id = ?", [id])).rows[0];
      res.status(201).json(formatCategory(row as Record<string, unknown>));
    } catch {
      res.status(400).json({ error: "Could not create category. Ensure slug is unique." });
    }
  });

  app.put("/api/admin/categories/:id", requirePermission("categories.edit"), async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id);
      const b = req.body || {};
      await query(
        "UPDATE categories SET name = ?, slug = ?, description = ?, image_url = ?, sort_order = ? WHERE id = ?",
        [String(b.name || "").trim(), safeSlug(b.slug || b.name || id), b.description || null, b.image_url || null, toNum(b.sort_order, 0), id]
      );
      const row = (await query("SELECT * FROM categories WHERE id = ?", [id])).rows[0];
      res.json(row ? formatCategory(row as Record<string, unknown>) : { ok: true });
    } catch {
      res.status(400).json({ error: "Could not update category." });
    }
  });

  app.put("/api/admin/categories-reorder", requirePermission("categories.edit"), async (req: AuthRequest, res: Response) => {
    try {
      const items = Array.isArray(req.body?.items) ? req.body.items : [];
      for (const item of items) {
        await query("UPDATE categories SET sort_order = ? WHERE id = ?", [toNum(item.sort_order, 0), String(item.id)]);
      }
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "Failed to reorder categories." });
    }
  });

  app.delete("/api/admin/categories/:id", requirePermission("categories.delete"), async (req: AuthRequest, res: Response) => {
    try {
      await query("DELETE FROM categories WHERE id = ?", [String(req.params.id)]);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "Could not delete category." });
    }
  });

  // Admin Orders
  app.get("/api/admin/orders", requireAnyPermission("orders.view", "reports.view", "dashboard.view"), async (_req: AuthRequest, res: Response) => {
    try {
      const r = await query("SELECT * FROM orders ORDER BY created_at DESC");
      res.json(r.rows.map((row) => formatOrder(row as Record<string, unknown>)));
    } catch {
      res.status(500).json({ error: "Failed to load orders." });
    }
  });

  app.post("/api/admin/orders", requirePermission("orders.create"), async (req: AuthRequest, res: Response) => {
    try {
      const b = req.body || {};
      const items = Array.isArray(b.items) ? b.items : [];
      if (items.length === 0) {
        res.status(400).json({ error: "Add at least one item." });
        return;
      }
      const subtotal = items.reduce((s: number, it: Record<string, unknown>) => s + toNum(it.price) * toNum(it.quantity, 1), 0);
      const deliveryCharge = toNum(b.delivery_charge, 0);
      const discountAmount = toNum(b.discount_amount, 0);
      const total = Math.max(0, subtotal - discountAmount + deliveryCharge);
      const id = newId();
      const orderNumber = `PC-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
      const now = nowIso();
      await query(
        `INSERT INTO orders (
          id, order_number, user_id, guest_email, guest_phone, shipping_address, items,
          subtotal, delivery_charge, discount_amount, total, order_status, notes, created_at, updated_at
        ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          orderNumber,
          b.guest_email || null,
          b.guest_phone || null,
          JSON.stringify(b.shipping_address || {}),
          JSON.stringify(items),
          subtotal,
          deliveryCharge,
          discountAmount,
          total,
          String(b.order_status || "pending"),
          String(b.notes || ""),
          now,
          now,
        ]
      );
      const created = (await query("SELECT * FROM orders WHERE id = ?", [id])).rows[0];
      res.status(201).json(formatOrder(created as Record<string, unknown>));
    } catch {
      res.status(500).json({ error: "Failed to create order." });
    }
  });

  app.patch("/api/admin/orders/bulk", requireAnyPermission("orders.edit", "orders.delete"), async (req: AuthRequest, res: Response) => {
    try {
      const action = String(req.body?.action || "");
      if ((action === "delete" || action === "trash") && !userHasPermission(req.authUser, "orders.delete")) {
        res.status(403).json({ error: "You do not have permission to delete orders." });
        return;
      }
      if ((action === "status" || action === "restore") && !userHasPermission(req.authUser, "orders.edit")) {
        res.status(403).json({ error: "You do not have permission to edit orders." });
        return;
      }
      const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
      if (ids.length === 0) {
        res.status(400).json({ error: "No orders selected." });
        return;
      }
      const placeholders = ids.map(() => "?").join(",");
      const now = nowIso();
      if (action === "status" && req.body.order_status) {
        await query(`UPDATE orders SET order_status = ?, updated_at = ? WHERE id IN (${placeholders})`, [String(req.body.order_status), now, ...ids]);
      } else if (action === "trash") {
        await query(`UPDATE orders SET trashed_at = ?, updated_at = ? WHERE id IN (${placeholders})`, [now, now, ...ids]);
      } else if (action === "restore") {
        await query(`UPDATE orders SET trashed_at = NULL, updated_at = ? WHERE id IN (${placeholders})`, [now, ...ids]);
      } else if (action === "delete") {
        await query(`DELETE FROM orders WHERE id IN (${placeholders})`, ids);
      }
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "Failed to update orders." });
    }
  });

  app.patch("/api/admin/orders/:id", requireAnyPermission("orders.edit", "orders.delete"), async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id);
      const b = req.body || {};
      const sets: string[] = ["updated_at = ?"];
      const args: (string | number | null)[] = [nowIso()];
      if (b.trashed_at && !userHasPermission(req.authUser, "orders.delete")) {
        res.status(403).json({ error: "You do not have permission to delete or trash orders." });
        return;
      }
      if ((b.order_status !== undefined || b.notes !== undefined || b.tracking_code !== undefined || b.courier_status !== undefined || b.trashed_at === null) && !userHasPermission(req.authUser, "orders.edit")) {
        res.status(403).json({ error: "You do not have permission to edit orders." });
        return;
      }
      if (b.order_status !== undefined) {
        sets.push("order_status = ?");
        args.push(String(b.order_status));
      }
      if (b.notes !== undefined) {
        sets.push("notes = ?");
        args.push(String(b.notes));
      }
      if (b.tracking_code !== undefined) {
        sets.push("tracking_code = ?");
        args.push(b.tracking_code ? String(b.tracking_code) : null);
      }
      if (b.courier_status !== undefined) {
        sets.push("courier_status = ?");
        args.push(b.courier_status ? String(b.courier_status) : null);
      }
      if (b.trashed_at !== undefined) {
        sets.push("trashed_at = ?");
        args.push(b.trashed_at ? String(b.trashed_at) : null);
      }
      args.push(id);
      await query(`UPDATE orders SET ${sets.join(", ")} WHERE id = ?`, args);
      const updated = (await query("SELECT * FROM orders WHERE id = ?", [id])).rows[0];
      res.json(updated ? formatOrder(updated as Record<string, unknown>) : { ok: true });
    } catch {
      res.status(500).json({ error: "Failed to update order." });
    }
  });

  // Delivery System Management Helpers
  const providerTypeSchema = z.enum(["steadfast", "pathao", "redx", "custom"]);

  function formatMaskedProvider(row: Record<string, unknown>) {
    let configKeys: string[] = [];
    if (row.config_enc) {
      try {
        const raw = decryptSecret(String(row.config_enc));
        const parsed = raw ? JSON.parse(raw) : {};
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          configKeys = Object.keys(parsed);
        }
      } catch {
        configKeys = [];
      }
    }
    return {
      id: String(row.id),
      name: String(row.name),
      provider_type: String(row.provider_type || "custom"),
      api_base_url: row.api_base_url ? String(row.api_base_url) : DEFAULT_BASE_URLS[String(row.provider_type || "custom") as ProviderType] || "",
      has_api_key: Boolean(row.api_key_enc && String(row.api_key_enc).trim()),
      api_key_masked: safeMaskEncrypted(row.api_key_enc ? String(row.api_key_enc) : null),
      has_secret_key: Boolean(row.secret_key_enc && String(row.secret_key_enc).trim()),
      secret_key_masked: safeMaskEncrypted(row.secret_key_enc ? String(row.secret_key_enc) : null),
      extra_config_keys: configKeys,
      enabled: Boolean(row.enabled),
      is_default: Boolean(row.is_default),
      last_verified_at: row.last_verified_at ? String(row.last_verified_at) : null,
      last_verify_status: row.last_verify_status ? String(row.last_verify_status) : null,
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    };
  }

  function buildEnvSteadfastProvider(): DecryptedProvider | null {
    const apiKey = process.env.STEADFAST_API_KEY?.trim();
    const secretKey = process.env.STEADFAST_SECRET_KEY?.trim();
    if (!apiKey || !secretKey) return null;
    return {
      id: "env:steadfast",
      name: "Steadfast Courier (Env)",
      provider_type: "steadfast",
      api_base_url: DEFAULT_BASE_URLS.steadfast,
      api_key: apiKey,
      secret_key: secretKey,
      config: {},
      enabled: true,
      is_default: true,
    };
  }

  async function resolveDispatchProvider(requestedId?: string | null): Promise<DecryptedProvider> {
    if (requestedId && requestedId !== "env:steadfast") {
      const found = await query("SELECT * FROM delivery_providers WHERE id = ?", [requestedId]);
      const row = found.rows[0] as Record<string, unknown> | undefined;
      if (!row) throw new HttpError(404, "Selected delivery provider was not found.");
      return hydrateProvider(row);
    }
    if (requestedId === "env:steadfast") {
      const envP = buildEnvSteadfastProvider();
      if (!envP) throw new HttpError(400, "Steadfast environment credentials are not configured.");
      return envP;
    }
    const defRes = await query(
      "SELECT * FROM delivery_providers WHERE enabled = 1 ORDER BY is_default DESC, created_at ASC LIMIT 1"
    );
    const defRow = defRes.rows[0] as Record<string, unknown> | undefined;
    if (defRow) return hydrateProvider(defRow);
    const envP = buildEnvSteadfastProvider();
    if (envP) return envP;
    throw new HttpError(400, "No active delivery provider is configured. Add one in Admin → Delivery System.");
  }

  function cleanExtraConfig(raw: unknown): Record<string, string> {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const entries: Array<[string, string]> = [];
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      const key = String(k || "").trim().slice(0, 64);
      const val = String(v ?? "").trim().slice(0, 500);
      if (key && val) entries.push([key, val]);
    }
    return Object.fromEntries(entries);
  }

  // Admin Delivery System CRUD Routes
  app.get("/api/admin/delivery-systems", requireAnyPermission("delivery_systems.view", "orders.view", "orders.edit"), async (_req: AuthRequest, res: Response) => {
    try {
      const r = await query("SELECT * FROM delivery_providers ORDER BY is_default DESC, created_at ASC");
      const providers = r.rows.map((row) => formatMaskedProvider(row as Record<string, unknown>));
      const envConfigured = Boolean(process.env.STEADFAST_API_KEY?.trim() && process.env.STEADFAST_SECRET_KEY?.trim());
      res.json({
        providers,
        encryption_configured: isEncryptionConfigured(),
        env_steadfast_available: envConfigured,
      });
    } catch {
      res.status(500).json({ error: "Failed to load delivery systems." });
    }
  });

  app.post("/api/admin/delivery-systems", requirePermission("delivery_systems.create"), async (req: AuthRequest, res: Response) => {
    try {
      const schema = z.object({
        name: z.string().trim().min(1, "Provider name is required").max(100),
        provider_type: providerTypeSchema.default("custom"),
        api_base_url: z.string().trim().max(300).optional().nullable(),
        api_key: z.string().trim().min(1, "API Key is required").max(1000),
        secret_key: z.string().trim().max(1000).optional().nullable(),
        extra_config: z.record(z.string(), z.string()).optional(),
        enabled: z.boolean().optional().default(true),
        is_default: z.boolean().optional().default(false),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid provider data." });
        return;
      }
      const d = parsed.data;
      const baseUrl = validateExternalBaseUrl(d.api_base_url) || DEFAULT_BASE_URLS[d.provider_type] || null;
      if (!baseUrl) {
        res.status(400).json({ error: "A valid HTTPS API Base URL is required for custom providers." });
        return;
      }
      if (d.provider_type === "steadfast" && !d.secret_key) {
        res.status(400).json({ error: "Secret Key is required for Steadfast Courier." });
        return;
      }

      const apiKeyEnc = encryptSecret(d.api_key);
      const secretKeyEnc = d.secret_key ? encryptSecret(d.secret_key) : "";
      const extraCfg = cleanExtraConfig(d.extra_config);
      const configEnc = Object.keys(extraCfg).length > 0 ? encryptSecret(JSON.stringify(extraCfg)) : "";

      const id = newId();
      const now = nowIso();
      if (d.is_default) {
        await query("UPDATE delivery_providers SET is_default = 0");
      }
      await query(
        `INSERT INTO delivery_providers (
          id, name, provider_type, api_base_url, api_key_enc, secret_key_enc, config_enc,
          enabled, is_default, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, d.name, d.provider_type, baseUrl, apiKeyEnc, secretKeyEnc, configEnc, d.enabled ? 1 : 0, d.is_default ? 1 : 0, now, now]
      );

      const saved = await query("SELECT * FROM delivery_providers WHERE id = ?", [id]);
      res.status(201).json(formatMaskedProvider(saved.rows[0] as Record<string, unknown>));
    } catch (err) {
      const status = err instanceof HttpError ? err.statusCode : (err as Error & { statusCode?: number }).statusCode || 500;
      res.status(status).json({ error: err instanceof Error ? err.message : "Failed to add delivery provider." });
    }
  });

  app.put("/api/admin/delivery-systems/:id", requirePermission("delivery_systems.edit"), async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id || "");
      const existingRes = await query("SELECT * FROM delivery_providers WHERE id = ?", [id]);
      const existing = existingRes.rows[0] as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({ error: "Delivery provider not found." });
        return;
      }

      const schema = z.object({
        name: z.string().trim().min(1).max(100).optional(),
        provider_type: providerTypeSchema.optional(),
        api_base_url: z.string().trim().max(300).optional().nullable(),
        api_key: z.string().trim().max(1000).optional(),
        secret_key: z.string().trim().max(1000).optional(),
        extra_config: z.record(z.string(), z.string()).optional(),
        enabled: z.boolean().optional(),
        is_default: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid update payload." });
        return;
      }
      const d = parsed.data;
      const nextType = d.provider_type ?? (String(existing.provider_type || "custom") as ProviderType);
      const sets: string[] = [];
      const args: unknown[] = [];

      if (d.name !== undefined) { sets.push("name = ?"); args.push(d.name); }
      if (d.provider_type !== undefined) { sets.push("provider_type = ?"); args.push(d.provider_type); }
      if (d.api_base_url !== undefined) {
        const validated = validateExternalBaseUrl(d.api_base_url) || DEFAULT_BASE_URLS[nextType] || null;
        if (!validated) {
          res.status(400).json({ error: "A valid HTTPS API Base URL is required." });
          return;
        }
        sets.push("api_base_url = ?");
        args.push(validated);
      }
      if (d.api_key && d.api_key.length > 0) {
        sets.push("api_key_enc = ?");
        args.push(encryptSecret(d.api_key));
      }
      if (d.secret_key && d.secret_key.length > 0) {
        sets.push("secret_key_enc = ?");
        args.push(encryptSecret(d.secret_key));
      }
      if (d.extra_config !== undefined) {
        const incoming = cleanExtraConfig(d.extra_config);
        let merged = incoming;
        if (existing.config_enc && Object.keys(incoming).length > 0) {
          try {
            const oldObj = JSON.parse(decryptSecret(String(existing.config_enc)) || "{}");
            if (oldObj && typeof oldObj === "object") {
              merged = { ...oldObj, ...incoming };
            }
          } catch {
            // replace with incoming if old cannot be decrypted
          }
        }
        sets.push("config_enc = ?");
        args.push(Object.keys(merged).length > 0 ? encryptSecret(JSON.stringify(merged)) : "");
      }
      if (d.enabled !== undefined) { sets.push("enabled = ?"); args.push(d.enabled ? 1 : 0); }
      if (d.is_default === true) {
        await query("UPDATE delivery_providers SET is_default = 0");
        sets.push("is_default = 1");
      } else if (d.is_default === false) {
        sets.push("is_default = 0");
      }

      sets.push("updated_at = ?");
      args.push(nowIso(), id);
      await query(`UPDATE delivery_providers SET ${sets.join(", ")} WHERE id = ?`, args as any);

      const updated = await query("SELECT * FROM delivery_providers WHERE id = ?", [id]);
      res.json(formatMaskedProvider(updated.rows[0] as Record<string, unknown>));
    } catch (err) {
      const status = err instanceof HttpError ? err.statusCode : (err as Error & { statusCode?: number }).statusCode || 500;
      res.status(status).json({ error: err instanceof Error ? err.message : "Failed to update delivery provider." });
    }
  });

  app.delete("/api/admin/delivery-systems/:id", requirePermission("delivery_systems.delete"), async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id || "");
      await query("DELETE FROM delivery_providers WHERE id = ?", [id]);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "Failed to delete delivery provider." });
    }
  });

  app.post("/api/admin/delivery-systems/:id/verify", requirePermission("delivery_systems.edit"), async (req: AuthRequest, res: Response) => {
    const id = String(req.params.id || "");
    try {
      const found = await query("SELECT * FROM delivery_providers WHERE id = ?", [id]);
      const row = found.rows[0] as Record<string, unknown> | undefined;
      if (!row) {
        res.status(404).json({ error: "Delivery provider not found." });
        return;
      }
      const provider = hydrateProvider(row);
      const result = await verifyProviderCredentials(provider);
      await query(
        "UPDATE delivery_providers SET last_verified_at = ?, last_verify_status = ?, updated_at = ? WHERE id = ?",
        [nowIso(), result.ok ? "verified" : "unverified", nowIso(), id]
      );
      res.json(result);
    } catch (err) {
      await query(
        "UPDATE delivery_providers SET last_verified_at = ?, last_verify_status = ?, updated_at = ? WHERE id = ?",
        [nowIso(), "failed", nowIso(), id]
      ).catch(() => {});
      const status = err instanceof HttpError ? err.statusCode : (err as Error & { statusCode?: number }).statusCode || 500;
      res.status(status).json({ ok: false, error: err instanceof Error ? err.message : "Credential verification failed." });
    }
  });

  // Admin Multi-Provider Courier Dispatch & Sync Routes
  app.post("/api/admin/courier/send", requirePermission("orders.edit"), async (req: AuthRequest, res: Response) => {
    try {
      const orderIds: string[] = Array.isArray(req.body?.order_ids) ? req.body.order_ids.map(String) : [];
      const requestedProviderId = req.body?.provider_id ? String(req.body.provider_id).trim() : null;
      if (orderIds.length === 0) {
        res.status(400).json({ error: "Select at least one order." });
        return;
      }

      const provider = await resolveDispatchProvider(requestedProviderId);
      const placeholders = orderIds.map(() => "?").join(",");
      const found = await query(`SELECT * FROM orders WHERE id IN (${placeholders})`, orderIds);
      const orders = found.rows.map((r) => formatOrder(r as Record<string, unknown>));
      if (orders.length === 0) {
        res.status(404).json({ error: "No matching orders found." });
        return;
      }

      const dispatchInputs = orders.map((o) => {
        const addr = o.shipping_address as Record<string, unknown>;
        const itemsList = Array.isArray(o.items) ? o.items : [];
        return {
          id: o.id,
          order_number: o.order_number,
          recipient_name: String(addr.name || "Customer"),
          recipient_phone: String(o.guest_phone || addr.phone || ""),
          recipient_address: `${String(addr.address || "")}${addr.city ? `, ${String(addr.city)}` : ""}`.trim(),
          city: String(addr.city || "Dhaka"),
          area: String(addr.area || "inside_dhaka"),
          notes: o.notes || "",
          total: o.total,
          items_summary: itemsList.map((it) => `${String(it.name || "Item")} x${Number(it.quantity || 1)}`).join(", ").slice(0, 240),
        };
      });

      const results = await dispatchOrdersToProvider(provider, dispatchInputs);
      const now = nowIso();
      let sent = 0;
      for (const item of results) {
        if (item.consignment_id || item.tracking_code) {
          await query(
            `UPDATE orders
             SET consignment_id = ?, tracking_code = ?, courier_status = ?, courier_provider_id = ?, courier_provider_name = ?, order_status = 'shipped', updated_at = ?
             WHERE id = ?`,
            [
              item.consignment_id,
              item.tracking_code,
              item.courier_status,
              provider.id,
              provider.name,
              now,
              item.order_id,
            ]
          );
          sent++;
        }
      }

      res.json({
        sent,
        provider_name: provider.name,
        consignment: results[0] || null,
        results,
      });
    } catch (err) {
      const status = err instanceof HttpError ? err.statusCode : (err as Error & { statusCode?: number }).statusCode || 500;
      res.status(status).json({ error: err instanceof Error ? err.message : "Failed to dispatch order." });
    }
  });

  app.post("/api/admin/courier/sync", requirePermission("orders.edit"), async (_req: AuthRequest, res: Response) => {
    try {
      const r = await query("SELECT * FROM orders WHERE tracking_code IS NOT NULL AND tracking_code != '' AND trashed_at IS NULL");
      const allProvidersRes = await query("SELECT * FROM delivery_providers WHERE enabled = 1");
      const providerMap = new Map<string, DecryptedProvider>();
      for (const row of allProvidersRes.rows) {
        try {
          const p = hydrateProvider(row as Record<string, unknown>);
          providerMap.set(p.id, p);
        } catch {
          // skip invalid provider
        }
      }
      const envFallback = buildEnvSteadfastProvider();

      let updated = 0;
      for (const row of r.rows) {
        const code = String(row.tracking_code);
        const orderProviderId = row.courier_provider_id ? String(row.courier_provider_id) : "";
        const provider =
          (orderProviderId && orderProviderId !== "env:steadfast" ? providerMap.get(orderProviderId) : undefined) ||
          (orderProviderId === "env:steadfast" ? envFallback : undefined) ||
          Array.from(providerMap.values()).find((p) => p.is_default) ||
          envFallback;

        if (!provider) continue;
        try {
          const deliveryStatus = await fetchTrackingStatus(provider, code);
          if (deliveryStatus) {
            await query("UPDATE orders SET courier_status = ?, updated_at = ? WHERE id = ?", [
              deliveryStatus,
              nowIso(),
              String(row.id),
            ]);
            updated++;
          }
        } catch {
          // continue syncing other orders
        }
      }
      res.json({ updated });
    } catch (err) {
      const status = err instanceof HttpError ? err.statusCode : (err as Error & { statusCode?: number }).statusCode || 500;
      res.status(status).json({ error: err instanceof Error ? err.message : "Failed to sync courier statuses." });
    }
  });

  // Admin Customers
  app.get("/api/admin/customers", requireAnyPermission("customers.view", "reports.view"), async (_req: AuthRequest, res: Response) => {
    try {
      const r = await query(
        `SELECT u.id, u.email, u.full_name, u.phone, u.avatar_url, u.email_verified, u.phone_verified, u.created_at,
                GROUP_CONCAT(ur.role) as roles
         FROM users u
         LEFT JOIN user_roles ur ON ur.user_id = u.id
         GROUP BY u.id
         ORDER BY u.created_at DESC`
      );
      res.json(
        r.rows.map((row) => ({
          id: String(row.id),
          email: publicEmail(row.email),
          full_name: row.full_name ? String(row.full_name) : null,
          phone: row.phone ? String(row.phone) : null,
          avatar_url: row.avatar_url ? String(row.avatar_url) : null,
          email_verified: toBool(row.email_verified),
          phone_verified: toBool(row.phone_verified),
          roles: row.roles ? String(row.roles).split(",") : [],
          created_at: String(row.created_at),
        }))
      );
    } catch {
      res.status(500).json({ error: "Failed to load customers." });
    }
  });

  // Admin Coupons
  app.get("/api/admin/coupons", requirePermission("coupons.view"), async (_req: AuthRequest, res: Response) => {
    try {
      const r = await query("SELECT * FROM coupons ORDER BY created_at DESC");
      res.json(r.rows.map((row) => formatCoupon(row as Record<string, unknown>)));
    } catch {
      res.status(500).json({ error: "Failed to load coupons." });
    }
  });

  app.post("/api/admin/coupons", requirePermission("coupons.create"), async (req: AuthRequest, res: Response) => {
    try {
      const b = req.body || {};
      const code = String(b.code || "").trim().toUpperCase();
      if (!code) {
        res.status(400).json({ error: "Coupon code is required." });
        return;
      }
      const id = newId();
      const now = nowIso();
      await query(
        `INSERT INTO coupons (
          id, code, discount_type, discount_value, min_order_amount, max_uses, used_count,
          applies_to, product_ids, active, starts_at, expires_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          code,
          b.discount_type === "fixed" ? "fixed" : "percentage",
          toNum(b.discount_value, 0),
          b.min_order_amount ? toNum(b.min_order_amount) : null,
          b.max_uses ? toNum(b.max_uses) : null,
          b.applies_to === "specific" ? "specific" : "all",
          JSON.stringify(Array.isArray(b.product_ids) ? b.product_ids : []),
          b.active === false ? 0 : 1,
          b.starts_at || null,
          b.expires_at || null,
          now,
          now,
        ]
      );
      const row = (await query("SELECT * FROM coupons WHERE id = ?", [id])).rows[0];
      res.status(201).json(formatCoupon(row as Record<string, unknown>));
    } catch {
      res.status(400).json({ error: "Could not create coupon. Code must be unique." });
    }
  });

  app.put("/api/admin/coupons/:id", requirePermission("coupons.edit"), async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id);
      const b = req.body || {};
      await query(
        `UPDATE coupons SET
          code = ?, discount_type = ?, discount_value = ?, min_order_amount = ?, max_uses = ?,
          applies_to = ?, product_ids = ?, active = ?, starts_at = ?, expires_at = ?, updated_at = ?
         WHERE id = ?`,
        [
          String(b.code || "").trim().toUpperCase(),
          b.discount_type === "fixed" ? "fixed" : "percentage",
          toNum(b.discount_value, 0),
          b.min_order_amount ? toNum(b.min_order_amount) : null,
          b.max_uses ? toNum(b.max_uses) : null,
          b.applies_to === "specific" ? "specific" : "all",
          JSON.stringify(Array.isArray(b.product_ids) ? b.product_ids : []),
          b.active === false ? 0 : 1,
          b.starts_at || null,
          b.expires_at || null,
          nowIso(),
          id,
        ]
      );
      const row = (await query("SELECT * FROM coupons WHERE id = ?", [id])).rows[0];
      res.json(row ? formatCoupon(row as Record<string, unknown>) : { ok: true });
    } catch {
      res.status(400).json({ error: "Could not update coupon." });
    }
  });

  app.delete("/api/admin/coupons/:id", requirePermission("coupons.delete"), async (req: AuthRequest, res: Response) => {
    try {
      await query("DELETE FROM coupons WHERE id = ?", [String(req.params.id)]);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "Could not delete coupon." });
    }
  });

  // Admin Sliders
  app.get("/api/admin/sliders", requirePermission("pages.view"), async (_req: AuthRequest, res: Response) => {
    try {
      const r = await query("SELECT * FROM hero_sliders ORDER BY sort_order ASC, created_at DESC");
      res.json(
        r.rows.map((row) => ({
          id: String(row.id),
          image_url: String(row.image_url),
          link_url: row.link_url ? String(row.link_url) : null,
          sort_order: toNum(row.sort_order),
          active: Boolean(row.active),
        }))
      );
    } catch {
      res.status(500).json({ error: "Failed to load sliders." });
    }
  });

  app.post("/api/admin/sliders", requirePermission("pages.create"), async (req: AuthRequest, res: Response) => {
    try {
      const b = req.body || {};
      const id = newId();
      await query(
        "INSERT INTO hero_sliders (id, image_url, link_url, sort_order, active, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        [id, String(b.image_url || ""), b.link_url || null, toNum(b.sort_order, 0), b.active === false ? 0 : 1, nowIso()]
      );
      res.status(201).json({ id, image_url: b.image_url, link_url: b.link_url || null, sort_order: toNum(b.sort_order, 0), active: b.active !== false });
    } catch {
      res.status(500).json({ error: "Failed to save slider." });
    }
  });

  app.put("/api/admin/sliders/:id", requirePermission("pages.edit"), async (req: AuthRequest, res: Response) => {
    try {
      const b = req.body || {};
      await query(
        "UPDATE hero_sliders SET image_url = ?, link_url = ?, sort_order = ?, active = ? WHERE id = ?",
        [String(b.image_url || ""), b.link_url || null, toNum(b.sort_order, 0), b.active === false ? 0 : 1, String(req.params.id)]
      );
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "Failed to update slider." });
    }
  });

  app.delete("/api/admin/sliders/:id", requirePermission("pages.delete"), async (req: AuthRequest, res: Response) => {
    try {
      await query("DELETE FROM hero_sliders WHERE id = ?", [String(req.params.id)]);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "Failed to delete slider." });
    }
  });

  // Admin Settings
  app.put("/api/admin/settings/:key", requireAnyPermission("settings.edit", "shipping.edit", "pages.edit"), async (req: AuthRequest, res: Response) => {
    try {
      const key = String(req.params.key || "").trim();
      if (!key || key === "payment_settings" || key === "moneyback_settings" || key === OTP_SETTINGS_KEY) {
        res.status(400).json({ error: "This setting is not supported." });
        return;
      }
      const shippingKeys = new Set(["shipping_rates", "free_delivery"]);
      const storeSettingsKeys = new Set(["header_settings", "footer_settings", "invoice_settings", "theme_settings"]);
      const requiredPerm = shippingKeys.has(key)
        ? "shipping.edit"
        : storeSettingsKeys.has(key)
        ? "settings.edit"
        : "pages.edit";
      if (!userHasPermission(req.authUser, requiredPerm)) {
        res.status(403).json({ error: "You do not have permission to update this setting." });
        return;
      }
      const valueJson = JSON.stringify(req.body?.value ?? {});
      await query(
        `INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        [key, valueJson, nowIso()]
      );
      res.json({ ok: true, key });
    } catch {
      res.status(500).json({ error: "Failed to save settings." });
    }
  });

  // Admin OTP & Account Recovery Settings (encrypted secrets stored in site_settings.otp_settings)
  const otpSettingsUpdateSchema = z.object({
    ttl_seconds: z.number().int().min(60, "Expiration must be at least 60 seconds.").max(1800, "Expiration cannot exceed 30 minutes."),
    resend_cooldown_seconds: z.number().int().min(15, "Resend cooldown must be at least 15 seconds.").max(300, "Resend cooldown cannot exceed 5 minutes."),
    max_attempts: z.number().int().min(3, "Max attempts must be at least 3.").max(10, "Max attempts cannot exceed 10."),
    max_resends: z.number().int().min(1, "Max resends must be at least 1.").max(10, "Max resends cannot exceed 10."),
    email_provider: z.enum(["none", "resend", "webhook"]),
    email_from: z.string().max(200).optional(),
    email_webhook_url: z.string().max(500).optional(),
    resend_api_key: z.string().max(500).optional(),
    clear_resend_api_key: z.boolean().optional(),
    email_webhook_key: z.string().max(500).optional(),
    clear_email_webhook_key: z.boolean().optional(),
    sms_provider: z.enum(["none", "twilio", "gateway"]),
    twilio_account_sid: z.string().max(120).optional(),
    twilio_from_number: z.string().max(40).optional(),
    twilio_auth_token: z.string().max(500).optional(),
    clear_twilio_auth_token: z.boolean().optional(),
    sms_api_url: z.string().max(500).optional(),
    sms_sender_id: z.string().max(60).optional(),
    sms_api_key: z.string().max(500).optional(),
    clear_sms_api_key: z.boolean().optional(),
  });

  app.get("/api/admin/otp-settings", requirePermission("settings.view"), async (_req: AuthRequest, res: Response) => {
    try {
      const stored = await loadStoredOtpSettings();
      res.json(buildMaskedOtpSettingsResponse(stored));
    } catch (err) {
      console.error("Load OTP settings error:", err instanceof Error ? err.message : "unknown");
      res.status(500).json({ error: "Failed to load OTP settings." });
    }
  });

  app.put("/api/admin/otp-settings", requirePermission("settings.edit"), async (req: AuthRequest, res: Response) => {
    try {
      const parsed = otpSettingsUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid OTP settings." });
        return;
      }
      const existing = await loadStoredOtpSettings();
      const merged = mergeOtpSettings(existing, parsed.data);
      await query(
        `INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        [OTP_SETTINGS_KEY, JSON.stringify(merged), nowIso()]
      );
      res.json(buildMaskedOtpSettingsResponse(merged));
    } catch (err) {
      if (err instanceof HttpError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error("Save OTP settings error:", err instanceof Error ? err.message : "unknown");
      res.status(500).json({ error: "Failed to save OTP settings." });
    }
  });

  app.post("/api/admin/otp-settings/test", requirePermission("settings.edit"), async (req: AuthRequest, res: Response) => {
    try {
      const channel = req.body?.channel === "phone" ? "phone" : req.body?.channel === "email" ? "email" : null;
      const target = String(req.body?.target || "").trim();
      if (!channel || !target) {
        res.status(400).json({ error: "Select a delivery channel and enter a valid test recipient." });
        return;
      }
      const normalized = normalizeIdentifier(target, channel);
      if (!normalized) {
        res.status(400).json({
          error:
            channel === "email"
              ? "Please enter a valid email address."
              : "Please enter a valid mobile number (e.g. 017XXXXXXXX or +88017XXXXXXXX).",
        });
        return;
      }
      const otpCfg = await loadOtpConfig();
      const code = generateOtpCode();
      const delivery = await deliverOtp(channel, normalized.value, "password_reset", code, otpCfg.ttlSeconds, otpCfg);
      if (!delivery.delivered) {
        res.status(502).json({ error: delivery.error || "Test delivery failed." });
        return;
      }
      res.json({
        ok: true,
        provider: delivery.provider,
        message: `Test ${channel === "email" ? "email" : "SMS"} sent via ${delivery.provider} to ${maskIdentifier(channel, normalized.value)}.`,
      });
    } catch (err) {
      console.error("OTP test delivery error:", err instanceof Error ? err.message : "unknown");
      res.status(500).json({ error: "Could not send test OTP message." });
    }
  });

  // Admin Abandoned Checkouts
  app.get("/api/admin/abandoned-checkouts", requireAnyPermission("incomplete_orders.view", "recovery_analytics.view"), async (_req: AuthRequest, res: Response) => {
    try {
      const r = await query("SELECT * FROM abandoned_checkouts ORDER BY updated_at DESC");
      res.json(r.rows.map((row) => formatAbandoned(row as Record<string, unknown>)));
    } catch {
      res.status(500).json({ error: "Failed to load incomplete orders." });
    }
  });

  app.post("/api/admin/abandoned-checkouts/:id/convert", requirePermission("incomplete_orders.edit"), async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id);
      const r = await query("SELECT * FROM abandoned_checkouts WHERE id = ?", [id]);
      const row = r.rows[0];
      if (!row) {
        res.status(404).json({ error: "Record not found." });
        return;
      }
      const ac = formatAbandoned(row as Record<string, unknown>);
      const orderId = newId();
      const orderNumber = `PC-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
      const now = nowIso();
      await query(
        `INSERT INTO orders (
          id, order_number, user_id, guest_email, guest_phone, shipping_address, items,
          subtotal, delivery_charge, discount_amount, total, order_status, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'pending', ?, ?, ?)`,
        [
          orderId,
          orderNumber,
          ac.user_id,
          ac.email,
          ac.phone,
          JSON.stringify({ name: ac.name || "Customer", phone: ac.phone || "", address: ac.address || "", city: ac.city || "Dhaka", area: ac.area || "inside_dhaka" }),
          JSON.stringify(ac.items),
          ac.subtotal,
          ac.delivery_charge,
          ac.total,
          ac.notes || "Converted from incomplete order",
          now,
          now,
        ]
      );
      await query(
        "UPDATE abandoned_checkouts SET status = 'recovered', recovered_order_id = ?, recovered_at = ?, updated_at = ? WHERE id = ?",
        [orderId, now, now, id]
      );
      res.json({ order_id: orderId, order_number: orderNumber });
    } catch {
      res.status(500).json({ error: "Failed to convert order." });
    }
  });

  app.delete("/api/admin/abandoned-checkouts/:id", requirePermission("incomplete_orders.delete"), async (req: AuthRequest, res: Response) => {
    try {
      await query("DELETE FROM abandoned_checkouts WHERE id = ?", [String(req.params.id)]);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "Failed to delete record." });
    }
  });

  // Admin Live Chat
  app.get("/api/admin/chat/rooms", requirePermission("live_chat.view"), async (_req: AuthRequest, res: Response) => {
    try {
      const r = await query("SELECT * FROM chat_rooms ORDER BY COALESCE(last_message_at, updated_at) DESC");
      res.json(r.rows);
    } catch {
      res.status(500).json({ error: "Failed to load chat rooms." });
    }
  });

  app.get("/api/admin/chat/rooms/:id/messages", requirePermission("live_chat.view"), async (req: AuthRequest, res: Response) => {
    try {
      const roomId = String(req.params.id);
      const msgs = await query("SELECT * FROM chat_messages WHERE room_id = ? ORDER BY created_at ASC", [roomId]);
      await query("UPDATE chat_rooms SET unread_admin = 0, updated_at = ? WHERE id = ?", [nowIso(), roomId]);
      res.json(msgs.rows);
    } catch {
      res.status(500).json({ error: "Failed to load messages." });
    }
  });

  app.post("/api/admin/chat/rooms/:id/messages", requirePermission("live_chat.edit"), async (req: AuthRequest, res: Response) => {
    try {
      const roomId = String(req.params.id);
      const text = String(req.body?.message || "").trim().slice(0, 2000);
      if (!text) {
        res.status(400).json({ error: "Message is required." });
        return;
      }
      const id = newId();
      const now = nowIso();
      const senderName = req.authUser?.full_name || "Support";
      await query(
        "INSERT INTO chat_messages (id, room_id, sender_type, sender_name, message, read, created_at) VALUES (?, ?, 'admin', ?, ?, 1, ?)",
        [id, roomId, senderName, text, now]
      );
      await query(
        "UPDATE chat_rooms SET last_message = ?, last_message_at = ?, unread_visitor = unread_visitor + 1, updated_at = ? WHERE id = ?",
        [text, now, now, roomId]
      );
      const msg = (await query("SELECT * FROM chat_messages WHERE id = ?", [id])).rows[0] as Record<string, unknown>;
      const updatedRoom = (await query("SELECT * FROM chat_rooms WHERE id = ?", [roomId])).rows[0] as Record<string, unknown>;
      broadcastChatMessage(roomId, msg, updatedRoom);
      res.status(201).json(msg);
    } catch {
      res.status(500).json({ error: "Failed to send reply." });
    }
  });

  app.patch("/api/admin/chat/rooms/:id/status", requirePermission("live_chat.edit"), async (req: AuthRequest, res: Response) => {
    try {
      const roomId = String(req.params.id);
      const status = req.body?.status === "closed" ? "closed" : "open";
      await query("UPDATE chat_rooms SET status = ?, updated_at = ? WHERE id = ?", [status, nowIso(), roomId]);
      const updatedRoom = (await query("SELECT * FROM chat_rooms WHERE id = ?", [roomId])).rows[0] as Record<string, unknown>;
      if (updatedRoom) broadcastRoomUpdate(updatedRoom);
      res.json(updatedRoom || { ok: true });
    } catch {
      res.status(500).json({ error: "Failed to update chat status." });
    }
  });

  // Admin Analytics & Reviews
  app.get("/api/admin/analytics/visitors", requirePermission("visitor_analytics.view"), async (req: AuthRequest, res: Response) => {
    try {
      const days = Math.min(90, Math.max(1, Number(req.query.days || 30)));
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
      const r = await query("SELECT * FROM page_views WHERE created_at >= ? ORDER BY created_at DESC LIMIT 5000", [since]);
      res.json(r.rows);
    } catch {
      res.status(500).json({ error: "Failed to load visitor analytics." });
    }
  });

  app.get("/api/admin/reviews", requirePermission("products.view"), async (_req: AuthRequest, res: Response) => {
    try {
      const r = await query("SELECT * FROM reviews ORDER BY created_at DESC");
      res.json(r.rows.map((row) => formatReview(row as Record<string, unknown>)));
    } catch {
      res.status(500).json({ error: "Failed to load reviews." });
    }
  });

  app.patch("/api/admin/reviews/:id", requirePermission("products.edit"), async (req: AuthRequest, res: Response) => {
    try {
      await query("UPDATE reviews SET approved = ? WHERE id = ?", [req.body?.approved ? 1 : 0, String(req.params.id)]);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "Failed to update review." });
    }
  });

  app.delete("/api/admin/reviews/:id", requirePermission("products.delete"), async (req: AuthRequest, res: Response) => {
    try {
      await query("DELETE FROM reviews WHERE id = ?", [String(req.params.id)]);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "Failed to delete review." });
    }
  });

  // ==================== RBAC: ROLES & EMPLOYEES ====================

  const roleSchema = z.object({
    name: z.string().trim().min(2, "Role name must be at least 2 characters.").max(60),
    description: z.string().trim().max(300).optional().default(""),
    permissions: z.array(z.string()).default([]),
  });

  const createEmployeeSchema = z.object({
    full_name: z.string().trim().min(1, "Full name is required.").max(120),
    identifier: z.string().trim().min(3, "Enter a valid email or mobile number.").max(200),
    password: z.string().min(6, "Password must be at least 6 characters.").max(128),
    role_ids: z.array(z.string().uuid()).min(1, "Assign at least one role."),
  });

  const updateEmployeeSchema = z.object({
    full_name: z.string().trim().min(1, "Full name is required.").max(120).optional(),
    role_ids: z.array(z.string().uuid()).optional(),
    password: z.string().min(6, "Password must be at least 6 characters.").max(128).optional().or(z.literal("")),
  });

  function hasAllRequestedPermissions(user: AuthRequest["authUser"], requested: string[]): boolean {
    if (!user) return false;
    if (user.isAdmin) return true;
    return requested.every((perm) => permissionGranted(user.permissions, user.isAdmin, perm));
  }

  app.get("/api/admin/permissions", requireAdminAccess, (_req: AuthRequest, res: Response) => {
    res.json({ modules: PERMISSION_MODULES });
  });

  app.get(
    "/api/admin/roles",
    requireAnyPermission("roles.view", "employees.view", "employees.create", "employees.edit"),
    async (_req: AuthRequest, res: Response) => {
      try {
        const r = await query(
          `SELECT cr.id, cr.name, cr.description, cr.permissions, cr.created_at, cr.updated_at,
                  COUNT(ucr.user_id) as employee_count
           FROM custom_roles cr
           LEFT JOIN user_custom_roles ucr ON ucr.role_id = cr.id
           GROUP BY cr.id
           ORDER BY cr.name ASC`
        );
        res.json(
          r.rows.map((row) => ({
            id: String(row.id),
            name: String(row.name),
            description: row.description ? String(row.description) : "",
            permissions: sanitizePermissions(parseJson<string[]>(row.permissions, [])),
            employee_count: toNum(row.employee_count, 0),
            created_at: String(row.created_at),
            updated_at: String(row.updated_at),
          }))
        );
      } catch {
        res.status(500).json({ error: "Failed to load roles." });
      }
    }
  );

  app.post("/api/admin/roles", requirePermission("roles.create"), async (req: AuthRequest, res: Response) => {
    try {
      const parsed = roleSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid role details." });
        return;
      }
      const cleanPerms = sanitizePermissions(parsed.data.permissions);
      if (!hasAllRequestedPermissions(req.authUser, cleanPerms)) {
        res.status(403).json({ error: "You cannot grant permissions that you do not possess." });
        return;
      }
      const dup = await query("SELECT id FROM custom_roles WHERE LOWER(name) = LOWER(?)", [parsed.data.name]);
      if (dup.rows.length > 0) {
        res.status(409).json({ error: "A role with this name already exists." });
        return;
      }
      const id = newId();
      const now = nowIso();
      await query(
        "INSERT INTO custom_roles (id, name, description, permissions, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        [id, parsed.data.name, parsed.data.description, JSON.stringify(cleanPerms), now, now]
      );
      res.status(201).json({
        id,
        name: parsed.data.name,
        description: parsed.data.description,
        permissions: cleanPerms,
        employee_count: 0,
        created_at: now,
        updated_at: now,
      });
    } catch {
      res.status(500).json({ error: "Failed to create role." });
    }
  });

  app.put("/api/admin/roles/:id", requirePermission("roles.edit"), async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id);
      const existing = await query("SELECT * FROM custom_roles WHERE id = ?", [id]);
      if (existing.rows.length === 0) {
        res.status(404).json({ error: "Role not found." });
        return;
      }
      const parsed = roleSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid role details." });
        return;
      }
      const cleanPerms = sanitizePermissions(parsed.data.permissions);
      const oldPerms = sanitizePermissions(parseJson<string[]>(existing.rows[0].permissions, []));
      if (!hasAllRequestedPermissions(req.authUser, oldPerms) || !hasAllRequestedPermissions(req.authUser, cleanPerms)) {
        res.status(403).json({ error: "You cannot modify permissions beyond your own access level." });
        return;
      }
      const dup = await query("SELECT id FROM custom_roles WHERE LOWER(name) = LOWER(?) AND id != ?", [parsed.data.name, id]);
      if (dup.rows.length > 0) {
        res.status(409).json({ error: "Another role with this name already exists." });
        return;
      }
      const now = nowIso();
      await query(
        "UPDATE custom_roles SET name = ?, description = ?, permissions = ?, updated_at = ? WHERE id = ?",
        [parsed.data.name, parsed.data.description, JSON.stringify(cleanPerms), now, id]
      );
      const cnt = await query("SELECT COUNT(*) as cnt FROM user_custom_roles WHERE role_id = ?", [id]);
      res.json({
        id,
        name: parsed.data.name,
        description: parsed.data.description,
        permissions: cleanPerms,
        employee_count: toNum(cnt.rows[0]?.cnt, 0),
        created_at: String(existing.rows[0].created_at),
        updated_at: now,
      });
    } catch {
      res.status(500).json({ error: "Failed to update role." });
    }
  });

  app.delete("/api/admin/roles/:id", requirePermission("roles.delete"), async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id);
      const existing = await query("SELECT id, permissions FROM custom_roles WHERE id = ?", [id]);
      if (existing.rows.length === 0) {
        res.status(404).json({ error: "Role not found." });
        return;
      }
      const oldPerms = sanitizePermissions(parseJson<string[]>(existing.rows[0].permissions, []));
      if (!hasAllRequestedPermissions(req.authUser, oldPerms)) {
        res.status(403).json({ error: "You cannot delete a role with permissions above your own access level." });
        return;
      }
      await query("DELETE FROM user_custom_roles WHERE role_id = ?", [id]);
      await query("DELETE FROM custom_roles WHERE id = ?", [id]);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "Failed to delete role." });
    }
  });

  app.get("/api/admin/employees", requirePermission("employees.view"), async (_req: AuthRequest, res: Response) => {
    try {
      const r = await query(
        `SELECT DISTINCT u.id, u.email, u.full_name, u.phone, u.created_at, u.updated_at
         FROM users u
         LEFT JOIN user_roles ur ON ur.user_id = u.id AND ur.role = 'admin'
         LEFT JOIN user_custom_roles ucr ON ucr.user_id = u.id
         WHERE ur.user_id IS NOT NULL OR ucr.user_id IS NOT NULL
         ORDER BY u.created_at ASC`
      );
      const employees = [];
      for (const row of r.rows) {
        const userId = String(row.id);
        const access = await getUserAccess(userId);
        employees.push({
          id: userId,
          email: publicEmail(row.email),
          full_name: row.full_name ? String(row.full_name) : null,
          phone: row.phone ? String(row.phone) : null,
          isAdmin: access.isAdmin,
          customRoles: access.customRoles,
          permissions_count: access.permissions.length,
          created_at: String(row.created_at),
          updated_at: String(row.updated_at),
        });
      }
      res.json(employees);
    } catch {
      res.status(500).json({ error: "Failed to load employees." });
    }
  });

  async function validateAssignableRoles(user: AuthRequest["authUser"], roleIds: string[]): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
    if (roleIds.length === 0) return { ok: true };
    const unique = Array.from(new Set(roleIds));
    const placeholders = unique.map(() => "?").join(",");
    const found = await query(`SELECT id, permissions FROM custom_roles WHERE id IN (${placeholders})`, unique);
    if (found.rows.length !== unique.length) {
      return { ok: false, status: 400, error: "One or more selected roles do not exist." };
    }
    if (!user?.isAdmin) {
      for (const row of found.rows) {
        const perms = sanitizePermissions(parseJson<string[]>(row.permissions, []));
        if (!hasAllRequestedPermissions(user, perms)) {
          return { ok: false, status: 403, error: "You cannot assign a role containing permissions you do not possess." };
        }
      }
    }
    return { ok: true };
  }

  app.post("/api/admin/employees", requirePermission("employees.create"), async (req: AuthRequest, res: Response) => {
    try {
      const parsed = createEmployeeSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid employee details." });
        return;
      }
      const normalized = normalizeIdentifier(parsed.data.identifier);
      if (!normalized) {
        res.status(400).json({ error: "Enter a valid email address or mobile number." });
        return;
      }

      const roleCheck = await validateAssignableRoles(req.authUser, parsed.data.role_ids);
      if (!roleCheck.ok) {
        res.status(roleCheck.status).json({ error: roleCheck.error });
        return;
      }

      const { channel, value } = normalized;
      const existing =
        channel === "email"
          ? await query("SELECT id FROM users WHERE email = ?", [value])
          : await query("SELECT id FROM users WHERE phone_normalized = ?", [value]);
      if (existing.rows.length > 0) {
        res.status(409).json({
          error:
            channel === "email"
              ? "An account with this email already exists. Edit their role from the employee list or use another email."
              : "An account with this mobile number already exists.",
        });
        return;
      }

      const userId = newId();
      const now = nowIso();
      const { hash, salt } = hashPassword(parsed.data.password);
      const dbEmail = channel === "email" ? value : makePhoneOnlyEmailPlaceholder(value);
      const dbPhone = channel === "phone" ? value : null;
      const dbPhoneNormalized = channel === "phone" ? value : null;

      await query(
        `INSERT INTO users (
          id, email, password_hash, salt, full_name, phone, phone_normalized,
          email_verified, phone_verified, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          userId,
          dbEmail,
          hash,
          salt,
          parsed.data.full_name,
          dbPhone,
          dbPhoneNormalized,
          channel === "email" ? 1 : 0,
          channel === "phone" ? 1 : 0,
          now,
          now,
        ]
      );
      await query(
        "INSERT OR IGNORE INTO user_roles (id, user_id, role, created_at) VALUES (?, ?, 'user', ?)",
        [newId(), userId, now]
      );
      for (const roleId of Array.from(new Set(parsed.data.role_ids))) {
        await query(
          "INSERT OR IGNORE INTO user_custom_roles (id, user_id, role_id, created_at) VALUES (?, ?, ?, ?)",
          [newId(), userId, roleId, now]
        );
      }

      const access = await getUserAccess(userId);
      res.status(201).json({
        id: userId,
        email: channel === "email" ? value : null,
        full_name: parsed.data.full_name,
        phone: dbPhone,
        isAdmin: access.isAdmin,
        customRoles: access.customRoles,
        permissions_count: access.permissions.length,
        created_at: now,
        updated_at: now,
      });
    } catch {
      res.status(500).json({ error: "Failed to create employee account." });
    }
  });

  app.put("/api/admin/employees/:id", requirePermission("employees.edit"), async (req: AuthRequest, res: Response) => {
    try {
      const targetId = String(req.params.id);
      const parsed = updateEmployeeSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid employee update." });
        return;
      }

      const userRow = (await query("SELECT * FROM users WHERE id = ?", [targetId])).rows[0];
      if (!userRow) {
        res.status(404).json({ error: "Employee account not found." });
        return;
      }
      const targetAccess = await getUserAccess(targetId);
      if (targetAccess.isAdmin && !req.authUser?.isAdmin) {
        res.status(403).json({ error: "Only the business owner can edit an administrator account." });
        return;
      }
      if (!req.authUser?.isAdmin && !hasAllRequestedPermissions(req.authUser, targetAccess.permissions)) {
        res.status(403).json({ error: "You cannot modify an employee who has permissions above your own access level." });
        return;
      }

      if (parsed.data.role_ids !== undefined) {
        if (!req.authUser?.isAdmin && targetId === req.authUser?.id) {
          res.status(403).json({ error: "You cannot change your own role assignment." });
          return;
        }
        const roleCheck = await validateAssignableRoles(req.authUser, parsed.data.role_ids);
        if (!roleCheck.ok) {
          res.status(roleCheck.status).json({ error: roleCheck.error });
          return;
        }
      }

      const now = nowIso();
      if (parsed.data.full_name !== undefined) {
        await query("UPDATE users SET full_name = ?, updated_at = ? WHERE id = ?", [
          parsed.data.full_name,
          now,
          targetId,
        ]);
      }

      if (parsed.data.password && parsed.data.password.length >= 6) {
        const { hash, salt } = hashPassword(parsed.data.password);
        await query("UPDATE users SET password_hash = ?, salt = ?, updated_at = ? WHERE id = ?", [
          hash,
          salt,
          now,
          targetId,
        ]);
        await query("DELETE FROM sessions WHERE user_id = ?", [targetId]);
      }

      if (parsed.data.role_ids !== undefined) {
        await query("DELETE FROM user_custom_roles WHERE user_id = ?", [targetId]);
        for (const roleId of Array.from(new Set(parsed.data.role_ids))) {
          await query(
            "INSERT OR IGNORE INTO user_custom_roles (id, user_id, role_id, created_at) VALUES (?, ?, ?, ?)",
            [newId(), targetId, roleId, now]
          );
        }
      }

      const nextAccess = await getUserAccess(targetId);
      const updated = (await query("SELECT id, email, full_name, phone, created_at, updated_at FROM users WHERE id = ?", [targetId])).rows[0];
      res.json({
        id: targetId,
        email: publicEmail(updated?.email),
        full_name: updated?.full_name ? String(updated.full_name) : null,
        phone: updated?.phone ? String(updated.phone) : null,
        isAdmin: nextAccess.isAdmin,
        customRoles: nextAccess.customRoles,
        permissions_count: nextAccess.permissions.length,
        created_at: String(updated?.created_at || now),
        updated_at: String(updated?.updated_at || now),
      });
    } catch {
      res.status(500).json({ error: "Failed to update employee account." });
    }
  });

  app.delete("/api/admin/employees/:id", requirePermission("employees.delete"), async (req: AuthRequest, res: Response) => {
    try {
      const targetId = String(req.params.id);
      if (targetId === req.authUser?.id) {
        res.status(400).json({ error: "You cannot remove your own access." });
        return;
      }
      const targetAccess = await getUserAccess(targetId);
      if (targetAccess.isAdmin) {
        res.status(403).json({ error: "The business owner account cannot be removed." });
        return;
      }
      if (!req.authUser?.isAdmin && !hasAllRequestedPermissions(req.authUser, targetAccess.permissions)) {
        res.status(403).json({ error: "You cannot remove an employee who has permissions above your own access level." });
        return;
      }
      await query("DELETE FROM user_custom_roles WHERE user_id = ?", [targetId]);
      await query("DELETE FROM sessions WHERE user_id = ?", [targetId]);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "Failed to revoke employee access." });
    }
  });

  // Assign an existing registered customer/user a custom role
  app.get("/api/admin/employees/lookup", requireAnyPermission("employees.create", "employees.edit"), async (req: AuthRequest, res: Response) => {
    try {
      const q = String(req.query.q || "").trim().toLowerCase();
      if (q.length < 2) {
        res.json([]);
        return;
      }
      const like = `%${q}%`;
      const r = await query(
        `SELECT u.id, u.email, u.full_name, u.phone
         FROM users u
         LEFT JOIN user_roles ur ON ur.user_id = u.id AND ur.role = 'admin'
         WHERE ur.user_id IS NULL
           AND (LOWER(u.email) LIKE ? OR LOWER(COALESCE(u.phone, '')) LIKE ? OR LOWER(COALESCE(u.full_name, '')) LIKE ?)
         LIMIT 10`,
        [like, like, like]
      );
      res.json(
        r.rows.map((row) => ({
          id: String(row.id),
          email: publicEmail(row.email),
          full_name: row.full_name ? String(row.full_name) : null,
          phone: row.phone ? String(row.phone) : null,
        }))
      );
    } catch {
      res.status(500).json({ error: "Failed to search users." });
    }
  });

  // ==================== LANDING PAGES, TRACKING & ANALYTICS ====================

  const landingSectionSchema = z.object({
    id: z.string().min(1).max(80),
    type: z.enum([
      "hero",
      "product_info",
      "gallery",
      "features",
      "offer",
      "testimonials",
      "faq",
      "cta",
      "order_form",
      "custom_content",
    ]),
    enabled: z.boolean(),
    title: z.string().max(200).optional(),
    subtitle: z.string().max(500).optional(),
    badge: z.string().max(80).optional(),
    body: z.string().max(4000).optional(),
    image_url: z.string().max(1000).optional(),
    button_text: z.string().max(80).optional(),
    highlight_text: z.string().max(160).optional(),
    items: z
      .array(
        z.object({
          title: z.string().max(160),
          description: z.string().max(500),
        })
      )
      .max(20)
      .optional(),
    testimonials: z
      .array(
        z.object({
          name: z.string().max(120),
          rating: z.number().min(1).max(5),
          comment: z.string().max(600),
          location: z.string().max(100).optional(),
        })
      )
      .max(20)
      .optional(),
    faqs: z
      .array(
        z.object({
          question: z.string().max(240),
          answer: z.string().max(1000),
        })
      )
      .max(20)
      .optional(),
  });

  const landingSeoSchema = z
    .object({
      meta_title: z.string().max(160).optional(),
      meta_description: z.string().max(400).optional(),
      meta_keywords: z.string().max(300).optional(),
      og_title: z.string().max(160).optional(),
      og_description: z.string().max(400).optional(),
      og_image: z.string().max(1000).optional(),
      canonical_url: z.string().max(500).optional(),
    })
    .optional()
    .default({});

  const landingTrackingSchema = z
    .object({
      enabled: z.boolean().default(true),
      pixel_id_override: z.string().max(40).optional().default(""),
      ga_measurement_id: z.string().max(40).optional().default(""),
      gtm_container_id: z.string().max(40).optional().default(""),
    })
    .optional()
    .default({ enabled: true, pixel_id_override: "", ga_measurement_id: "", gtm_container_id: "" });

  const landingPagePayloadSchema = z.object({
    title: z.string().trim().min(2, "Title is required.").max(160),
    slug: z.string().trim().min(2, "URL slug is required.").max(100),
    product_id: z.string().trim().min(1, "Select an associated product."),
    template: z.enum(["direct_conversion", "bold_campaign", "minimal_showcase"]).default("direct_conversion"),
    status: z.enum(["draft", "published", "unpublished"]).default("draft"),
    campaign_name: z.string().trim().max(160).optional().default(""),
    sections: z.array(landingSectionSchema).max(30),
    seo: landingSeoSchema,
    tracking: landingTrackingSchema,
  });

  const trackingEventSchema = z.object({
    event_id: z.string().trim().min(6).max(120),
    event_name: z.enum(["page_view", "product_view", "add_to_cart", "initiate_checkout", "add_payment_info"]),
    landing_page_id: z.string().max(120).optional().nullable(),
    product_id: z.string().max(120).optional().nullable(),
    visitor_id: z.string().max(120).optional().nullable(),
    session_id: z.string().max(120).optional().nullable(),
    path: z.string().max(400).optional().nullable(),
    referrer: z.string().max(500).optional().nullable(),
    utm_source: z.string().max(120).optional().nullable(),
    utm_medium: z.string().max(120).optional().nullable(),
    utm_campaign: z.string().max(160).optional().nullable(),
    utm_content: z.string().max(160).optional().nullable(),
    fbclid: z.string().max(250).optional().nullable(),
    gclid: z.string().max(250).optional().nullable(),
    fbp: z.string().max(200).optional().nullable(),
    fbc: z.string().max(200).optional().nullable(),
    event_source_url: z.string().max(500).optional().nullable(),
    value: z.number().nonnegative().max(10000000).optional().nullable(),
    currency: z.string().max(8).optional().default("BDT"),
    content_name: z.string().max(200).optional().nullable(),
    num_items: z.number().int().positive().max(999).optional().nullable(),
  });

  const trackingSettingsSchema = z.object({
    enabled: z.boolean(),
    pixel_id: z.string().trim().max(40).optional().default(""),
    capi_access_token: z.string().trim().max(1000).optional(),
    clear_capi_token: z.boolean().optional().default(false),
    test_event_code: z.string().trim().max(80).optional().default(""),
    ga_measurement_id: z.string().trim().max(40).optional().default(""),
    gtm_container_id: z.string().trim().max(40).optional().default(""),
  });

  // Public tracking configuration (never exposes secrets)
  app.get("/api/tracking/config", async (_req: Request, res: Response) => {
    try {
      const cfg = await getPublicTrackingSettings();
      res.json(cfg);
    } catch {
      res.status(500).json({ error: "Failed to load tracking configuration." });
    }
  });

  // Public rate-limited event collector (deduplicated via event_id)
  app.post("/api/tracking/event", async (req: Request, res: Response) => {
    try {
      const ip = extractClientIp(req.headers, req.ip);
      const rl = checkRateLimit(`track:${ip}`, 180, 60_000);
      if (!rl.allowed) {
        res.status(429).json({ error: "Too many tracking events." });
        return;
      }

      const parsed = trackingEventSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid event payload." });
        return;
      }
      const d = parsed.data;

      let verifiedLpId: string | null = null;
      let pageTrackingEnabled = true;
      let pixelIdOverride: string | null = null;
      if (d.landing_page_id) {
        const lpRes = await query("SELECT id, tracking FROM landing_pages WHERE id = ? LIMIT 1", [d.landing_page_id]);
        if (lpRes.rows[0]) {
          verifiedLpId = String(lpRes.rows[0].id);
          const po = readPagePixelOverride(lpRes.rows[0] as Record<string, unknown>);
          pageTrackingEnabled = po.enabled;
          pixelIdOverride = po.pixelId;
        }
      }

      const trafficSource = classifyTrafficSource({
        utmSource: d.utm_source,
        utmMedium: d.utm_medium,
        referrer: d.referrer,
        fbclid: d.fbclid,
        gclid: d.gclid,
      });

      const insertRes = await query(
        `INSERT OR IGNORE INTO tracking_events (
          id, event_id, event_name, landing_page_id, product_id, order_id,
          visitor_id, session_id, path, referrer, traffic_source,
          utm_source, utm_medium, utm_campaign, utm_content, value, currency, created_at
        ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          newId(),
          d.event_id,
          d.event_name,
          verifiedLpId,
          d.product_id || null,
          d.visitor_id || null,
          d.session_id || null,
          d.path || "/",
          d.referrer || null,
          trafficSource,
          d.utm_source || null,
          d.utm_medium || null,
          d.utm_campaign || null,
          d.utm_content || null,
          d.value ?? null,
          d.currency || "BDT",
          nowIso(),
        ]
      );

      // Only forward to Meta CAPI if newly inserted (deduplicated) and allowed on page
      const wasInserted = Number(insertRes.rowsAffected || 0) > 0;
      if (wasInserted && pageTrackingEnabled) {
        const capiEventMap: Record<string, "PageView" | "ViewContent" | "AddToCart" | "InitiateCheckout" | "AddPaymentInfo"> = {
          page_view: "PageView",
          product_view: "ViewContent",
          add_to_cart: "AddToCart",
          initiate_checkout: "InitiateCheckout",
          add_payment_info: "AddPaymentInfo",
        };
        const capiName = capiEventMap[d.event_name];
        if (capiName) {
          void sendMetaCapiEvent({
            eventName: capiName,
            eventId: d.event_id,
            eventSourceUrl: d.event_source_url || null,
            pixelIdOverride,
            clientIp: ip,
            userAgent: String(req.headers["user-agent"] || ""),
            fbp: d.fbp || null,
            fbc: d.fbc || null,
            value: d.value ?? undefined,
            currency: d.currency || "BDT",
            contentIds: d.product_id ? [d.product_id] : undefined,
            contentName: d.content_name || undefined,
            numItems: d.num_items ?? undefined,
          });
        }
      }

      res.status(202).json({ ok: true, deduplicated: !wasInserted });
    } catch {
      res.status(500).json({ error: "Failed to record tracking event." });
    }
  });

  // Public landing page renderer data (published only, live product sync)
  app.get("/api/landing-pages/:slug", async (req: Request, res: Response) => {
    try {
      const slug = slugifyLanding(String(req.params.slug || ""));
      if (!slug) {
        res.status(404).json({ error: "Landing page not found." });
        return;
      }
      const lpRes = await query("SELECT * FROM landing_pages WHERE slug = ? AND status = 'published' LIMIT 1", [slug]);
      if (!lpRes.rows[0]) {
        res.status(404).json({ error: "Landing page not found." });
        return;
      }
      const page = formatLandingPage(lpRes.rows[0] as Record<string, unknown>);
      const prodRes = await query("SELECT * FROM products WHERE id = ? LIMIT 1", [page.product_id]);
      const product = prodRes.rows[0] ? formatProduct(prodRes.rows[0] as Record<string, unknown>) : null;
      const globalTracking = await getPublicTrackingSettings();
      const effectiveTracking = {
        enabled: globalTracking.enabled && page.tracking.enabled,
        pixel_id: page.tracking.pixel_id_override || globalTracking.pixel_id,
        ga_measurement_id: page.tracking.ga_measurement_id || globalTracking.ga_measurement_id,
        gtm_container_id: page.tracking.gtm_container_id || globalTracking.gtm_container_id,
      };
      res.json({
        ...page,
        product,
        effective_tracking: effectiveTracking,
      });
    } catch {
      res.status(500).json({ error: "Failed to load landing page." });
    }
  });

  // Admin: List landing pages with live product and basic stats
  app.get("/api/admin/landing-pages", requirePermission("landing_pages.view"), async (_req: AuthRequest, res: Response) => {
    try {
      const [lpRes, prodRes, viewsRes, ordersRes] = await Promise.all([
        query("SELECT * FROM landing_pages ORDER BY created_at DESC"),
        query("SELECT * FROM products"),
        query(
          `SELECT landing_page_id, COUNT(*) AS views
           FROM tracking_events
           WHERE landing_page_id IS NOT NULL AND event_name = 'page_view'
           GROUP BY landing_page_id`
        ),
        query(
          `SELECT landing_page_id,
                  COUNT(*) AS orders,
                  COALESCE(SUM(CASE WHEN order_status != 'cancelled' THEN total ELSE 0 END), 0) AS revenue
           FROM orders
           WHERE landing_page_id IS NOT NULL AND trashed_at IS NULL
           GROUP BY landing_page_id`
        ),
      ]);

      const productMap = new Map<string, ReturnType<typeof formatProduct>>();
      for (const r of prodRes.rows) {
        const p = formatProduct(r as Record<string, unknown>);
        productMap.set(p.id, p);
      }

      const viewsMap = new Map<string, number>();
      for (const r of viewsRes.rows) {
        viewsMap.set(String(r.landing_page_id), toNum(r.views, 0));
      }

      const ordersMap = new Map<string, { orders: number; revenue: number }>();
      for (const r of ordersRes.rows) {
        ordersMap.set(String(r.landing_page_id), {
          orders: toNum(r.orders, 0),
          revenue: toNum(r.revenue, 0),
        });
      }

      const result = lpRes.rows.map((row) => {
        const page = formatLandingPage(row as Record<string, unknown>);
        const views = viewsMap.get(page.id) || 0;
        const ord = ordersMap.get(page.id) || { orders: 0, revenue: 0 };
        const conversion_rate = views > 0 ? Number(((ord.orders / views) * 100).toFixed(2)) : 0;
        return {
          ...page,
          product: productMap.get(page.product_id) || null,
          stats: {
            views,
            orders: ord.orders,
            revenue: ord.revenue,
            conversion_rate,
          },
        };
      });

      res.json(result);
    } catch {
      res.status(500).json({ error: "Failed to load landing pages." });
    }
  });

  // Admin: Get single landing page by id
  app.get("/api/admin/landing-pages/:id", requirePermission("landing_pages.view"), async (req: AuthRequest, res: Response) => {
    try {
      const lpRes = await query("SELECT * FROM landing_pages WHERE id = ? LIMIT 1", [req.params.id]);
      if (!lpRes.rows[0]) {
        res.status(404).json({ error: "Landing page not found." });
        return;
      }
      const page = formatLandingPage(lpRes.rows[0] as Record<string, unknown>);
      const prodRes = await query("SELECT * FROM products WHERE id = ? LIMIT 1", [page.product_id]);
      res.json({
        ...page,
        product: prodRes.rows[0] ? formatProduct(prodRes.rows[0] as Record<string, unknown>) : null,
      });
    } catch {
      res.status(500).json({ error: "Failed to load landing page." });
    }
  });

  // Admin: Create landing page
  app.post("/api/admin/landing-pages", requirePermission("landing_pages.create"), async (req: AuthRequest, res: Response) => {
    try {
      const parsed = landingPagePayloadSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid landing page data." });
        return;
      }
      const d = parsed.data;
      const slug = slugifyLanding(d.slug);
      if (!slug) {
        res.status(400).json({ error: "Please enter a valid URL slug." });
        return;
      }

      const prodRes = await query("SELECT id FROM products WHERE id = ? LIMIT 1", [d.product_id]);
      if (!prodRes.rows[0]) {
        res.status(400).json({ error: "Selected product does not exist." });
        return;
      }

      const dup = await query("SELECT id FROM landing_pages WHERE slug = ? LIMIT 1", [slug]);
      if (dup.rows[0]) {
        res.status(409).json({ error: `URL slug "/landing/${slug}" is already in use.` });
        return;
      }

      const id = newId();
      const now = nowIso();
      const publishedAt = d.status === "published" ? now : null;
      await query(
        `INSERT INTO landing_pages (
          id, title, slug, product_id, template, status, campaign_name,
          sections, seo, tracking, created_by, created_at, updated_at, published_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          d.title,
          slug,
          d.product_id,
          d.template,
          d.status,
          d.campaign_name || "",
          JSON.stringify(d.sections),
          JSON.stringify(d.seo || {}),
          JSON.stringify(d.tracking || { enabled: true }),
          req.authUser?.id || null,
          now,
          now,
          publishedAt,
        ]
      );

      const created = await query("SELECT * FROM landing_pages WHERE id = ?", [id]);
      res.status(201).json(formatLandingPage(created.rows[0] as Record<string, unknown>));
    } catch (err) {
      console.error("Create landing page error:", err);
      res.status(500).json({ error: "Could not create landing page." });
    }
  });

  // Admin: Update landing page
  app.put("/api/admin/landing-pages/:id", requirePermission("landing_pages.edit"), async (req: AuthRequest, res: Response) => {
    try {
      const existingRes = await query("SELECT * FROM landing_pages WHERE id = ? LIMIT 1", [req.params.id]);
      if (!existingRes.rows[0]) {
        res.status(404).json({ error: "Landing page not found." });
        return;
      }
      const existing = existingRes.rows[0] as Record<string, unknown>;

      const parsed = landingPagePayloadSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid landing page data." });
        return;
      }
      const d = parsed.data;
      const slug = slugifyLanding(d.slug);
      if (!slug) {
        res.status(400).json({ error: "Please enter a valid URL slug." });
        return;
      }

      const prodRes = await query("SELECT id FROM products WHERE id = ? LIMIT 1", [d.product_id]);
      if (!prodRes.rows[0]) {
        res.status(400).json({ error: "Selected product does not exist." });
        return;
      }

      const dup = await query("SELECT id FROM landing_pages WHERE slug = ? AND id != ? LIMIT 1", [slug, req.params.id]);
      if (dup.rows[0]) {
        res.status(409).json({ error: `URL slug "/landing/${slug}" is already in use.` });
        return;
      }

      const now = nowIso();
      const publishedAt =
        d.status === "published"
          ? existing.published_at
            ? String(existing.published_at)
            : now
          : existing.published_at
            ? String(existing.published_at)
            : null;

      await query(
        `UPDATE landing_pages SET
          title = ?, slug = ?, product_id = ?, template = ?, status = ?, campaign_name = ?,
          sections = ?, seo = ?, tracking = ?, updated_at = ?, published_at = ?
         WHERE id = ?`,
        [
          d.title,
          slug,
          d.product_id,
          d.template,
          d.status,
          d.campaign_name || "",
          JSON.stringify(d.sections),
          JSON.stringify(d.seo || {}),
          JSON.stringify(d.tracking || { enabled: true }),
          now,
          publishedAt,
          req.params.id,
        ]
      );

      const updated = await query("SELECT * FROM landing_pages WHERE id = ?", [req.params.id]);
      res.json(formatLandingPage(updated.rows[0] as Record<string, unknown>));
    } catch (err) {
      console.error("Update landing page error:", err);
      res.status(500).json({ error: "Could not update landing page." });
    }
  });

  // Admin: Duplicate landing page
  app.post("/api/admin/landing-pages/:id/duplicate", requirePermission("landing_pages.create"), async (req: AuthRequest, res: Response) => {
    try {
      const existingRes = await query("SELECT * FROM landing_pages WHERE id = ? LIMIT 1", [req.params.id]);
      if (!existingRes.rows[0]) {
        res.status(404).json({ error: "Landing page not found." });
        return;
      }
      const src = existingRes.rows[0] as Record<string, unknown>;
      const baseSlug = slugifyLanding(`${String(src.slug)}-copy`) || "landing-copy";
      let candidate = baseSlug;
      let counter = 2;
      while (true) {
        const chk = await query("SELECT id FROM landing_pages WHERE slug = ? LIMIT 1", [candidate]);
        if (!chk.rows[0]) break;
        candidate = `${baseSlug}-${counter++}`;
        if (counter > 50) {
          candidate = `${baseSlug}-${crypto.randomBytes(2).toString("hex")}`;
          break;
        }
      }

      const id = newId();
      const now = nowIso();
      await query(
        `INSERT INTO landing_pages (
          id, title, slug, product_id, template, status, campaign_name,
          sections, seo, tracking, created_by, created_at, updated_at, published_at
        ) VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, NULL)`,
        [
          id,
          `${String(src.title)} (Copy)`,
          candidate,
          String(src.product_id),
          String(src.template || "direct_conversion"),
          src.campaign_name ? String(src.campaign_name) : "",
          String(src.sections || "[]"),
          String(src.seo || "{}"),
          String(src.tracking || "{}"),
          req.authUser?.id || null,
          now,
          now,
        ]
      );
      const created = await query("SELECT * FROM landing_pages WHERE id = ?", [id]);
      res.status(201).json(formatLandingPage(created.rows[0] as Record<string, unknown>));
    } catch {
      res.status(500).json({ error: "Could not duplicate landing page." });
    }
  });

  // Admin: Quick status toggle (draft | published | unpublished)
  app.patch("/api/admin/landing-pages/:id/status", requirePermission("landing_pages.edit"), async (req: AuthRequest, res: Response) => {
    try {
      const parsed = z.object({ status: z.enum(["draft", "published", "unpublished"]) }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid status value." });
        return;
      }
      const existingRes = await query("SELECT * FROM landing_pages WHERE id = ? LIMIT 1", [req.params.id]);
      if (!existingRes.rows[0]) {
        res.status(404).json({ error: "Landing page not found." });
        return;
      }
      const now = nowIso();
      const publishedAt =
        parsed.data.status === "published"
          ? existingRes.rows[0].published_at
            ? String(existingRes.rows[0].published_at)
            : now
          : existingRes.rows[0].published_at
            ? String(existingRes.rows[0].published_at)
            : null;
      await query("UPDATE landing_pages SET status = ?, published_at = ?, updated_at = ? WHERE id = ?", [
        parsed.data.status,
        publishedAt,
        now,
        req.params.id,
      ]);
      const updated = await query("SELECT * FROM landing_pages WHERE id = ?", [req.params.id]);
      res.json(formatLandingPage(updated.rows[0] as Record<string, unknown>));
    } catch {
      res.status(500).json({ error: "Could not update landing page status." });
    }
  });

  // Admin: Delete landing page
  app.delete("/api/admin/landing-pages/:id", requirePermission("landing_pages.delete"), async (req: AuthRequest, res: Response) => {
    try {
      const existingRes = await query("SELECT id FROM landing_pages WHERE id = ? LIMIT 1", [req.params.id]);
      if (!existingRes.rows[0]) {
        res.status(404).json({ error: "Landing page not found." });
        return;
      }
      await query("DELETE FROM landing_pages WHERE id = ?", [req.params.id]);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "Could not delete landing page." });
    }
  });

  // Admin: Tracking & Meta Pixel/CAPI Settings
  app.get("/api/admin/tracking-settings", requirePermission("tracking.view"), async (_req: AuthRequest, res: Response) => {
    try {
      const settings = await getAdminTrackingSettings();
      res.json(settings);
    } catch {
      res.status(500).json({ error: "Failed to load tracking settings." });
    }
  });

  app.put("/api/admin/tracking-settings", requirePermission("tracking.edit"), async (req: AuthRequest, res: Response) => {
    try {
      const parsed = trackingSettingsSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid tracking settings." });
        return;
      }
      const d = parsed.data;
      if (d.pixel_id && !/^\d{6,24}$/.test(d.pixel_id)) {
        res.status(400).json({ error: "Meta Pixel ID must contain 6 to 24 digits." });
        return;
      }

      const existing = await getRawTrackingSettings();
      let tokenEnc: string | null = existing?.capi_access_token_enc || null;

      if (d.clear_capi_token) {
        tokenEnc = null;
      } else if (d.capi_access_token && d.capi_access_token.trim().length > 0) {
        if (!isEncryptionConfigured()) {
          res.status(503).json({
            error: "CREDENTIAL_ENCRYPTION_KEY is not configured. Set it in Settings → Secrets before saving a CAPI access token.",
          });
          return;
        }
        tokenEnc = encryptSecret(d.capi_access_token.trim());
      }

      const now = nowIso();
      await query(
        `INSERT INTO tracking_settings (
          id, enabled, pixel_id, capi_access_token_enc, test_event_code, ga_measurement_id, gtm_container_id, updated_at
        ) VALUES ('default', ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          enabled = excluded.enabled,
          pixel_id = excluded.pixel_id,
          capi_access_token_enc = excluded.capi_access_token_enc,
          test_event_code = excluded.test_event_code,
          ga_measurement_id = excluded.ga_measurement_id,
          gtm_container_id = excluded.gtm_container_id,
          updated_at = excluded.updated_at`,
        [
          d.enabled ? 1 : 0,
          d.pixel_id || null,
          tokenEnc,
          d.test_event_code || null,
          d.ga_measurement_id || null,
          d.gtm_container_id || null,
          now,
        ]
      );

      const updated = await getAdminTrackingSettings();
      res.json(updated);
    } catch {
      res.status(500).json({ error: "Could not save tracking settings." });
    }
  });

  app.post("/api/admin/tracking-settings/test", requirePermission("tracking.edit"), async (req: AuthRequest, res: Response) => {
    try {
      const testCode = typeof req.body?.test_event_code === "string" ? req.body.test_event_code.trim().slice(0, 80) : "";
      const row = await getRawTrackingSettings();
      if (!row || !row.pixel_id) {
        res.status(400).json({ error: "Save a valid Meta Pixel ID before running a test." });
        return;
      }
      if (!row.capi_access_token_enc) {
        res.status(400).json({ error: "Save a Meta Conversion API access token before running a server test." });
        return;
      }
      if (!isEncryptionConfigured()) {
        res.status(503).json({ error: "CREDENTIAL_ENCRYPTION_KEY is not configured in server secrets." });
        return;
      }

      const result = await sendMetaCapiEvent({
        eventName: "PageView",
        eventId: `test_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
        eventSourceUrl: typeof req.body?.url === "string" ? req.body.url.slice(0, 500) : undefined,
        clientIp: extractClientIp(req.headers, req.ip),
        userAgent: String(req.headers["user-agent"] || ""),
        forceTestCode: testCode || row.test_event_code || "TEST",
      });
      res.json(result);
    } catch {
      res.status(500).json({ error: "Tracking test failed." });
    }
  });

  // Admin: Landing Page Analytics & Campaign Performance
  app.get(
    "/api/admin/landing-analytics",
    requireAnyPermission("landing_pages.view", "reports.view"),
    async (req: AuthRequest, res: Response) => {
      try {
        const fromParam = String(req.query.from || "").trim();
        const toParam = String(req.query.to || "").trim();
        const groupParam = String(req.query.group || "daily").toLowerCase();
        const lpIdFilter = String(req.query.landing_page_id || "").trim();

        const now = new Date();
        const defaultFrom = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        const defaultTo = now.toISOString().slice(0, 10);
        const fromDate = /^\d{4}-\d{2}-\d{2}$/.test(fromParam) ? fromParam : defaultFrom;
        const toDate = /^\d{4}-\d{2}-\d{2}$/.test(toParam) ? toParam : defaultTo;
        const fromIso = `${fromDate}T00:00:00.000Z`;
        const toIso = `${toDate}T23:59:59.999Z`;
        const group: "daily" | "weekly" | "monthly" =
          groupParam === "weekly" ? "weekly" : groupParam === "monthly" ? "monthly" : "daily";

        const [pagesRes, eventsRes, ordersRes] = await Promise.all([
          query("SELECT id, title, slug, campaign_name, status, product_id FROM landing_pages ORDER BY created_at DESC"),
          lpIdFilter
            ? query(
                `SELECT event_name, landing_page_id, visitor_id, traffic_source, utm_source, utm_medium, utm_campaign, utm_content, value, created_at
                 FROM tracking_events
                 WHERE created_at >= ? AND created_at <= ? AND landing_page_id = ?`,
                [fromIso, toIso, lpIdFilter]
              )
            : query(
                `SELECT event_name, landing_page_id, visitor_id, traffic_source, utm_source, utm_medium, utm_campaign, utm_content, value, created_at
                 FROM tracking_events
                 WHERE created_at >= ? AND created_at <= ?`,
                [fromIso, toIso]
              ),
          lpIdFilter
            ? query(
                `SELECT id, landing_page_id, source_type, source_label, traffic_source, utm_source, utm_medium, utm_campaign, utm_content, order_status, total, created_at
                 FROM orders
                 WHERE trashed_at IS NULL AND created_at >= ? AND created_at <= ? AND landing_page_id = ?`,
                [fromIso, toIso, lpIdFilter]
              )
            : query(
                `SELECT id, landing_page_id, source_type, source_label, traffic_source, utm_source, utm_medium, utm_campaign, utm_content, order_status, total, created_at
                 FROM orders
                 WHERE trashed_at IS NULL AND created_at >= ? AND created_at <= ?`,
                [fromIso, toIso]
              ),
        ]);

        const pages = pagesRes.rows.map((r) => ({
          id: String(r.id),
          title: String(r.title),
          slug: String(r.slug),
          campaign_name: r.campaign_name ? String(r.campaign_name) : "",
          status: String(r.status),
        }));

        const bucketKey = (iso: string): string => {
          const d = iso.slice(0, 10);
          if (group === "monthly") return d.slice(0, 7);
          if (group === "weekly") {
            const dt = new Date(`${d}T00:00:00Z`);
            const day = dt.getUTCDay();
            const diff = (day + 6) % 7;
            dt.setUTCDate(dt.getUTCDate() - diff);
            return dt.toISOString().slice(0, 10);
          }
          return d;
        };

        // Aggregate tracking funnel (estimated events)
        const visitors = new Set<string>();
        let pageViews = 0;
        let productViews = 0;
        let addToCart = 0;
        let initiateCheckout = 0;
        let addPaymentInfo = 0;

        const perPageEvents = new Map<
          string,
          { views: number; visitors: Set<string>; product_views: number; add_to_cart: number; initiate_checkout: number }
        >();
        const sourceMap = new Map<string, { source: string; views: number; visitors: Set<string>; orders: number; revenue: number }>();
        const campaignMap = new Map<
          string,
          { key: string; utm_source: string; utm_medium: string; utm_campaign: string; utm_content: string; views: number; orders: number; revenue: number }
        >();
        const seriesMap = new Map<string, { period: string; views: number; orders: number; revenue: number }>();

        const ensureSource = (s: string) => {
          const key = s || "Direct Traffic";
          let rec = sourceMap.get(key);
          if (!rec) {
            rec = { source: key, views: 0, visitors: new Set<string>(), orders: 0, revenue: 0 };
            sourceMap.set(key, rec);
          }
          return rec;
        };

        const ensureSeries = (period: string) => {
          let rec = seriesMap.get(period);
          if (!rec) {
            rec = { period, views: 0, orders: 0, revenue: 0 };
            seriesMap.set(period, rec);
          }
          return rec;
        };

        const ensureCampaign = (uSrc: string, uMed: string, uCamp: string, uCont: string) => {
          const k = `${uSrc}|${uMed}|${uCamp}|${uCont}`;
          let rec = campaignMap.get(k);
          if (!rec) {
            rec = {
              key: k,
              utm_source: uSrc || "direct",
              utm_medium: uMed || "none",
              utm_campaign: uCamp || "(none)",
              utm_content: uCont || "",
              views: 0,
              orders: 0,
              revenue: 0,
            };
            campaignMap.set(k, rec);
          }
          return rec;
        };

        for (const r of eventsRes.rows) {
          const ev = String(r.event_name || "");
          const lpId = r.landing_page_id ? String(r.landing_page_id) : "";
          const vid = r.visitor_id ? String(r.visitor_id) : "";
          const ts = r.traffic_source ? String(r.traffic_source) : "Direct Traffic";
          const uSrc = r.utm_source ? String(r.utm_source) : "";
          const uMed = r.utm_medium ? String(r.utm_medium) : "";
          const uCamp = r.utm_campaign ? String(r.utm_campaign) : "";
          const uCont = r.utm_content ? String(r.utm_content) : "";
          const createdAt = String(r.created_at || "");

          if (ev === "page_view") {
            pageViews++;
            if (vid) visitors.add(vid);
            const srcRec = ensureSource(ts);
            srcRec.views++;
            if (vid) srcRec.visitors.add(vid);
            ensureSeries(bucketKey(createdAt)).views++;
            if (uSrc || uCamp) ensureCampaign(uSrc, uMed, uCamp, uCont).views++;
          } else if (ev === "product_view") {
            productViews++;
          } else if (ev === "add_to_cart") {
            addToCart++;
          } else if (ev === "initiate_checkout") {
            initiateCheckout++;
          } else if (ev === "add_payment_info") {
            addPaymentInfo++;
          }

          if (lpId) {
            let pRec = perPageEvents.get(lpId);
            if (!pRec) {
              pRec = { views: 0, visitors: new Set<string>(), product_views: 0, add_to_cart: 0, initiate_checkout: 0 };
              perPageEvents.set(lpId, pRec);
            }
            if (ev === "page_view") {
              pRec.views++;
              if (vid) pRec.visitors.add(vid);
            } else if (ev === "product_view") pRec.product_views++;
            else if (ev === "add_to_cart") pRec.add_to_cart++;
            else if (ev === "initiate_checkout") pRec.initiate_checkout++;
          }
        }

        // Authoritative order metrics from orders table
        let totalOrders = 0;
        let confirmedOrders = 0;
        let deliveredOrders = 0;
        let cancelledOrders = 0;
        let totalRevenue = 0;
        let generalShopOrders = 0;
        let landingPageOrders = 0;

        const perPageOrders = new Map<
          string,
          { total: number; confirmed: number; delivered: number; cancelled: number; revenue: number }
        >();

        for (const r of ordersRes.rows) {
          const status = String(r.order_status || "pending");
          const total = toNum(r.total, 0);
          const lpId = r.landing_page_id ? String(r.landing_page_id) : "";
          const ts = r.traffic_source ? String(r.traffic_source) : "Direct Traffic";
          const uSrc = r.utm_source ? String(r.utm_source) : "";
          const uMed = r.utm_medium ? String(r.utm_medium) : "";
          const uCamp = r.utm_campaign ? String(r.utm_campaign) : "";
          const uCont = r.utm_content ? String(r.utm_content) : "";
          const createdAt = String(r.created_at || "");

          totalOrders++;
          if (lpId) landingPageOrders++;
          else generalShopOrders++;

          if (status === "cancelled") {
            cancelledOrders++;
          } else {
            totalRevenue += total;
            if (status === "confirmed" || status === "processing" || status === "shipped" || status === "delivered") {
              confirmedOrders++;
            }
            if (status === "delivered") deliveredOrders++;
          }

          const srcRec = ensureSource(ts);
          srcRec.orders++;
          if (status !== "cancelled") srcRec.revenue += total;

          const ser = ensureSeries(bucketKey(createdAt));
          ser.orders++;
          if (status !== "cancelled") ser.revenue += total;

          if (uSrc || uCamp) {
            const cRec = ensureCampaign(uSrc, uMed, uCamp, uCont);
            cRec.orders++;
            if (status !== "cancelled") cRec.revenue += total;
          }

          if (lpId) {
            let po = perPageOrders.get(lpId);
            if (!po) {
              po = { total: 0, confirmed: 0, delivered: 0, cancelled: 0, revenue: 0 };
              perPageOrders.set(lpId, po);
            }
            po.total++;
            if (status === "cancelled") {
              po.cancelled++;
            } else {
              po.revenue += total;
              if (status === "confirmed" || status === "processing" || status === "shipped" || status === "delivered") {
                po.confirmed++;
              }
              if (status === "delivered") po.delivered++;
            }
          }
        }

        const activeOrders = Math.max(0, totalOrders - cancelledOrders);
        const aov = activeOrders > 0 ? Math.round(totalRevenue / activeOrders) : 0;
        const conversionRate = pageViews > 0 ? Number(((totalOrders / pageViews) * 100).toFixed(2)) : 0;

        const pageBreakdown = pages
          .filter((p) => !lpIdFilter || p.id === lpIdFilter)
          .map((p) => {
            const ev = perPageEvents.get(p.id);
            const ord = perPageOrders.get(p.id) || { total: 0, confirmed: 0, delivered: 0, cancelled: 0, revenue: 0 };
            const views = ev?.views || 0;
            const pActive = Math.max(0, ord.total - ord.cancelled);
            return {
              ...p,
              views,
              unique_visitors: ev?.visitors.size || 0,
              product_views: ev?.product_views || 0,
              add_to_cart: ev?.add_to_cart || 0,
              initiate_checkout: ev?.initiate_checkout || 0,
              total_orders: ord.total,
              confirmed_orders: ord.confirmed,
              delivered_orders: ord.delivered,
              cancelled_orders: ord.cancelled,
              revenue: ord.revenue,
              aov: pActive > 0 ? Math.round(ord.revenue / pActive) : 0,
              conversion_rate: views > 0 ? Number(((ord.total / views) * 100).toFixed(2)) : 0,
            };
          })
          .sort((a, b) => b.revenue - a.revenue || b.views - a.views);

        const trafficSources = Array.from(sourceMap.values())
          .map((s) => ({
            source: s.source,
            views: s.views,
            unique_visitors: s.visitors.size,
            orders: s.orders,
            revenue: s.revenue,
            conversion_rate: s.views > 0 ? Number(((s.orders / s.views) * 100).toFixed(2)) : 0,
          }))
          .sort((a, b) => b.orders - a.orders || b.views - a.views);

        const campaigns = Array.from(campaignMap.values())
          .map((c) => ({
            ...c,
            conversion_rate: c.views > 0 ? Number(((c.orders / c.views) * 100).toFixed(2)) : 0,
          }))
          .sort((a, b) => b.revenue - a.revenue || b.orders - a.orders || b.views - a.views);

        const timeSeries = Array.from(seriesMap.values()).sort((a, b) => a.period.localeCompare(b.period));

        res.json({
          range: { from: fromDate, to: toDate, group, landing_page_id: lpIdFilter || null },
          pages,
          summary: {
            // Estimated browser/server tracking metrics
            page_views: pageViews,
            unique_visitors: visitors.size,
            product_views: productViews,
            add_to_cart: addToCart,
            initiate_checkout: initiateCheckout,
            add_payment_info: addPaymentInfo,
            // Authoritative order metrics from database
            total_orders: totalOrders,
            confirmed_orders: confirmedOrders,
            delivered_orders: deliveredOrders,
            cancelled_orders: cancelledOrders,
            landing_page_orders: landingPageOrders,
            general_shop_orders: generalShopOrders,
            revenue: totalRevenue,
            aov,
            conversion_rate: conversionRate,
          },
          page_breakdown: pageBreakdown,
          traffic_sources: trafficSources,
          campaigns,
          time_series: timeSeries,
        });
      } catch (err) {
        console.error("Landing analytics error:", err);
        res.status(500).json({ error: "Failed to load landing page analytics." });
      }
    }
  );

  // Return JSON 404 for unknown API endpoints instead of SPA HTML
  app.use("/api", (_req: Request, res: Response) => {
    res.status(404).json({ error: "API endpoint not found." });
  });

  // Express JSON error handler (catches Multer limits, bad JSON payloads, etc.)
  app.use((err: Error & { code?: string; status?: number; statusCode?: number }, req: Request, res: Response, next: express.NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (!req.path.startsWith("/api")) {
      next(err);
      return;
    }
    if (err instanceof multer.MulterError) {
      const msg =
        err.code === "LIMIT_FILE_SIZE"
          ? "Image must be 10 MB or smaller."
          : err.message || "File upload failed.";
      res.status(400).json({ error: msg });
      return;
    }
    if (err instanceof SyntaxError && "body" in err) {
      res.status(400).json({ error: "Invalid request payload." });
      return;
    }
    console.error("API error:", err);
    const status = err.statusCode || err.status || 400;
    res.status(status).json({ error: err.message || "Request failed." });
  });

  // ==================== VITE / STATIC SERVING ====================

  const server = http.createServer(app);
  attachChatWebSocket(server);

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    const indexHtmlPath = path.join(distDir, "index.html");
    app.use(express.static(distDir));
    app.get("/landing/:slug", async (req, res) => {
      try {
        const baseHtml = fs.readFileSync(indexHtmlPath, "utf8");
        const slug = slugifyLanding(String(req.params.slug || ""));
        const lpRes = await query("SELECT title, slug, seo, product_id FROM landing_pages WHERE slug = ? AND status = 'published' LIMIT 1", [slug]);
        if (!lpRes.rows[0]) {
          res.status(404).send(baseHtml);
          return;
        }
        const row = lpRes.rows[0] as Record<string, unknown>;
        const seo = parseJson<Record<string, unknown>>(row.seo, {});
        const title = String(seo.meta_title || seo.og_title || row.title || "Prime Cart").slice(0, 160);
        const description = String(seo.meta_description || seo.og_description || "Shop smart with Prime Cart.").slice(0, 300);
        const ogImage = typeof seo.og_image === "string" && /^https?:\/\//.test(seo.og_image) ? seo.og_image : "";
        const metaTags = [
          `<title>${escapeHtmlServer(title)}</title>`,
          `<meta name="description" content="${escapeHtmlServer(description)}" />`,
          `<meta property="og:title" content="${escapeHtmlServer(String(seo.og_title || title))}" />`,
          `<meta property="og:description" content="${escapeHtmlServer(String(seo.og_description || description))}" />`,
          ogImage ? `<meta property="og:image" content="${escapeHtmlServer(ogImage)}" />` : "",
        ]
          .filter(Boolean)
          .join("\n    ");
        const injected = baseHtml.replace(/<title>[^<]*<\/title>/i, metaTags);
        res.send(injected);
      } catch {
        res.sendFile(indexHtmlPath);
      }
    });
    app.get("*", (_req, res) => {
      res.sendFile(indexHtmlPath);
    });
  }

  // Warm schema lazily in background after listening so boot is instant
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Prime Cart server listening on http://0.0.0.0:${PORT}`);
    ensureSchema().catch((err) => console.error("Initial schema check deferred:", err));
  });
}

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled promise rejection:", reason);
});

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});

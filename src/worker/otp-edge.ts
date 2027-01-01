import { readEnv, type CloudflareEnv } from "../edge/config.ts";
import {
  decryptSecretEdge,
  encryptSecretEdge,
  isEncryptionConfiguredEdge,
  validateExternalBaseUrl,
  EdgeHttpError,
} from "../edge/crypto.ts";
import {
  OTP_MAX_ATTEMPTS,
  OTP_MAX_RESENDS,
  OTP_RESEND_COOLDOWN_SECONDS,
  OTP_TTL_SECONDS,
  type OtpChannel,
} from "./crypto-compat.ts";

export const OTP_SETTINGS_KEY = "otp_settings";

export type EmailOtpProvider = "none" | "resend" | "webhook";
export type SmsOtpProvider = "none" | "twilio" | "gateway";
export type OtpPurpose = "register" | "password_reset";

export interface StoredOtpSettings {
  ttl_seconds?: number;
  resend_cooldown_seconds?: number;
  max_attempts?: number;
  max_resends?: number;
  email_provider?: EmailOtpProvider;
  resend_api_key_enc?: string;
  email_from?: string;
  email_webhook_url?: string;
  email_webhook_key_enc?: string;
  sms_provider?: SmsOtpProvider;
  twilio_account_sid?: string;
  twilio_auth_token_enc?: string;
  twilio_from_number?: string;
  sms_api_url?: string;
  sms_api_key_enc?: string;
  sms_sender_id?: string;
}

export interface ResolvedOtpRuntimeConfig {
  ttlSeconds: number;
  resendCooldownSeconds: number;
  maxAttempts: number;
  maxResends: number;
  email: {
    provider: EmailOtpProvider | "env";
    source: "admin" | "env" | "none";
    configured: boolean;
    resendApiKey: string;
    emailFrom: string;
    webhookUrl: string;
    webhookKey: string;
  };
  sms: {
    provider: SmsOtpProvider | "env";
    source: "admin" | "env" | "none";
    configured: boolean;
    twilioAccountSid: string;
    twilioAuthToken: string;
    twilioFromNumber: string;
    smsApiUrl: string;
    smsApiKey: string;
    smsSenderId: string;
  };
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

async function safeDecrypt(payload: string | undefined, env: CloudflareEnv): Promise<string> {
  if (!payload || !payload.trim()) return "";
  try {
    return await decryptSecretEdge(payload, env);
  } catch {
    return "";
  }
}

async function safeMask(payload: string | undefined, env: CloudflareEnv): Promise<string> {
  if (!payload || !payload.trim()) return "";
  try {
    const plain = await decryptSecretEdge(payload, env);
    if (!plain) return "";
    return plain.length <= 4 ? "••••" : `••••${plain.slice(-4)}`;
  } catch {
    return "••••••••";
  }
}

export async function resolveOtpRuntimeConfigEdge(
  stored: StoredOtpSettings | null | undefined,
  env: CloudflareEnv
): Promise<ResolvedOtpRuntimeConfig> {
  const s = stored || {};
  const ttlSeconds = clampInt(s.ttl_seconds, 60, 1800, OTP_TTL_SECONDS);
  const resendCooldownSeconds = clampInt(s.resend_cooldown_seconds, 15, 300, OTP_RESEND_COOLDOWN_SECONDS);
  const maxAttempts = clampInt(s.max_attempts, 3, 10, OTP_MAX_ATTEMPTS);
  const maxResends = clampInt(s.max_resends, 1, 10, OTP_MAX_RESENDS);

  const emailProvider: EmailOtpProvider =
    s.email_provider === "resend" || s.email_provider === "webhook" ? s.email_provider : "none";
  const adminResendKey = await safeDecrypt(s.resend_api_key_enc, env);
  const adminEmailFrom = String(s.email_from || "").trim();
  const adminWebhookUrl = String(s.email_webhook_url || "").trim();
  const adminWebhookKey = await safeDecrypt(s.email_webhook_key_enc, env);

  const envResendKey = readEnv(env, "RESEND_API_KEY");
  const envEmailFrom = readEnv(env, "EMAIL_FROM");
  const envWebhookUrl = readEnv(env, "EMAIL_WEBHOOK_URL");
  const envWebhookKey = readEnv(env, "EMAIL_WEBHOOK_KEY");

  let email: ResolvedOtpRuntimeConfig["email"];
  if (emailProvider === "resend" && adminResendKey && adminEmailFrom) {
    email = { provider: "resend", source: "admin", configured: true, resendApiKey: adminResendKey, emailFrom: adminEmailFrom, webhookUrl: "", webhookKey: "" };
  } else if (emailProvider === "webhook" && adminWebhookUrl) {
    email = { provider: "webhook", source: "admin", configured: true, resendApiKey: "", emailFrom: adminEmailFrom, webhookUrl: adminWebhookUrl, webhookKey: adminWebhookKey };
  } else if (envResendKey && envEmailFrom) {
    email = { provider: "resend", source: "env", configured: true, resendApiKey: envResendKey, emailFrom: envEmailFrom, webhookUrl: "", webhookKey: "" };
  } else if (envWebhookUrl) {
    email = { provider: "webhook", source: "env", configured: true, resendApiKey: "", emailFrom: envEmailFrom, webhookUrl: envWebhookUrl, webhookKey: envWebhookKey };
  } else {
    email = { provider: emailProvider, source: "none", configured: false, resendApiKey: "", emailFrom: adminEmailFrom, webhookUrl: adminWebhookUrl, webhookKey: "" };
  }

  const smsProvider: SmsOtpProvider =
    s.sms_provider === "twilio" || s.sms_provider === "gateway" ? s.sms_provider : "none";
  const adminTwilioSid = String(s.twilio_account_sid || "").trim();
  const adminTwilioToken = await safeDecrypt(s.twilio_auth_token_enc, env);
  const adminTwilioFrom = String(s.twilio_from_number || "").trim();
  const adminSmsUrl = String(s.sms_api_url || "").trim();
  const adminSmsKey = await safeDecrypt(s.sms_api_key_enc, env);
  const adminSmsSender = String(s.sms_sender_id || "").trim();

  const envTwilioSid = readEnv(env, "TWILIO_ACCOUNT_SID");
  const envTwilioToken = readEnv(env, "TWILIO_AUTH_TOKEN");
  const envTwilioFrom = readEnv(env, "TWILIO_FROM_NUMBER");
  const envSmsUrl = readEnv(env, "SMS_API_URL");
  const envSmsKey = readEnv(env, "SMS_API_KEY");
  const envSmsSender = readEnv(env, "SMS_SENDER_ID");

  let sms: ResolvedOtpRuntimeConfig["sms"];
  if (smsProvider === "twilio" && adminTwilioSid && adminTwilioToken && adminTwilioFrom) {
    sms = { provider: "twilio", source: "admin", configured: true, twilioAccountSid: adminTwilioSid, twilioAuthToken: adminTwilioToken, twilioFromNumber: adminTwilioFrom, smsApiUrl: "", smsApiKey: "", smsSenderId: "" };
  } else if (smsProvider === "gateway" && adminSmsUrl && adminSmsKey) {
    sms = { provider: "gateway", source: "admin", configured: true, twilioAccountSid: "", twilioAuthToken: "", twilioFromNumber: "", smsApiUrl: adminSmsUrl, smsApiKey: adminSmsKey, smsSenderId: adminSmsSender || "PrimeCart" };
  } else if (envTwilioSid && envTwilioToken && envTwilioFrom) {
    sms = { provider: "twilio", source: "env", configured: true, twilioAccountSid: envTwilioSid, twilioAuthToken: envTwilioToken, twilioFromNumber: envTwilioFrom, smsApiUrl: "", smsApiKey: "", smsSenderId: "" };
  } else if (envSmsUrl && envSmsKey) {
    sms = { provider: "gateway", source: "env", configured: true, twilioAccountSid: "", twilioAuthToken: "", twilioFromNumber: "", smsApiUrl: envSmsUrl, smsApiKey: envSmsKey, smsSenderId: envSmsSender || "PrimeCart" };
  } else {
    sms = { provider: smsProvider, source: "none", configured: false, twilioAccountSid: adminTwilioSid, twilioAuthToken: "", twilioFromNumber: adminTwilioFrom, smsApiUrl: adminSmsUrl, smsApiKey: "", smsSenderId: adminSmsSender || "PrimeCart" };
  }

  return { ttlSeconds, resendCooldownSeconds, maxAttempts, maxResends, email, sms };
}

export async function buildMaskedOtpSettingsResponseEdge(stored: StoredOtpSettings | null | undefined, env: CloudflareEnv) {
  const s = stored || {};
  const resolved = await resolveOtpRuntimeConfigEdge(s, env);
  return {
    ttl_seconds: resolved.ttlSeconds,
    resend_cooldown_seconds: resolved.resendCooldownSeconds,
    max_attempts: resolved.maxAttempts,
    max_resends: resolved.maxResends,
    email_provider: s.email_provider === "resend" || s.email_provider === "webhook" ? s.email_provider : "none",
    email_from: String(s.email_from || ""),
    email_webhook_url: String(s.email_webhook_url || ""),
    has_resend_api_key: Boolean(s.resend_api_key_enc),
    resend_api_key_masked: await safeMask(s.resend_api_key_enc, env),
    has_email_webhook_key: Boolean(s.email_webhook_key_enc),
    email_webhook_key_masked: await safeMask(s.email_webhook_key_enc, env),
    sms_provider: s.sms_provider === "twilio" || s.sms_provider === "gateway" ? s.sms_provider : "none",
    twilio_account_sid: String(s.twilio_account_sid || ""),
    twilio_from_number: String(s.twilio_from_number || ""),
    has_twilio_auth_token: Boolean(s.twilio_auth_token_enc),
    twilio_auth_token_masked: await safeMask(s.twilio_auth_token_enc, env),
    sms_api_url: String(s.sms_api_url || ""),
    sms_sender_id: String(s.sms_sender_id || ""),
    has_sms_api_key: Boolean(s.sms_api_key_enc),
    sms_api_key_masked: await safeMask(s.sms_api_key_enc, env),
    encryption_configured: isEncryptionConfiguredEdge(env),
    delivery_status: {
      email: resolved.email.configured,
      phone: resolved.sms.configured,
    },
    source: {
      email: resolved.email.source,
      phone: resolved.sms.source,
    },
  };
}

export async function mergeOtpSettingsEdge(
  existing: StoredOtpSettings,
  input: Record<string, any>,
  env: CloudflareEnv
): Promise<StoredOtpSettings> {
  const emailWebhookUrl = input.email_webhook_url?.trim()
    ? validateExternalBaseUrl(input.email_webhook_url) || ""
    : "";
  const smsApiUrl = input.sms_api_url?.trim()
    ? validateExternalBaseUrl(input.sms_api_url) || ""
    : "";

  const next: StoredOtpSettings = {
    ttl_seconds: clampInt(input.ttl_seconds, 60, 1800, OTP_TTL_SECONDS),
    resend_cooldown_seconds: clampInt(input.resend_cooldown_seconds, 15, 300, OTP_RESEND_COOLDOWN_SECONDS),
    max_attempts: clampInt(input.max_attempts, 3, 10, OTP_MAX_ATTEMPTS),
    max_resends: clampInt(input.max_resends, 1, 10, OTP_MAX_RESENDS),
    email_provider: input.email_provider === "resend" || input.email_provider === "webhook" ? input.email_provider : "none",
    email_from: String(input.email_from || "").trim().slice(0, 200),
    email_webhook_url: emailWebhookUrl,
    resend_api_key_enc: existing.resend_api_key_enc || "",
    email_webhook_key_enc: existing.email_webhook_key_enc || "",
    sms_provider: input.sms_provider === "twilio" || input.sms_provider === "gateway" ? input.sms_provider : "none",
    twilio_account_sid: String(input.twilio_account_sid || "").trim().slice(0, 120),
    twilio_from_number: String(input.twilio_from_number || "").trim().slice(0, 40),
    twilio_auth_token_enc: existing.twilio_auth_token_enc || "",
    sms_api_url: smsApiUrl,
    sms_sender_id: String(input.sms_sender_id || "").trim().slice(0, 60),
    sms_api_key_enc: existing.sms_api_key_enc || "",
  };

  if (input.clear_resend_api_key) next.resend_api_key_enc = "";
  else if (typeof input.resend_api_key === "string" && input.resend_api_key.trim()) {
    next.resend_api_key_enc = await encryptSecretEdge(input.resend_api_key.trim(), env);
  }

  if (input.clear_email_webhook_key) next.email_webhook_key_enc = "";
  else if (typeof input.email_webhook_key === "string" && input.email_webhook_key.trim()) {
    next.email_webhook_key_enc = await encryptSecretEdge(input.email_webhook_key.trim(), env);
  }

  if (input.clear_twilio_auth_token) next.twilio_auth_token_enc = "";
  else if (typeof input.twilio_auth_token === "string" && input.twilio_auth_token.trim()) {
    next.twilio_auth_token_enc = await encryptSecretEdge(input.twilio_auth_token.trim(), env);
  }

  if (input.clear_sms_api_key) next.sms_api_key_enc = "";
  else if (typeof input.sms_api_key === "string" && input.sms_api_key.trim()) {
    next.sms_api_key_enc = await encryptSecretEdge(input.sms_api_key.trim(), env);
  }

  return next;
}

function buildMessage(purpose: OtpPurpose, code: string, ttlMinutes: number) {
  const brand = "Prime Cart";
  const subject = purpose === "register" ? `${brand} – Verify Your Account` : `${brand} – Password Reset Code`;
  const text =
    purpose === "register"
      ? `Your ${brand} verification code is ${code}. It expires in ${ttlMinutes} minutes. Do not share this code with anyone.`
      : `Your ${brand} password reset code is ${code}. It expires in ${ttlMinutes} minutes. If you did not request this, ignore this message.`;
  const html = `
    <div style="font-family:Inter,Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:12px;">
      <h2 style="margin:0 0 12px;color:#700151;font-size:20px;">${brand}</h2>
      <p style="margin:0 0 16px;color:#374151;font-size:14px;line-height:1.5;">
        ${purpose === "register" ? "Use the verification code below to finish creating your account:" : "Use the verification code below to reset your password:"}
      </p>
      <div style="font-size:32px;font-weight:700;letter-spacing:8px;text-align:center;padding:16px;background:#faf5f8;border:1px solid #ead6e4;border-radius:10px;color:#700151;margin-bottom:16px;">
        ${code}
      </div>
      <p style="margin:0;color:#6b7280;font-size:12px;line-height:1.5;">
        This code expires in ${ttlMinutes} minutes and can only be used once. Never share it with anyone.
      </p>
    </div>
  `.trim();
  return { subject, text, html };
}

export async function deliverOtpEdge(
  channel: OtpChannel,
  identifier: string,
  purpose: OtpPurpose,
  code: string,
  ttlSeconds: number,
  cfg: ResolvedOtpRuntimeConfig
): Promise<{ delivered: boolean; provider: string; error?: string }> {
  const ttlMinutes = Math.max(1, Math.round(ttlSeconds / 60));
  const { subject, text, html } = buildMessage(purpose, code, ttlMinutes);

  if (channel === "email") {
    const emailCfg = cfg.email;
    if (emailCfg.configured && emailCfg.provider === "resend" && emailCfg.resendApiKey && emailCfg.emailFrom) {
      try {
        const resp = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${emailCfg.resendApiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({ from: emailCfg.emailFrom, to: [identifier], subject, text, html }),
        });
        if (!resp.ok) return { delivered: false, provider: "resend", error: "Could not deliver verification email. Please try again." };
        return { delivered: true, provider: "resend" };
      } catch {
        return { delivered: false, provider: "resend", error: "Email delivery service is temporarily unreachable." };
      }
    }
    if (emailCfg.configured && emailCfg.provider === "webhook" && emailCfg.webhookUrl) {
      try {
        const safeUrl = validateExternalBaseUrl(emailCfg.webhookUrl);
        if (!safeUrl) return { delivered: false, provider: "webhook", error: "Configured email webhook URL is invalid." };
        const headers: Record<string, string> = { "Content-Type": "application/json" };
        if (emailCfg.webhookKey) headers.Authorization = `Bearer ${emailCfg.webhookKey}`;
        const resp = await fetch(safeUrl, { method: "POST", headers, body: JSON.stringify({ to: identifier, subject, text, html, purpose }) });
        if (!resp.ok) return { delivered: false, provider: "webhook", error: "Could not deliver verification email. Please try again." };
        return { delivered: true, provider: "webhook" };
      } catch (err) {
        if (err instanceof EdgeHttpError) return { delivered: false, provider: "webhook", error: err.message };
        return { delivered: false, provider: "webhook", error: "Email delivery service is not reachable." };
      }
    }
    return {
      delivered: false,
      provider: "unconfigured",
      error: "Email OTP delivery is not configured yet. Please configure it in Admin → OTP & Recovery Settings (or Worker Secrets).",
    };
  }

  const smsCfg = cfg.sms;
  if (smsCfg.configured && smsCfg.provider === "twilio" && smsCfg.twilioAccountSid && smsCfg.twilioAuthToken && smsCfg.twilioFromNumber) {
    try {
      const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(smsCfg.twilioAccountSid)}/Messages.json`;
      const form = new URLSearchParams({ To: identifier, From: smsCfg.twilioFromNumber, Body: text });
      const resp = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Basic ${btoa(`${smsCfg.twilioAccountSid}:${smsCfg.twilioAuthToken}`)}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: form.toString(),
      });
      if (!resp.ok) return { delivered: false, provider: "twilio", error: "Could not deliver verification SMS. Please try again." };
      return { delivered: true, provider: "twilio" };
    } catch {
      return { delivered: false, provider: "twilio", error: "SMS delivery service is temporarily unreachable." };
    }
  }
  if (smsCfg.configured && smsCfg.provider === "gateway" && smsCfg.smsApiUrl && smsCfg.smsApiKey) {
    try {
      const safeUrl = validateExternalBaseUrl(smsCfg.smsApiUrl);
      if (!safeUrl) return { delivered: false, provider: "sms_gateway", error: "Configured SMS gateway URL is invalid." };
      const resp = await fetch(safeUrl, {
        method: "POST",
        headers: { Authorization: `Bearer ${smsCfg.smsApiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          api_key: smsCfg.smsApiKey,
          senderid: smsCfg.smsSenderId || "PrimeCart",
          to: identifier,
          number: identifier.replace(/^\+/, ""),
          message: text,
        }),
      });
      if (!resp.ok) return { delivered: false, provider: "sms_gateway", error: "Could not deliver verification SMS. Please try again." };
      return { delivered: true, provider: "sms_gateway" };
    } catch {
      return { delivered: false, provider: "sms_gateway", error: "SMS delivery service is not reachable." };
    }
  }
  return {
    delivered: false,
    provider: "unconfigured",
    error: "SMS OTP delivery is not configured yet. Please configure it in Admin → OTP & Recovery Settings (or Worker Secrets).",
  };
}

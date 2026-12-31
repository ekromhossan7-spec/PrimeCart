import {
  decryptSecret,
  encryptSecret,
  isEncryptionConfigured,
  safeMaskEncrypted,
  validateExternalBaseUrl,
} from "./crypto.ts";
import {
  OTP_MAX_ATTEMPTS,
  OTP_MAX_RESENDS,
  OTP_RESEND_COOLDOWN_SECONDS,
  OTP_TTL_SECONDS,
} from "./otp.ts";

export const OTP_SETTINGS_KEY = "otp_settings";

export type EmailOtpProvider = "none" | "resend" | "webhook";
export type SmsOtpProvider = "none" | "twilio" | "gateway";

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

function safeDecrypt(payload: string | undefined): string {
  if (!payload || !payload.trim()) return "";
  try {
    return decryptSecret(payload);
  } catch {
    return "";
  }
}

export function resolveOtpRuntimeConfig(stored: StoredOtpSettings | null | undefined): ResolvedOtpRuntimeConfig {
  const s = stored || {};

  const ttlSeconds = clampInt(s.ttl_seconds, 60, 1800, OTP_TTL_SECONDS);
  const resendCooldownSeconds = clampInt(s.resend_cooldown_seconds, 15, 300, OTP_RESEND_COOLDOWN_SECONDS);
  const maxAttempts = clampInt(s.max_attempts, 3, 10, OTP_MAX_ATTEMPTS);
  const maxResends = clampInt(s.max_resends, 1, 10, OTP_MAX_RESENDS);

  // Email resolution: admin config takes precedence when complete, otherwise fallback to env vars
  const emailProvider: EmailOtpProvider =
    s.email_provider === "resend" || s.email_provider === "webhook" ? s.email_provider : "none";
  const adminResendKey = safeDecrypt(s.resend_api_key_enc);
  const adminEmailFrom = String(s.email_from || "").trim();
  const adminWebhookUrl = String(s.email_webhook_url || "").trim();
  const adminWebhookKey = safeDecrypt(s.email_webhook_key_enc);

  const envResendKey = process.env.RESEND_API_KEY?.trim() || "";
  const envEmailFrom = process.env.EMAIL_FROM?.trim() || "";
  const envWebhookUrl = process.env.EMAIL_WEBHOOK_URL?.trim() || "";
  const envWebhookKey = process.env.EMAIL_WEBHOOK_KEY?.trim() || "";

  let email: ResolvedOtpRuntimeConfig["email"];
  if (emailProvider === "resend" && adminResendKey && adminEmailFrom) {
    email = {
      provider: "resend",
      source: "admin",
      configured: true,
      resendApiKey: adminResendKey,
      emailFrom: adminEmailFrom,
      webhookUrl: "",
      webhookKey: "",
    };
  } else if (emailProvider === "webhook" && adminWebhookUrl) {
    email = {
      provider: "webhook",
      source: "admin",
      configured: true,
      resendApiKey: "",
      emailFrom: adminEmailFrom,
      webhookUrl: adminWebhookUrl,
      webhookKey: adminWebhookKey,
    };
  } else if (envResendKey && envEmailFrom) {
    email = {
      provider: "resend",
      source: "env",
      configured: true,
      resendApiKey: envResendKey,
      emailFrom: envEmailFrom,
      webhookUrl: "",
      webhookKey: "",
    };
  } else if (envWebhookUrl) {
    email = {
      provider: "webhook",
      source: "env",
      configured: true,
      resendApiKey: "",
      emailFrom: envEmailFrom,
      webhookUrl: envWebhookUrl,
      webhookKey: envWebhookKey,
    };
  } else {
    email = {
      provider: emailProvider,
      source: "none",
      configured: false,
      resendApiKey: "",
      emailFrom: adminEmailFrom,
      webhookUrl: adminWebhookUrl,
      webhookKey: "",
    };
  }

  // SMS resolution: admin config takes precedence when complete, otherwise fallback to env vars
  const smsProvider: SmsOtpProvider =
    s.sms_provider === "twilio" || s.sms_provider === "gateway" ? s.sms_provider : "none";
  const adminTwilioSid = String(s.twilio_account_sid || "").trim();
  const adminTwilioToken = safeDecrypt(s.twilio_auth_token_enc);
  const adminTwilioFrom = String(s.twilio_from_number || "").trim();
  const adminSmsUrl = String(s.sms_api_url || "").trim();
  const adminSmsKey = safeDecrypt(s.sms_api_key_enc);
  const adminSmsSender = String(s.sms_sender_id || "").trim();

  const envTwilioSid = process.env.TWILIO_ACCOUNT_SID?.trim() || "";
  const envTwilioToken = process.env.TWILIO_AUTH_TOKEN?.trim() || "";
  const envTwilioFrom = process.env.TWILIO_FROM_NUMBER?.trim() || "";
  const envSmsUrl = process.env.SMS_API_URL?.trim() || "";
  const envSmsKey = process.env.SMS_API_KEY?.trim() || "";
  const envSmsSender = process.env.SMS_SENDER_ID?.trim() || "";

  let sms: ResolvedOtpRuntimeConfig["sms"];
  if (smsProvider === "twilio" && adminTwilioSid && adminTwilioToken && adminTwilioFrom) {
    sms = {
      provider: "twilio",
      source: "admin",
      configured: true,
      twilioAccountSid: adminTwilioSid,
      twilioAuthToken: adminTwilioToken,
      twilioFromNumber: adminTwilioFrom,
      smsApiUrl: "",
      smsApiKey: "",
      smsSenderId: "",
    };
  } else if (smsProvider === "gateway" && adminSmsUrl && adminSmsKey) {
    sms = {
      provider: "gateway",
      source: "admin",
      configured: true,
      twilioAccountSid: "",
      twilioAuthToken: "",
      twilioFromNumber: "",
      smsApiUrl: adminSmsUrl,
      smsApiKey: adminSmsKey,
      smsSenderId: adminSmsSender || "PrimeCart",
    };
  } else if (envTwilioSid && envTwilioToken && envTwilioFrom) {
    sms = {
      provider: "twilio",
      source: "env",
      configured: true,
      twilioAccountSid: envTwilioSid,
      twilioAuthToken: envTwilioToken,
      twilioFromNumber: envTwilioFrom,
      smsApiUrl: "",
      smsApiKey: "",
      smsSenderId: "",
    };
  } else if (envSmsUrl && envSmsKey) {
    sms = {
      provider: "gateway",
      source: "env",
      configured: true,
      twilioAccountSid: "",
      twilioAuthToken: "",
      twilioFromNumber: "",
      smsApiUrl: envSmsUrl,
      smsApiKey: envSmsKey,
      smsSenderId: envSmsSender || "PrimeCart",
    };
  } else {
    sms = {
      provider: smsProvider,
      source: "none",
      configured: false,
      twilioAccountSid: adminTwilioSid,
      twilioAuthToken: "",
      twilioFromNumber: adminTwilioFrom,
      smsApiUrl: adminSmsUrl,
      smsApiKey: "",
      smsSenderId: adminSmsSender || "PrimeCart",
    };
  }

  return {
    ttlSeconds,
    resendCooldownSeconds,
    maxAttempts,
    maxResends,
    email,
    sms,
  };
}

export function buildMaskedOtpSettingsResponse(stored: StoredOtpSettings | null | undefined) {
  const s = stored || {};
  const resolved = resolveOtpRuntimeConfig(s);
  return {
    ttl_seconds: resolved.ttlSeconds,
    resend_cooldown_seconds: resolved.resendCooldownSeconds,
    max_attempts: resolved.maxAttempts,
    max_resends: resolved.maxResends,

    email_provider:
      s.email_provider === "resend" || s.email_provider === "webhook" ? s.email_provider : "none",
    email_from: String(s.email_from || ""),
    email_webhook_url: String(s.email_webhook_url || ""),
    has_resend_api_key: Boolean(s.resend_api_key_enc),
    resend_api_key_masked: safeMaskEncrypted(s.resend_api_key_enc),
    has_email_webhook_key: Boolean(s.email_webhook_key_enc),
    email_webhook_key_masked: safeMaskEncrypted(s.email_webhook_key_enc),

    sms_provider:
      s.sms_provider === "twilio" || s.sms_provider === "gateway" ? s.sms_provider : "none",
    twilio_account_sid: String(s.twilio_account_sid || ""),
    twilio_from_number: String(s.twilio_from_number || ""),
    has_twilio_auth_token: Boolean(s.twilio_auth_token_enc),
    twilio_auth_token_masked: safeMaskEncrypted(s.twilio_auth_token_enc),
    sms_api_url: String(s.sms_api_url || ""),
    sms_sender_id: String(s.sms_sender_id || ""),
    has_sms_api_key: Boolean(s.sms_api_key_enc),
    sms_api_key_masked: safeMaskEncrypted(s.sms_api_key_enc),

    encryption_configured: isEncryptionConfigured(),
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

export interface UpdateOtpSettingsInput {
  ttl_seconds: number;
  resend_cooldown_seconds: number;
  max_attempts: number;
  max_resends: number;
  email_provider: EmailOtpProvider;
  email_from?: string;
  email_webhook_url?: string;
  resend_api_key?: string;
  clear_resend_api_key?: boolean;
  email_webhook_key?: string;
  clear_email_webhook_key?: boolean;
  sms_provider: SmsOtpProvider;
  twilio_account_sid?: string;
  twilio_from_number?: string;
  twilio_auth_token?: string;
  clear_twilio_auth_token?: boolean;
  sms_api_url?: string;
  sms_sender_id?: string;
  sms_api_key?: string;
  clear_sms_api_key?: boolean;
}

export function mergeOtpSettings(existing: StoredOtpSettings, input: UpdateOtpSettingsInput): StoredOtpSettings {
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

    email_provider: input.email_provider,
    email_from: String(input.email_from || "").trim().slice(0, 200),
    email_webhook_url: emailWebhookUrl,
    resend_api_key_enc: existing.resend_api_key_enc || "",
    email_webhook_key_enc: existing.email_webhook_key_enc || "",

    sms_provider: input.sms_provider,
    twilio_account_sid: String(input.twilio_account_sid || "").trim().slice(0, 120),
    twilio_from_number: String(input.twilio_from_number || "").trim().slice(0, 40),
    twilio_auth_token_enc: existing.twilio_auth_token_enc || "",
    sms_api_url: smsApiUrl,
    sms_sender_id: String(input.sms_sender_id || "").trim().slice(0, 60),
    sms_api_key_enc: existing.sms_api_key_enc || "",
  };

  if (input.clear_resend_api_key) next.resend_api_key_enc = "";
  else if (input.resend_api_key?.trim()) next.resend_api_key_enc = encryptSecret(input.resend_api_key.trim());

  if (input.clear_email_webhook_key) next.email_webhook_key_enc = "";
  else if (input.email_webhook_key?.trim()) next.email_webhook_key_enc = encryptSecret(input.email_webhook_key.trim());

  if (input.clear_twilio_auth_token) next.twilio_auth_token_enc = "";
  else if (input.twilio_auth_token?.trim()) next.twilio_auth_token_enc = encryptSecret(input.twilio_auth_token.trim());

  if (input.clear_sms_api_key) next.sms_api_key_enc = "";
  else if (input.sms_api_key?.trim()) next.sms_api_key_enc = encryptSecret(input.sms_api_key.trim());

  return next;
}

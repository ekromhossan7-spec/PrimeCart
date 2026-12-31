import { validateExternalBaseUrl } from "./crypto.ts";
import { resolveOtpRuntimeConfig, type ResolvedOtpRuntimeConfig } from "./otpConfig.ts";
import type { OtpChannel, OtpPurpose } from "./otp.ts";

export interface OtpDeliveryResult {
  delivered: boolean;
  provider: string;
  error?: string;
}

export function getOtpDeliveryStatus(config?: ResolvedOtpRuntimeConfig) {
  const cfg = config || resolveOtpRuntimeConfig(null);
  return {
    email: cfg.email.configured,
    phone: cfg.sms.configured,
  };
}

function buildMessage(purpose: OtpPurpose, code: string, ttlMinutes: number) {
  const brand = "Prime Cart";
  const subject =
    purpose === "register"
      ? `${brand} – Verify Your Account`
      : `${brand} – Password Reset Code`;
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

async function sendEmailOtp(
  to: string,
  purpose: OtpPurpose,
  code: string,
  ttlMinutes: number,
  cfg: ResolvedOtpRuntimeConfig["email"]
): Promise<OtpDeliveryResult> {
  const { subject, text, html } = buildMessage(purpose, code, ttlMinutes);

  if (cfg.configured && cfg.provider === "resend" && cfg.resendApiKey && cfg.emailFrom) {
    try {
      const resp = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from: cfg.emailFrom, to: [to], subject, text, html }),
      });
      if (!resp.ok) {
        const bodyText = await resp.text().catch(() => "");
        console.error("Resend OTP error:", resp.status, bodyText.slice(0, 200));
        return { delivered: false, provider: "resend", error: "Could not deliver verification email. Please try again." };
      }
      return { delivered: true, provider: "resend" };
    } catch (err) {
      console.error("Resend OTP fetch error:", err instanceof Error ? err.message : "unknown");
      return { delivered: false, provider: "resend", error: "Email delivery service is temporarily unreachable." };
    }
  }

  if (cfg.configured && cfg.provider === "webhook" && cfg.webhookUrl) {
    try {
      const safeUrl = validateExternalBaseUrl(cfg.webhookUrl);
      if (!safeUrl) {
        return { delivered: false, provider: "webhook", error: "Configured email webhook URL is invalid." };
      }
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (cfg.webhookKey) headers.Authorization = `Bearer ${cfg.webhookKey}`;
      const resp = await fetch(safeUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({ to, subject, text, html, purpose }),
      });
      if (!resp.ok) {
        return { delivered: false, provider: "webhook", error: "Could not deliver verification email. Please try again." };
      }
      return { delivered: true, provider: "webhook" };
    } catch (err) {
      console.error("Email webhook OTP error:", err instanceof Error ? err.message : "unknown");
      return { delivered: false, provider: "webhook", error: "Email delivery service is not reachable." };
    }
  }

  return {
    delivered: false,
    provider: "unconfigured",
    error: "Email OTP delivery is not configured yet. Please configure it in Admin → OTP & Recovery Settings (or server Secrets).",
  };
}

async function sendSmsOtp(
  to: string,
  purpose: OtpPurpose,
  code: string,
  ttlMinutes: number,
  cfg: ResolvedOtpRuntimeConfig["sms"]
): Promise<OtpDeliveryResult> {
  const { text } = buildMessage(purpose, code, ttlMinutes);

  if (cfg.configured && cfg.provider === "twilio" && cfg.twilioAccountSid && cfg.twilioAuthToken && cfg.twilioFromNumber) {
    try {
      const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(cfg.twilioAccountSid)}/Messages.json`;
      const authHeader = btoa(`${cfg.twilioAccountSid}:${cfg.twilioAuthToken}`);
      const form = new URLSearchParams({ To: to, From: cfg.twilioFromNumber, Body: text });
      const resp = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Basic ${authHeader}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: form.toString(),
      });
      if (!resp.ok) {
        const bodyText = await resp.text().catch(() => "");
        console.error("Twilio OTP error:", resp.status, bodyText.slice(0, 200));
        return { delivered: false, provider: "twilio", error: "Could not deliver verification SMS. Please try again." };
      }
      return { delivered: true, provider: "twilio" };
    } catch (err) {
      console.error("Twilio OTP fetch error:", err instanceof Error ? err.message : "unknown");
      return { delivered: false, provider: "twilio", error: "SMS delivery service is temporarily unreachable." };
    }
  }

  if (cfg.configured && cfg.provider === "gateway" && cfg.smsApiUrl && cfg.smsApiKey) {
    try {
      const safeUrl = validateExternalBaseUrl(cfg.smsApiUrl);
      if (!safeUrl) {
        return { delivered: false, provider: "sms_gateway", error: "Configured SMS gateway URL is invalid." };
      }
      const senderId = cfg.smsSenderId || "PrimeCart";
      const resp = await fetch(safeUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.smsApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          api_key: cfg.smsApiKey,
          senderid: senderId,
          to,
          number: to.replace(/^\+/, ""),
          message: text,
        }),
      });
      if (!resp.ok) {
        return { delivered: false, provider: "sms_gateway", error: "Could not deliver verification SMS. Please try again." };
      }
      return { delivered: true, provider: "sms_gateway" };
    } catch (err) {
      console.error("SMS gateway OTP error:", err instanceof Error ? err.message : "unknown");
      return { delivered: false, provider: "sms_gateway", error: "SMS delivery service is not reachable." };
    }
  }

  return {
    delivered: false,
    provider: "unconfigured",
    error: "SMS OTP delivery is not configured yet. Please configure it in Admin → OTP & Recovery Settings (or server Secrets).",
  };
}

export async function deliverOtp(
  channel: OtpChannel,
  identifier: string,
  purpose: OtpPurpose,
  code: string,
  ttlSeconds: number,
  config?: ResolvedOtpRuntimeConfig
): Promise<OtpDeliveryResult> {
  const cfg = config || resolveOtpRuntimeConfig(null);
  const ttlMinutes = Math.max(1, Math.round(ttlSeconds / 60));
  if (channel === "email") {
    return sendEmailOtp(identifier, purpose, code, ttlMinutes, cfg.email);
  }
  return sendSmsOtp(identifier, purpose, code, ttlMinutes, cfg.sms);
}

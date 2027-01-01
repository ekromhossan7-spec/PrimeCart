// Resend-only transactional email delivery for the Express server runtime.
// Reads RESEND_API_KEY and EMAIL_FROM strictly from server environment variables.

export interface EmailSendResult {
  sent: boolean;
  error?: string;
}

const DEFAULT_BRAND_COLOR = "#700151";
const DEFAULT_BRAND_NAME = "Prime Cart";

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getResendConfig(): { apiKey: string; from: string } {
  return {
    apiKey: (process.env.RESEND_API_KEY || "").trim(),
    from: (process.env.EMAIL_FROM || "").trim(),
  };
}

export function isEmailConfigured(): boolean {
  const { apiKey, from } = getResendConfig();
  return Boolean(apiKey && from);
}

function safeLogoHtml(logoUrl: string | undefined, brandName: string, primaryColor: string): string {
  const trimmed = (logoUrl || "").trim();
  const safeName = escapeHtml(brandName);
  if (/^https?:\/\//i.test(trimmed)) {
    return `<img src="${escapeHtml(trimmed)}" alt="${safeName}" style="max-height:42px;width:auto;display:block;margin:0 auto 10px;" />`;
  }
  return `<div style="font-size:24px;font-weight:800;letter-spacing:-0.02em;color:${escapeHtml(primaryColor)};margin:0 0 4px;">${safeName}</div>`;
}

function resolvePrimaryColor(color?: string): string {
  const trimmed = (color || "").trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : DEFAULT_BRAND_COLOR;
}

function wrapEmailLayout(params: {
  title: string;
  bodyHtml: string;
  brandName?: string;
  logoUrl?: string;
  primaryColor?: string;
}): string {
  const brandName = (params.brandName || DEFAULT_BRAND_NAME).trim() || DEFAULT_BRAND_NAME;
  const primaryColor = resolvePrimaryColor(params.primaryColor);
  const logoHtml = safeLogoHtml(params.logoUrl, brandName, primaryColor);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>${escapeHtml(params.title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f6f4f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1f1622;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f6f4f7;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #eadfe8;box-shadow:0 4px 16px rgba(112,1,81,0.06);">
          <tr>
            <td style="padding:28px 32px 18px;text-align:center;border-bottom:1px solid #f2eaf0;">
              ${logoHtml}
              <div style="font-size:12px;color:#7a6a7d;letter-spacing:0.04em;">Shop Smart. Live Better.</div>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              ${params.bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:20px 32px;background-color:#faf7fa;border-top:1px solid #f2eaf0;text-align:center;font-size:12px;color:#7a6a7d;line-height:1.5;">
              &copy; ${new Date().getFullYear()} ${escapeHtml(brandName)}. All rights reserved.<br />
              This is an automated security email. Please do not share this message with anyone.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendViaResend(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<EmailSendResult> {
  const { apiKey, from } = getResendConfig();
  if (!apiKey || !from) {
    return { sent: false, error: "Email service is not configured. Set RESEND_API_KEY and EMAIL_FROM." };
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [params.to],
        subject: params.subject,
        html: params.html,
        text: params.text,
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      console.error(`Resend API error (${response.status}):`, errText.slice(0, 240));
      return { sent: false, error: "Could not send email right now. Please try again later." };
    }

    return { sent: true };
  } catch (err) {
    console.error("Resend request failed:", err instanceof Error ? err.message : "unknown");
    return { sent: false, error: "Could not send email right now. Please try again later." };
  }
}

export async function sendPasswordResetEmail(params: {
  to: string;
  resetUrl: string;
  expiresMinutes?: number;
  logoUrl?: string;
  brandName?: string;
  primaryColor?: string;
}): Promise<EmailSendResult> {
  const expiresMinutes = params.expiresMinutes ?? 30;
  const brandName = (params.brandName || DEFAULT_BRAND_NAME).trim() || DEFAULT_BRAND_NAME;
  const primaryColor = resolvePrimaryColor(params.primaryColor);
  const safeResetUrl = escapeHtml(params.resetUrl);
  const subject = "Reset Your Primecart Account Password";

  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:22px;font-weight:700;color:#1f1622;line-height:1.3;">Reset your password</h1>
    <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#4f4152;">
      We received a request to reset the password for your ${escapeHtml(brandName)} account. Click the button below to choose a new password.
    </p>
    <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 24px;">
      <tr>
        <td style="border-radius:10px;background-color:${escapeHtml(primaryColor)};">
          <a href="${safeResetUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 26px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:10px;">
            Reset Password
          </a>
        </td>
      </tr>
    </table>
    <p style="margin:0 0 16px;font-size:13px;line-height:1.6;color:#6c5c70;">
      <strong>This link expires in ${expiresMinutes} minutes</strong> and can only be used once. If the button doesn&rsquo;t work, copy and paste this link into your browser:
    </p>
    <p style="margin:0 0 24px;padding:12px 14px;background-color:#faf7fa;border:1px solid #eadfe8;border-radius:8px;font-size:12px;line-height:1.5;color:${escapeHtml(primaryColor)};word-break:break-all;">
      <a href="${safeResetUrl}" target="_blank" rel="noopener noreferrer" style="color:${escapeHtml(primaryColor)};text-decoration:none;">${safeResetUrl}</a>
    </p>
    <div style="padding:14px 16px;background-color:#fcf8fa;border-left:3px solid ${escapeHtml(primaryColor)};border-radius:6px;font-size:13px;line-height:1.55;color:#5a4b5d;">
      <strong>Security notice:</strong> If you didn&rsquo;t request a password reset, you can safely ignore this email. Your account password will remain unchanged.
    </div>
  `;

  const text = [
    `Reset your ${brandName} account password`,
    "",
    `We received a request to reset the password for your ${brandName} account.`,
    `Open the link below to set a new password (expires in ${expiresMinutes} minutes, single use):`,
    params.resetUrl,
    "",
    "Security notice: If you didn't request a password reset, you can safely ignore this email. Your password will remain unchanged.",
  ].join("\n");

  const html = wrapEmailLayout({
    title: subject,
    bodyHtml,
    brandName,
    logoUrl: params.logoUrl,
    primaryColor,
  });

  return sendViaResend({ to: params.to, subject, html, text });
}

export async function sendPasswordChangedEmail(params: {
  to: string;
  supportEmail?: string;
  logoUrl?: string;
  brandName?: string;
  primaryColor?: string;
}): Promise<EmailSendResult> {
  const brandName = (params.brandName || DEFAULT_BRAND_NAME).trim() || DEFAULT_BRAND_NAME;
  const primaryColor = resolvePrimaryColor(params.primaryColor);
  const supportEmail = (params.supportEmail || "").trim();
  const subject = "Your Primecart Password Has Been Changed";

  const supportLineHtml = supportEmail
    ? `Please contact our support team immediately at <a href="mailto:${escapeHtml(supportEmail)}" style="color:${escapeHtml(primaryColor)};font-weight:600;text-decoration:none;">${escapeHtml(supportEmail)}</a> so we can help secure your account.`
    : `Please contact our support team immediately through the ${escapeHtml(brandName)} store website so we can help secure your account.`;

  const supportLineText = supportEmail
    ? `Please contact our support team immediately at ${supportEmail} so we can help secure your account.`
    : `Please contact our support team immediately through the ${brandName} store website so we can help secure your account.`;

  const bodyHtml = `
    <h1 style="margin:0 0 12px;font-size:22px;font-weight:700;color:#1f1622;line-height:1.3;">Your password has been changed</h1>
    <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#4f4152;">
      This is a confirmation that the password for your ${escapeHtml(brandName)} account was successfully updated. For your security, all previous active sessions have been signed out.
    </p>
    <div style="padding:14px 16px;background-color:#fff5f6;border-left:3px solid #be123c;border-radius:6px;font-size:13px;line-height:1.55;color:#5a4b5d;">
      <strong>Didn&rsquo;t make this change?</strong> ${supportLineHtml}
    </div>
  `;

  const text = [
    `Your ${brandName} password has been changed`,
    "",
    `The password for your ${brandName} account was successfully updated. For your security, all previous active sessions have been signed out.`,
    "",
    `Didn't make this change? ${supportLineText}`,
  ].join("\n");

  const html = wrapEmailLayout({
    title: subject,
    bodyHtml,
    brandName,
    logoUrl: params.logoUrl,
    primaryColor,
  });

  return sendViaResend({ to: params.to, subject, html, text });
}

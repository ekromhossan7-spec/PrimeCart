import crypto from "node:crypto";
import { query, parseJson } from "./db.ts";
import { decryptSecret, isEncryptionConfigured } from "./crypto.ts";

export interface TrackingSettingsPublic {
  enabled: boolean;
  pixel_id: string;
  ga_measurement_id: string;
  gtm_container_id: string;
  capi_enabled: boolean;
}

export interface TrackingSettingsAdmin extends TrackingSettingsPublic {
  has_capi_token: boolean;
  capi_token_masked: string;
  test_event_code: string;
  encryption_configured: boolean;
  updated_at: string | null;
}

interface RawTrackingRow {
  enabled: number;
  pixel_id: string | null;
  capi_access_token_enc: string | null;
  test_event_code: string | null;
  ga_measurement_id: string | null;
  gtm_container_id: string | null;
  updated_at: string | null;
}

function sha256(value: string): string {
  return crypto.createHash("sha256").update(value.trim().toLowerCase(), "utf8").digest("hex");
}

function maskEncryptedToken(enc: string | null): string {
  if (!enc) return "";
  if (!isEncryptionConfigured()) return "Encrypted (key unset)";
  try {
    const plain = decryptSecret(enc);
    if (!plain) return "";
    if (plain.length <= 6) return "••••••";
    return `••••••${plain.slice(-4)}`;
  } catch {
    return "Encrypted";
  }
}

export async function getRawTrackingSettings(): Promise<RawTrackingRow | null> {
  const res = await query("SELECT * FROM tracking_settings WHERE id = 'default' LIMIT 1");
  if (res.rows.length === 0) return null;
  const r = res.rows[0];
  return {
    enabled: Number(r.enabled || 0),
    pixel_id: r.pixel_id ? String(r.pixel_id) : null,
    capi_access_token_enc: r.capi_access_token_enc ? String(r.capi_access_token_enc) : null,
    test_event_code: r.test_event_code ? String(r.test_event_code) : null,
    ga_measurement_id: r.ga_measurement_id ? String(r.ga_measurement_id) : null,
    gtm_container_id: r.gtm_container_id ? String(r.gtm_container_id) : null,
    updated_at: r.updated_at ? String(r.updated_at) : null,
  };
}

export async function getPublicTrackingSettings(): Promise<TrackingSettingsPublic> {
  const row = await getRawTrackingSettings();
  if (!row) {
    return {
      enabled: false,
      pixel_id: "",
      ga_measurement_id: "",
      gtm_container_id: "",
      capi_enabled: false,
    };
  }
  return {
    enabled: row.enabled === 1,
    pixel_id: row.pixel_id || "",
    ga_measurement_id: row.ga_measurement_id || "",
    gtm_container_id: row.gtm_container_id || "",
    capi_enabled: Boolean(row.enabled === 1 && row.pixel_id && row.capi_access_token_enc && isEncryptionConfigured()),
  };
}

export async function getAdminTrackingSettings(): Promise<TrackingSettingsAdmin> {
  const row = await getRawTrackingSettings();
  if (!row) {
    return {
      enabled: false,
      pixel_id: "",
      ga_measurement_id: "",
      gtm_container_id: "",
      capi_enabled: false,
      has_capi_token: false,
      capi_token_masked: "",
      test_event_code: "",
      encryption_configured: isEncryptionConfigured(),
      updated_at: null,
    };
  }
  return {
    enabled: row.enabled === 1,
    pixel_id: row.pixel_id || "",
    ga_measurement_id: row.ga_measurement_id || "",
    gtm_container_id: row.gtm_container_id || "",
    capi_enabled: Boolean(row.enabled === 1 && row.pixel_id && row.capi_access_token_enc && isEncryptionConfigured()),
    has_capi_token: Boolean(row.capi_access_token_enc),
    capi_token_masked: maskEncryptedToken(row.capi_access_token_enc),
    test_event_code: row.test_event_code || "",
    encryption_configured: isEncryptionConfigured(),
    updated_at: row.updated_at || null,
  };
}

export interface MetaCapiEventInput {
  eventName: "PageView" | "ViewContent" | "AddToCart" | "InitiateCheckout" | "AddPaymentInfo" | "Purchase";
  eventId: string;
  eventSourceUrl?: string | null;
  pixelIdOverride?: string | null;
  clientIp?: string | null;
  userAgent?: string | null;
  email?: string | null;
  phone?: string | null;
  fbp?: string | null;
  fbc?: string | null;
  value?: number;
  currency?: string;
  contentIds?: string[];
  contentName?: string;
  numItems?: number;
  orderId?: string | null;
  forceTestCode?: string | null;
}

export async function sendMetaCapiEvent(
  input: MetaCapiEventInput
): Promise<{ sent: boolean; skipped?: boolean; status?: number; error?: string }> {
  try {
    const row = await getRawTrackingSettings();
    if (!row || (row.enabled !== 1 && !input.forceTestCode)) {
      return { sent: false, skipped: true };
    }
    const pixelId = (input.pixelIdOverride || row.pixel_id || "").trim();
    if (!pixelId || !/^\d{6,24}$/.test(pixelId)) {
      return { sent: false, skipped: true };
    }
    if (!row.capi_access_token_enc || !isEncryptionConfigured()) {
      return { sent: false, skipped: true };
    }
    const accessToken = decryptSecret(row.capi_access_token_enc);
    if (!accessToken) return { sent: false, skipped: true };

    const userData: Record<string, unknown> = {};
    if (input.email && input.email.includes("@")) {
      userData.em = [sha256(input.email)];
    }
    if (input.phone) {
      const digits = input.phone.replace(/\D/g, "");
      if (digits.length >= 8) userData.ph = [sha256(digits)];
    }
    if (input.clientIp && input.clientIp !== "unknown") {
      userData.client_ip_address = input.clientIp;
    }
    if (input.userAgent) {
      userData.client_user_agent = input.userAgent.slice(0, 512);
    }
    if (input.fbp) userData.fbp = input.fbp.slice(0, 200);
    if (input.fbc) userData.fbc = input.fbc.slice(0, 200);

    const customData: Record<string, unknown> = {
      currency: input.currency || "BDT",
    };
    if (typeof input.value === "number" && Number.isFinite(input.value)) {
      customData.value = Number(input.value.toFixed(2));
    }
    if (input.contentIds && input.contentIds.length > 0) {
      customData.content_ids = input.contentIds;
      customData.content_type = "product";
    }
    if (input.contentName) {
      customData.content_name = input.contentName.slice(0, 200);
    }
    if (typeof input.numItems === "number" && input.numItems > 0) {
      customData.num_items = input.numItems;
    }
    if (input.orderId) {
      customData.order_id = input.orderId;
    }

    const bodyPayload: Record<string, unknown> = {
      data: [
        {
          event_name: input.eventName,
          event_time: Math.floor(Date.now() / 1000),
          event_id: input.eventId,
          action_source: "website",
          event_source_url: input.eventSourceUrl || undefined,
          user_data: userData,
          custom_data: customData,
        },
      ],
    };

    const testCode = (input.forceTestCode || row.test_event_code || "").trim();
    if (testCode) {
      bodyPayload.test_event_code = testCode;
    }

    const endpoint = `https://graph.facebook.com/v20.0/${encodeURIComponent(pixelId)}/events?access_token=${encodeURIComponent(accessToken)}`;
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(bodyPayload),
    });

    if (!resp.ok) {
      const text = await resp.text().catch(() => "");
      console.error("Meta CAPI error:", resp.status, text.slice(0, 200));
      return { sent: false, status: resp.status, error: `Meta returned HTTP ${resp.status}` };
    }

    return { sent: true, status: resp.status };
  } catch (err) {
    console.error("Meta CAPI exception:", err instanceof Error ? err.message : err);
    return { sent: false, error: "Could not reach Meta Conversion API." };
  }
}

export function classifyTrafficSource(params: {
  utmSource?: string | null;
  utmMedium?: string | null;
  referrer?: string | null;
  fbclid?: string | null;
  gclid?: string | null;
}): string {
  const src = (params.utmSource || "").toLowerCase();
  const med = (params.utmMedium || "").toLowerCase();
  const ref = (params.referrer || "").toLowerCase();

  if (params.fbclid || src.includes("facebook") || src.includes("fb") || src.includes("meta") || src.includes("instagram") || src === "ig") {
    return med.includes("cpc") || med.includes("paid") || med.includes("ads") || params.fbclid
      ? "Facebook Ads"
      : "Social (Meta)";
  }
  if (params.gclid || (src.includes("google") && (med.includes("cpc") || med.includes("ppc") || med.includes("paid") || med.includes("ads")))) {
    return "Google Ads";
  }
  if (src.includes("tiktok") || ref.includes("tiktok.com")) return "TikTok";
  if (ref.includes("google.") || ref.includes("bing.") || ref.includes("yahoo.") || ref.includes("duckduckgo.")) {
    return "Organic Search";
  }
  if (ref.includes("facebook.") || ref.includes("fb.com") || ref.includes("instagram.")) {
    return "Social (Meta)";
  }
  if (src) {
    if (med.includes("cpc") || med.includes("paid") || med.includes("ads")) return `Paid (${params.utmSource})`;
    return `Campaign (${params.utmSource})`;
  }
  if (ref) {
    try {
      const host = new URL(ref).hostname.replace(/^www\./, "");
      if (host) return "Referral";
    } catch {
      return "Referral";
    }
  }
  return "Direct Traffic";
}

export function escapeHtmlServer(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function readPagePixelOverride(row: Record<string, unknown>): { enabled: boolean; pixelId: string | null } {
  const tracking = parseJson<Record<string, unknown>>(row.tracking, {});
  const enabled = tracking.enabled !== false;
  const override = typeof tracking.pixel_id_override === "string" && /^\d{6,24}$/.test(tracking.pixel_id_override.trim())
    ? tracking.pixel_id_override.trim()
    : null;
  return { enabled, pixelId: override };
}

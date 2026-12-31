import { HttpError, decryptSecret, redactSecrets, validateExternalBaseUrl } from "./crypto.ts";

export type ProviderType = "steadfast" | "pathao" | "redx" | "custom";

export interface DecryptedProvider {
  id: string;
  name: string;
  provider_type: ProviderType;
  api_base_url: string;
  api_key: string;
  secret_key: string;
  config: Record<string, string>;
  enabled: boolean;
  is_default: boolean;
}

export interface DispatchOrderInput {
  id: string;
  order_number: string;
  recipient_name: string;
  recipient_phone: string;
  recipient_address: string;
  city: string;
  area: string;
  notes: string;
  total: number;
  items_summary: string;
}

export interface DispatchResult {
  order_id: string;
  order_number: string;
  consignment_id: string;
  tracking_code: string;
  courier_status: string;
}

export interface VerifyResult {
  ok: boolean;
  message: string;
}

export const DEFAULT_BASE_URLS: Record<ProviderType, string> = {
  steadfast: "https://portal.packzy.com/api/v1",
  pathao: "https://api-hermes.pathao.com",
  redx: "https://openapi.redx.com.bd/v1.0.0-beta",
  custom: "",
};

export function hydrateProvider(row: Record<string, unknown>): DecryptedProvider {
  const rawType = String(row.provider_type || "custom").toLowerCase();
  const providerType: ProviderType =
    rawType === "steadfast" || rawType === "pathao" || rawType === "redx" || rawType === "custom"
      ? rawType
      : "custom";

  const apiKey = decryptSecret(row.api_key_enc ? String(row.api_key_enc) : "");
  const secretKey = decryptSecret(row.secret_key_enc ? String(row.secret_key_enc) : "");
  let config: Record<string, string> = {};
  if (row.config_enc) {
    const rawCfg = decryptSecret(String(row.config_enc));
    if (rawCfg) {
      const parsed = JSON.parse(rawCfg);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        config = Object.fromEntries(
          Object.entries(parsed).map(([k, v]) => [String(k), String(v ?? "")])
        );
      }
    }
  }

  const baseUrl =
    validateExternalBaseUrl(row.api_base_url ? String(row.api_base_url) : "") ||
    DEFAULT_BASE_URLS[providerType];

  if (!baseUrl) {
    throw new HttpError(400, `Provider "${String(row.name || providerType)}" requires a valid HTTPS API Base URL.`);
  }

  return {
    id: String(row.id),
    name: String(row.name),
    provider_type: providerType,
    api_base_url: baseUrl,
    api_key: apiKey,
    secret_key: secretKey,
    config,
    enabled: Boolean(row.enabled),
    is_default: Boolean(row.is_default),
  };
}

async function safeJsonFetch(
  url: string,
  options: RequestInit,
  providerLabel: string,
  secrets: string[]
): Promise<Record<string, any>> {
  let res: globalThis.Response;
  try {
    res = await fetch(url, {
      ...options,
      signal: options.signal ?? AbortSignal.timeout(15000),
    });
  } catch (err) {
    throw new HttpError(502, redactSecrets(`Unable to reach ${providerLabel} right now. Please try again shortly.`, secrets));
  }

  const text = await res.text();
  if (!res.ok) {
    const snippet = redactSecrets(text.slice(0, 220), secrets);
    throw new HttpError(res.status >= 400 && res.status < 500 ? 400 : 502, `${providerLabel} API error (${res.status}): ${snippet || "Request rejected"}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(502, `${providerLabel} returned an invalid JSON response.`);
  }
}

function getSecretsList(p: DecryptedProvider): string[] {
  return [p.api_key, p.secret_key, ...Object.values(p.config)].filter((v) => String(v || "").length >= 4);
}

// --- Pathao OAuth token helper ---
async function getPathaoToken(provider: DecryptedProvider): Promise<string> {
  const secrets = getSecretsList(provider);
  const username = provider.config.username || "";
  const password = provider.config.password || "";
  if (!provider.api_key || !provider.secret_key || !username || !password) {
    throw new HttpError(400, "Pathao requires API Key (Client ID), Secret Key (Client Secret), and extra fields: username, password.");
  }
  const res = await safeJsonFetch(
    `${provider.api_base_url}/aladdin/api/v1/issue-token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        client_id: provider.api_key,
        client_secret: provider.secret_key,
        username,
        password,
        grant_type: "password",
      }),
    },
    provider.name,
    secrets
  );
  if (!res?.access_token) {
    throw new HttpError(400, `${provider.name} did not return an access token.`);
  }
  return String(res.access_token);
}

// --- Credential Verification ---
export async function verifyProviderCredentials(provider: DecryptedProvider): Promise<VerifyResult> {
  const secrets = getSecretsList(provider);

  if (provider.provider_type === "steadfast") {
    if (!provider.api_key || !provider.secret_key) {
      throw new HttpError(400, "Steadfast requires both API Key and Secret Key.");
    }
    const res = await safeJsonFetch(
      `${provider.api_base_url}/get_balance`,
      {
        method: "GET",
        headers: {
          "Api-Key": provider.api_key,
          "Secret-Key": provider.secret_key,
          "Content-Type": "application/json",
        },
      },
      provider.name,
      secrets
    );
    const balance = res?.current_balance ?? res?.balance;
    return {
      ok: true,
      message: balance !== undefined ? `Verified successfully (Balance: ৳${balance})` : "Credentials verified successfully.",
    };
  }

  if (provider.provider_type === "pathao") {
    await getPathaoToken(provider);
    return { ok: true, message: "Pathao credentials verified successfully." };
  }

  if (provider.provider_type === "redx") {
    if (!provider.api_key) {
      throw new HttpError(400, "RedX requires an API access token in the API Key field.");
    }
    await safeJsonFetch(
      `${provider.api_base_url}/areas`,
      {
        method: "GET",
        headers: {
          "API-ACCESS-TOKEN": `Bearer ${provider.api_key}`,
          Accept: "application/json",
        },
      },
      provider.name,
      secrets
    );
    return { ok: true, message: "RedX credentials verified successfully." };
  }

  // Custom provider optional verify endpoint
  const verifyPath = provider.config.verify_path?.trim();
  if (!verifyPath) {
    return {
      ok: false,
      message: "No verify endpoint configured. Add a 'verify_path' extra field (e.g. /ping) to enable live validation.",
    };
  }
  const authHeader = provider.config.auth_header?.trim() || "Authorization";
  const authPrefix = provider.config.auth_prefix !== undefined ? provider.config.auth_prefix : "Bearer ";
  const headers: Record<string, string> = { Accept: "application/json" };
  if (provider.api_key) headers[authHeader] = `${authPrefix}${provider.api_key}`;
  if (provider.secret_key) headers["X-Secret-Key"] = provider.secret_key;

  await safeJsonFetch(
    `${provider.api_base_url}${verifyPath.startsWith("/") ? verifyPath : `/${verifyPath}`}`,
    { method: "GET", headers },
    provider.name,
    secrets
  );
  return { ok: true, message: `${provider.name} credentials verified successfully.` };
}

// --- Dispatch Orders ---
export async function dispatchOrdersToProvider(
  provider: DecryptedProvider,
  orders: DispatchOrderInput[]
): Promise<DispatchResult[]> {
  if (!provider.enabled) {
    throw new HttpError(400, `Delivery provider "${provider.name}" is currently disabled.`);
  }
  const secrets = getSecretsList(provider);

  if (provider.provider_type === "steadfast") {
    if (!provider.api_key || !provider.secret_key) {
      throw new HttpError(400, `${provider.name} requires both API Key and Secret Key.`);
    }
    const headers = {
      "Api-Key": provider.api_key,
      "Secret-Key": provider.secret_key,
      "Content-Type": "application/json",
    };

    if (orders.length === 1) {
      const o = orders[0];
      const sfRes = await safeJsonFetch(
        `${provider.api_base_url}/create_order`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            invoice: o.order_number,
            recipient_name: o.recipient_name || "Customer",
            recipient_phone: o.recipient_phone,
            recipient_address: o.recipient_address,
            cod_amount: 0,
            note: o.notes,
          }),
        },
        provider.name,
        secrets
      );
      const consignment = sfRes?.consignment || {};
      return [
        {
          order_id: o.id,
          order_number: o.order_number,
          consignment_id: String(consignment.consignment_id || ""),
          tracking_code: String(consignment.tracking_code || ""),
          courier_status: String(consignment.status || "in_review"),
        },
      ];
    }

    const payload = orders.map((o) => ({
      invoice: o.order_number,
      recipient_name: o.recipient_name || "Customer",
      recipient_phone: o.recipient_phone,
      recipient_address: o.recipient_address,
      cod_amount: 0,
      note: o.notes,
    }));
    const sfRes = await safeJsonFetch(
      `${provider.api_base_url}/create_order/bulk-order`,
      { method: "POST", headers, body: JSON.stringify({ data: payload }) },
      provider.name,
      secrets
    );
    const items: Array<Record<string, any>> = Array.isArray(sfRes?.data) ? sfRes.data : [];
    const results: DispatchResult[] = [];
    for (const item of items) {
      const match = orders.find((o) => o.order_number === String(item.invoice || ""));
      if (match && item.consignment_id) {
        results.push({
          order_id: match.id,
          order_number: match.order_number,
          consignment_id: String(item.consignment_id),
          tracking_code: String(item.tracking_code || ""),
          courier_status: String(item.status || "in_review"),
        });
      }
    }
    return results;
  }

  if (provider.provider_type === "pathao") {
    const token = await getPathaoToken(provider);
    const storeId = Number(provider.config.store_id || 0);
    if (!storeId) {
      throw new HttpError(400, "Pathao requires a 'store_id' in Additional Configuration Fields.");
    }
    const results: DispatchResult[] = [];
    for (const o of orders) {
      const res = await safeJsonFetch(
        `${provider.api_base_url}/aladdin/api/v1/orders`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            store_id: storeId,
            merchant_order_id: o.order_number,
            recipient_name: o.recipient_name || "Customer",
            recipient_phone: o.recipient_phone,
            recipient_address: o.recipient_address,
            recipient_city: Number(provider.config.default_city_id || 1),
            recipient_zone: Number(provider.config.default_zone_id || 1),
            delivery_type: 48,
            item_type: 2,
            special_instruction: o.notes,
            item_quantity: 1,
            item_weight: Number(provider.config.default_weight || 0.5),
            amount_to_collect: 0,
            item_description: o.items_summary,
          }),
        },
        provider.name,
        secrets
      );
      const data = res?.data || res;
      results.push({
        order_id: o.id,
        order_number: o.order_number,
        consignment_id: String(data?.consignment_id || ""),
        tracking_code: String(data?.consignment_id || data?.tracking_code || ""),
        courier_status: String(data?.order_status || "pending"),
      });
    }
    return results;
  }

  if (provider.provider_type === "redx") {
    if (!provider.api_key) {
      throw new HttpError(400, "RedX requires an API access token in the API Key field.");
    }
    const results: DispatchResult[] = [];
    for (const o of orders) {
      const res = await safeJsonFetch(
        `${provider.api_base_url}/parcel`,
        {
          method: "POST",
          headers: {
            "API-ACCESS-TOKEN": `Bearer ${provider.api_key}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            customer_name: o.recipient_name || "Customer",
            customer_phone: o.recipient_phone,
            delivery_area: o.city || "Dhaka",
            delivery_area_id: Number(provider.config.default_area_id || 1),
            customer_address: o.recipient_address,
            merchant_invoice_id: o.order_number,
            cash_collection_amount: 0,
            parcel_weight: Number(provider.config.default_weight || 500),
            instruction: o.notes,
            value: Math.round(o.total),
          }),
        },
        provider.name,
        secrets
      );
      const tracking = String(res?.tracking_id || res?.data?.tracking_id || "");
      results.push({
        order_id: o.id,
        order_number: o.order_number,
        consignment_id: tracking,
        tracking_code: tracking,
        courier_status: "pickup-pending",
      });
    }
    return results;
  }

  // Custom REST provider adapter
  const createPath = provider.config.create_order_path?.trim() || "/orders";
  const authHeader = provider.config.auth_header?.trim() || "Authorization";
  const authPrefix = provider.config.auth_prefix !== undefined ? provider.config.auth_prefix : "Bearer ";
  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" };
  if (provider.api_key) headers[authHeader] = `${authPrefix}${provider.api_key}`;
  if (provider.secret_key) headers["X-Secret-Key"] = provider.secret_key;

  const results: DispatchResult[] = [];
  for (const o of orders) {
    const res = await safeJsonFetch(
      `${provider.api_base_url}${createPath.startsWith("/") ? createPath : `/${createPath}`}`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          invoice: o.order_number,
          order_number: o.order_number,
          recipient_name: o.recipient_name || "Customer",
          recipient_phone: o.recipient_phone,
          recipient_address: o.recipient_address,
          city: o.city,
          area: o.area,
          note: o.notes,
          items_summary: o.items_summary,
          total: o.total,
        }),
      },
      provider.name,
      secrets
    );
    const data = res?.consignment || res?.data || res;
    results.push({
      order_id: o.id,
      order_number: o.order_number,
      consignment_id: String(data?.consignment_id || data?.id || data?.tracking_id || ""),
      tracking_code: String(data?.tracking_code || data?.tracking_id || data?.consignment_id || ""),
      courier_status: String(data?.status || data?.delivery_status || "dispatched"),
    });
  }
  return results;
}

// --- Track / Sync Status ---
export async function fetchTrackingStatus(
  provider: DecryptedProvider,
  trackingCode: string
): Promise<string | null> {
  const secrets = getSecretsList(provider);
  const code = encodeURIComponent(trackingCode);

  if (provider.provider_type === "steadfast") {
    const res = await safeJsonFetch(
      `${provider.api_base_url}/status_by_trackingcode/${code}`,
      {
        method: "GET",
        headers: {
          "Api-Key": provider.api_key,
          "Secret-Key": provider.secret_key,
          "Content-Type": "application/json",
        },
      },
      provider.name,
      secrets
    );
    return res?.delivery_status ? String(res.delivery_status) : null;
  }

  if (provider.provider_type === "pathao") {
    const token = await getPathaoToken(provider);
    const res = await safeJsonFetch(
      `${provider.api_base_url}/aladdin/api/v1/orders/${code}/info`,
      { method: "GET", headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } },
      provider.name,
      secrets
    );
    const status = res?.data?.order_status || res?.order_status;
    return status ? String(status) : null;
  }

  if (provider.provider_type === "redx") {
    const res = await safeJsonFetch(
      `${provider.api_base_url}/parcel/info/${code}`,
      { method: "GET", headers: { "API-ACCESS-TOKEN": `Bearer ${provider.api_key}`, Accept: "application/json" } },
      provider.name,
      secrets
    );
    const status = res?.parcel?.status || res?.status;
    return status ? String(status) : null;
  }

  const statusTemplate = provider.config.status_path?.trim();
  if (!statusTemplate) return null;
  const authHeader = provider.config.auth_header?.trim() || "Authorization";
  const authPrefix = provider.config.auth_prefix !== undefined ? provider.config.auth_prefix : "Bearer ";
  const headers: Record<string, string> = { Accept: "application/json" };
  if (provider.api_key) headers[authHeader] = `${authPrefix}${provider.api_key}`;
  if (provider.secret_key) headers["X-Secret-Key"] = provider.secret_key;

  const path = statusTemplate.includes("{tracking_code}")
    ? statusTemplate.replace("{tracking_code}", code)
    : `${statusTemplate.replace(/\/+$/, "")}/${code}`;
  const res = await safeJsonFetch(
    `${provider.api_base_url}${path.startsWith("/") ? path : `/${path}`}`,
    { method: "GET", headers },
    provider.name,
    secrets
  );
  const status = res?.delivery_status || res?.status || res?.data?.status;
  return status ? String(status) : null;
}

import type { CloudflareEnv } from "../edge/config.ts";
import { decryptSecretEdge, EdgeHttpError, redactSecrets, validateExternalBaseUrl } from "../edge/crypto.ts";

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

export const DEFAULT_BASE_URLS: Record<ProviderType, string> = {
  steadfast: "https://portal.packzy.com/api/v1",
  pathao: "https://api-hermes.pathao.com",
  redx: "https://openapi.redx.com.bd/v1.0.0-beta",
  custom: "",
};

export async function hydrateProviderEdge(row: Record<string, unknown>, env: CloudflareEnv): Promise<DecryptedProvider> {
  const rawType = String(row.provider_type || "custom").toLowerCase();
  const providerType: ProviderType =
    rawType === "steadfast" || rawType === "pathao" || rawType === "redx" || rawType === "custom" ? rawType : "custom";

  const apiKey = await decryptSecretEdge(row.api_key_enc ? String(row.api_key_enc) : "", env);
  const secretKey = await decryptSecretEdge(row.secret_key_enc ? String(row.secret_key_enc) : "", env);
  let config: Record<string, string> = {};
  if (row.config_enc) {
    const rawCfg = await decryptSecretEdge(String(row.config_enc), env);
    if (rawCfg) {
      const parsed = JSON.parse(rawCfg);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        config = Object.fromEntries(Object.entries(parsed).map(([k, v]) => [String(k), String(v ?? "")]));
      }
    }
  }
  const baseUrl =
    validateExternalBaseUrl(row.api_base_url ? String(row.api_base_url) : "") || DEFAULT_BASE_URLS[providerType];
  if (!baseUrl) {
    throw new EdgeHttpError(400, `Provider "${String(row.name || providerType)}" requires a valid HTTPS API Base URL.`);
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

function getSecretsList(p: DecryptedProvider): string[] {
  return [p.api_key, p.secret_key, ...Object.values(p.config)].filter((v) => String(v || "").length >= 4);
}

async function safeJsonFetch(url: string, options: RequestInit, providerLabel: string, secrets: string[]): Promise<Record<string, any>> {
  let res: Response;
  try {
    res = await fetch(url, options);
  } catch {
    throw new EdgeHttpError(502, redactSecrets(`Unable to reach ${providerLabel} right now. Please try again shortly.`, secrets));
  }
  const text = await res.text();
  if (!res.ok) {
    const snippet = redactSecrets(text.slice(0, 220), secrets);
    throw new EdgeHttpError(res.status >= 400 && res.status < 500 ? 400 : 502, `${providerLabel} API error (${res.status}): ${snippet || "Request rejected"}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new EdgeHttpError(502, `${providerLabel} returned an invalid JSON response.`);
  }
}

async function getPathaoToken(p: DecryptedProvider): Promise<string> {
  const secrets = getSecretsList(p);
  const username = p.config.username || "";
  const password = p.config.password || "";
  if (!p.api_key || !p.secret_key || !username || !password) {
    throw new EdgeHttpError(400, "Pathao requires API Key (Client ID), Secret Key (Client Secret), username, and password.");
  }
  const res = await safeJsonFetch(
    `${p.api_base_url}/aladdin/api/v1/issue-token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ client_id: p.api_key, client_secret: p.secret_key, username, password, grant_type: "password" }),
    },
    p.name,
    secrets
  );
  if (!res?.access_token) throw new EdgeHttpError(400, `${p.name} did not return an access token.`);
  return String(res.access_token);
}

export async function verifyProviderCredentialsEdge(p: DecryptedProvider): Promise<{ ok: boolean; message: string }> {
  const secrets = getSecretsList(p);
  if (p.provider_type === "steadfast") {
    if (!p.api_key || !p.secret_key) throw new EdgeHttpError(400, "Steadfast requires both API Key and Secret Key.");
    const res = await safeJsonFetch(
      `${p.api_base_url}/get_balance`,
      { method: "GET", headers: { "Api-Key": p.api_key, "Secret-Key": p.secret_key, "Content-Type": "application/json" } },
      p.name,
      secrets
    );
    const balance = res?.current_balance ?? res?.balance;
    return { ok: true, message: balance !== undefined ? `Verified successfully (Balance: ৳${balance})` : "Credentials verified successfully." };
  }
  if (p.provider_type === "pathao") {
    await getPathaoToken(p);
    return { ok: true, message: "Pathao credentials verified successfully." };
  }
  if (p.provider_type === "redx") {
    if (!p.api_key) throw new EdgeHttpError(400, "RedX requires an API access token.");
    await safeJsonFetch(`${p.api_base_url}/areas`, { method: "GET", headers: { "API-ACCESS-TOKEN": `Bearer ${p.api_key}`, Accept: "application/json" } }, p.name, secrets);
    return { ok: true, message: "RedX credentials verified successfully." };
  }
  const verifyPath = p.config.verify_path?.trim();
  if (!verifyPath) {
    return { ok: false, message: "No verify endpoint configured. Add a 'verify_path' extra field (e.g. /ping) to enable validation." };
  }
  const authHeader = p.config.auth_header?.trim() || "Authorization";
  const authPrefix = p.config.auth_prefix !== undefined ? p.config.auth_prefix : "Bearer ";
  const headers: Record<string, string> = { Accept: "application/json" };
  if (p.api_key) headers[authHeader] = `${authPrefix}${p.api_key}`;
  if (p.secret_key) headers["X-Secret-Key"] = p.secret_key;
  await safeJsonFetch(`${p.api_base_url}${verifyPath.startsWith("/") ? verifyPath : `/${verifyPath}`}`, { method: "GET", headers }, p.name, secrets);
  return { ok: true, message: `${p.name} credentials verified successfully.` };
}

export async function dispatchOrdersToProviderEdge(p: DecryptedProvider, orders: DispatchOrderInput[]): Promise<DispatchResult[]> {
  if (!p.enabled) throw new EdgeHttpError(400, `Delivery provider "${p.name}" is currently disabled.`);
  const secrets = getSecretsList(p);

  if (p.provider_type === "steadfast") {
    if (!p.api_key || !p.secret_key) throw new EdgeHttpError(400, `${p.name} requires both API Key and Secret Key.`);
    const headers = { "Api-Key": p.api_key, "Secret-Key": p.secret_key, "Content-Type": "application/json" };
    if (orders.length === 1) {
      const o = orders[0];
      const sfRes = await safeJsonFetch(
        `${p.api_base_url}/create_order`,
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
        p.name,
        secrets
      );
      const c = sfRes?.consignment || {};
      return [{ order_id: o.id, order_number: o.order_number, consignment_id: String(c.consignment_id || ""), tracking_code: String(c.tracking_code || ""), courier_status: String(c.status || "in_review") }];
    }
    const payload = orders.map((o) => ({
      invoice: o.order_number,
      recipient_name: o.recipient_name || "Customer",
      recipient_phone: o.recipient_phone,
      recipient_address: o.recipient_address,
      cod_amount: 0,
      note: o.notes,
    }));
    const sfRes = await safeJsonFetch(`${p.api_base_url}/create_order/bulk-order`, { method: "POST", headers, body: JSON.stringify({ data: payload }) }, p.name, secrets);
    const items: Array<Record<string, any>> = Array.isArray(sfRes?.data) ? sfRes.data : [];
    const results: DispatchResult[] = [];
    for (const item of items) {
      const match = orders.find((o) => o.order_number === String(item.invoice || ""));
      if (match && item.consignment_id) {
        results.push({ order_id: match.id, order_number: match.order_number, consignment_id: String(item.consignment_id), tracking_code: String(item.tracking_code || ""), courier_status: String(item.status || "in_review") });
      }
    }
    return results;
  }

  if (p.provider_type === "pathao") {
    const token = await getPathaoToken(p);
    const storeId = Number(p.config.store_id || 0);
    if (!storeId) throw new EdgeHttpError(400, "Pathao requires a 'store_id' in Additional Configuration Fields.");
    const results: DispatchResult[] = [];
    for (const o of orders) {
      const res = await safeJsonFetch(
        `${p.api_base_url}/aladdin/api/v1/orders`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            store_id: storeId,
            merchant_order_id: o.order_number,
            recipient_name: o.recipient_name || "Customer",
            recipient_phone: o.recipient_phone,
            recipient_address: o.recipient_address,
            recipient_city: Number(p.config.default_city_id || 1),
            recipient_zone: Number(p.config.default_zone_id || 1),
            delivery_type: 48,
            item_type: 2,
            special_instruction: o.notes,
            item_quantity: 1,
            item_weight: Number(p.config.default_weight || 0.5),
            amount_to_collect: 0,
            item_description: o.items_summary,
          }),
        },
        p.name,
        secrets
      );
      const data = res?.data || res;
      results.push({ order_id: o.id, order_number: o.order_number, consignment_id: String(data?.consignment_id || ""), tracking_code: String(data?.consignment_id || data?.tracking_code || ""), courier_status: String(data?.order_status || "pending") });
    }
    return results;
  }

  if (p.provider_type === "redx") {
    if (!p.api_key) throw new EdgeHttpError(400, "RedX requires an API access token.");
    const results: DispatchResult[] = [];
    for (const o of orders) {
      const res = await safeJsonFetch(
        `${p.api_base_url}/parcel`,
        {
          method: "POST",
          headers: { "API-ACCESS-TOKEN": `Bearer ${p.api_key}`, "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            customer_name: o.recipient_name || "Customer",
            customer_phone: o.recipient_phone,
            delivery_area: o.city || "Dhaka",
            delivery_area_id: Number(p.config.default_area_id || 1),
            customer_address: o.recipient_address,
            merchant_invoice_id: o.order_number,
            cash_collection_amount: 0,
            parcel_weight: Number(p.config.default_weight || 500),
            instruction: o.notes,
            value: Math.round(o.total),
          }),
        },
        p.name,
        secrets
      );
      const tracking = String(res?.tracking_id || res?.data?.tracking_id || "");
      results.push({ order_id: o.id, order_number: o.order_number, consignment_id: tracking, tracking_code: tracking, courier_status: "pickup-pending" });
    }
    return results;
  }

  const createPath = p.config.create_order_path?.trim() || "/orders";
  const authHeader = p.config.auth_header?.trim() || "Authorization";
  const authPrefix = p.config.auth_prefix !== undefined ? p.config.auth_prefix : "Bearer ";
  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" };
  if (p.api_key) headers[authHeader] = `${authPrefix}${p.api_key}`;
  if (p.secret_key) headers["X-Secret-Key"] = p.secret_key;

  const results: DispatchResult[] = [];
  for (const o of orders) {
    const res = await safeJsonFetch(
      `${p.api_base_url}${createPath.startsWith("/") ? createPath : `/${createPath}`}`,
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
      p.name,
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

export async function fetchTrackingStatusEdge(p: DecryptedProvider, trackingCode: string): Promise<string | null> {
  const secrets = getSecretsList(p);
  const code = encodeURIComponent(trackingCode);
  if (p.provider_type === "steadfast") {
    const res = await safeJsonFetch(
      `${p.api_base_url}/status_by_trackingcode/${code}`,
      { method: "GET", headers: { "Api-Key": p.api_key, "Secret-Key": p.secret_key, "Content-Type": "application/json" } },
      p.name,
      secrets
    );
    return res?.delivery_status ? String(res.delivery_status) : null;
  }
  if (p.provider_type === "pathao") {
    const token = await getPathaoToken(p);
    const res = await safeJsonFetch(`${p.api_base_url}/aladdin/api/v1/orders/${code}/info`, { method: "GET", headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } }, p.name, secrets);
    const status = res?.data?.order_status || res?.order_status;
    return status ? String(status) : null;
  }
  if (p.provider_type === "redx") {
    const res = await safeJsonFetch(`${p.api_base_url}/parcel/info/${code}`, { method: "GET", headers: { "API-ACCESS-TOKEN": `Bearer ${p.api_key}`, Accept: "application/json" } }, p.name, secrets);
    const status = res?.parcel?.status || res?.status;
    return status ? String(status) : null;
  }
  const statusTemplate = p.config.status_path?.trim();
  if (!statusTemplate) return null;
  const authHeader = p.config.auth_header?.trim() || "Authorization";
  const authPrefix = p.config.auth_prefix !== undefined ? p.config.auth_prefix : "Bearer ";
  const headers: Record<string, string> = { Accept: "application/json" };
  if (p.api_key) headers[authHeader] = `${authPrefix}${p.api_key}`;
  if (p.secret_key) headers["X-Secret-Key"] = p.secret_key;
  const path = statusTemplate.includes("{tracking_code}") ? statusTemplate.replace("{tracking_code}", code) : `${statusTemplate.replace(/\/+$/, "")}/${code}`;
  const res = await safeJsonFetch(`${p.api_base_url}${path.startsWith("/") ? path : `/${path}`}`, { method: "GET", headers }, p.name, secrets);
  const status = res?.delivery_status || res?.status || res?.data?.status;
  return status ? String(status) : null;
}

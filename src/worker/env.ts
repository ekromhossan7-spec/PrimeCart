import type { InArgs, ResultSet } from "@libsql/client/web";
import type { CloudflareEnv } from "../edge/config.ts";
import { edgeQuery, newId, nowIso, parseJson, toBool, toNum } from "../edge/db.ts";
import {
  extractBearerToken,
  extractCookieToken,
  extractSessionToken,
  jsonResponse,
  resolveAuthUserEdge,
  type EdgeAuthUser,
} from "../edge/auth.ts";
import {
  anyPermissionGranted,
  permissionGranted,
} from "../lib/permissions.ts";

export interface AssetsBinding {
  fetch(request: Request | string): Promise<Response>;
}

export interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
}

export interface WorkerEnv extends CloudflareEnv {
  ASSETS?: AssetsBinding;
}

export interface RouteContext {
  request: Request;
  env: WorkerEnv;
  ctx?: ExecutionContextLike;
  url: URL;
  params: Record<string, string>;
  authUser: EdgeAuthUser | null;
  sessionToken?: string;
}

export type RouteHandler = (rc: RouteContext) => Promise<Response> | Response;

interface RegisteredRoute {
  method: string;
  segments: string[];
  handler: RouteHandler;
}

export class WorkerHttpError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export class WorkerRouter {
  private routes: RegisteredRoute[] = [];

  private add(method: string, path: string, handler: RouteHandler) {
    const clean = path.replace(/^\/+|\/+$/g, "");
    const segments = clean ? clean.split("/") : [];
    this.routes.push({ method: method.toUpperCase(), segments, handler });
  }

  get(path: string, handler: RouteHandler) { this.add("GET", path, handler); }
  post(path: string, handler: RouteHandler) { this.add("POST", path, handler); }
  put(path: string, handler: RouteHandler) { this.add("PUT", path, handler); }
  patch(path: string, handler: RouteHandler) { this.add("PATCH", path, handler); }
  delete(path: string, handler: RouteHandler) { this.add("DELETE", path, handler); }

  match(method: string, pathname: string): { handler: RouteHandler; params: Record<string, string> } | null {
    const upper = method.toUpperCase();
    const clean = pathname.replace(/^\/+|\/+$/g, "");
    const parts = clean ? clean.split("/") : [];

    for (const r of this.routes) {
      if (r.method !== upper) continue;
      if (r.segments.length !== parts.length) continue;
      const params: Record<string, string> = {};
      let ok = true;
      for (let i = 0; i < r.segments.length; i++) {
        const expected = r.segments[i];
        const actual = parts[i];
        if (expected.startsWith(":")) {
          params[expected.slice(1)] = decodeURIComponent(actual);
        } else if (expected !== actual) {
          ok = false;
          break;
        }
      }
      if (ok) return { handler: r.handler, params };
    }
    return null;
  }

  hasPath(pathname: string): boolean {
    const clean = pathname.replace(/^\/+|\/+$/g, "");
    const parts = clean ? clean.split("/") : [];
    for (const r of this.routes) {
      if (r.segments.length !== parts.length) continue;
      let ok = true;
      for (let i = 0; i < r.segments.length; i++) {
        const expected = r.segments[i];
        if (!expected.startsWith(":") && expected !== parts[i]) {
          ok = false;
          break;
        }
      }
      if (ok) return true;
    }
    return false;
  }
}

export { newId, nowIso, parseJson, toBool, toNum };

function isTransientDbError(err: unknown): boolean {
  const msg = String(err instanceof Error ? `${err.message} ${err.cause || ""}` : err).toLowerCase();
  return (
    msg.includes("fetch failed") ||
    msg.includes("econnreset") ||
    msg.includes("etimedout") ||
    msg.includes("network") ||
    msg.includes("timeout")
  );
}

export async function queryDb(env: WorkerEnv, sql: string, args: InArgs = []): Promise<ResultSet> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= 2; attempt++) {
    try {
      return await edgeQuery(env, sql, args);
    } catch (err) {
      lastErr = err;
      if (attempt < 2 && isTransientDbError(err)) {
        await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

export async function getSettingValue<T>(env: WorkerEnv, key: string, fallback: T): Promise<T> {
  const res = await queryDb(env, "SELECT value FROM site_settings WHERE key = ?", [key]);
  const row = res.rows[0];
  if (!row) return fallback;
  return parseJson<T>(row.value, fallback);
}

export async function readJson<T = Record<string, any>>(request: Request): Promise<T> {
  try {
    const text = await request.text();
    if (!text.trim()) return {} as T;
    return JSON.parse(text) as T;
  } catch {
    return {} as T;
  }
}

export function extractClientIp(request: Request): string {
  const cfIp = request.headers.get("cf-connecting-ip");
  if (cfIp?.trim()) return cfIp.trim().slice(0, 64);
  const xff = request.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  return "unknown";
}

// Per-isolate rate limiter (lightweight abuse defense on edge isolates)
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(key: string, maxRequests: number, windowMs: number): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  if (rateBuckets.size > 4000) {
    for (const [k, v] of rateBuckets.entries()) {
      if (v.resetAt <= now) rateBuckets.delete(k);
    }
  }
  const existing = rateBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSeconds: 0 };
  }
  if (existing.count >= maxRequests) {
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)) };
  }
  existing.count += 1;
  return { allowed: true, retryAfterSeconds: 0 };
}

export function verifyCookieMutationOrigin(request: Request, url: URL): boolean {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;
  // Bearer-token requests are not susceptible to cookie CSRF
  if (extractBearerToken(request)) return true;
  if (!extractCookieToken(request)) return true;
  const origin = request.headers.get("origin");
  if (!origin) return request.headers.get("x-requested-with") !== null;
  try {
    const parsedOrigin = new URL(origin);
    const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim().toLowerCase();
    const host = forwardedHost || (request.headers.get("host") || url.host).toLowerCase();
    return parsedOrigin.host.toLowerCase() === host;
  } catch {
    return false;
  }
}

export async function attachAuth(request: Request, env: WorkerEnv): Promise<{ user: EdgeAuthUser | null; token?: string }> {
  const token = extractSessionToken(request);
  if (!token) return { user: null };
  try {
    const user = await resolveAuthUserEdge(env, token);
    return user ? { user, token } : { user: null };
  } catch {
    return { user: null };
  }
}

export function requireAuth(rc: RouteContext): EdgeAuthUser | Response {
  if (!rc.authUser) {
    return jsonResponse({ error: "Please sign in to continue." }, 401);
  }
  return rc.authUser;
}

export function requireAdminAccess(rc: RouteContext): EdgeAuthUser | Response {
  const user = requireAuth(rc);
  if (user instanceof Response) return user;
  if (!user.hasAdminAccess) {
    return jsonResponse({ error: "Staff or administrator access required." }, 403);
  }
  return user;
}

export function requirePermission(rc: RouteContext, permission: string): EdgeAuthUser | Response {
  const user = requireAuth(rc);
  if (user instanceof Response) return user;
  if (!permissionGranted(user.permissions, user.isAdmin, permission)) {
    return jsonResponse({ error: "You do not have permission to perform this action." }, 403);
  }
  return user;
}

export function requireAnyPermission(rc: RouteContext, ...permissions: string[]): EdgeAuthUser | Response {
  const user = requireAuth(rc);
  if (user instanceof Response) return user;
  if (!anyPermissionGranted(user.permissions, user.isAdmin, permissions)) {
    return jsonResponse({ error: "You do not have permission to perform this action." }, 403);
  }
  return user;
}

export function userHasPermission(user: EdgeAuthUser | null, permission: string): boolean {
  return permissionGranted(user?.permissions, user?.isAdmin, permission);
}

export function formatProduct(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    name: String(row.name),
    slug: String(row.slug),
    description: row.description ? String(row.description) : null,
    short_description: row.short_description ? String(row.short_description) : null,
    price: toNum(row.price),
    compare_price: row.compare_price !== null && row.compare_price !== undefined ? toNum(row.compare_price) : null,
    purchase_price: row.purchase_price !== null && row.purchase_price !== undefined ? toNum(row.purchase_price) : null,
    category_id: row.category_id ? String(row.category_id) : null,
    images: parseJson<string[]>(row.images, []),
    color_variants: parseJson<Array<{ name: string; hex: string; image?: string }>>(row.color_variants, []),
    sizes: parseJson<string[]>(row.sizes, []),
    specifications: parseJson<Record<string, string>>(row.specifications, {}),
    tags: parseJson<string[]>(row.tags, []),
    sku: row.sku ? String(row.sku) : null,
    in_stock: toBool(row.in_stock),
    stock_quantity: toNum(row.stock_quantity),
    featured: toBool(row.featured),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export function formatCategory(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    name: String(row.name),
    slug: String(row.slug),
    description: row.description ? String(row.description) : null,
    image_url: row.image_url ? String(row.image_url) : null,
    sort_order: toNum(row.sort_order),
    created_at: String(row.created_at),
  };
}

export function formatOrder(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    order_number: String(row.order_number),
    user_id: row.user_id ? String(row.user_id) : null,
    guest_email: row.guest_email ? String(row.guest_email) : null,
    guest_phone: row.guest_phone ? String(row.guest_phone) : null,
    shipping_address: parseJson<Record<string, unknown>>(row.shipping_address, {}),
    items: parseJson<Array<Record<string, unknown>>>(row.items, []),
    subtotal: toNum(row.subtotal),
    delivery_charge: toNum(row.delivery_charge),
    discount_amount: toNum(row.discount_amount),
    coupon_code: row.coupon_code ? String(row.coupon_code) : null,
    total: toNum(row.total),
    order_status: String(row.order_status || "pending"),
    notes: row.notes ? String(row.notes) : null,
    consignment_id: row.consignment_id ? String(row.consignment_id) : null,
    tracking_code: row.tracking_code ? String(row.tracking_code) : null,
    courier_status: row.courier_status ? String(row.courier_status) : null,
    courier_provider_id: row.courier_provider_id ? String(row.courier_provider_id) : null,
    courier_provider_name: row.courier_provider_name ? String(row.courier_provider_name) : null,
    source_type: row.source_type ? String(row.source_type) : "general_shop",
    landing_page_id: row.landing_page_id ? String(row.landing_page_id) : null,
    source_label: row.source_label ? String(row.source_label) : "General Shop",
    traffic_source: row.traffic_source ? String(row.traffic_source) : null,
    utm_source: row.utm_source ? String(row.utm_source) : null,
    utm_medium: row.utm_medium ? String(row.utm_medium) : null,
    utm_campaign: row.utm_campaign ? String(row.utm_campaign) : null,
    utm_content: row.utm_content ? String(row.utm_content) : null,
    meta_event_id: row.meta_event_id ? String(row.meta_event_id) : null,
    trashed_at: row.trashed_at ? String(row.trashed_at) : null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export function formatLandingPage(row: Record<string, unknown>) {
  const tracking = parseJson<Record<string, unknown>>(row.tracking, {});
  return {
    id: String(row.id),
    title: String(row.title),
    slug: String(row.slug),
    product_id: String(row.product_id),
    template: String(row.template || "direct_conversion"),
    status: String(row.status || "draft"),
    campaign_name: row.campaign_name ? String(row.campaign_name) : "",
    sections: parseJson<Array<Record<string, unknown>>>(row.sections, []),
    seo: parseJson<Record<string, unknown>>(row.seo, {}),
    tracking: {
      enabled: tracking.enabled !== false,
      pixel_id_override: typeof tracking.pixel_id_override === "string" ? tracking.pixel_id_override : "",
      ga_measurement_id: typeof tracking.ga_measurement_id === "string" ? tracking.ga_measurement_id : "",
      gtm_container_id: typeof tracking.gtm_container_id === "string" ? tracking.gtm_container_id : "",
    },
    created_by: row.created_by ? String(row.created_by) : null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    published_at: row.published_at ? String(row.published_at) : null,
  };
}

export function formatCoupon(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    code: String(row.code),
    discount_type: String(row.discount_type),
    discount_value: toNum(row.discount_value),
    min_order_amount: row.min_order_amount !== null && row.min_order_amount !== undefined ? toNum(row.min_order_amount) : null,
    max_uses: row.max_uses !== null && row.max_uses !== undefined ? toNum(row.max_uses) : null,
    used_count: toNum(row.used_count),
    applies_to: String(row.applies_to || "all"),
    product_ids: parseJson<string[]>(row.product_ids, []),
    active: toBool(row.active),
    starts_at: row.starts_at ? String(row.starts_at) : null,
    expires_at: row.expires_at ? String(row.expires_at) : null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export function formatReview(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    product_id: String(row.product_id),
    user_id: row.user_id ? String(row.user_id) : null,
    reviewer_name: String(row.reviewer_name),
    rating: toNum(row.rating),
    comment: row.comment ? String(row.comment) : null,
    approved: toBool(row.approved),
    created_at: String(row.created_at),
  };
}

export function formatAbandoned(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    session_id: String(row.session_id),
    user_id: row.user_id ? String(row.user_id) : null,
    name: row.name ? String(row.name) : null,
    phone: row.phone ? String(row.phone) : null,
    email: row.email ? String(row.email) : null,
    address: row.address ? String(row.address) : null,
    area: row.area ? String(row.area) : null,
    city: row.city ? String(row.city) : null,
    notes: row.notes ? String(row.notes) : null,
    items: parseJson<Array<Record<string, unknown>>>(row.items, []),
    subtotal: toNum(row.subtotal),
    delivery_charge: toNum(row.delivery_charge),
    total: toNum(row.total),
    status: String(row.status || "abandoned"),
    recovered_order_id: row.recovered_order_id ? String(row.recovered_order_id) : null,
    recovered_at: row.recovered_at ? String(row.recovered_at) : null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export function safeSlug(input: string): string {
  const bytes = new Uint8Array(3);
  crypto.getRandomValues(bytes);
  const randHex = Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
  return (
    input
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || `item-${randHex}`
  );
}

export function computeDiscount(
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
      .filter((it) => coupon.product_ids.includes(String(it.product_id || it.id || "")))
      .reduce((sum, it) => sum + toNum(it.price) * toNum(it.quantity, 1), 0);
  }
  if (eligibleTotal <= 0) return 0;
  const raw =
    coupon.discount_type === "percentage"
      ? (eligibleTotal * coupon.discount_value) / 100
      : coupon.discount_value;
  return Math.min(eligibleTotal, Math.max(0, Math.round(raw * 100) / 100));
}

import { createClient, type Client, type InArgs } from "@libsql/client";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const DATA_DIR = path.resolve(process.cwd(), "data");
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();
const tursoAuthToken = process.env.TURSO_AUTH_TOKEN?.trim();

const dbUrl = tursoUrl || `file:${path.join(DATA_DIR, "bright-gadget.db")}`;

export const db: Client = createClient({
  url: dbUrl,
  authToken: tursoUrl ? tursoAuthToken || undefined : undefined,
});

export const isRemoteTurso = Boolean(tursoUrl);

let schemaPromise: Promise<void> | null = null;

export function newId(): string {
  return crypto.randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function parseJson<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "object") return value as T;
  if (typeof value !== "string" || !value.trim()) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function toBool(value: unknown): boolean {
  return value === true || value === 1 || value === "1" || value === "true";
}

export function toNum(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

const SCHEMA_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    full_name TEXT,
    phone TEXT,
    avatar_url TEXT,
    address TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS user_roles (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('admin', 'moderator', 'user')),
    created_at TEXT NOT NULL,
    UNIQUE(user_id, role),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS custom_roles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    description TEXT,
    permissions TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS user_custom_roles (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    role_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(user_id, role_id),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(role_id) REFERENCES custom_roles(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS password_resets (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS otp_challenges (
    id TEXT PRIMARY KEY,
    purpose TEXT NOT NULL CHECK(purpose IN ('register', 'password_reset')),
    channel TEXT NOT NULL CHECK(channel IN ('email', 'phone')),
    identifier TEXT NOT NULL,
    user_id TEXT,
    full_name TEXT,
    password_hash TEXT,
    password_salt TEXT,
    code_hash TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 5,
    resend_count INTEGER NOT NULL DEFAULT 0,
    max_resends INTEGER NOT NULL DEFAULT 5,
    last_sent_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    verified_at TEXT,
    consumed_at TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS categories (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    description TEXT,
    image_url TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    description TEXT,
    short_description TEXT,
    price REAL NOT NULL DEFAULT 0,
    compare_price REAL,
    purchase_price REAL,
    category_id TEXT,
    images TEXT NOT NULL DEFAULT '[]',
    color_variants TEXT NOT NULL DEFAULT '[]',
    sizes TEXT NOT NULL DEFAULT '[]',
    specifications TEXT NOT NULL DEFAULT '{}',
    tags TEXT NOT NULL DEFAULT '[]',
    sku TEXT,
    in_stock INTEGER NOT NULL DEFAULT 1,
    stock_quantity INTEGER NOT NULL DEFAULT 0,
    featured INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY(category_id) REFERENCES categories(id) ON DELETE SET NULL
  )`,
  `CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    order_number TEXT NOT NULL UNIQUE,
    user_id TEXT,
    guest_email TEXT,
    guest_phone TEXT,
    shipping_address TEXT NOT NULL DEFAULT '{}',
    items TEXT NOT NULL DEFAULT '[]',
    subtotal REAL NOT NULL DEFAULT 0,
    delivery_charge REAL NOT NULL DEFAULT 0,
    discount_amount REAL NOT NULL DEFAULT 0,
    coupon_code TEXT,
    total REAL NOT NULL DEFAULT 0,
    order_status TEXT NOT NULL DEFAULT 'pending',
    notes TEXT,
    consignment_id TEXT,
    tracking_code TEXT,
    courier_status TEXT,
    courier_provider_id TEXT,
    courier_provider_name TEXT,
    trashed_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL
  )`,
  `CREATE TABLE IF NOT EXISTS delivery_providers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    provider_type TEXT NOT NULL DEFAULT 'custom',
    api_base_url TEXT,
    api_key_enc TEXT,
    secret_key_enc TEXT,
    config_enc TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    is_default INTEGER NOT NULL DEFAULT 0,
    last_verified_at TEXT,
    last_verify_status TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS coupons (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    discount_type TEXT NOT NULL DEFAULT 'percentage',
    discount_value REAL NOT NULL DEFAULT 0,
    min_order_amount REAL,
    max_uses INTEGER,
    used_count INTEGER NOT NULL DEFAULT 0,
    applies_to TEXT NOT NULL DEFAULT 'all',
    product_ids TEXT NOT NULL DEFAULT '[]',
    active INTEGER NOT NULL DEFAULT 1,
    starts_at TEXT,
    expires_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS reviews (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL,
    user_id TEXT,
    reviewer_name TEXT NOT NULL,
    rating INTEGER NOT NULL CHECK(rating >= 1 AND rating <= 5),
    comment TEXT,
    approved INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL
  )`,
  `CREATE TABLE IF NOT EXISTS hero_sliders (
    id TEXT PRIMARY KEY,
    image_url TEXT NOT NULL,
    link_url TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS abandoned_checkouts (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    user_id TEXT,
    name TEXT,
    phone TEXT,
    email TEXT,
    address TEXT,
    area TEXT,
    city TEXT,
    notes TEXT,
    items TEXT NOT NULL DEFAULT '[]',
    subtotal REAL NOT NULL DEFAULT 0,
    delivery_charge REAL NOT NULL DEFAULT 0,
    total REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'abandoned',
    recovered_order_id TEXT,
    recovered_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS chat_rooms (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL UNIQUE,
    visitor_name TEXT NOT NULL,
    visitor_email TEXT,
    status TEXT NOT NULL DEFAULT 'open',
    last_message TEXT,
    last_message_at TEXT,
    unread_admin INTEGER NOT NULL DEFAULT 0,
    unread_visitor INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS chat_messages (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL,
    sender_type TEXT NOT NULL CHECK(sender_type IN ('visitor', 'admin')),
    sender_name TEXT NOT NULL,
    message TEXT NOT NULL,
    read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY(room_id) REFERENCES chat_rooms(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS page_views (
    id TEXT PRIMARY KEY,
    visitor_id TEXT NOT NULL,
    user_id TEXT,
    path TEXT NOT NULL,
    referrer TEXT,
    user_agent TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS landing_pages (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    product_id TEXT NOT NULL,
    template TEXT NOT NULL DEFAULT 'direct_conversion',
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'published', 'unpublished')),
    campaign_name TEXT,
    sections TEXT NOT NULL DEFAULT '[]',
    seo TEXT NOT NULL DEFAULT '{}',
    tracking TEXT NOT NULL DEFAULT '{}',
    created_by TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    published_at TEXT,
    FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE RESTRICT,
    FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE SET NULL
  )`,
  `CREATE TABLE IF NOT EXISTS tracking_events (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL UNIQUE,
    event_name TEXT NOT NULL,
    landing_page_id TEXT,
    product_id TEXT,
    order_id TEXT,
    visitor_id TEXT,
    session_id TEXT,
    path TEXT,
    referrer TEXT,
    traffic_source TEXT,
    utm_source TEXT,
    utm_medium TEXT,
    utm_campaign TEXT,
    utm_content TEXT,
    value REAL,
    currency TEXT DEFAULT 'BDT',
    created_at TEXT NOT NULL,
    FOREIGN KEY(landing_page_id) REFERENCES landing_pages(id) ON DELETE SET NULL
  )`,
  `CREATE TABLE IF NOT EXISTS tracking_settings (
    id TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 0,
    pixel_id TEXT,
    capi_access_token_enc TEXT,
    test_event_code TEXT,
    ga_measurement_id TEXT,
    gtm_container_id TEXT,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS stock_movements (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL,
    product_name TEXT,
    change_qty INTEGER NOT NULL,
    previous_qty INTEGER NOT NULL,
    new_qty INTEGER NOT NULL,
    movement_type TEXT NOT NULL CHECK(movement_type IN ('manual_in', 'manual_out', 'order_confirmed', 'order_cancelled', 'order_returned', 'product_created', 'product_updated')),
    reason TEXT NOT NULL,
    reference_type TEXT,
    reference_id TEXT,
    actor_id TEXT,
    actor_name TEXT,
    actor_email TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    actor_id TEXT,
    actor_name TEXT,
    actor_email TEXT,
    action TEXT NOT NULL,
    module TEXT NOT NULL,
    entity_type TEXT,
    entity_id TEXT,
    entity_label TEXT,
    details TEXT NOT NULL DEFAULT '{}',
    ip_address TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id)`,
  `CREATE INDEX IF NOT EXISTS idx_products_slug ON products(slug)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(order_status)`,
  `CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_reviews_product ON reviews(product_id)`,
  `CREATE INDEX IF NOT EXISTS idx_chat_messages_room ON chat_messages(room_id)`,
  `CREATE INDEX IF NOT EXISTS idx_page_views_created ON page_views(created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_abandoned_session ON abandoned_checkouts(session_id)`,
  `CREATE INDEX IF NOT EXISTS idx_otp_identifier_purpose ON otp_challenges(identifier, purpose)`,
  `CREATE INDEX IF NOT EXISTS idx_otp_expires ON otp_challenges(expires_at)`,
  `CREATE INDEX IF NOT EXISTS idx_user_custom_roles_user ON user_custom_roles(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_user_custom_roles_role ON user_custom_roles(role_id)`,
  `CREATE INDEX IF NOT EXISTS idx_landing_pages_slug ON landing_pages(slug)`,
  `CREATE INDEX IF NOT EXISTS idx_landing_pages_product ON landing_pages(product_id)`,
  `CREATE INDEX IF NOT EXISTS idx_landing_pages_status ON landing_pages(status)`,
  `CREATE INDEX IF NOT EXISTS idx_tracking_events_lp_created ON tracking_events(landing_page_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_tracking_events_name_created ON tracking_events(event_name, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_tracking_events_campaign ON tracking_events(utm_campaign)`,
  `CREATE INDEX IF NOT EXISTS idx_stock_movements_product ON stock_movements(product_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_stock_movements_created ON stock_movements(created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_logs_module ON audit_logs(module, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor_id)`,
];

const DEFAULT_SETTINGS: Record<string, unknown> = {
  shipping_rates: { inside_dhaka: 70, outside_dhaka: 130 },
  free_delivery: { enabled: false, min_amount: 3000 },
  top_bar_announcements: [
    "Fast nationwide delivery across Bangladesh",
    "Curated original gadgets & smart accessories",
    "Direct order confirmation with live order tracking",
    "Dedicated customer support via Live Chat",
  ],
  header_settings: {
    store_name: "Prime Cart",
    logo_url: "/assets/aistudio/44b5780a-d7db-4108-832b-113f38a93d34_3c140f67.png",
    tagline: "",
  },
  footer_settings: {
    store_name: "Prime Cart",
    description: "Your destination for curated gadgets, audio gear, and smart everyday accessories with fast delivery and responsive customer care.",
    email: "support@primecart.com",
    phone: "+880 1700-000000",
    address: "Dhaka, Bangladesh",
    facebook: "",
    instagram: "",
    youtube: "",
    copyright: "Prime Cart. All rights reserved.",
  },
  invoice_settings: {
    store_name: "Prime Cart",
    tagline: "Premium Gadgets & Tech Accessories",
    address: "Dhaka, Bangladesh",
    phone: "+880 1700-000000",
    email: "support@primecart.com",
    footer_note: "Thank you for ordering with Prime Cart.",
    show_logo: true,
    show_tracking: true,
    show_notes: true,
  },
  inventory_settings: {
    low_stock_threshold: 10,
    deduct_on_statuses: ["confirmed", "processing", "shipped", "delivered"],
    restore_on_statuses: ["cancelled", "returned"],
  },
};

export async function ensureSchema(): Promise<void> {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      try {
        for (const stmt of SCHEMA_STATEMENTS) {
          await db.execute(stmt);
        }
        // Idempotently add courier provider, user verification, and order attribution columns
        for (const colSql of [
          "ALTER TABLE orders ADD COLUMN courier_provider_id TEXT",
          "ALTER TABLE orders ADD COLUMN courier_provider_name TEXT",
          "ALTER TABLE orders ADD COLUMN source_type TEXT NOT NULL DEFAULT 'general_shop'",
          "ALTER TABLE orders ADD COLUMN landing_page_id TEXT",
          "ALTER TABLE orders ADD COLUMN source_label TEXT",
          "ALTER TABLE orders ADD COLUMN traffic_source TEXT",
          "ALTER TABLE orders ADD COLUMN utm_source TEXT",
          "ALTER TABLE orders ADD COLUMN utm_medium TEXT",
          "ALTER TABLE orders ADD COLUMN utm_campaign TEXT",
          "ALTER TABLE orders ADD COLUMN utm_content TEXT",
          "ALTER TABLE orders ADD COLUMN meta_event_id TEXT",
          "ALTER TABLE users ADD COLUMN phone_normalized TEXT",
          "ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0",
          "ALTER TABLE users ADD COLUMN phone_verified INTEGER NOT NULL DEFAULT 0",
          "ALTER TABLE orders ADD COLUMN stock_deducted INTEGER NOT NULL DEFAULT 0",
        ]) {
          try {
            await db.execute(colSql);
          } catch {
            // column already exists
          }
        }
        try {
          await db.execute("CREATE INDEX IF NOT EXISTS idx_orders_landing_page ON orders(landing_page_id)");
        } catch {
          // index already exists
        }
        // Safely enforce unique normalized phone numbers (ignoring NULLs)
        try {
          await db.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone_unique ON users(phone_normalized) WHERE phone_normalized IS NOT NULL"
          );
        } catch {
          // Existing duplicate phone data should not block startup
        }
        const now = nowIso();
        for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
          await db.execute({
            sql: "INSERT OR IGNORE INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)",
            args: [key, JSON.stringify(value), now],
          });
        }
        // Migrate untouched legacy default branding to Prime Cart without overwriting user edits
        const brandRes = await db.execute({
          sql: "SELECT key, value FROM site_settings WHERE key IN ('header_settings', 'footer_settings', 'invoice_settings')",
          args: [],
        });
        for (const row of brandRes.rows) {
          const k = String(row.key);
          const parsed = parseJson<Record<string, unknown>>(row.value, {});
          if (k === "header_settings" && parsed.store_name === "Bright Gadget Boutique") {
            const next = {
              ...parsed,
              store_name: "Prime Cart",
              logo_url: parsed.logo_url || "/assets/aistudio/44b5780a-d7db-4108-832b-113f38a93d34_3c140f67.png",
            };
            await db.execute({
              sql: "UPDATE site_settings SET value = ?, updated_at = ? WHERE key = ?",
              args: [JSON.stringify(next), now, k],
            });
          } else if (k === "footer_settings" && parsed.store_name === "Bright Gadget Boutique") {
            const next = {
              ...parsed,
              store_name: "Prime Cart",
              email: parsed.email === "support@brightgadgetboutique.com" ? "support@primecart.com" : parsed.email,
              copyright: typeof parsed.copyright === "string"
                ? parsed.copyright.replace("Bright Gadget Boutique", "Prime Cart")
                : "Prime Cart. All rights reserved.",
            };
            await db.execute({
              sql: "UPDATE site_settings SET value = ?, updated_at = ? WHERE key = ?",
              args: [JSON.stringify(next), now, k],
            });
          } else if (k === "invoice_settings" && parsed.store_name === "Bright Gadget Boutique") {
            const next = {
              ...parsed,
              store_name: "Prime Cart",
              email: parsed.email === "support@brightgadgetboutique.com" ? "support@primecart.com" : parsed.email,
              footer_note: typeof parsed.footer_note === "string"
                ? parsed.footer_note.replace("Bright Gadget Boutique", "Prime Cart")
                : "Thank you for ordering with Prime Cart.",
            };
            await db.execute({
              sql: "UPDATE site_settings SET value = ?, updated_at = ? WHERE key = ?",
              args: [JSON.stringify(next), now, k],
            });
          }
        }
      } catch (err) {
        schemaPromise = null;
        throw err;
      }
    })();
  }
  return schemaPromise;
}

function isTransientDbError(err: unknown): boolean {
  const msg = String(err instanceof Error ? `${err.message} ${err.cause || ""}` : err).toLowerCase();
  return (
    msg.includes("fetch failed") ||
    msg.includes("econnreset") ||
    msg.includes("etimedout") ||
    msg.includes("eai_again") ||
    msg.includes("socket hang up") ||
    msg.includes("und_err") ||
    msg.includes("network")
  );
}

async function executeWithRetry(sql: string, args: InArgs = [], retries = 2) {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await db.execute({ sql, args });
    } catch (err) {
      lastErr = err;
      if (attempt < retries && isTransientDbError(err)) {
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

export async function query(sql: string, args: InArgs = []) {
  await ensureSchema();
  try {
    return await executeWithRetry(sql, args);
  } catch (err) {
    console.error("Database query error:", err);
    throw new Error(
      isTransientDbError(err)
        ? "Database connection interrupted. Please try again."
        : "Database operation failed.",
      { cause: err }
    );
  }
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

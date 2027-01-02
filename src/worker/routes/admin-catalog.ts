import { z } from "zod";
import { getUploadsBucket, readEnv } from "../../edge/config.ts";
import { jsonResponse } from "../../edge/auth.ts";
import {
  decryptSecretEdge,
  EdgeHttpError,
  encryptSecretEdge,
  isEncryptionConfiguredEdge,
  validateExternalBaseUrl,
} from "../../edge/crypto.ts";
import { deleteImageFromR2, serveImageFromR2, uploadImageToR2 } from "../../edge/r2.ts";
import {
  formatAbandoned,
  formatCategory,
  formatCoupon,
  formatOrder,
  formatProduct,
  formatReview,
  getSettingValue,
  newId,
  nowIso,
  parseJson,
  queryDb,
  readJson,
  requireAnyPermission,
  requirePermission,
  safeSlug,
  toNum,
  userHasPermission,
  type RouteContext,
  type WorkerEnv,
  type WorkerRouter,
} from "../env.ts";
import { generateShortHex, publicEmail } from "../crypto-compat.ts";
import {
  DEFAULT_BASE_URLS,
  dispatchOrdersToProviderEdge,
  fetchTrackingStatusEdge,
  hydrateProviderEdge,
  verifyProviderCredentialsEdge,
  type DecryptedProvider,
  type ProviderType,
} from "../delivery-edge.ts";
import {
  actorFromContext,
  recordAuditLogEdge,
  recordStockMovementEdge,
  syncOrderStockTransitionEdge,
} from "./inventory-audit.ts";

const providerTypeSchema = z.enum(["steadfast", "pathao", "redx", "custom"]);

const RESERVED_EXTRA_CONFIG_KEYS = new Set([
  "CREDENTIAL_ENCRYPTION_KEY",
  "TURSO_DATABASE_URL",
  "TURSO_AUTH_TOKEN",
  "RESEND_API_KEY",
  "STEADFAST_API_KEY",
  "STEADFAST_SECRET_KEY",
]);

function cleanExtraConfig(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const entries: Array<[string, string]> = [];
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = String(k || "").trim().slice(0, 64);
    const val = String(v ?? "").trim().slice(0, 500);
    if (key && RESERVED_EXTRA_CONFIG_KEYS.has(key.toUpperCase())) {
      throw new EdgeHttpError(
        400,
        `${key.toUpperCase()} is a server environment secret and cannot be saved in Additional Configuration Fields. Remove it here and configure it in Cloudflare Workers → Settings → Variables and Secrets (or app Secrets).`
      );
    }
    if (key && val) entries.push([key, val]);
  }
  return Object.fromEntries(entries);
}

async function safeMask(payload: string | null | undefined, env: WorkerEnv): Promise<string> {
  if (!payload || !String(payload).trim()) return "";
  try {
    const plain = await decryptSecretEdge(payload, env);
    if (!plain) return "";
    return plain.length <= 4 ? "••••" : `••••${plain.slice(-4)}`;
  } catch {
    return "••••••••";
  }
}

async function formatMaskedProviderEdge(row: Record<string, unknown>, env: WorkerEnv) {
  let configKeys: string[] = [];
  if (row.config_enc) {
    try {
      const raw = await decryptSecretEdge(String(row.config_enc), env);
      const parsed = raw ? JSON.parse(raw) : {};
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) configKeys = Object.keys(parsed);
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
    api_key_masked: await safeMask(row.api_key_enc ? String(row.api_key_enc) : null, env),
    has_secret_key: Boolean(row.secret_key_enc && String(row.secret_key_enc).trim()),
    secret_key_masked: await safeMask(row.secret_key_enc ? String(row.secret_key_enc) : null, env),
    extra_config_keys: configKeys,
    enabled: Boolean(row.enabled),
    is_default: Boolean(row.is_default),
    last_verified_at: row.last_verified_at ? String(row.last_verified_at) : null,
    last_verify_status: row.last_verify_status ? String(row.last_verify_status) : null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

function buildEnvSteadfastProvider(env: WorkerEnv): DecryptedProvider | null {
  const apiKey = readEnv(env, "STEADFAST_API_KEY");
  const secretKey = readEnv(env, "STEADFAST_SECRET_KEY");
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

async function resolveDispatchProvider(env: WorkerEnv, requestedId?: string | null): Promise<DecryptedProvider> {
  if (requestedId && requestedId !== "env:steadfast") {
    const found = await queryDb(env, "SELECT * FROM delivery_providers WHERE id = ?", [requestedId]);
    const row = found.rows[0] as Record<string, unknown> | undefined;
    if (!row) throw new EdgeHttpError(404, "Selected delivery provider was not found.");
    return hydrateProviderEdge(row, env);
  }
  if (requestedId === "env:steadfast") {
    const envP = buildEnvSteadfastProvider(env);
    if (!envP) throw new EdgeHttpError(400, "Steadfast environment credentials are not configured.");
    return envP;
  }
  const defRes = await queryDb(env, "SELECT * FROM delivery_providers WHERE enabled = 1 ORDER BY is_default DESC, created_at ASC LIMIT 1");
  if (defRes.rows[0]) return hydrateProviderEdge(defRes.rows[0] as Record<string, unknown>, env);
  const envP = buildEnvSteadfastProvider(env);
  if (envP) return envP;
  throw new EdgeHttpError(400, "No active delivery provider is configured. Add one in Admin → Delivery System.");
}

export function registerAdminCatalogRoutes(router: WorkerRouter) {
  router.get("/api/admin/dashboard", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "dashboard.view");
    if (guard instanceof Response) return guard;
    const [ordersRes, productsCount, usersCount, pendingReviews] = await Promise.all([
      queryDb(rc.env, "SELECT * FROM orders WHERE trashed_at IS NULL ORDER BY created_at DESC"),
      queryDb(rc.env, "SELECT COUNT(*) as cnt FROM products"),
      queryDb(rc.env, "SELECT COUNT(*) as cnt FROM users"),
      queryDb(rc.env, "SELECT COUNT(*) as cnt FROM reviews WHERE approved = 0"),
    ]);
    return jsonResponse({
      orders: ordersRes.rows.map((r) => formatOrder(r as Record<string, unknown>)),
      productCount: toNum(productsCount.rows[0]?.cnt, 0),
      customerCount: toNum(usersCount.rows[0]?.cnt, 0),
      pendingReviews: toNum(pendingReviews.rows[0]?.cnt, 0),
    });
  });

  router.post("/api/admin/uploads", async (rc: RouteContext) => {
    const guard = requireAnyPermission(
      rc,
      "products.create", "products.edit", "categories.create", "categories.edit",
      "pages.create", "pages.edit", "settings.edit", "landing_pages.create", "landing_pages.edit"
    );
    if (guard instanceof Response) return guard;
    const bucket = getUploadsBucket(rc.env);
    if (!bucket) {
      return jsonResponse({ error: "Image storage (R2 bucket UPLOADS_BUCKET) is not bound on this Cloudflare Worker yet." }, 503);
    }
    const form = await rc.request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return jsonResponse({ error: "No file uploaded." }, 400);
    const uploaded = await uploadImageToR2(bucket, file);
    return jsonResponse(uploaded, 201);
  });

  router.delete("/api/admin/uploads/:filename", async (rc: RouteContext) => {
    const guard = requireAnyPermission(rc, "products.edit", "products.delete", "categories.edit", "pages.edit", "settings.edit");
    if (guard instanceof Response) return guard;
    const bucket = getUploadsBucket(rc.env);
    if (!bucket) return jsonResponse({ ok: true });
    await deleteImageFromR2(bucket, rc.params.filename || "");
    return jsonResponse({ ok: true });
  });

  router.get("/api/admin/products", async (rc: RouteContext) => {
    const guard = requireAnyPermission(
      rc,
      "products.view", "orders.create", "orders.edit", "reports.view",
      "coupons.create", "coupons.edit", "landing_pages.view", "landing_pages.create", "landing_pages.edit"
    );
    if (guard instanceof Response) return guard;
    const r = await queryDb(rc.env, "SELECT * FROM products ORDER BY created_at DESC");
    return jsonResponse(r.rows.map((row) => formatProduct(row as Record<string, unknown>)));
  });

  router.post("/api/admin/products", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "products.create");
    if (guard instanceof Response) return guard;
    const b = await readJson(rc.request);
    const name = String(b.name || "").trim();
    if (!name) return jsonResponse({ error: "Product name is required." }, 400);
    const id = newId();
    const baseSlug = safeSlug(String(b.slug || name));
    let slug = baseSlug;
    if ((await queryDb(rc.env, "SELECT id FROM products WHERE slug = ?", [slug])).rows.length > 0) slug = `${baseSlug}-${generateShortHex(2)}`;
    const now = nowIso();
    await queryDb(
      rc.env,
      `INSERT INTO products (
        id, name, slug, description, short_description, price, compare_price, purchase_price,
        category_id, images, color_variants, sizes, specifications, tags, sku,
        in_stock, stock_quantity, featured, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, name, slug, b.description ?? null, b.short_description ?? null,
        toNum(b.price, 0),
        b.compare_price !== null && b.compare_price !== "" && b.compare_price !== undefined ? toNum(b.compare_price) : null,
        b.purchase_price !== null && b.purchase_price !== "" && b.purchase_price !== undefined ? toNum(b.purchase_price) : null,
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
        now, now,
      ]
    );
    const created = (await queryDb(rc.env, "SELECT * FROM products WHERE id = ?", [id])).rows[0];
    const initQty = Math.max(0, Math.round(toNum(b.stock_quantity, 0)));
    const actor = actorFromContext(rc);
    if (initQty > 0) {
      await recordStockMovementEdge(rc.env, {
        product_id: id,
        product_name: name,
        change_qty: initQty,
        previous_qty: 0,
        new_qty: initQty,
        movement_type: "product_created",
        reason: "Initial stock set when product was created",
        reference_type: "product",
        reference_id: id,
        actor,
      });
    }
    await recordAuditLogEdge(rc.env, {
      actor,
      action: "product.created",
      module: "products",
      entity_type: "product",
      entity_id: id,
      entity_label: name,
      details: { price: toNum(b.price, 0), stock_quantity: initQty, sku: b.sku || null },
    });
    return jsonResponse(formatProduct(created as Record<string, unknown>), 201);
  });

  router.put("/api/admin/products/:id", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "products.edit");
    if (guard instanceof Response) return guard;
    const id = rc.params.id;
    const prevRes = await queryDb(rc.env, "SELECT name, stock_quantity FROM products WHERE id = ? LIMIT 1", [id]);
    const prevRow = prevRes.rows[0];
    const prevQty = prevRow ? Math.max(0, Math.round(toNum(prevRow.stock_quantity, 0))) : 0;
    const b = await readJson(rc.request);
    const name = String(b.name || "").trim();
    if (!name) return jsonResponse({ error: "Product name is required." }, 400);
    const baseSlug = safeSlug(String(b.slug || name));
    let slug = baseSlug;
    if ((await queryDb(rc.env, "SELECT id FROM products WHERE slug = ? AND id != ?", [slug, id])).rows.length > 0) slug = `${baseSlug}-${generateShortHex(2)}`;
    const nextQty = Math.max(0, Math.round(toNum(b.stock_quantity, 0)));
    await queryDb(
      rc.env,
      `UPDATE products SET
        name = ?, slug = ?, description = ?, short_description = ?, price = ?, compare_price = ?, purchase_price = ?,
        category_id = ?, images = ?, color_variants = ?, sizes = ?, specifications = ?, tags = ?, sku = ?,
        in_stock = ?, stock_quantity = ?, featured = ?, updated_at = ?
       WHERE id = ?`,
      [
        name, slug, b.description ?? null, b.short_description ?? null,
        toNum(b.price, 0),
        b.compare_price !== null && b.compare_price !== "" && b.compare_price !== undefined ? toNum(b.compare_price) : null,
        b.purchase_price !== null && b.purchase_price !== "" && b.purchase_price !== undefined ? toNum(b.purchase_price) : null,
        b.category_id || null,
        JSON.stringify(Array.isArray(b.images) ? b.images : []),
        JSON.stringify(Array.isArray(b.color_variants) ? b.color_variants : []),
        JSON.stringify(Array.isArray(b.sizes) ? b.sizes : []),
        JSON.stringify(b.specifications && typeof b.specifications === "object" ? b.specifications : {}),
        JSON.stringify(Array.isArray(b.tags) ? b.tags : []),
        b.sku || null,
        b.in_stock === false ? 0 : 1,
        nextQty,
        b.featured ? 1 : 0,
        nowIso(),
        id,
      ]
    );
    const updated = (await queryDb(rc.env, "SELECT * FROM products WHERE id = ?", [id])).rows[0];
    if (!updated) return jsonResponse({ error: "Product not found." }, 404);
    const actor = actorFromContext(rc);
    if (prevRow && nextQty !== prevQty) {
      await recordStockMovementEdge(rc.env, {
        product_id: id,
        product_name: name,
        change_qty: nextQty - prevQty,
        previous_qty: prevQty,
        new_qty: nextQty,
        movement_type: "product_updated",
        reason: "Stock quantity updated from product editor",
        reference_type: "product",
        reference_id: id,
        actor,
      });
    }
    await recordAuditLogEdge(rc.env, {
      actor,
      action: "product.updated",
      module: "products",
      entity_type: "product",
      entity_id: id,
      entity_label: name,
      details: { price: toNum(b.price, 0), previous_qty: prevQty, stock_quantity: nextQty },
    });
    return jsonResponse(formatProduct(updated as Record<string, unknown>));
  });

  router.delete("/api/admin/products/:id", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "products.delete");
    if (guard instanceof Response) return guard;
    const prev = (await queryDb(rc.env, "SELECT name FROM products WHERE id = ? LIMIT 1", [rc.params.id])).rows[0];
    await queryDb(rc.env, "DELETE FROM products WHERE id = ?", [rc.params.id]);
    await recordAuditLogEdge(rc.env, {
      actor: actorFromContext(rc),
      action: "product.deleted",
      module: "products",
      entity_type: "product",
      entity_id: rc.params.id,
      entity_label: prev?.name ? String(prev.name) : rc.params.id,
    });
    return jsonResponse({ ok: true });
  });

  router.post("/api/admin/categories", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "categories.create");
    if (guard instanceof Response) return guard;
    const b = await readJson(rc.request);
    const name = String(b.name || "").trim();
    if (!name) return jsonResponse({ error: "Category name is required." }, 400);
    const id = newId();
    const baseSlug = safeSlug(String(b.slug || name));
    let slug = baseSlug;
    if ((await queryDb(rc.env, "SELECT id FROM categories WHERE slug = ?", [slug])).rows.length > 0) slug = `${baseSlug}-${generateShortHex(2)}`;
    await queryDb(
      rc.env,
      "INSERT INTO categories (id, name, slug, description, image_url, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [id, name, slug, b.description ?? null, b.image_url ?? null, toNum(b.sort_order, 0), nowIso()]
    );
    const created = (await queryDb(rc.env, "SELECT * FROM categories WHERE id = ?", [id])).rows[0];
    return jsonResponse(formatCategory(created as Record<string, unknown>), 201);
  });

  router.put("/api/admin/categories/:id", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "categories.edit");
    if (guard instanceof Response) return guard;
    const id = rc.params.id;
    const b = await readJson(rc.request);
    const name = String(b.name || "").trim();
    if (!name) return jsonResponse({ error: "Category name is required." }, 400);
    const slug = safeSlug(String(b.slug || name));
    await queryDb(
      rc.env,
      "UPDATE categories SET name = ?, slug = ?, description = ?, image_url = ?, sort_order = ? WHERE id = ?",
      [name, slug, b.description ?? null, b.image_url ?? null, toNum(b.sort_order, 0), id]
    );
    const updated = (await queryDb(rc.env, "SELECT * FROM categories WHERE id = ?", [id])).rows[0];
    return updated ? jsonResponse(formatCategory(updated as Record<string, unknown>)) : jsonResponse({ error: "Not found." }, 404);
  });

  router.put("/api/admin/categories-reorder", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "categories.edit");
    if (guard instanceof Response) return guard;
    const b = await readJson(rc.request);
    const items: Array<{ id: string; sort_order: number }> = Array.isArray(b.items) ? b.items : [];
    for (const item of items) {
      await queryDb(rc.env, "UPDATE categories SET sort_order = ? WHERE id = ?", [toNum(item.sort_order, 0), String(item.id)]);
    }
    return jsonResponse({ ok: true });
  });

  router.delete("/api/admin/categories/:id", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "categories.delete");
    if (guard instanceof Response) return guard;
    await queryDb(rc.env, "DELETE FROM categories WHERE id = ?", [rc.params.id]);
    return jsonResponse({ ok: true });
  });

  router.get("/api/admin/orders", async (rc: RouteContext) => {
    const guard = requireAnyPermission(rc, "orders.view", "reports.view", "dashboard.view");
    if (guard instanceof Response) return guard;
    const r = await queryDb(rc.env, "SELECT * FROM orders ORDER BY created_at DESC");
    return jsonResponse(r.rows.map((row) => formatOrder(row as Record<string, unknown>)));
  });

  router.post("/api/admin/orders", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "orders.create");
    if (guard instanceof Response) return guard;
    const b = await readJson(rc.request);
    const items = Array.isArray(b.items) ? b.items : [];
    if (items.length === 0) return jsonResponse({ error: "Add at least one item." }, 400);
    const subtotal = items.reduce((s: number, it: Record<string, unknown>) => s + toNum(it.price) * toNum(it.quantity, 1), 0);
    const deliveryCharge = toNum(b.delivery_charge, 0);
    const discountAmount = toNum(b.discount_amount, 0);
    const total = Math.max(0, subtotal - discountAmount + deliveryCharge);
    const id = newId();
    const orderNumber = `PC-${Date.now().toString(36).toUpperCase()}-${generateShortHex(2).toUpperCase()}`;
    const now = nowIso();
    const orderStatus = String(b.order_status || "pending");
    await queryDb(
      rc.env,
      `INSERT INTO orders (id, order_number, user_id, guest_email, guest_phone, shipping_address, items, subtotal, delivery_charge, discount_amount, total, order_status, notes, created_at, updated_at)
       VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, orderNumber, b.guest_email || null, b.guest_phone || null, JSON.stringify(b.shipping_address || {}), JSON.stringify(items), subtotal, deliveryCharge, discountAmount, total, orderStatus, String(b.notes || ""), now, now]
    );
    const actor = actorFromContext(rc);
    await syncOrderStockTransitionEdge(rc.env, id, orderStatus, actor);
    await recordAuditLogEdge(rc.env, {
      actor,
      action: "order.created",
      module: "orders",
      entity_type: "order",
      entity_id: id,
      entity_label: orderNumber,
      details: { order_status: orderStatus, total, item_count: items.length },
    });
    const created = (await queryDb(rc.env, "SELECT * FROM orders WHERE id = ?", [id])).rows[0];
    return jsonResponse(formatOrder(created as Record<string, unknown>), 201);
  });

  router.patch("/api/admin/orders/bulk", async (rc: RouteContext) => {
    const guard = requireAnyPermission(rc, "orders.edit", "orders.delete");
    if (guard instanceof Response) return guard;
    const b = await readJson(rc.request);
    const action = String(b.action || "");
    if ((action === "delete" || action === "trash") && !userHasPermission(rc.authUser, "orders.delete")) {
      return jsonResponse({ error: "You do not have permission to delete orders." }, 403);
    }
    if ((action === "status" || action === "restore") && !userHasPermission(rc.authUser, "orders.edit")) {
      return jsonResponse({ error: "You do not have permission to edit orders." }, 403);
    }
    const ids: string[] = Array.isArray(b.ids) ? b.ids.map(String) : [];
    if (ids.length === 0) return jsonResponse({ error: "No orders selected." }, 400);
    const placeholders = ids.map(() => "?").join(",");
    const now = nowIso();
    const actor = actorFromContext(rc);
    if (action === "status" && b.order_status) {
      const nextStatus = String(b.order_status);
      await queryDb(rc.env, `UPDATE orders SET order_status = ?, updated_at = ? WHERE id IN (${placeholders})`, [nextStatus, now, ...ids]);
      for (const oid of ids) {
        await syncOrderStockTransitionEdge(rc.env, oid, nextStatus, actor);
      }
      await recordAuditLogEdge(rc.env, {
        actor,
        action: "order.bulk_status_updated",
        module: "orders",
        entity_type: "order",
        entity_label: `${ids.length} orders → ${nextStatus}`,
        details: { count: ids.length, order_status: nextStatus, ids },
      });
    } else if (action === "trash") {
      await queryDb(rc.env, `UPDATE orders SET trashed_at = ?, updated_at = ? WHERE id IN (${placeholders})`, [now, now, ...ids]);
      await recordAuditLogEdge(rc.env, {
        actor,
        action: "order.bulk_trashed",
        module: "orders",
        entity_type: "order",
        entity_label: `${ids.length} orders trashed`,
        details: { count: ids.length, ids },
      });
    } else if (action === "restore") {
      await queryDb(rc.env, `UPDATE orders SET trashed_at = NULL, updated_at = ? WHERE id IN (${placeholders})`, [now, ...ids]);
      await recordAuditLogEdge(rc.env, {
        actor,
        action: "order.bulk_restored",
        module: "orders",
        entity_type: "order",
        entity_label: `${ids.length} orders restored`,
        details: { count: ids.length, ids },
      });
    } else if (action === "delete") {
      await queryDb(rc.env, `DELETE FROM orders WHERE id IN (${placeholders})`, ids);
      await recordAuditLogEdge(rc.env, {
        actor,
        action: "order.bulk_deleted",
        module: "orders",
        entity_type: "order",
        entity_label: `${ids.length} orders deleted`,
        details: { count: ids.length, ids },
      });
    }
    return jsonResponse({ ok: true });
  });

  router.patch("/api/admin/orders/:id", async (rc: RouteContext) => {
    const guard = requireAnyPermission(rc, "orders.edit", "orders.delete");
    if (guard instanceof Response) return guard;
    const id = rc.params.id;
    const b = await readJson(rc.request);
    if (b.trashed_at && !userHasPermission(rc.authUser, "orders.delete")) return jsonResponse({ error: "You do not have permission to delete or trash orders." }, 403);
    if ((b.order_status !== undefined || b.notes !== undefined || b.tracking_code !== undefined || b.courier_status !== undefined || b.trashed_at === null) && !userHasPermission(rc.authUser, "orders.edit")) {
      return jsonResponse({ error: "You do not have permission to edit orders." }, 403);
    }
    const prev = (await queryDb(rc.env, "SELECT order_number, order_status FROM orders WHERE id = ? LIMIT 1", [id])).rows[0];
    const sets: string[] = ["updated_at = ?"];
    const args: (string | number | null)[] = [nowIso()];
    if (b.order_status !== undefined) { sets.push("order_status = ?"); args.push(String(b.order_status)); }
    if (b.notes !== undefined) { sets.push("notes = ?"); args.push(String(b.notes)); }
    if (b.tracking_code !== undefined) { sets.push("tracking_code = ?"); args.push(b.tracking_code ? String(b.tracking_code) : null); }
    if (b.courier_status !== undefined) { sets.push("courier_status = ?"); args.push(b.courier_status ? String(b.courier_status) : null); }
    if (b.trashed_at !== undefined) { sets.push("trashed_at = ?"); args.push(b.trashed_at ? String(b.trashed_at) : null); }
    args.push(id);
    await queryDb(rc.env, `UPDATE orders SET ${sets.join(", ")} WHERE id = ?`, args);
    const actor = actorFromContext(rc);
    if (b.order_status !== undefined) {
      await syncOrderStockTransitionEdge(rc.env, id, String(b.order_status), actor);
      await recordAuditLogEdge(rc.env, {
        actor,
        action: "order.status_updated",
        module: "orders",
        entity_type: "order",
        entity_id: id,
        entity_label: prev?.order_number ? String(prev.order_number) : id,
        details: { previous_status: prev?.order_status || null, new_status: String(b.order_status) },
      });
    } else if (b.trashed_at !== undefined) {
      await recordAuditLogEdge(rc.env, {
        actor,
        action: b.trashed_at ? "order.trashed" : "order.restored",
        module: "orders",
        entity_type: "order",
        entity_id: id,
        entity_label: prev?.order_number ? String(prev.order_number) : id,
      });
    }
    const updated = (await queryDb(rc.env, "SELECT * FROM orders WHERE id = ?", [id])).rows[0];
    return jsonResponse(updated ? formatOrder(updated as Record<string, unknown>) : { ok: true });
  });

  router.get("/api/admin/delivery-systems", async (rc: RouteContext) => {
    const guard = requireAnyPermission(rc, "delivery_systems.view", "orders.view", "orders.edit");
    if (guard instanceof Response) return guard;
    const r = await queryDb(rc.env, "SELECT * FROM delivery_providers ORDER BY is_default DESC, created_at ASC");
    const providers = await Promise.all(r.rows.map((row) => formatMaskedProviderEdge(row as Record<string, unknown>, rc.env)));
    return jsonResponse({
      providers,
      encryption_configured: isEncryptionConfiguredEdge(rc.env),
      env_steadfast_available: Boolean(readEnv(rc.env, "STEADFAST_API_KEY") && readEnv(rc.env, "STEADFAST_SECRET_KEY")),
    });
  });

  router.post("/api/admin/delivery-systems", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "delivery_systems.create");
    if (guard instanceof Response) return guard;
    const b = await readJson(rc.request);
    const name = String(b.name || "").trim().slice(0, 100);
    const pt = providerTypeSchema.safeParse(b.provider_type || "custom");
    if (!name || !pt.success) return jsonResponse({ error: "Enter a valid provider name and type." }, 400);
    const baseUrl = b.api_base_url?.trim() ? validateExternalBaseUrl(b.api_base_url) : DEFAULT_BASE_URLS[pt.data] || null;
    if (pt.data === "custom" && !baseUrl) return jsonResponse({ error: "Custom providers require an HTTPS API Base URL." }, 400);
    if (pt.data === "steadfast" && !b.secret_key?.trim()) return jsonResponse({ error: "Secret Key is required for Steadfast Courier." }, 400);
    const cleanedCfg = cleanExtraConfig(b.extra_config);
    const apiKeyEnc = b.api_key?.trim() ? await encryptSecretEdge(String(b.api_key), rc.env) : "";
    const secretKeyEnc = b.secret_key?.trim() ? await encryptSecretEdge(String(b.secret_key), rc.env) : "";
    const configEnc = Object.keys(cleanedCfg).length > 0 ? await encryptSecretEdge(JSON.stringify(cleanedCfg), rc.env) : "";
    const id = newId();
    const now = nowIso();
    const isDefault = b.is_default ? 1 : 0;
    if (isDefault) await queryDb(rc.env, "UPDATE delivery_providers SET is_default = 0");
    await queryDb(
      rc.env,
      `INSERT INTO delivery_providers (id, name, provider_type, api_base_url, api_key_enc, secret_key_enc, config_enc, enabled, is_default, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, name, pt.data, baseUrl, apiKeyEnc, secretKeyEnc, configEnc, b.enabled === false ? 0 : 1, isDefault, now, now]
    );
    const created = (await queryDb(rc.env, "SELECT * FROM delivery_providers WHERE id = ?", [id])).rows[0] as Record<string, unknown>;
    return jsonResponse(await formatMaskedProviderEdge(created, rc.env), 201);
  });

  router.put("/api/admin/delivery-systems/:id", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "delivery_systems.edit");
    if (guard instanceof Response) return guard;
    const id = rc.params.id;
    const existingRes = await queryDb(rc.env, "SELECT * FROM delivery_providers WHERE id = ?", [id]);
    const existing = existingRes.rows[0] as Record<string, unknown> | undefined;
    if (!existing) return jsonResponse({ error: "Delivery provider not found." }, 404);
    const b = await readJson(rc.request);
    const name = String(b.name ?? existing.name).trim().slice(0, 100);
    const pt = providerTypeSchema.safeParse(b.provider_type ?? existing.provider_type);
    if (!name || !pt.success) return jsonResponse({ error: "Invalid provider details." }, 400);
    const baseUrl = b.api_base_url !== undefined
      ? (String(b.api_base_url).trim() ? validateExternalBaseUrl(String(b.api_base_url)) : DEFAULT_BASE_URLS[pt.data] || null)
      : (existing.api_base_url ? String(existing.api_base_url) : null);

    const cleanedIncomingCfg =
      b.extra_config && typeof b.extra_config === "object" && !b.clear_extra_config
        ? cleanExtraConfig(b.extra_config)
        : null;

    let apiKeyEnc = existing.api_key_enc ? String(existing.api_key_enc) : "";
    if (b.clear_api_key) apiKeyEnc = "";
    else if (typeof b.api_key === "string" && b.api_key.trim()) apiKeyEnc = await encryptSecretEdge(b.api_key.trim(), rc.env);

    let secretKeyEnc = existing.secret_key_enc ? String(existing.secret_key_enc) : "";
    if (b.clear_secret_key) secretKeyEnc = "";
    else if (typeof b.secret_key === "string" && b.secret_key.trim()) secretKeyEnc = await encryptSecretEdge(b.secret_key.trim(), rc.env);

    let configEnc = existing.config_enc ? String(existing.config_enc) : "";
    if (b.clear_extra_config) configEnc = "";
    else if (cleanedIncomingCfg !== null) {
      configEnc = Object.keys(cleanedIncomingCfg).length > 0 ? await encryptSecretEdge(JSON.stringify(cleanedIncomingCfg), rc.env) : "";
    }

    const isDefault = b.is_default !== undefined ? (b.is_default ? 1 : 0) : toNum(existing.is_default, 0);
    if (isDefault) await queryDb(rc.env, "UPDATE delivery_providers SET is_default = 0 WHERE id != ?", [id]);
    await queryDb(
      rc.env,
      `UPDATE delivery_providers SET name = ?, provider_type = ?, api_base_url = ?, api_key_enc = ?, secret_key_enc = ?, config_enc = ?, enabled = ?, is_default = ?, updated_at = ? WHERE id = ?`,
      [name, pt.data, baseUrl, apiKeyEnc, secretKeyEnc, configEnc, b.enabled !== undefined ? (b.enabled ? 1 : 0) : toNum(existing.enabled, 1), isDefault, nowIso(), id]
    );
    const updated = (await queryDb(rc.env, "SELECT * FROM delivery_providers WHERE id = ?", [id])).rows[0] as Record<string, unknown>;
    return jsonResponse(await formatMaskedProviderEdge(updated, rc.env));
  });

  router.delete("/api/admin/delivery-systems/:id", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "delivery_systems.delete");
    if (guard instanceof Response) return guard;
    await queryDb(rc.env, "DELETE FROM delivery_providers WHERE id = ?", [rc.params.id]);
    return jsonResponse({ ok: true });
  });

  router.post("/api/admin/delivery-systems/:id/verify", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "delivery_systems.edit");
    if (guard instanceof Response) return guard;
    const provider = await resolveDispatchProvider(rc.env, rc.params.id);
    const result = await verifyProviderCredentialsEdge(provider);
    await queryDb(rc.env, "UPDATE delivery_providers SET last_verified_at = ?, last_verify_status = ?, updated_at = ? WHERE id = ?", [nowIso(), result.ok ? "verified" : "failed", nowIso(), rc.params.id]);
    return jsonResponse(result);
  });

  router.post("/api/admin/courier/send", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "orders.edit");
    if (guard instanceof Response) return guard;
    const b = await readJson(rc.request);
    const orderIds: string[] = Array.isArray(b.order_ids) ? b.order_ids.map(String) : [];
    if (orderIds.length === 0) return jsonResponse({ error: "Select at least one order to dispatch." }, 400);
    const provider = await resolveDispatchProvider(rc.env, b.provider_id ? String(b.provider_id) : null);
    const placeholders = orderIds.map(() => "?").join(",");
    const ordRes = await queryDb(rc.env, `SELECT * FROM orders WHERE id IN (${placeholders}) AND trashed_at IS NULL`, orderIds);
    const orders = ordRes.rows.map((r) => formatOrder(r as Record<string, unknown>));
    const dispatchInputs = orders.map((o) => {
      const addr = o.shipping_address as Record<string, unknown>;
      return {
        id: o.id,
        order_number: o.order_number,
        recipient_name: String(addr.name || "Customer"),
        recipient_phone: String(addr.phone || o.guest_phone || ""),
        recipient_address: String(addr.address || ""),
        city: String(addr.city || "Dhaka"),
        area: String(addr.area || "inside_dhaka"),
        notes: String(o.notes || ""),
        total: o.total,
        items_summary: o.items.map((i) => `${String(i.name || "Item")} x${toNum(i.quantity, 1)}`).join(", ").slice(0, 250),
      };
    });
    const results = await dispatchOrdersToProviderEdge(provider, dispatchInputs);
    const now = nowIso();
    const actor = actorFromContext(rc);
    for (const r of results) {
      await queryDb(
        rc.env,
        "UPDATE orders SET consignment_id = ?, tracking_code = ?, courier_status = ?, courier_provider_id = ?, courier_provider_name = ?, order_status = 'shipped', updated_at = ? WHERE id = ?",
        [r.consignment_id, r.tracking_code, r.courier_status, provider.id, provider.name, now, r.order_id]
      );
      await syncOrderStockTransitionEdge(rc.env, r.order_id, "shipped", actor);
    }
    await recordAuditLogEdge(rc.env, {
      actor,
      action: "order.courier_dispatched",
      module: "orders",
      entity_type: "courier",
      entity_label: `${results.length} orders via ${provider.name}`,
      details: { provider: provider.name, count: results.length },
    });
    return jsonResponse({ ok: true, dispatched: results.length, provider: provider.name, results });
  });

  router.post("/api/admin/courier/sync", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "orders.edit");
    if (guard instanceof Response) return guard;
    const ordRes = await queryDb(rc.env, "SELECT * FROM orders WHERE tracking_code IS NOT NULL AND tracking_code != '' AND trashed_at IS NULL ORDER BY updated_at DESC LIMIT 50");
    let updated = 0;
    for (const row of ordRes.rows) {
      const o = formatOrder(row as Record<string, unknown>);
      if (!o.tracking_code) continue;
      try {
        const provider = await resolveDispatchProvider(rc.env, o.courier_provider_id);
        const status = await fetchTrackingStatusEdge(provider, o.tracking_code);
        if (status && status !== o.courier_status) {
          await queryDb(rc.env, "UPDATE orders SET courier_status = ?, updated_at = ? WHERE id = ?", [status, nowIso(), o.id]);
          updated += 1;
        }
      } catch {
        // skip individual failures during batch sync
      }
    }
    return jsonResponse({ ok: true, updated });
  });

  router.get("/api/admin/customers", async (rc: RouteContext) => {
    const guard = requireAnyPermission(rc, "customers.view", "reports.view");
    if (guard instanceof Response) return guard;
    const [usersRes, ordersRes] = await Promise.all([
      queryDb(rc.env, "SELECT id, email, full_name, phone, address, created_at FROM users ORDER BY created_at DESC"),
      queryDb(rc.env, "SELECT user_id, guest_phone, total, created_at FROM orders WHERE trashed_at IS NULL"),
    ]);
    const stats = new Map<string, { count: number; total: number }>();
    for (const o of ordersRes.rows) {
      const key = o.user_id ? String(o.user_id) : "";
      if (!key) continue;
      const cur = stats.get(key) || { count: 0, total: 0 };
      cur.count += 1;
      cur.total += toNum(o.total, 0);
      stats.set(key, cur);
    }
    return jsonResponse(
      usersRes.rows.map((u) => {
        const st = stats.get(String(u.id)) || { count: 0, total: 0 };
        return {
          id: String(u.id),
          email: publicEmail(u.email),
          full_name: u.full_name ? String(u.full_name) : null,
          phone: u.phone ? String(u.phone) : null,
          address: parseJson(u.address, {}),
          created_at: String(u.created_at),
          order_count: st.count,
          total_spent: st.total,
        };
      })
    );
  });

  router.get("/api/admin/coupons", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "coupons.view");
    if (guard instanceof Response) return guard;
    const r = await queryDb(rc.env, "SELECT * FROM coupons ORDER BY created_at DESC");
    return jsonResponse(r.rows.map((row) => formatCoupon(row as Record<string, unknown>)));
  });

  router.post("/api/admin/coupons", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "coupons.create");
    if (guard instanceof Response) return guard;
    const b = await readJson(rc.request);
    const code = String(b.code || "").trim().toUpperCase();
    if (!code) return jsonResponse({ error: "Coupon code is required." }, 400);
    const id = newId();
    const now = nowIso();
    await queryDb(
      rc.env,
      `INSERT INTO coupons (id, code, discount_type, discount_value, min_order_amount, max_uses, used_count, applies_to, product_ids, active, starts_at, expires_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`,
      [id, code, String(b.discount_type || "percentage"), toNum(b.discount_value, 0), b.min_order_amount ? toNum(b.min_order_amount) : null, b.max_uses ? toNum(b.max_uses) : null, String(b.applies_to || "all"), JSON.stringify(Array.isArray(b.product_ids) ? b.product_ids : []), b.active === false ? 0 : 1, b.starts_at || null, b.expires_at || null, now, now]
    );
    const created = (await queryDb(rc.env, "SELECT * FROM coupons WHERE id = ?", [id])).rows[0];
    return jsonResponse(formatCoupon(created as Record<string, unknown>), 201);
  });

  router.put("/api/admin/coupons/:id", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "coupons.edit");
    if (guard instanceof Response) return guard;
    const id = rc.params.id;
    const b = await readJson(rc.request);
    await queryDb(
      rc.env,
      `UPDATE coupons SET code = ?, discount_type = ?, discount_value = ?, min_order_amount = ?, max_uses = ?, applies_to = ?, product_ids = ?, active = ?, starts_at = ?, expires_at = ?, updated_at = ? WHERE id = ?`,
      [String(b.code || "").trim().toUpperCase(), String(b.discount_type || "percentage"), toNum(b.discount_value, 0), b.min_order_amount ? toNum(b.min_order_amount) : null, b.max_uses ? toNum(b.max_uses) : null, String(b.applies_to || "all"), JSON.stringify(Array.isArray(b.product_ids) ? b.product_ids : []), b.active === false ? 0 : 1, b.starts_at || null, b.expires_at || null, nowIso(), id]
    );
    const updated = (await queryDb(rc.env, "SELECT * FROM coupons WHERE id = ?", [id])).rows[0];
    return updated ? jsonResponse(formatCoupon(updated as Record<string, unknown>)) : jsonResponse({ error: "Not found." }, 404);
  });

  router.delete("/api/admin/coupons/:id", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "coupons.delete");
    if (guard instanceof Response) return guard;
    await queryDb(rc.env, "DELETE FROM coupons WHERE id = ?", [rc.params.id]);
    return jsonResponse({ ok: true });
  });

  router.get("/api/admin/sliders", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "pages.view");
    if (guard instanceof Response) return guard;
    const r = await queryDb(rc.env, "SELECT * FROM hero_sliders ORDER BY sort_order ASC, created_at DESC");
    return jsonResponse(r.rows.map((row) => ({ id: String(row.id), image_url: String(row.image_url), link_url: row.link_url ? String(row.link_url) : null, sort_order: toNum(row.sort_order), active: Boolean(row.active), created_at: String(row.created_at) })));
  });

  router.post("/api/admin/sliders", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "pages.create");
    if (guard instanceof Response) return guard;
    const b = await readJson(rc.request);
    if (!b.image_url) return jsonResponse({ error: "Image URL is required." }, 400);
    const id = newId();
    await queryDb(rc.env, "INSERT INTO hero_sliders (id, image_url, link_url, sort_order, active, created_at) VALUES (?, ?, ?, ?, ?, ?)", [id, String(b.image_url), b.link_url ? String(b.link_url) : null, toNum(b.sort_order, 0), b.active === false ? 0 : 1, nowIso()]);
    return jsonResponse({ id, image_url: String(b.image_url), link_url: b.link_url || null, sort_order: toNum(b.sort_order, 0), active: b.active !== false }, 201);
  });

  router.put("/api/admin/sliders/:id", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "pages.edit");
    if (guard instanceof Response) return guard;
    const b = await readJson(rc.request);
    await queryDb(rc.env, "UPDATE hero_sliders SET image_url = ?, link_url = ?, sort_order = ?, active = ? WHERE id = ?", [String(b.image_url || ""), b.link_url ? String(b.link_url) : null, toNum(b.sort_order, 0), b.active === false ? 0 : 1, rc.params.id]);
    return jsonResponse({ ok: true });
  });

  router.delete("/api/admin/sliders/:id", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "pages.delete");
    if (guard instanceof Response) return guard;
    await queryDb(rc.env, "DELETE FROM hero_sliders WHERE id = ?", [rc.params.id]);
    return jsonResponse({ ok: true });
  });

  router.put("/api/admin/settings/:key", async (rc: RouteContext) => {
    const guard = requireAnyPermission(rc, "settings.edit", "shipping.edit", "pages.edit");
    if (guard instanceof Response) return guard;
    const key = String(rc.params.key || "").trim();
    if (!key || key === "payment_settings" || key === "moneyback_settings" || key === "otp_settings") {
      return jsonResponse({ error: "This setting is not supported." }, 400);
    }
    const shippingKeys = new Set(["shipping_rates", "free_delivery"]);
    const storeSettingsKeys = new Set(["header_settings", "footer_settings", "invoice_settings", "theme_settings"]);
    const requiredPerm = shippingKeys.has(key) ? "shipping.edit" : storeSettingsKeys.has(key) ? "settings.edit" : "pages.edit";
    if (!userHasPermission(rc.authUser, requiredPerm)) return jsonResponse({ error: "You do not have permission to update this setting." }, 403);
    const body = await readJson(rc.request);
    await queryDb(
      rc.env,
      "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
      [key, JSON.stringify(body?.value ?? {}), nowIso()]
    );
    await recordAuditLogEdge(rc.env, {
      actor: actorFromContext(rc),
      action: "setting.updated",
      module: storeSettingsKeys.has(key) || key === "admin_menu_structure" ? "settings" : "pages",
      entity_type: "setting",
      entity_id: key,
      entity_label: key,
    });
    return jsonResponse({ ok: true, key });
  });

  router.get("/api/admin/abandoned-checkouts", async (rc: RouteContext) => {
    const guard = requireAnyPermission(rc, "incomplete_orders.view", "recovery_analytics.view");
    if (guard instanceof Response) return guard;
    const r = await queryDb(rc.env, "SELECT * FROM abandoned_checkouts ORDER BY updated_at DESC LIMIT 200");
    return jsonResponse(r.rows.map((row) => formatAbandoned(row as Record<string, unknown>)));
  });

  router.post("/api/admin/abandoned-checkouts/:id/convert", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "incomplete_orders.edit");
    if (guard instanceof Response) return guard;
    const r = await queryDb(rc.env, "SELECT * FROM abandoned_checkouts WHERE id = ?", [rc.params.id]);
    const row = r.rows[0];
    if (!row) return jsonResponse({ error: "Abandoned checkout not found." }, 404);
    const ab = formatAbandoned(row as Record<string, unknown>);
    const orderId = newId();
    const orderNumber = `PC-${Date.now().toString(36).toUpperCase()}-${generateShortHex(2).toUpperCase()}`;
    const now = nowIso();
    await queryDb(
      rc.env,
      `INSERT INTO orders (id, order_number, user_id, guest_email, guest_phone, shipping_address, items, subtotal, delivery_charge, discount_amount, total, order_status, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'pending', ?, ?, ?)`,
      [orderId, orderNumber, ab.user_id, ab.email, ab.phone, JSON.stringify({ name: ab.name || "Customer", phone: ab.phone, email: ab.email, address: ab.address || "", city: ab.city || "Dhaka", area: ab.area || "inside_dhaka" }), JSON.stringify(ab.items), ab.subtotal, ab.delivery_charge, ab.total, ab.notes || "Converted from abandoned checkout", now, now]
    );
    await queryDb(rc.env, "UPDATE abandoned_checkouts SET status = 'recovered', recovered_order_id = ?, recovered_at = ?, updated_at = ? WHERE id = ?", [orderId, now, now, ab.id]);
    const created = (await queryDb(rc.env, "SELECT * FROM orders WHERE id = ?", [orderId])).rows[0];
    return jsonResponse(formatOrder(created as Record<string, unknown>), 201);
  });

  router.delete("/api/admin/abandoned-checkouts/:id", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "incomplete_orders.delete");
    if (guard instanceof Response) return guard;
    await queryDb(rc.env, "DELETE FROM abandoned_checkouts WHERE id = ?", [rc.params.id]);
    return jsonResponse({ ok: true });
  });

  router.get("/api/admin/chat/rooms", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "live_chat.view");
    if (guard instanceof Response) return guard;
    const r = await queryDb(rc.env, "SELECT * FROM chat_rooms ORDER BY COALESCE(last_message_at, updated_at) DESC LIMIT 100");
    return jsonResponse(r.rows);
  });

  router.get("/api/admin/chat/rooms/:id/messages", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "live_chat.view");
    if (guard instanceof Response) return guard;
    await queryDb(rc.env, "UPDATE chat_rooms SET unread_admin = 0 WHERE id = ?", [rc.params.id]);
    const r = await queryDb(rc.env, "SELECT * FROM chat_messages WHERE room_id = ? ORDER BY created_at ASC", [rc.params.id]);
    return jsonResponse(r.rows);
  });

  router.post("/api/admin/chat/rooms/:id/messages", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "live_chat.edit");
    if (guard instanceof Response) return guard;
    const b = await readJson(rc.request);
    const text = String(b.message || "").trim().slice(0, 2000);
    if (!text) return jsonResponse({ error: "Message is required." }, 400);
    const id = newId();
    const now = nowIso();
    const senderName = rc.authUser?.full_name || rc.authUser?.email || "Support";
    await queryDb(rc.env, "INSERT INTO chat_messages (id, room_id, sender_type, sender_name, message, read, created_at) VALUES (?, ?, 'admin', ?, ?, 1, ?)", [id, rc.params.id, senderName, text, now]);
    await queryDb(rc.env, "UPDATE chat_rooms SET last_message = ?, last_message_at = ?, unread_admin = 0, updated_at = ? WHERE id = ?", [text, now, now, rc.params.id]);
    const msg = (await queryDb(rc.env, "SELECT * FROM chat_messages WHERE id = ?", [id])).rows[0];
    return jsonResponse(msg, 201);
  });

  router.patch("/api/admin/chat/rooms/:id/status", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "live_chat.edit");
    if (guard instanceof Response) return guard;
    const b = await readJson(rc.request);
    const status = b.status === "closed" ? "closed" : "open";
    await queryDb(rc.env, "UPDATE chat_rooms SET status = ?, updated_at = ? WHERE id = ?", [status, nowIso(), rc.params.id]);
    return jsonResponse({ ok: true, status });
  });

  router.get("/api/admin/analytics/visitors", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "visitor_analytics.view");
    if (guard instanceof Response) return guard;
    const days = Math.min(Math.max(Number(rc.url.searchParams.get("days") || 30), 1), 365);
    const since = new Date(Date.now() - days * 86400000).toISOString();
    const r = await queryDb(rc.env, "SELECT * FROM page_views WHERE created_at >= ? ORDER BY created_at DESC LIMIT 5000", [since]);
    return jsonResponse(r.rows);
  });

  router.get("/api/admin/reviews", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "products.view");
    if (guard instanceof Response) return guard;
    const r = await queryDb(rc.env, "SELECT * FROM reviews ORDER BY created_at DESC");
    return jsonResponse(r.rows.map((row) => formatReview(row as Record<string, unknown>)));
  });

  router.patch("/api/admin/reviews/:id", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "products.edit");
    if (guard instanceof Response) return guard;
    const b = await readJson(rc.request);
    await queryDb(rc.env, "UPDATE reviews SET approved = ? WHERE id = ?", [b.approved ? 1 : 0, rc.params.id]);
    return jsonResponse({ ok: true });
  });

  router.delete("/api/admin/reviews/:id", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "products.delete");
    if (guard instanceof Response) return guard;
    await queryDb(rc.env, "DELETE FROM reviews WHERE id = ?", [rc.params.id]);
    return jsonResponse({ ok: true });
  });
}

export async function handleUploadServe(env: WorkerEnv, rawFilename: string): Promise<Response> {
  const bucket = getUploadsBucket(env);
  if (!bucket) return new Response("Not found", { status: 404 });
  return serveImageFromR2(bucket, rawFilename);
}

import { z } from "zod";
import { jsonResponse } from "../../edge/auth.ts";
import {
  DEFAULT_INVENTORY_SETTINGS,
  INVENTORY_SETTINGS_KEY,
  extractOrderProductQuantities,
  isEligibleTopSellingStatus,
  normalizeInventorySettings,
  type InventorySettings,
  type StockMovementType,
} from "../../lib/inventory.ts";
import {
  extractClientIp,
  formatProduct,
  newId,
  nowIso,
  parseJson,
  queryDb,
  readJson,
  requireAnyPermission,
  requirePermission,
  toNum,
  type RouteContext,
  type WorkerEnv,
  type WorkerRouter,
} from "../env.ts";

let workerTablesReady = false;

export async function ensureInventoryAuditTablesEdge(env: WorkerEnv): Promise<void> {
  if (workerTablesReady) return;
  const statements = [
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
    "CREATE INDEX IF NOT EXISTS idx_stock_movements_product ON stock_movements(product_id, created_at)",
    "CREATE INDEX IF NOT EXISTS idx_stock_movements_created ON stock_movements(created_at)",
    "CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at)",
    "CREATE INDEX IF NOT EXISTS idx_audit_logs_module ON audit_logs(module, created_at)",
    "CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor_id)",
  ];
  for (const sql of statements) {
    try {
      await queryDb(env, sql);
    } catch {
      // ignore if already exists
    }
  }
  try {
    await queryDb(env, "ALTER TABLE orders ADD COLUMN stock_deducted INTEGER NOT NULL DEFAULT 0");
  } catch {
    // column already exists
  }
  workerTablesReady = true;
}

export interface EdgeActor {
  id: string | null;
  name: string | null;
  email: string | null;
  ip?: string | null;
}

export function actorFromContext(rc: RouteContext): EdgeActor {
  return {
    id: rc.authUser?.id || null,
    name: rc.authUser?.full_name || null,
    email: rc.authUser?.email || null,
    ip: extractClientIp(rc.request) || null,
  };
}

export async function getInventorySettingsEdge(env: WorkerEnv): Promise<InventorySettings> {
  try {
    const r = await queryDb(env, "SELECT value FROM site_settings WHERE key = ? LIMIT 1", [INVENTORY_SETTINGS_KEY]);
    if (!r.rows[0]) return { ...DEFAULT_INVENTORY_SETTINGS };
    return normalizeInventorySettings(parseJson(r.rows[0].value, DEFAULT_INVENTORY_SETTINGS));
  } catch {
    return { ...DEFAULT_INVENTORY_SETTINGS };
  }
}

export async function recordAuditLogEdge(
  env: WorkerEnv,
  params: {
    actor: EdgeActor;
    action: string;
    module: string;
    entity_type?: string | null;
    entity_id?: string | null;
    entity_label?: string | null;
    details?: Record<string, unknown>;
  }
): Promise<void> {
  try {
    await ensureInventoryAuditTablesEdge(env);
    await queryDb(
      env,
      `INSERT INTO audit_logs (
        id, actor_id, actor_name, actor_email, action, module,
        entity_type, entity_id, entity_label, details, ip_address, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newId(),
        params.actor.id,
        params.actor.name,
        params.actor.email,
        params.action.slice(0, 120),
        params.module.slice(0, 80),
        params.entity_type ? String(params.entity_type).slice(0, 80) : null,
        params.entity_id ? String(params.entity_id).slice(0, 120) : null,
        params.entity_label ? String(params.entity_label).slice(0, 200) : null,
        JSON.stringify(params.details || {}),
        params.actor.ip || null,
        nowIso(),
      ]
    );
  } catch {
    // non-fatal audit logging
  }
}

export async function recordStockMovementEdge(
  env: WorkerEnv,
  params: {
    product_id: string;
    product_name?: string | null;
    change_qty: number;
    previous_qty: number;
    new_qty: number;
    movement_type: StockMovementType;
    reason: string;
    reference_type?: string | null;
    reference_id?: string | null;
    actor: EdgeActor;
  }
): Promise<void> {
  try {
    await ensureInventoryAuditTablesEdge(env);
    await queryDb(
      env,
      `INSERT INTO stock_movements (
        id, product_id, product_name, change_qty, previous_qty, new_qty,
        movement_type, reason, reference_type, reference_id,
        actor_id, actor_name, actor_email, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newId(),
        params.product_id,
        params.product_name ? String(params.product_name).slice(0, 200) : null,
        Math.round(params.change_qty),
        Math.round(params.previous_qty),
        Math.round(params.new_qty),
        params.movement_type,
        params.reason.slice(0, 400),
        params.reference_type ? String(params.reference_type).slice(0, 60) : null,
        params.reference_id ? String(params.reference_id).slice(0, 120) : null,
        params.actor.id,
        params.actor.name,
        params.actor.email,
        nowIso(),
      ]
    );
  } catch {
    // non-fatal
  }
}

export async function syncOrderStockTransitionEdge(
  env: WorkerEnv,
  orderId: string,
  newStatusRaw: string,
  actor: EdgeActor
): Promise<void> {
  try {
    await ensureInventoryAuditTablesEdge(env);
    const orderRes = await queryDb(
      env,
      "SELECT id, order_number, items, order_status, stock_deducted FROM orders WHERE id = ? LIMIT 1",
      [orderId]
    );
    const order = orderRes.rows[0];
    if (!order) return;

    const settings = await getInventorySettingsEdge(env);
    const status = String(newStatusRaw || order.order_status || "").trim().toLowerCase();
    const alreadyDeducted = toNum(order.stock_deducted, 0) === 1;
    const orderNumber = String(order.order_number || orderId);
    const items = extractOrderProductQuantities(parseJson(order.items, []));
    if (items.length === 0) return;

    const shouldDeduct = settings.deduct_on_statuses.includes(status) && !alreadyDeducted;
    const shouldRestore = settings.restore_on_statuses.includes(status) && alreadyDeducted;
    if (!shouldDeduct && !shouldRestore) return;

    const claimRes = await queryDb(
      env,
      "UPDATE orders SET stock_deducted = ? WHERE id = ? AND COALESCE(stock_deducted, 0) = ?",
      [shouldDeduct ? 1 : 0, orderId, shouldDeduct ? 0 : 1]
    );
    if (Number(claimRes.rowsAffected || 0) === 0) return;

    const now = nowIso();
    for (const item of items) {
      const prodRes = await queryDb(env, "SELECT id, name, stock_quantity FROM products WHERE id = ? LIMIT 1", [item.product_id]);
      const prod = prodRes.rows[0];
      if (!prod) continue;
      const prevQty = Math.max(0, Math.round(toNum(prod.stock_quantity, 0)));
      const newQty = shouldDeduct ? Math.max(0, prevQty - item.quantity) : prevQty + item.quantity;
      await queryDb(
        env,
        "UPDATE products SET stock_quantity = ?, in_stock = ?, updated_at = ? WHERE id = ?",
        [newQty, newQty > 0 ? 1 : 0, now, item.product_id]
      );
      await recordStockMovementEdge(env, {
        product_id: item.product_id,
        product_name: String(prod.name || item.name),
        change_qty: newQty - prevQty,
        previous_qty: prevQty,
        new_qty: newQty,
        movement_type: shouldDeduct ? "order_confirmed" : status === "returned" ? "order_returned" : "order_cancelled",
        reason: shouldDeduct
          ? `Stock deducted for order ${orderNumber} (${status})`
          : `Stock restored after order ${orderNumber} marked ${status}`,
        reference_type: "order",
        reference_id: orderNumber,
        actor,
      });
    }
  } catch {
    // non-fatal
  }
}

const adjustStockSchema = z.object({
  product_id: z.string().trim().min(1),
  direction: z.enum(["in", "out", "set"]),
  quantity: z.number().finite().min(0).max(1_000_000),
  reason: z.string().trim().min(3, "Please provide a reason for this stock adjustment.").max(400),
});

function formatMovement(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    product_id: String(row.product_id),
    product_name: row.product_name ? String(row.product_name) : null,
    change_qty: toNum(row.change_qty, 0),
    previous_qty: toNum(row.previous_qty, 0),
    new_qty: toNum(row.new_qty, 0),
    movement_type: String(row.movement_type || "manual_in"),
    reason: String(row.reason || ""),
    reference_type: row.reference_type ? String(row.reference_type) : null,
    reference_id: row.reference_id ? String(row.reference_id) : null,
    actor_id: row.actor_id ? String(row.actor_id) : null,
    actor_name: row.actor_name ? String(row.actor_name) : null,
    actor_email: row.actor_email ? String(row.actor_email) : null,
    created_at: String(row.created_at),
  };
}

function formatAudit(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    actor_id: row.actor_id ? String(row.actor_id) : null,
    actor_name: row.actor_name ? String(row.actor_name) : null,
    actor_email: row.actor_email ? String(row.actor_email) : null,
    action: String(row.action || ""),
    module: String(row.module || ""),
    entity_type: row.entity_type ? String(row.entity_type) : null,
    entity_id: row.entity_id ? String(row.entity_id) : null,
    entity_label: row.entity_label ? String(row.entity_label) : null,
    details: parseJson<Record<string, unknown>>(row.details, {}),
    ip_address: row.ip_address ? String(row.ip_address) : null,
    created_at: String(row.created_at),
  };
}

export function registerInventoryAuditRoutes(router: WorkerRouter) {
  // Public read-only dynamic order-based Top Selling ranking
  router.get("/api/products/top-selling-ranking", async (rc: RouteContext) => {
    const periodParam = rc.url.searchParams.get("period");
    const period = periodParam === "7d" ? "7d" : periodParam === "all" ? "all" : "30d";
    const limit = Math.min(Math.max(Math.round(Number(rc.url.searchParams.get("limit") || 8)), 1), 50);

    const [ordersRes, productsRes] = await Promise.all([
      queryDb(rc.env, "SELECT items, order_status, created_at, trashed_at FROM orders WHERE trashed_at IS NULL"),
      queryDb(rc.env, "SELECT * FROM products"),
    ]);

    const cutoffMs = period === "7d" ? Date.now() - 7 * 86_400_000 : period === "30d" ? Date.now() - 30 * 86_400_000 : 0;
    const statsMap = new Map<string, { units_sold: number; order_count: number }>();

    for (const row of ordersRes.rows) {
      if (!isEligibleTopSellingStatus(row.order_status)) continue;
      if (cutoffMs > 0) {
        const ts = new Date(String(row.created_at || "")).getTime();
        if (!Number.isFinite(ts) || ts < cutoffMs) continue;
      }
      for (const q of extractOrderProductQuantities(parseJson(row.items, []))) {
        const cur = statsMap.get(q.product_id) || { units_sold: 0, order_count: 0 };
        cur.units_sold += q.quantity;
        cur.order_count += 1;
        statsMap.set(q.product_id, cur);
      }
    }

    const productMap = new Map(
      productsRes.rows.map((r) => {
        const p = formatProduct(r as Record<string, unknown>);
        return [p.id, p];
      })
    );

    const ranked = Array.from(statsMap.entries())
      .map(([pid, st]) => {
        const product = productMap.get(pid);
        if (!product) return null;
        return { product, units_sold: st.units_sold, order_count: st.order_count };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => b.units_sold - a.units_sold || b.order_count - a.order_count);

    return jsonResponse({
      period,
      total_ranked: ranked.length,
      items: ranked.slice(0, limit).map((item, idx) => ({
        rank: idx + 1,
        units_sold: item.units_sold,
        order_count: item.order_count,
        product: item.product,
      })),
    });
  });

  // Admin Stock Overview
  router.get("/api/admin/stock", async (rc: RouteContext) => {
    const guard = requireAnyPermission(rc, "stock_management.view", "products.view", "dashboard.view");
    if (guard instanceof Response) return guard;
    await ensureInventoryAuditTablesEdge(rc.env);

    const [settings, productsRes, ordersRes, movementsRes] = await Promise.all([
      getInventorySettingsEdge(rc.env),
      queryDb(rc.env, "SELECT * FROM products ORDER BY name ASC"),
      queryDb(rc.env, "SELECT items, order_status FROM orders WHERE trashed_at IS NULL"),
      queryDb(rc.env, "SELECT product_id, COUNT(*) as cnt FROM stock_movements GROUP BY product_id"),
    ]);

    const soldMap = new Map<string, number>();
    for (const row of ordersRes.rows) {
      if (!isEligibleTopSellingStatus(row.order_status)) continue;
      for (const q of extractOrderProductQuantities(parseJson(row.items, []))) {
        soldMap.set(q.product_id, (soldMap.get(q.product_id) || 0) + q.quantity);
      }
    }

    const mvCountMap = new Map<string, number>(
      movementsRes.rows.map((r) => [String(r.product_id), toNum(r.cnt, 0)])
    );

    let totalUnits = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let totalSold = 0;

    const products = productsRes.rows.map((row) => {
      const p = formatProduct(row as Record<string, unknown>);
      const qty = Math.max(0, Math.round(toNum(p.stock_quantity, 0)));
      const sold = soldMap.get(p.id) || 0;
      const isOut = qty <= 0 || p.in_stock === false;
      const isLow = qty < settings.low_stock_threshold;
      totalUnits += qty;
      totalSold += sold;
      if (isOut) outOfStockCount += 1;
      if (isLow) lowStockCount += 1;
      return {
        ...p,
        sold_units: sold,
        is_low_stock: isLow,
        is_out_of_stock: isOut,
        movement_count: mvCountMap.get(p.id) || 0,
      };
    });

    return jsonResponse({
      settings,
      summary: {
        total_products: products.length,
        total_units: totalUnits,
        low_stock_count: lowStockCount,
        out_of_stock_count: outOfStockCount,
        total_units_sold: totalSold,
      },
      products,
    });
  });

  // Admin Manual Stock Adjustment
  router.post("/api/admin/stock/adjust", async (rc: RouteContext) => {
    const guard = requireAnyPermission(rc, "stock_management.edit", "stock_management.manage", "products.edit");
    if (guard instanceof Response) return guard;
    await ensureInventoryAuditTablesEdge(rc.env);

    const parsed = adjustStockSchema.safeParse(await readJson(rc.request));
    if (!parsed.success) {
      return jsonResponse({ error: parsed.error.issues[0]?.message || "Invalid stock adjustment." }, 400);
    }
    const { product_id, direction, quantity, reason } = parsed.data;
    const deltaQty = Math.round(quantity);
    if ((direction === "in" || direction === "out") && deltaQty <= 0) {
      return jsonResponse({ error: "Quantity must be greater than 0." }, 400);
    }

    const prodRes = await queryDb(rc.env, "SELECT * FROM products WHERE id = ? LIMIT 1", [product_id]);
    const prodRow = prodRes.rows[0];
    if (!prodRow) return jsonResponse({ error: "Product not found." }, 404);

    const prevQty = Math.max(0, Math.round(toNum(prodRow.stock_quantity, 0)));
    const newQty =
      direction === "in"
        ? prevQty + deltaQty
        : direction === "out"
          ? Math.max(0, prevQty - deltaQty)
          : Math.max(0, deltaQty);
    const changeQty = newQty - prevQty;
    const movementType: StockMovementType = changeQty >= 0 ? "manual_in" : "manual_out";
    const actor = actorFromContext(rc);
    const now = nowIso();

    await queryDb(
      rc.env,
      "UPDATE products SET stock_quantity = ?, in_stock = ?, updated_at = ? WHERE id = ?",
      [newQty, newQty > 0 ? 1 : 0, now, product_id]
    );

    const movementId = newId();
    await queryDb(
      rc.env,
      `INSERT INTO stock_movements (
        id, product_id, product_name, change_qty, previous_qty, new_qty,
        movement_type, reason, reference_type, reference_id,
        actor_id, actor_name, actor_email, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'manual', NULL, ?, ?, ?, ?)`,
      [movementId, product_id, String(prodRow.name || ""), changeQty, prevQty, newQty, movementType, reason, actor.id, actor.name, actor.email, now]
    );

    await recordAuditLogEdge(rc.env, {
      actor,
      action: movementType === "manual_in" ? "stock.adjusted_in" : "stock.adjusted_out",
      module: "stock_management",
      entity_type: "product",
      entity_id: product_id,
      entity_label: String(prodRow.name || ""),
      details: { previous_qty: prevQty, new_qty: newQty, change_qty: changeQty, reason, direction },
    });

    const [updatedProd, createdMv] = await Promise.all([
      queryDb(rc.env, "SELECT * FROM products WHERE id = ? LIMIT 1", [product_id]),
      queryDb(rc.env, "SELECT * FROM stock_movements WHERE id = ? LIMIT 1", [movementId]),
    ]);

    return jsonResponse({
      product: updatedProd.rows[0] ? formatProduct(updatedProd.rows[0] as Record<string, unknown>) : null,
      movement: createdMv.rows[0] ? formatMovement(createdMv.rows[0] as Record<string, unknown>) : null,
    });
  });

  // Admin Stock Movement History
  router.get("/api/admin/stock/movements", async (rc: RouteContext) => {
    const guard = requireAnyPermission(rc, "stock_management.view", "products.view");
    if (guard instanceof Response) return guard;
    await ensureInventoryAuditTablesEdge(rc.env);

    const productId = (rc.url.searchParams.get("product_id") || "").trim();
    const type = (rc.url.searchParams.get("type") || "").trim();
    const limit = Math.min(Math.max(Math.round(Number(rc.url.searchParams.get("limit") || 150)), 1), 500);

    const where: string[] = [];
    const args: (string | number)[] = [];
    if (productId) {
      where.push("product_id = ?");
      args.push(productId);
    }
    if (type && type !== "all") {
      where.push("movement_type = ?");
      args.push(type);
    }
    const sql = `SELECT * FROM stock_movements${where.length ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY created_at DESC LIMIT ?`;
    args.push(limit);

    const r = await queryDb(rc.env, sql, args);
    return jsonResponse(r.rows.map((row) => formatMovement(row as Record<string, unknown>)));
  });

  // Admin Inventory Settings
  router.put("/api/admin/stock/settings", async (rc: RouteContext) => {
    const guard = requireAnyPermission(rc, "stock_management.manage", "stock_management.edit", "settings.edit");
    if (guard instanceof Response) return guard;
    await ensureInventoryAuditTablesEdge(rc.env);

    const body = await readJson(rc.request);
    const next = normalizeInventorySettings(body);
    await queryDb(
      rc.env,
      "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
      [INVENTORY_SETTINGS_KEY, JSON.stringify(next), nowIso()]
    );

    await recordAuditLogEdge(rc.env, {
      actor: actorFromContext(rc),
      action: "stock.settings_updated",
      module: "stock_management",
      entity_type: "setting",
      entity_id: INVENTORY_SETTINGS_KEY,
      entity_label: "Inventory Settings",
      details: { ...next },
    });

    return jsonResponse(next);
  });

  // Admin Dynamic Audit Log
  router.get("/api/admin/audit-logs", async (rc: RouteContext) => {
    const guard = requirePermission(rc, "audit_logs.view");
    if (guard instanceof Response) return guard;
    await ensureInventoryAuditTablesEdge(rc.env);

    const moduleFilter = (rc.url.searchParams.get("module") || "").trim();
    const actionFilter = (rc.url.searchParams.get("action") || "").trim();
    const actorFilter = (rc.url.searchParams.get("actor") || "").trim();
    const search = (rc.url.searchParams.get("search") || "").trim().toLowerCase();
    const fromParam = (rc.url.searchParams.get("from") || "").trim();
    const toParam = (rc.url.searchParams.get("to") || "").trim();
    const limit = Math.min(Math.max(Math.round(Number(rc.url.searchParams.get("limit") || 100)), 1), 500);
    const offset = Math.max(0, Math.round(Number(rc.url.searchParams.get("offset") || 0)));

    const where: string[] = [];
    const args: (string | number)[] = [];
    if (moduleFilter && moduleFilter !== "all") {
      where.push("module = ?");
      args.push(moduleFilter);
    }
    if (actionFilter && actionFilter !== "all") {
      where.push("action = ?");
      args.push(actionFilter);
    }
    if (actorFilter && actorFilter !== "all") {
      where.push("actor_id = ?");
      args.push(actorFilter);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(fromParam)) {
      where.push("created_at >= ?");
      args.push(`${fromParam}T00:00:00.000Z`);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(toParam)) {
      where.push("created_at <= ?");
      args.push(`${toParam}T23:59:59.999Z`);
    }
    if (search) {
      const like = `%${search}%`;
      where.push("(LOWER(action) LIKE ? OR LOWER(module) LIKE ? OR LOWER(COALESCE(entity_label, '')) LIKE ? OR LOWER(COALESCE(actor_name, '')) LIKE ? OR LOWER(COALESCE(actor_email, '')) LIKE ? OR LOWER(COALESCE(details, '')) LIKE ?)");
      args.push(like, like, like, like, like, like);
    }

    const whereSql = where.length > 0 ? ` WHERE ${where.join(" AND ")}` : "";
    const [countRes, itemsRes, modulesRes, actorsRes] = await Promise.all([
      queryDb(rc.env, `SELECT COUNT(*) as cnt FROM audit_logs${whereSql}`, args),
      queryDb(rc.env, `SELECT * FROM audit_logs${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?`, [...args, limit, offset]),
      queryDb(rc.env, "SELECT DISTINCT module FROM audit_logs ORDER BY module ASC"),
      queryDb(rc.env, "SELECT DISTINCT actor_id, actor_name, actor_email FROM audit_logs WHERE actor_id IS NOT NULL ORDER BY actor_name ASC"),
    ]);

    return jsonResponse({
      total: toNum(countRes.rows[0]?.cnt, 0),
      items: itemsRes.rows.map((r) => formatAudit(r as Record<string, unknown>)),
      modules: modulesRes.rows.map((r) => String(r.module)),
      actors: actorsRes.rows.map((r) => ({
        id: String(r.actor_id),
        name: r.actor_name ? String(r.actor_name) : null,
        email: r.actor_email ? String(r.actor_email) : null,
      })),
    });
  });
}

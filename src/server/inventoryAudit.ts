import type { AuthRequest } from "./auth.ts";
import { query, newId, nowIso, parseJson, toNum, formatProduct } from "./db.ts";
import {
  DEFAULT_INVENTORY_SETTINGS,
  INVENTORY_SETTINGS_KEY,
  extractOrderProductQuantities,
  normalizeInventorySettings,
  type InventorySettings,
  type StockMovementType,
} from "../lib/inventory.ts";

export interface ActorInfo {
  id: string | null;
  name: string | null;
  email: string | null;
  ip?: string | null;
}

export function actorFromReq(req: AuthRequest): ActorInfo {
  const fwd = req.headers["x-forwarded-for"];
  const rawIp = Array.isArray(fwd) ? fwd[0] : typeof fwd === "string" ? fwd.split(",")[0] : req.socket?.remoteAddress;
  return {
    id: req.authUser?.id || null,
    name: req.authUser?.full_name || null,
    email: req.authUser?.email || null,
    ip: rawIp ? String(rawIp).trim().slice(0, 64) : null,
  };
}

export async function getInventorySettings(): Promise<InventorySettings> {
  try {
    const r = await query("SELECT value FROM site_settings WHERE key = ? LIMIT 1", [INVENTORY_SETTINGS_KEY]);
    if (!r.rows[0]) return { ...DEFAULT_INVENTORY_SETTINGS };
    return normalizeInventorySettings(parseJson(r.rows[0].value, DEFAULT_INVENTORY_SETTINGS));
  } catch {
    return { ...DEFAULT_INVENTORY_SETTINGS };
  }
}

export async function recordAuditLog(params: {
  actor: ActorInfo;
  action: string;
  module: string;
  entity_type?: string | null;
  entity_id?: string | null;
  entity_label?: string | null;
  details?: Record<string, unknown>;
}): Promise<void> {
  try {
    await query(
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
  } catch (err) {
    console.error("Audit log write skipped:", err);
  }
}

export async function recordStockMovement(params: {
  product_id: string;
  product_name?: string | null;
  change_qty: number;
  previous_qty: number;
  new_qty: number;
  movement_type: StockMovementType;
  reason: string;
  reference_type?: string | null;
  reference_id?: string | null;
  actor: ActorInfo;
}): Promise<void> {
  try {
    await query(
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
  } catch (err) {
    console.error("Stock movement write skipped:", err);
  }
}

export async function syncOrderStockTransition(
  orderId: string,
  newStatusRaw: string,
  actor: ActorInfo
): Promise<void> {
  try {
    const orderRes = await query(
      "SELECT id, order_number, items, order_status, stock_deducted FROM orders WHERE id = ? LIMIT 1",
      [orderId]
    );
    const order = orderRes.rows[0];
    if (!order) return;

    const settings = await getInventorySettings();
    const status = String(newStatusRaw || order.order_status || "").trim().toLowerCase();
    const alreadyDeducted = toNum(order.stock_deducted, 0) === 1;
    const orderNumber = String(order.order_number || orderId);
    const items = extractOrderProductQuantities(parseJson(order.items, []));
    if (items.length === 0) return;

    const shouldDeduct = settings.deduct_on_statuses.includes(status) && !alreadyDeducted;
    const shouldRestore = settings.restore_on_statuses.includes(status) && alreadyDeducted;
    if (!shouldDeduct && !shouldRestore) return;

    // Atomically flip stock_deducted first so concurrent updates never double-adjust
    const targetFlag = shouldDeduct ? 1 : 0;
    const expectedFlag = shouldDeduct ? 0 : 1;
    const claimRes = await query(
      "UPDATE orders SET stock_deducted = ? WHERE id = ? AND COALESCE(stock_deducted, 0) = ?",
      [targetFlag, orderId, expectedFlag]
    );
    if (Number(claimRes.rowsAffected || 0) === 0) return;

    const now = nowIso();
    for (const item of items) {
      const prodRes = await query(
        "SELECT id, name, stock_quantity FROM products WHERE id = ? LIMIT 1",
        [item.product_id]
      );
      const prod = prodRes.rows[0];
      if (!prod) continue;
      const prevQty = Math.max(0, Math.round(toNum(prod.stock_quantity, 0)));
      const newQty = shouldDeduct
        ? Math.max(0, prevQty - item.quantity)
        : prevQty + item.quantity;
      const delta = newQty - prevQty;
      await query(
        "UPDATE products SET stock_quantity = ?, in_stock = ?, updated_at = ? WHERE id = ?",
        [newQty, newQty > 0 ? 1 : 0, now, item.product_id]
      );
      const movementType: StockMovementType = shouldDeduct
        ? "order_confirmed"
        : status === "returned"
          ? "order_returned"
          : "order_cancelled";
      const reason = shouldDeduct
        ? `Stock deducted for order ${orderNumber} (${status})`
        : `Stock restored after order ${orderNumber} marked ${status}`;
      await recordStockMovement({
        product_id: item.product_id,
        product_name: String(prod.name || item.name),
        change_qty: delta,
        previous_qty: prevQty,
        new_qty: newQty,
        movement_type: movementType,
        reason,
        reference_type: "order",
        reference_id: orderNumber,
        actor,
      });
    }
  } catch (err) {
    console.error("Order stock sync error:", err);
  }
}

export function formatStockMovement(row: Record<string, unknown>) {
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

export function formatAuditLog(row: Record<string, unknown>) {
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

export async function getTopSellingRankingData(periodRaw: unknown, limitRaw: unknown) {
  const period = periodRaw === "7d" ? "7d" : periodRaw === "all" ? "all" : "30d";
  const limit = Math.min(Math.max(Math.round(Number(limitRaw) || 8), 1), 50);

  const [ordersRes, productsRes] = await Promise.all([
    query("SELECT items, order_status, created_at, trashed_at FROM orders WHERE trashed_at IS NULL"),
    query("SELECT * FROM products"),
  ]);

  const cutoffMs =
    period === "7d"
      ? Date.now() - 7 * 86_400_000
      : period === "30d"
        ? Date.now() - 30 * 86_400_000
        : 0;

  const statsMap = new Map<string, { units_sold: number; order_count: number }>();
  for (const row of ordersRes.rows) {
    const status = String(row.order_status || "").trim().toLowerCase();
    if (status !== "confirmed" && status !== "processing" && status !== "shipped" && status !== "delivered") {
      continue;
    }
    if (cutoffMs > 0) {
      const ts = new Date(String(row.created_at || "")).getTime();
      if (!Number.isFinite(ts) || ts < cutoffMs) continue;
    }
    const qtys = extractOrderProductQuantities(parseJson(row.items, []));
    for (const q of qtys) {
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

  return {
    period,
    total_ranked: ranked.length,
    items: ranked.slice(0, limit).map((item, idx) => ({
      rank: idx + 1,
      units_sold: item.units_sold,
      order_count: item.order_count,
      product: item.product,
    })),
  };
}

// Shared pure types, constants, and normalization helpers for
// Stock Management, Dynamic Audit Logging, and Automatic Top Selling rankings.

export type StockMovementType =
  | "manual_in"
  | "manual_out"
  | "order_confirmed"
  | "order_cancelled"
  | "order_returned"
  | "product_created"
  | "product_updated";

export interface StockMovement {
  id: string;
  product_id: string;
  product_name: string | null;
  change_qty: number;
  previous_qty: number;
  new_qty: number;
  movement_type: StockMovementType;
  reason: string;
  reference_type: string | null;
  reference_id: string | null;
  actor_id: string | null;
  actor_name: string | null;
  actor_email: string | null;
  created_at: string;
}

export interface AuditLogEntry {
  id: string;
  actor_id: string | null;
  actor_name: string | null;
  actor_email: string | null;
  action: string;
  module: string;
  entity_type: string | null;
  entity_id: string | null;
  entity_label: string | null;
  details: Record<string, unknown>;
  ip_address: string | null;
  created_at: string;
}

export interface InventorySettings {
  low_stock_threshold: number;
  deduct_on_statuses: string[];
  restore_on_statuses: string[];
}

export const INVENTORY_SETTINGS_KEY = "inventory_settings";

export const DEFAULT_INVENTORY_SETTINGS: InventorySettings = {
  low_stock_threshold: 10,
  deduct_on_statuses: ["confirmed", "processing", "shipped", "delivered"],
  restore_on_statuses: ["cancelled", "returned"],
};

export const ORDER_STATUS_LIST = [
  "pending",
  "confirmed",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
  "returned",
] as const;

export function normalizeInventorySettings(raw: unknown): InventorySettings {
  if (!raw || typeof raw !== "object") {
    return {
      low_stock_threshold: DEFAULT_INVENTORY_SETTINGS.low_stock_threshold,
      deduct_on_statuses: [...DEFAULT_INVENTORY_SETTINGS.deduct_on_statuses],
      restore_on_statuses: [...DEFAULT_INVENTORY_SETTINGS.restore_on_statuses],
    };
  }
  const obj = raw as Record<string, unknown>;
  const thresholdRaw = Number(obj.low_stock_threshold);
  const low_stock_threshold =
    Number.isFinite(thresholdRaw) && thresholdRaw >= 1 && thresholdRaw <= 10000
      ? Math.round(thresholdRaw)
      : DEFAULT_INVENTORY_SETTINGS.low_stock_threshold;

  const allowedStatuses = new Set<string>(ORDER_STATUS_LIST);
  const deductRaw = Array.isArray(obj.deduct_on_statuses)
    ? obj.deduct_on_statuses.map((s) => String(s).trim().toLowerCase()).filter((s) => allowedStatuses.has(s))
    : DEFAULT_INVENTORY_SETTINGS.deduct_on_statuses;
  const restoreRaw = Array.isArray(obj.restore_on_statuses)
    ? obj.restore_on_statuses.map((s) => String(s).trim().toLowerCase()).filter((s) => allowedStatuses.has(s))
    : DEFAULT_INVENTORY_SETTINGS.restore_on_statuses;

  return {
    low_stock_threshold,
    deduct_on_statuses: deductRaw.length > 0 ? Array.from(new Set(deductRaw)) : [...DEFAULT_INVENTORY_SETTINGS.deduct_on_statuses],
    restore_on_statuses: restoreRaw.length > 0 ? Array.from(new Set(restoreRaw)) : [...DEFAULT_INVENTORY_SETTINGS.restore_on_statuses],
  };
}

export type TopSellingMode = "manual" | "auto" | "hybrid";
export type TopSellingPeriod = "7d" | "30d" | "all";

export interface TopSellingConfig {
  enabled?: boolean;
  title?: string;
  subtitle?: string;
  mode?: TopSellingMode;
  period?: TopSellingPeriod;
  auto_limit?: number;
  product_ids?: string[];
}

export const DEFAULT_TOP_SELLING_CONFIG: Required<TopSellingConfig> = {
  enabled: true,
  title: "Top Selling Products",
  subtitle: "Most popular picks based on verified customer orders",
  mode: "hybrid",
  period: "30d",
  auto_limit: 8,
  product_ids: [],
};

export const MOVEMENT_TYPE_LABELS: Record<StockMovementType, string> = {
  manual_in: "Manual Stock In",
  manual_out: "Manual Stock Out",
  order_confirmed: "Order Confirmed",
  order_cancelled: "Order Cancelled (Restored)",
  order_returned: "Order Returned (Restored)",
  product_created: "Initial Stock",
  product_updated: "Catalog Update",
};

export const AUDIT_MODULE_LABELS: Record<string, string> = {
  products: "Products",
  stock_management: "Stock Management",
  orders: "Orders",
  categories: "Categories",
  coupons: "Coupons",
  settings: "Settings",
  pages: "Pages & CMS",
  employees: "Employees",
  roles: "Roles & Permissions",
  landing_pages: "Landing Pages",
  tracking: "Tracking & Pixel",
  delivery_systems: "Delivery System",
};

export interface OrderItemQty {
  product_id: string;
  name: string;
  quantity: number;
}

export function extractOrderProductQuantities(rawItems: unknown): OrderItemQty[] {
  const items = Array.isArray(rawItems) ? rawItems : [];
  const totals = new Map<string, OrderItemQty>();
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const pid = String(item.product_id || item.id || "").trim();
    if (!pid) continue;
    const qty = Math.max(0, Math.floor(Number(item.quantity ?? 0)));
    if (qty <= 0) continue;
    const name = String(item.name || "Product").trim().slice(0, 160);
    const existing = totals.get(pid);
    if (existing) {
      existing.quantity += qty;
    } else {
      totals.set(pid, { product_id: pid, name, quantity: qty });
    }
  }
  return Array.from(totals.values());
}

export function isEligibleTopSellingStatus(status: unknown): boolean {
  const s = String(status || "").trim().toLowerCase();
  if (!s) return false;
  return s === "confirmed" || s === "processing" || s === "shipped" || s === "delivered";
}

export function computeTopSellingCounts(
  orderRows: Array<{ items: unknown; order_status: unknown; created_at: unknown; trashed_at?: unknown }>,
  period: TopSellingPeriod,
  nowMs = Date.now()
): Map<string, { units_sold: number; order_count: number }> {
  const cutoffMs =
    period === "7d"
      ? nowMs - 7 * 86_400_000
      : period === "30d"
        ? nowMs - 30 * 86_400_000
        : 0;

  const map = new Map<string, { units_sold: number; order_count: number }>();

  for (const row of orderRows) {
    if (row.trashed_at) continue;
    if (!isEligibleTopSellingStatus(row.order_status)) continue;
    if (cutoffMs > 0) {
      const ts = new Date(String(row.created_at || "")).getTime();
      if (!Number.isFinite(ts) || ts < cutoffMs) continue;
    }
    const qtys = extractOrderProductQuantities(row.items);
    for (const q of qtys) {
      const cur = map.get(q.product_id) || { units_sold: 0, order_count: 0 };
      cur.units_sold += q.quantity;
      cur.order_count += 1;
      map.set(q.product_id, cur);
    }
  }

  return map;
}

export function parseCsvCell(value: unknown): string {
  const raw = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

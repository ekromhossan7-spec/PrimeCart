export type PermissionAction = "view" | "create" | "edit" | "delete" | "manage";

export interface PermissionModule {
  key: string;
  label: string;
  description: string;
  route?: string;
  actions: PermissionAction[];
}

export const PERMISSION_ACTION_LABELS: Record<PermissionAction, string> = {
  view: "View / Read",
  create: "Create",
  edit: "Edit / Update",
  delete: "Delete",
  manage: "Manage / Full",
};

export const PERMISSION_MODULES: PermissionModule[] = [
  {
    key: "dashboard",
    label: "Dashboard",
    description: "Store overview, revenue cards, and recent order summary.",
    route: "/admin",
    actions: ["view"],
  },
  {
    key: "orders",
    label: "Orders",
    description: "View, create, update statuses, print invoices, dispatch couriers, and delete orders.",
    route: "/admin/orders",
    actions: ["view", "create", "edit", "delete", "manage"],
  },
  {
    key: "incomplete_orders",
    label: "Incomplete Orders",
    description: "View abandoned checkouts, convert them into orders, or remove them.",
    route: "/admin/incomplete-orders",
    actions: ["view", "edit", "delete", "manage"],
  },
  {
    key: "recovery_analytics",
    label: "Recovery Analytics",
    description: "Incomplete order recovery charts and revenue metrics.",
    route: "/admin/recovery-analytics",
    actions: ["view"],
  },
  {
    key: "products",
    label: "Products & Reviews",
    description: "Manage catalog products, stock, pricing, and customer reviews.",
    route: "/admin/products",
    actions: ["view", "create", "edit", "delete", "manage"],
  },
  {
    key: "categories",
    label: "Categories",
    description: "Create, edit, reorder, and delete product categories.",
    route: "/admin/categories",
    actions: ["view", "create", "edit", "delete", "manage"],
  },
  {
    key: "coupons",
    label: "Coupons",
    description: "Create and manage promotional discount codes.",
    route: "/admin/coupons",
    actions: ["view", "create", "edit", "delete", "manage"],
  },
  {
    key: "shipping",
    label: "Shipping",
    description: "Configure delivery zone rates and free delivery thresholds.",
    route: "/admin/shipping",
    actions: ["view", "edit", "manage"],
  },
  {
    key: "delivery_systems",
    label: "Delivery System",
    description: "Configure and verify third-party courier integrations.",
    route: "/admin/delivery-systems",
    actions: ["view", "create", "edit", "delete", "manage"],
  },
  {
    key: "customers",
    label: "Customers",
    description: "View registered customer accounts and contact details.",
    route: "/admin/customers",
    actions: ["view"],
  },
  {
    key: "live_chat",
    label: "Live Chat",
    description: "Read visitor chats, reply to customers, and manage chat status.",
    route: "/admin/live-chat",
    actions: ["view", "edit", "manage"],
  },
  {
    key: "pages",
    label: "Pages & Sliders",
    description: "Manage hero sliders, top bar announcements, and CMS pages.",
    route: "/admin/pages",
    actions: ["view", "create", "edit", "delete", "manage"],
  },
  {
    key: "landing_pages",
    label: "Landing Pages",
    description: "Create, edit, duplicate, publish, delete, and analyze product landing pages.",
    route: "/admin/landing-pages",
    actions: ["view", "create", "edit", "delete", "manage"],
  },
  {
    key: "tracking",
    label: "Tracking & Pixel",
    description: "Configure Facebook Pixel ID, Meta Conversion API token, and GA/GTM tracking.",
    route: "/admin/tracking-settings",
    actions: ["view", "edit", "manage"],
  },
  {
    key: "reports",
    label: "Reports",
    description: "Export Profit, Sales, Order, Inventory, and Customer CSV reports.",
    route: "/admin/reports",
    actions: ["view"],
  },
  {
    key: "visitor_analytics",
    label: "Visitor Analytics",
    description: "View store traffic, visitor counts, and page view charts.",
    route: "/admin/visitor-analytics",
    actions: ["view"],
  },
  {
    key: "settings",
    label: "Global Settings",
    description: "Manage brand color, logo, favicon, footer, menu structure, and invoice branding.",
    route: "/admin/settings",
    actions: ["view", "edit", "manage"],
  },
  {
    key: "roles",
    label: "Roles & Permissions",
    description: "Create, update, and delete custom employee roles and permission sets.",
    route: "/admin/roles",
    actions: ["view", "create", "edit", "delete", "manage"],
  },
  {
    key: "stock_management",
    label: "Stock Management",
    description: "Monitor inventory quantities, view stock movements, make manual adjustments, and configure low-stock alerts.",
    route: "/admin/stock-management",
    actions: ["view", "edit", "manage"],
  },
  {
    key: "audit_logs",
    label: "Audit Log",
    description: "Inspect the chronological history of administrative changes across products, stock, orders, roles, and settings.",
    route: "/admin/audit-logs",
    actions: ["view"],
  },
  {
    key: "employees",
    label: "Employees",
    description: "Create employee accounts, assign roles, and manage staff access.",
    route: "/admin/employees",
    actions: ["view", "create", "edit", "delete", "manage"],
  },
];

export const ALL_PERMISSION_KEYS: string[] = PERMISSION_MODULES.flatMap((m) =>
  m.actions.map((a) => `${m.key}.${a}`)
);

export const PERMISSION_KEY_SET = new Set<string>(ALL_PERMISSION_KEYS);

export const ROLE_PRESETS: Array<{ name: string; description: string; permissions: string[] }> = [
  {
    name: "Order Manager",
    description: "Manages incoming orders, incomplete checkouts, and courier dispatch.",
    permissions: [
      "dashboard.view",
      "orders.view",
      "orders.create",
      "orders.edit",
      "incomplete_orders.view",
      "incomplete_orders.edit",
      "recovery_analytics.view",
      "customers.view",
    ],
  },
  {
    name: "Catalog Manager",
    description: "Handles products, categories, coupons, and homepage pages/sliders.",
    permissions: [
      "dashboard.view",
      "products.view",
      "products.create",
      "products.edit",
      "products.delete",
      "categories.view",
      "categories.create",
      "categories.edit",
      "coupons.view",
      "coupons.create",
      "coupons.edit",
      "pages.view",
      "pages.edit",
    ],
  },
  {
    name: "Support Agent",
    description: "Assists customers through live chat and views order details.",
    permissions: [
      "dashboard.view",
      "orders.view",
      "incomplete_orders.view",
      "live_chat.view",
      "live_chat.edit",
      "customers.view",
    ],
  },
  {
    name: "Analyst",
    description: "Read-only access to dashboards, reports, recovery, and visitor analytics.",
    permissions: [
      "dashboard.view",
      "orders.view",
      "recovery_analytics.view",
      "reports.view",
      "visitor_analytics.view",
      "customers.view",
    ],
  },
];

export function sanitizePermissions(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const out = new Set<string>();
  for (const raw of input) {
    if (typeof raw !== "string") continue;
    const key = raw.trim();
    if (PERMISSION_KEY_SET.has(key)) out.add(key);
  }
  return Array.from(out);
}

export function permissionGranted(
  userPermissions: string[] | undefined,
  isAdmin: boolean | undefined,
  required: string
): boolean {
  if (isAdmin) return true;
  if (!userPermissions || userPermissions.length === 0) return false;
  if (userPermissions.includes(required)) return true;
  const dotIdx = required.indexOf(".");
  if (dotIdx > 0) {
    const mod = required.slice(0, dotIdx);
    if (userPermissions.includes(`${mod}.manage`)) return true;
  }
  return false;
}

export function anyPermissionGranted(
  userPermissions: string[] | undefined,
  isAdmin: boolean | undefined,
  requiredList: string[]
): boolean {
  if (isAdmin) return true;
  return requiredList.some((p) => permissionGranted(userPermissions, isAdmin, p));
}

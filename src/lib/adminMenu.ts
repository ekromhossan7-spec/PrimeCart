import type { LucideIcon } from "lucide-react";
import {
  LayoutDashboard,
  ShoppingCart,
  AlertTriangle,
  Activity,
  Users,
  MessageCircle,
  Package,
  FolderTree,
  Tag,
  Truck,
  FileText,
  BarChart3,
  Eye,
  Settings,
  ShieldCheck,
  UserCog,
  PlugZap,
  LayoutTemplate,
  LineChart,
  Radar,
  Sliders,
  ListTree,
  Folder,
  Link2,
  Sparkles,
  Globe,
  Boxes,
  History,
} from "lucide-react";
import { api } from "@/lib/api";

export const ADMIN_MENU_SETTING_KEY = "admin_menu_structure";
export const ADMIN_MENU_CACHE_KEY = "prime_cart_admin_menu_v1";
export const ADMIN_MENU_UPDATED_EVENT = "prime-cart-admin-menu-updated";

export interface AdminIconOption {
  key: string;
  label: string;
  icon: LucideIcon;
}

export const ADMIN_ICON_OPTIONS: AdminIconOption[] = [
  { key: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { key: "orders", label: "Orders / Cart", icon: ShoppingCart },
  { key: "alert", label: "Alert", icon: AlertTriangle },
  { key: "activity", label: "Activity", icon: Activity },
  { key: "package", label: "Products", icon: Package },
  { key: "categories", label: "Categories", icon: FolderTree },
  { key: "tag", label: "Tag / Coupons", icon: Tag },
  { key: "truck", label: "Shipping", icon: Truck },
  { key: "users", label: "Customers / Users", icon: Users },
  { key: "chat", label: "Live Chat", icon: MessageCircle },
  { key: "file", label: "Pages", icon: FileText },
  { key: "template", label: "Landing Page", icon: LayoutTemplate },
  { key: "line_chart", label: "Analytics", icon: LineChart },
  { key: "bar_chart", label: "Reports", icon: BarChart3 },
  { key: "eye", label: "Visitors", icon: Eye },
  { key: "user_cog", label: "Employees", icon: UserCog },
  { key: "shield", label: "Roles / Shield", icon: ShieldCheck },
  { key: "radar", label: "Tracking / Pixel", icon: Radar },
  { key: "settings", label: "Settings Gear", icon: Settings },
  { key: "sliders", label: "Global Sliders", icon: Sliders },
  { key: "plug", label: "Delivery Integrations", icon: PlugZap },
  { key: "list_tree", label: "Menu Tree", icon: ListTree },
  { key: "folder", label: "Folder / Group", icon: Folder },
  { key: "link", label: "Link", icon: Link2 },
  { key: "globe", label: "Globe", icon: Globe },
  { key: "sparkles", label: "Highlights", icon: Sparkles },
  { key: "boxes", label: "Inventory / Boxes", icon: Boxes },
  { key: "history", label: "Audit Log / History", icon: History },
];

const ICON_MAP = new Map<string, LucideIcon>(ADMIN_ICON_OPTIONS.map((o) => [o.key, o.icon]));

export function getAdminIcon(iconKey?: string): LucideIcon {
  return (iconKey && ICON_MAP.get(iconKey)) || Folder;
}

export interface AdminMenuNode {
  id: string;
  title: string;
  iconKey: string;
  url?: string;
  permission?: string;
  children?: AdminMenuNode[];
}

export interface CanonicalMenuBlueprint {
  id: string;
  title: string;
  iconKey: string;
  url?: string;
  permission?: string;
  category: "core" | "optimization" | "employees" | "settings";
  description: string;
}

// All built-in Admin Panel pages & routes (available in the Left Panel of Menu Management)
export const AVAILABLE_ADMIN_MENUS: CanonicalMenuBlueprint[] = [
  { id: "dashboard", title: "Dashboard", url: "/admin", iconKey: "dashboard", permission: "dashboard.view", category: "core", description: "Store overview & KPIs" },
  { id: "orders", title: "Orders", url: "/admin/orders", iconKey: "orders", permission: "orders.view", category: "core", description: "Manage orders & invoices" },
  { id: "incomplete-orders", title: "Incomplete Orders", url: "/admin/incomplete-orders", iconKey: "alert", permission: "incomplete_orders.view", category: "core", description: "Abandoned checkout list" },
  { id: "recovery-analytics", title: "Recovery Analytics", url: "/admin/recovery-analytics", iconKey: "activity", permission: "recovery_analytics.view", category: "core", description: "Recovery performance metrics" },
  { id: "products", title: "Products", url: "/admin/products", iconKey: "package", permission: "products.view", category: "core", description: "Catalog & pricing" },
  { id: "stock-management", title: "Stock Management", url: "/admin/stock-management", iconKey: "boxes", permission: "stock_management.view", category: "core", description: "Inventory, adjustments & low-stock alerts" },
  { id: "audit-logs", title: "Audit Log", url: "/admin/audit-logs", iconKey: "history", permission: "audit_logs.view", category: "employees", description: "Dynamic admin activity history" },
  { id: "categories", title: "Categories", url: "/admin/categories", iconKey: "categories", permission: "categories.view", category: "core", description: "Category sorting & images" },
  { id: "coupons", title: "Coupons", url: "/admin/coupons", iconKey: "tag", permission: "coupons.view", category: "core", description: "Promo discount codes" },
  { id: "shipping", title: "Shipping", url: "/admin/shipping", iconKey: "truck", permission: "shipping.view", category: "core", description: "Delivery zones & charges" },
  { id: "customers", title: "Customers", url: "/admin/customers", iconKey: "users", permission: "customers.view", category: "core", description: "Customer directory" },
  { id: "live-chat", title: "Live Chat", url: "/admin/live-chat", iconKey: "chat", permission: "live_chat.view", category: "core", description: "Customer support messages" },
  { id: "reports", title: "Reports", url: "/admin/reports", iconKey: "bar_chart", permission: "reports.view", category: "core", description: "CSV export & sales reports" },
  { id: "visitor-analytics", title: "Visitor Analytics", url: "/admin/visitor-analytics", iconKey: "eye", permission: "visitor_analytics.view", category: "core", description: "Traffic & visitor insights" },

  { id: "landing-pages", title: "Landing Pages", url: "/admin/landing-pages", iconKey: "template", permission: "landing_pages.view", category: "optimization", description: "High-converting product pages" },
  { id: "landing-analytics", title: "LP Analytics", url: "/admin/landing-analytics", iconKey: "line_chart", permission: "landing_pages.view", category: "optimization", description: "Funnel & landing page stats" },
  { id: "tracking-settings", title: "Tracking and Pixel", url: "/admin/tracking-settings", iconKey: "radar", permission: "tracking.view", category: "optimization", description: "Meta Pixel, CAPI, GA & GTM" },

  { id: "employees", title: "Employees", url: "/admin/employees", iconKey: "user_cog", permission: "employees.view", category: "employees", description: "Staff accounts & assignments" },
  { id: "roles", title: "Roles & Permissions", url: "/admin/roles", iconKey: "shield", permission: "roles.view", category: "employees", description: "Custom RBAC role rules" },

  { id: "pages", title: "Pages", url: "/admin/pages", iconKey: "file", permission: "pages.view", category: "settings", description: "Hero, Top Selling & CMS pages" },
  { id: "settings", title: "Global Settings", url: "/admin/settings", iconKey: "sliders", permission: "settings.view", category: "settings", description: "Brand color, logo, favicon & footer" },
  { id: "delivery-systems", title: "Delivery System", url: "/admin/delivery-systems", iconKey: "plug", permission: "delivery_systems.view", category: "settings", description: "Courier API connections" },
  { id: "menu-management", title: "Menu Management", url: "/admin/menu-management", iconKey: "list_tree", permission: "settings.view", category: "settings", description: "Drag & drop sidebar builder" },
];

export const DEFAULT_ADMIN_MENU_STRUCTURE: AdminMenuNode[] = [
  { id: "dashboard", title: "Dashboard", url: "/admin", iconKey: "dashboard", permission: "dashboard.view" },
  { id: "orders", title: "Orders", url: "/admin/orders", iconKey: "orders", permission: "orders.view" },
  { id: "incomplete-orders", title: "Incomplete Orders", url: "/admin/incomplete-orders", iconKey: "alert", permission: "incomplete_orders.view" },
  { id: "recovery-analytics", title: "Recovery Analytics", url: "/admin/recovery-analytics", iconKey: "activity", permission: "recovery_analytics.view" },
  { id: "products", title: "Products", url: "/admin/products", iconKey: "package", permission: "products.view" },
  { id: "stock-management", title: "Stock Management", url: "/admin/stock-management", iconKey: "boxes", permission: "stock_management.view" },
  { id: "categories", title: "Categories", url: "/admin/categories", iconKey: "categories", permission: "categories.view" },
  { id: "coupons", title: "Coupons", url: "/admin/coupons", iconKey: "tag", permission: "coupons.view" },
  { id: "shipping", title: "Shipping", url: "/admin/shipping", iconKey: "truck", permission: "shipping.view" },
  { id: "customers", title: "Customers", url: "/admin/customers", iconKey: "users", permission: "customers.view" },
  { id: "live-chat", title: "Live Chat", url: "/admin/live-chat", iconKey: "chat", permission: "live_chat.view" },
  { id: "reports", title: "Reports", url: "/admin/reports", iconKey: "bar_chart", permission: "reports.view" },
  { id: "visitor-analytics", title: "Visitor Analytics", url: "/admin/visitor-analytics", iconKey: "eye", permission: "visitor_analytics.view" },
  {
    id: "group-page-optimization",
    title: "Page Optimization",
    iconKey: "template",
    children: [
      { id: "landing-pages", title: "Landing Pages", url: "/admin/landing-pages", iconKey: "template", permission: "landing_pages.view" },
      { id: "landing-analytics", title: "LP Analytics", url: "/admin/landing-analytics", iconKey: "line_chart", permission: "landing_pages.view" },
      { id: "tracking-settings", title: "Tracking and Pixel", url: "/admin/tracking-settings", iconKey: "radar", permission: "tracking.view" },
    ],
  },
  {
    id: "group-employee-management",
    title: "Employee Management",
    iconKey: "user_cog",
    children: [
      { id: "employees", title: "Employees", url: "/admin/employees", iconKey: "user_cog", permission: "employees.view" },
      { id: "roles", title: "Roles & Permissions", url: "/admin/roles", iconKey: "shield", permission: "roles.view" },
    ],
  },
  {
    id: "group-settings",
    title: "Settings",
    iconKey: "settings",
    children: [
      { id: "pages", title: "Pages", url: "/admin/pages", iconKey: "file", permission: "pages.view" },
      { id: "settings", title: "Global Settings", url: "/admin/settings", iconKey: "sliders", permission: "settings.view" },
      { id: "delivery-systems", title: "Delivery System", url: "/admin/delivery-systems", iconKey: "plug", permission: "delivery_systems.view" },
      { id: "menu-management", title: "Menu Management", url: "/admin/menu-management", iconKey: "list_tree", permission: "settings.view" },
      { id: "audit-logs", title: "Audit Log", url: "/admin/audit-logs", iconKey: "history", permission: "audit_logs.view" },
    ],
  },
];

export function cloneMenuTree(nodes: AdminMenuNode[]): AdminMenuNode[] {
  return nodes.map((n) => ({
    ...n,
    children: Array.isArray(n.children) ? n.children.map((c) => ({ ...c })) : undefined,
  }));
}

export function sanitizeMenuTree(raw: unknown): AdminMenuNode[] {
  if (!Array.isArray(raw) || raw.length === 0) return cloneMenuTree(DEFAULT_ADMIN_MENU_STRUCTURE);
  const sanitizeNode = (item: any, fallbackPrefix: string, index: number): AdminMenuNode | null => {
    if (!item || typeof item !== "object") return null;
    const title = String(item.title || "").trim();
    if (!title) return null;
    const id = String(item.id || `${fallbackPrefix}-${index}`).trim() || `${fallbackPrefix}-${index}`;
    const iconKey = typeof item.iconKey === "string" && item.iconKey.trim() ? item.iconKey.trim() : "folder";
    const url = typeof item.url === "string" && item.url.trim() ? item.url.trim() : undefined;
    const permission =
      typeof item.permission === "string" && item.permission.trim() ? item.permission.trim() : undefined;
    const node: AdminMenuNode = { id, title, iconKey };
    if (url) node.url = url;
    if (permission) node.permission = permission;
    if (Array.isArray(item.children)) {
      node.children = item.children
        .map((c: unknown, ci: number) => sanitizeNode(c, `${id}-sub`, ci))
        .filter((c: AdminMenuNode | null): c is AdminMenuNode => Boolean(c));
    }
    return node;
  };

  const cleaned = raw
    .map((item, idx) => sanitizeNode(item, "menu", idx))
    .filter((n): n is AdminMenuNode => Boolean(n));

  return cleaned.length > 0 ? cleaned : cloneMenuTree(DEFAULT_ADMIN_MENU_STRUCTURE);
}

export function readCachedAdminMenu(): AdminMenuNode[] {
  try {
    const raw = localStorage.getItem(ADMIN_MENU_CACHE_KEY);
    if (!raw) return cloneMenuTree(DEFAULT_ADMIN_MENU_STRUCTURE);
    const parsed = JSON.parse(raw);
    return sanitizeMenuTree(parsed);
  } catch {
    return cloneMenuTree(DEFAULT_ADMIN_MENU_STRUCTURE);
  }
}

export function writeCachedAdminMenu(tree: AdminMenuNode[]) {
  try {
    localStorage.setItem(ADMIN_MENU_CACHE_KEY, JSON.stringify(tree));
  } catch {
    // ignore storage errors
  }
}

export function notifyAdminMenuChanged(tree: AdminMenuNode[]) {
  writeCachedAdminMenu(tree);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(ADMIN_MENU_UPDATED_EVENT, { detail: tree }));
  }
}

export async function fetchAdminMenuStructure(): Promise<AdminMenuNode[]> {
  try {
    const res = await api<Record<string, any>>(`/api/settings?keys=${ADMIN_MENU_SETTING_KEY}`);
    const raw = res?.[ADMIN_MENU_SETTING_KEY];
    if (Array.isArray(raw) && raw.length > 0) {
      const cleaned = sanitizeMenuTree(raw);
      writeCachedAdminMenu(cleaned);
      return cleaned;
    }
  } catch {
    // fallback to cache or default
  }
  return readCachedAdminMenu();
}

export async function saveAdminMenuStructure(tree: AdminMenuNode[]): Promise<AdminMenuNode[]> {
  const cleaned = sanitizeMenuTree(tree);
  await api(`/api/admin/settings/${ADMIN_MENU_SETTING_KEY}`, {
    method: "PUT",
    body: JSON.stringify({ value: cleaned }),
  });
  notifyAdminMenuChanged(cleaned);
  return cleaned;
}

// Flatten all navigable leaf/main items from a menu tree (for route matching & fallback routing)
export function flattenMenuRoutes(nodes: AdminMenuNode[]): AdminMenuNode[] {
  const out: AdminMenuNode[] = [];
  for (const node of nodes) {
    if (node.url) out.push(node);
    if (Array.isArray(node.children)) {
      out.push(...flattenMenuRoutes(node.children));
    }
  }
  return out;
}

// Check route authorization using canonical blueprints first so moving/renaming items never bypasses RBAC
export function getRequiredPermissionForPath(pathname: string, activeTree: AdminMenuNode[]): string | undefined {
  const canonicalMatch = AVAILABLE_ADMIN_MENUS.find((item) =>
    item.url === "/admin" ? pathname === "/admin" : item.url && pathname.startsWith(item.url)
  );
  if (canonicalMatch?.permission) return canonicalMatch.permission;

  const flat = flattenMenuRoutes(activeTree);
  const customMatch = flat.find((item) =>
    item.url === "/admin" ? pathname === "/admin" : item.url && pathname.startsWith(item.url)
  );
  return customMatch?.permission;
}

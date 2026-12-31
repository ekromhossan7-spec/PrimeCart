import { useState } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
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
  LogOut,
  ExternalLink,
  Menu,
  X,
  ShieldAlert,
  ShieldCheck,
  UserCog,
  PlugZap,
  LayoutTemplate,
  LineChart,
  Radar,
  KeyRound,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import BrandMark from "@/components/BrandMark";

const NAV_ITEMS = [
  { title: "Dashboard", url: "/admin", icon: LayoutDashboard, permission: "dashboard.view" },
  { title: "Orders", url: "/admin/orders", icon: ShoppingCart, permission: "orders.view" },
  { title: "Incomplete Orders", url: "/admin/incomplete-orders", icon: AlertTriangle, permission: "incomplete_orders.view" },
  { title: "Recovery Analytics", url: "/admin/recovery-analytics", icon: Activity, permission: "recovery_analytics.view" },
  { title: "Products", url: "/admin/products", icon: Package, permission: "products.view" },
  { title: "Categories", url: "/admin/categories", icon: FolderTree, permission: "categories.view" },
  { title: "Coupons", url: "/admin/coupons", icon: Tag, permission: "coupons.view" },
  { title: "Shipping", url: "/admin/shipping", icon: Truck, permission: "shipping.view" },
  { title: "Customers", url: "/admin/customers", icon: Users, permission: "customers.view" },
  { title: "Live Chat", url: "/admin/live-chat", icon: MessageCircle, permission: "live_chat.view" },
  { title: "Pages", url: "/admin/pages", icon: FileText, permission: "pages.view" },
  { title: "Landing Pages", url: "/admin/landing-pages", icon: LayoutTemplate, permission: "landing_pages.view" },
  { title: "LP Analytics", url: "/admin/landing-analytics", icon: LineChart, permission: "landing_pages.view" },
  { title: "Reports", url: "/admin/reports", icon: BarChart3, permission: "reports.view" },
  { title: "Visitor Analytics", url: "/admin/visitor-analytics", icon: Eye, permission: "visitor_analytics.view" },
  { title: "Employees", url: "/admin/employees", icon: UserCog, permission: "employees.view" },
  { title: "Roles & Permissions", url: "/admin/roles", icon: ShieldCheck, permission: "roles.view" },
  { title: "Tracking & Pixel", url: "/admin/tracking-settings", icon: Radar, permission: "tracking.view" },
  { title: "Settings", url: "/admin/settings", icon: Settings, permission: "settings.view" },
  { title: "OTP & Recovery", url: "/admin/otp-settings", icon: KeyRound, permission: "settings.view" },
  { title: "Delivery System", url: "/admin/delivery-systems", icon: PlugZap, permission: "delivery_systems.view" },
];

const AdminLayout = () => {
  const { user, loading, canAccessAdmin, hasPermission, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-transparent text-sm text-muted-foreground">
        Loading workspace...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-transparent p-4">
        <div className="max-w-md w-full border border-border rounded-2xl p-8 bg-card text-center space-y-4">
          <BrandMark size="md" layout="stacked" showTagline className="mx-auto" />
          <h1 className="font-display font-bold text-2xl">Admin Sign In Required</h1>
          <p className="text-sm text-muted-foreground">
            Sign in with an administrator or authorized staff account to manage products, orders, and store settings.
          </p>
          <div className="flex gap-2 justify-center pt-2">
            <Button asChild><Link to="/login">Sign In</Link></Button>
            <Button asChild variant="outline"><Link to="/register">Register</Link></Button>
          </div>
        </div>
      </div>
    );
  }

  if (!canAccessAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-transparent p-4">
        <div className="max-w-md w-full border border-border rounded-2xl p-8 bg-card text-center space-y-4">
          <ShieldAlert className="h-10 w-10 text-destructive mx-auto" />
          <h1 className="font-display font-bold text-2xl">Access Restricted</h1>
          <p className="text-sm text-muted-foreground">
            Your account ({user.email || user.phone || "Account"}) does not have permission to access the admin panel.
          </p>
          <Button asChild variant="outline"><Link to="/">Return to Store</Link></Button>
        </div>
      </div>
    );
  }

  const visibleNavItems = NAV_ITEMS.filter((item) => hasPermission(item.permission));

  const isActive = (url: string) =>
    url === "/admin" ? location.pathname === "/admin" : location.pathname.startsWith(url);

  const currentNavItem = NAV_ITEMS.find((item) => isActive(item.url));
  const routeAllowed = currentNavItem ? hasPermission(currentNavItem.permission) : true;
  const fallbackRoute = visibleNavItems[0]?.url || "/";

  const roleBadgeLabel = user.isAdmin
    ? "Owner"
    : (user.customRoles && user.customRoles.length > 0
        ? user.customRoles.map((r) => r.name).join(", ")
        : "Staff");

  const sidebarContent = (
    <div className="flex flex-col h-full bg-sidebar text-sidebar-foreground">
      <div className="h-16 px-4 border-b border-sidebar-border flex items-center justify-between bg-white">
        <Link to={fallbackRoute} className="flex items-center group">
          <BrandMark size="sm" showTagline />
        </Link>
        <button type="button" className="lg:hidden p-1 text-foreground" onClick={() => setSidebarOpen(false)}>
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto p-3 space-y-0.5">
        {visibleNavItems.map((item) => {
          const active = isActive(item.url);
          return (
            <Link
              key={item.url}
              to={item.url}
              onClick={() => setSidebarOpen(false)}
              className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                active
                  ? "bg-sidebar-primary text-sidebar-primary-foreground"
                  : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-white"
              }`}
            >
              <item.icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{item.title}</span>
            </Link>
          );
        })}
      </nav>

      <div className="p-3 border-t border-sidebar-border space-y-1">
        <Link
          to="/"
          className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-white"
        >
          <ExternalLink className="h-4 w-4" />
          <span>View Storefront</span>
        </Link>
        <button
          type="button"
          onClick={async () => { await signOut(); navigate("/login"); }}
          className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-white"
        >
          <LogOut className="h-4 w-4" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-transparent">
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full">{sidebarContent}</div>
          <div className="flex-1 bg-black/50" onClick={() => setSidebarOpen(false)} />
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-card border-b border-border px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <button type="button" className="lg:hidden p-1.5 rounded-md hover:bg-muted" onClick={() => setSidebarOpen(true)}>
              <Menu className="h-5 w-5" />
            </button>
            <span className="font-semibold text-sm text-foreground">Admin Console</span>
          </div>
          <div className="flex items-center gap-2.5 text-xs text-muted-foreground min-w-0">
            <span className="px-2 py-0.5 rounded-md bg-secondary text-primary font-semibold truncate max-w-[160px]">
              {roleBadgeLabel}
            </span>
            <span className="hidden sm:inline truncate max-w-[200px]">{user.email || user.phone || "Account"}</span>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          {routeAllowed ? (
            <Outlet />
          ) : (
            <div className="max-w-md mx-auto my-12 border border-border rounded-2xl p-8 bg-card text-center space-y-4">
              <ShieldAlert className="h-10 w-10 text-destructive mx-auto" />
              <h2 className="font-display font-bold text-xl">Permission Required</h2>
              <p className="text-sm text-muted-foreground">
                Your assigned role does not grant access to <strong>{currentNavItem?.title || "this page"}</strong>.
              </p>
              <Button asChild variant="outline">
                <Link to={fallbackRoute}>
                  {visibleNavItems[0] ? `Go to ${visibleNavItems[0].title}` : "Return to Store"}
                </Link>
              </Button>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};

export default AdminLayout;

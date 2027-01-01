import { useEffect, useMemo, useState } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  LogOut,
  ExternalLink,
  Menu,
  X,
  ShieldAlert,
  ChevronDown,
  Store,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import BrandMark from "@/components/BrandMark";
import {
  ADMIN_MENU_CACHE_KEY,
  ADMIN_MENU_UPDATED_EVENT,
  fetchAdminMenuStructure,
  flattenMenuRoutes,
  getAdminIcon,
  getRequiredPermissionForPath,
  readCachedAdminMenu,
  type AdminMenuNode,
} from "@/lib/adminMenu";

const AdminLayout = () => {
  const { user, loading, canAccessAdmin, hasPermission, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [menuTree, setMenuTree] = useState<AdminMenuNode[]>(() => readCachedAdminMenu());
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let active = true;
    fetchAdminMenuStructure().then((tree) => {
      if (active) setMenuTree(tree);
    });

    const onCustomUpdate = (e: Event) => {
      const detail = (e as CustomEvent<AdminMenuNode[]>).detail;
      if (Array.isArray(detail)) setMenuTree(detail);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === ADMIN_MENU_CACHE_KEY) {
        setMenuTree(readCachedAdminMenu());
      }
    };
    window.addEventListener(ADMIN_MENU_UPDATED_EVENT, onCustomUpdate);
    window.addEventListener("storage", onStorage);
    return () => {
      active = false;
      window.removeEventListener(ADMIN_MENU_UPDATED_EVENT, onCustomUpdate);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const isUrlActive = (url?: string) => {
    if (!url) return false;
    return url === "/admin"
      ? location.pathname === "/admin"
      : location.pathname === url || location.pathname.startsWith(`${url}/`);
  };

  // Auto-open any main menu group containing the active route
  useEffect(() => {
    setOpenGroups((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const item of menuTree) {
        if (item.children && item.children.some((child) => isUrlActive(child.url))) {
          if (!next[item.id]) {
            next[item.id] = true;
            changed = true;
          }
        }
      }
      return changed ? next : prev;
    });
  }, [location.pathname, menuTree]);

  const visibleMenuTree = useMemo(() => {
    const canViewNode = (node: AdminMenuNode) =>
      !node.permission || hasPermission(node.permission);

    const filterNodes = (nodes: AdminMenuNode[]): AdminMenuNode[] => {
      const out: AdminMenuNode[] = [];
      for (const node of nodes) {
        if (Array.isArray(node.children)) {
          const visibleChildren = filterNodes(node.children);
          const parentOwnAllowed = Boolean(node.url) && canViewNode(node);
          if (visibleChildren.length > 0 || parentOwnAllowed) {
            out.push({ ...node, children: visibleChildren });
          }
        } else if (canViewNode(node)) {
          out.push(node);
        }
      }
      return out;
    };

    return filterNodes(menuTree);
  }, [menuTree, hasPermission]);

  const visibleRoutes = useMemo(() => flattenMenuRoutes(visibleMenuTree), [visibleMenuTree]);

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

  const requiredPerm = getRequiredPermissionForPath(location.pathname, menuTree);
  const routeAllowed = requiredPerm ? hasPermission(requiredPerm) : true;
  const fallbackRoute = visibleRoutes[0]?.url || "/";

  const roleBadgeLabel = user.isAdmin
    ? "Owner"
    : user.customRoles && user.customRoles.length > 0
      ? user.customRoles.map((r) => r.name).join(", ")
      : "Staff";

  const toggleGroup = (id: string) => {
    setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-sidebar text-sidebar-foreground">
      <div className="h-16 px-4 border-b border-sidebar-border flex items-center justify-between bg-white shrink-0">
        <Link to={fallbackRoute} className="flex items-center group">
          <BrandMark size="sm" showTagline />
        </Link>
        <button
          type="button"
          className="lg:hidden p-1 text-foreground"
          onClick={() => setSidebarOpen(false)}
          aria-label="Close sidebar"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto p-3 space-y-1">
        {visibleMenuTree.map((item) => {
          const Icon = getAdminIcon(item.iconKey);
          const hasChildren = Array.isArray(item.children) && item.children.length > 0;
          const childActive = hasChildren && item.children!.some((c) => isUrlActive(c.url));
          const selfActive = isUrlActive(item.url);

          if (!hasChildren && item.url) {
            return (
              <Link
                key={item.id}
                to={item.url}
                onClick={() => setSidebarOpen(false)}
                className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                  selfActive
                    ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-2xs"
                    : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-white"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.title}</span>
              </Link>
            );
          }

          if (hasChildren) {
            const expanded = Boolean(openGroups[item.id]);
            return (
              <div key={item.id} className="space-y-0.5">
                <div
                  className={`flex items-center rounded-lg transition-colors ${
                    childActive || selfActive
                      ? "bg-sidebar-accent text-white"
                      : "text-sidebar-foreground/85 hover:bg-sidebar-accent hover:text-white"
                  }`}
                >
                  {item.url ? (
                    <Link
                      to={item.url}
                      onClick={() => setSidebarOpen(false)}
                      className="flex-1 flex items-center gap-3 px-3 py-2 text-sm font-medium min-w-0"
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.title}</span>
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => toggleGroup(item.id)}
                      className="flex-1 flex items-center gap-3 px-3 py-2 text-sm font-medium text-left min-w-0"
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.title}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`Toggle ${item.title} submenu`}
                    aria-expanded={expanded}
                    onClick={() => toggleGroup(item.id)}
                    className="p-2 text-sidebar-foreground/70 hover:text-white shrink-0"
                  >
                    <ChevronDown
                      className={`h-4 w-4 transition-transform duration-200 ${
                        expanded ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                </div>

                {expanded && (
                  <div className="ml-4 pl-3 border-l border-sidebar-border/80 space-y-0.5 py-0.5">
                    {item.children!.map((sub) => {
                      const SubIcon = getAdminIcon(sub.iconKey);
                      const subActive = isUrlActive(sub.url);
                      return (
                        <Link
                          key={sub.id}
                          to={sub.url || "/admin"}
                          onClick={() => setSidebarOpen(false)}
                          className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-md text-[13px] font-medium transition-colors ${
                            subActive
                              ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-2xs"
                              : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-white"
                          }`}
                        >
                          <SubIcon className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{sub.title}</span>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          }

          return null;
        })}
      </nav>

      {/* Sign Out stays cleanly isolated at bottom of sidebar */}
      <div className="p-3 border-t border-sidebar-border shrink-0">
        <button
          type="button"
          onClick={async () => {
            await signOut();
            navigate("/login");
          }}
          className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium text-sidebar-foreground/80 hover:bg-destructive/15 hover:text-white transition-colors"
        >
          <LogOut className="h-4 w-4 shrink-0" />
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
            <button
              type="button"
              className="lg:hidden p-1.5 rounded-md hover:bg-muted"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="font-semibold text-sm text-foreground">Admin Console</span>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3 text-xs text-muted-foreground min-w-0">
            <span className="px-2 py-0.5 rounded-md bg-secondary text-primary font-semibold truncate max-w-[140px]">
              {roleBadgeLabel}
            </span>
            <span className="hidden sm:inline truncate max-w-[200px] text-foreground/80 font-medium">
              {user.email || user.phone || "Account"}
            </span>
            <Button
              asChild
              size="sm"
              className="h-8 px-3 gap-1.5 font-semibold shadow-xs shrink-0"
            >
              <Link to="/" title="Open Storefront">
                <Store className="h-3.5 w-3.5" />
                <span>View Store</span>
                <ExternalLink className="h-3 w-3 opacity-80 hidden sm:inline" />
              </Link>
            </Button>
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
                Your assigned role does not grant access to this section.
              </p>
              <Button asChild variant="outline">
                <Link to={fallbackRoute}>
                  {visibleRoutes[0] ? `Go to ${visibleRoutes[0].title}` : "Return to Store"}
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

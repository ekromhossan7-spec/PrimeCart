import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Boxes,
  CheckCircle2,
  Download,
  History,
  RefreshCw,
  Search,
  Settings2,
  SlidersHorizontal,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import {
  DEFAULT_INVENTORY_SETTINGS,
  MOVEMENT_TYPE_LABELS,
  ORDER_STATUS_LIST,
  parseCsvCell,
  type InventorySettings,
  type StockMovement,
  type StockMovementType,
} from "@/lib/inventory";

interface StockProductRow {
  id: string;
  name: string;
  slug: string;
  sku: string | null;
  price: number;
  images: string[];
  in_stock: boolean;
  stock_quantity: number;
  sold_units: number;
  is_low_stock: boolean;
  is_out_of_stock: boolean;
  movement_count: number;
}

interface StockOverviewResponse {
  settings: InventorySettings;
  summary: {
    total_products: number;
    total_units: number;
    low_stock_count: number;
    out_of_stock_count: number;
    total_units_sold: number;
  };
  products: StockProductRow[];
}

type StockFilter = "all" | "low" | "out" | "in";
type ActiveTab = "inventory" | "history";

const AdminStockManagement = () => {
  const { hasPermission } = useAuth();
  const canEdit =
    hasPermission("stock_management.edit") ||
    hasPermission("stock_management.manage") ||
    hasPermission("products.edit");
  const canManageSettings =
    hasPermission("stock_management.manage") ||
    hasPermission("stock_management.edit") ||
    hasPermission("settings.edit");

  const [tab, setTab] = useState<ActiveTab>("inventory");
  const [filter, setFilter] = useState<StockFilter>("all");
  const [search, setSearch] = useState("");
  const [movementTypeFilter, setMovementTypeFilter] = useState<string>("all");

  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<StockOverviewResponse>({
    settings: DEFAULT_INVENTORY_SETTINGS,
    summary: {
      total_products: 0,
      total_units: 0,
      low_stock_count: 0,
      out_of_stock_count: 0,
      total_units_sold: 0,
    },
    products: [],
  });
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [loadingMovements, setLoadingMovements] = useState(false);

  // Manual Adjustment Dialog
  const [adjustTarget, setAdjustTarget] = useState<StockProductRow | null>(null);
  const [adjustDirection, setAdjustDirection] = useState<"in" | "out" | "set">("in");
  const [adjustQty, setAdjustQty] = useState("1");
  const [adjustReason, setAdjustReason] = useState("");
  const [submittingAdjust, setSubmittingAdjust] = useState(false);

  // Per-Product History Dialog
  const [historyTarget, setHistoryTarget] = useState<StockProductRow | null>(null);
  const [productHistory, setProductHistory] = useState<StockMovement[]>([]);
  const [loadingProductHistory, setLoadingProductHistory] = useState(false);

  // Inventory Settings Dialog
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState<InventorySettings>(DEFAULT_INVENTORY_SETTINGS);
  const [savingSettings, setSavingSettings] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api<StockOverviewResponse>("/api/admin/stock");
      setOverview(data);
      setSettingsDraft(data.settings || DEFAULT_INVENTORY_SETTINGS);
    } catch (err: any) {
      toast.error(err?.message || "Failed to load stock inventory.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMovements = useCallback(async () => {
    setLoadingMovements(true);
    try {
      const params = new URLSearchParams({ limit: "200" });
      if (movementTypeFilter !== "all") params.set("type", movementTypeFilter);
      const data = await api<StockMovement[]>(`/api/admin/stock/movements?${params.toString()}`);
      setMovements(Array.isArray(data) ? data : []);
    } catch (err: any) {
      toast.error(err?.message || "Failed to load stock movement history.");
    } finally {
      setLoadingMovements(false);
    }
  }, [movementTypeFilter]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (tab === "history") loadMovements();
  }, [tab, loadMovements]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return overview.products.filter((p) => {
      if (filter === "low" && !p.is_low_stock) return false;
      if (filter === "out" && !p.is_out_of_stock) return false;
      if (filter === "in" && p.is_out_of_stock) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.sku || "").toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q)
      );
    });
  }, [overview.products, filter, search]);

  const openAdjust = (product: StockProductRow) => {
    setAdjustTarget(product);
    setAdjustDirection("in");
    setAdjustQty("1");
    setAdjustReason("");
  };

  const previewNewQty = useMemo(() => {
    if (!adjustTarget) return 0;
    const n = Math.max(0, Math.round(Number(adjustQty) || 0));
    const cur = Math.max(0, Math.round(adjustTarget.stock_quantity || 0));
    if (adjustDirection === "in") return cur + n;
    if (adjustDirection === "out") return Math.max(0, cur - n);
    return n;
  }, [adjustTarget, adjustDirection, adjustQty]);

  const handleAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    const qtyNum = Math.round(Number(adjustQty));
    if (!Number.isFinite(qtyNum) || qtyNum < 0 || ((adjustDirection === "in" || adjustDirection === "out") && qtyNum <= 0)) {
      toast.error("Enter a valid quantity.");
      return;
    }
    if (adjustReason.trim().length < 3) {
      toast.error("Please enter a short reason for this adjustment.");
      return;
    }
    setSubmittingAdjust(true);
    try {
      await api("/api/admin/stock/adjust", {
        method: "POST",
        body: JSON.stringify({
          product_id: adjustTarget.id,
          direction: adjustDirection,
          quantity: qtyNum,
          reason: adjustReason.trim(),
        }),
      });
      toast.success(`Updated stock for ${adjustTarget.name}.`);
      setAdjustTarget(null);
      await loadOverview();
      if (tab === "history") loadMovements();
    } catch (err: any) {
      toast.error(err?.message || "Could not adjust stock.");
    } finally {
      setSubmittingAdjust(false);
    }
  };

  const openProductHistory = async (product: StockProductRow) => {
    setHistoryTarget(product);
    setLoadingProductHistory(true);
    try {
      const data = await api<StockMovement[]>(
        `/api/admin/stock/movements?product_id=${encodeURIComponent(product.id)}&limit=100`
      );
      setProductHistory(Array.isArray(data) ? data : []);
    } catch (err: any) {
      toast.error(err?.message || "Could not load product movement history.");
      setProductHistory([]);
    } finally {
      setLoadingProductHistory(false);
    }
  };

  const toggleStatusRule = (field: "deduct_on_statuses" | "restore_on_statuses", status: string) => {
    setSettingsDraft((prev) => {
      const exists = prev[field].includes(status);
      const next = exists ? prev[field].filter((s) => s !== status) : [...prev[field], status];
      return { ...prev, [field]: next };
    });
  };

  const saveSettings = async () => {
    setSavingSettings(true);
    try {
      const saved = await api<InventorySettings>("/api/admin/stock/settings", {
        method: "PUT",
        body: JSON.stringify(settingsDraft),
      });
      setOverview((prev) => ({ ...prev, settings: saved }));
      setSettingsOpen(false);
      toast.success("Inventory rules saved.");
      await loadOverview();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save inventory settings.");
    } finally {
      setSavingSettings(false);
    }
  };

  const exportHistoryCsv = () => {
    const header = ["Date", "Product", "Movement Type", "Change", "Previous", "New", "Reason", "Reference", "Actor"];
    const rows = movements.map((m) => [
      parseCsvCell(new Date(m.created_at).toLocaleString()),
      parseCsvCell(m.product_name || m.product_id),
      parseCsvCell(MOVEMENT_TYPE_LABELS[m.movement_type as StockMovementType] || m.movement_type),
      parseCsvCell(m.change_qty > 0 ? `+${m.change_qty}` : m.change_qty),
      parseCsvCell(m.previous_qty),
      parseCsvCell(m.new_qty),
      parseCsvCell(m.reason),
      parseCsvCell(m.reference_id || ""),
      parseCsvCell(m.actor_name || m.actor_email || "System"),
    ]);
    const csv = [header.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `prime-cart-stock-movements-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const threshold = overview.settings.low_stock_threshold;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display font-bold text-2xl text-foreground">Stock Management</h1>
          <p className="text-sm text-muted-foreground">
            Monitor product stock, track sold units, record manual adjustments, and review inventory movements.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {canManageSettings && (
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 whitespace-nowrap"
              onClick={() => {
                setSettingsDraft(overview.settings);
                setSettingsOpen(true);
              }}
            >
              <Settings2 className="h-4 w-4" /> Threshold Rules
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 whitespace-nowrap"
            onClick={() => {
              loadOverview();
              if (tab === "history") loadMovements();
            }}
          >
            <RefreshCw className="h-4 w-4" /> Refresh
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <button
          type="button"
          onClick={() => {
            setTab("inventory");
            setFilter("all");
          }}
          className="text-left"
        >
          <Card className="p-4 border-border hover:border-primary/40 transition-colors">
            <p className="text-xs font-medium text-muted-foreground">Total Products</p>
            <p className="text-2xl font-bold text-foreground tabular-nums mt-1">
              {loading ? "—" : overview.summary.total_products.toLocaleString()}
            </p>
          </Card>
        </button>
        <button
          type="button"
          onClick={() => {
            setTab("inventory");
            setFilter("in");
          }}
          className="text-left"
        >
          <Card className="p-4 border-border hover:border-primary/40 transition-colors">
            <p className="text-xs font-medium text-muted-foreground">Units in Stock</p>
            <p className="text-2xl font-bold text-foreground tabular-nums mt-1">
              {loading ? "—" : overview.summary.total_units.toLocaleString()}
            </p>
          </Card>
        </button>
        <Card className="p-4 border-border">
          <p className="text-xs font-medium text-muted-foreground">Units Sold</p>
          <p className="text-2xl font-bold text-foreground tabular-nums mt-1">
            {loading ? "—" : overview.summary.total_units_sold.toLocaleString()}
          </p>
        </Card>
        <button
          type="button"
          onClick={() => {
            setTab("inventory");
            setFilter("low");
          }}
          className="text-left"
        >
          <Card
            className={`p-4 border-border transition-colors ${
              overview.summary.low_stock_count > 0 ? "border-amber-500/40 hover:border-amber-500" : "hover:border-primary/40"
            }`}
          >
            <p className="text-xs font-medium text-muted-foreground">Low Stock (&lt; {threshold})</p>
            <p className={`text-2xl font-bold tabular-nums mt-1 ${overview.summary.low_stock_count > 0 ? "text-amber-600 dark:text-amber-400" : "text-foreground"}`}>
              {loading ? "—" : overview.summary.low_stock_count.toLocaleString()}
            </p>
          </Card>
        </button>
        <button
          type="button"
          onClick={() => {
            setTab("inventory");
            setFilter("out");
          }}
          className="text-left col-span-2 lg:col-span-1"
        >
          <Card
            className={`p-4 border-border transition-colors ${
              overview.summary.out_of_stock_count > 0 ? "border-destructive/40 hover:border-destructive" : "hover:border-primary/40"
            }`}
          >
            <p className="text-xs font-medium text-muted-foreground">Out of Stock</p>
            <p className={`text-2xl font-bold tabular-nums mt-1 ${overview.summary.out_of_stock_count > 0 ? "text-destructive" : "text-foreground"}`}>
              {loading ? "—" : overview.summary.out_of_stock_count.toLocaleString()}
            </p>
          </Card>
        </button>
      </div>

      {/* View Switcher & Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-muted rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setTab("inventory")}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === "inventory" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Current Inventory
          </button>
          <button
            type="button"
            onClick={() => setTab("history")}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === "history" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Movement History
          </button>
        </div>

        {tab === "inventory" ? (
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-muted rounded-lg">
              {(
                [
                  ["all", "All"],
                  ["low", "Low Stock"],
                  ["out", "Out of Stock"],
                  ["in", "In Stock"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    filter === key ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search product or SKU..."
                className="pl-8 h-9 text-xs"
              />
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={movementTypeFilter}
              onChange={(e) => setMovementTypeFilter(e.target.value)}
              className="h-9 rounded-md border border-input bg-background px-3 text-xs text-foreground"
            >
              <option value="all">All Movements</option>
              <option value="manual_in">Manual Stock In</option>
              <option value="manual_out">Manual Stock Out</option>
              <option value="order_confirmed">Order Confirmed</option>
              <option value="order_cancelled">Order Cancelled (Restored)</option>
              <option value="order_returned">Order Returned (Restored)</option>
              <option value="product_created">Initial Stock</option>
              <option value="product_updated">Catalog Update</option>
            </select>
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 h-9 text-xs whitespace-nowrap"
              onClick={exportHistoryCsv}
              disabled={movements.length === 0}
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </Button>
          </div>
        )}
      </div>

      {/* Main Data Surface */}
      <Card className="border-border overflow-hidden">
        {tab === "inventory" ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th className="text-left py-3 px-4 font-medium">Product</th>
                  <th className="text-right py-3 px-4 font-medium">Current Stock</th>
                  <th className="text-right py-3 px-4 font-medium">Units Sold</th>
                  <th className="text-left py-3 px-4 font-medium">Status</th>
                  <th className="text-right py-3 px-4 font-medium">Movements</th>
                  <th className="text-right py-3 px-4 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <tr key={i}>
                      <td colSpan={6} className="py-3.5 px-4">
                        <div className="h-5 w-full rounded bg-muted animate-pulse" />
                      </td>
                    </tr>
                  ))
                ) : filteredProducts.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 px-4 text-center text-sm text-muted-foreground">
                      No products match the selected stock filter.
                    </td>
                  </tr>
                ) : (
                  filteredProducts.map((p) => (
                    <tr key={p.id} className="hover:bg-muted/30 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3 min-w-[220px]">
                          <div className="h-9 w-9 rounded-lg bg-muted overflow-hidden shrink-0 flex items-center justify-center">
                            {p.images?.[0] ? (
                              <img
                                src={p.images[0]}
                                alt={p.name}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <Boxes className="h-4 w-4 text-muted-foreground" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="font-medium text-foreground truncate max-w-[300px]">{p.name}</p>
                            <p className="text-xs text-muted-foreground truncate">
                              {p.sku || "No SKU"} · ৳{Number(p.price || 0).toLocaleString()}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-semibold tabular-nums text-foreground">
                        {p.stock_quantity.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-muted-foreground">
                        {p.sold_units.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {p.is_out_of_stock ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-destructive">
                            <XCircle className="h-3.5 w-3.5" /> Out of Stock
                          </span>
                        ) : p.is_low_stock ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400">
                            <AlertTriangle className="h-3.5 w-3.5" /> Low Stock
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Healthy
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-muted-foreground">
                        {p.movement_count}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 text-xs gap-1"
                            onClick={() => openProductHistory(p)}
                          >
                            <History className="h-3.5 w-3.5" /> History
                          </Button>
                          {canEdit && (
                            <Button
                              size="sm"
                              className="h-8 text-xs gap-1"
                              onClick={() => openAdjust(p)}
                            >
                              <SlidersHorizontal className="h-3.5 w-3.5" /> Adjust
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th className="text-left py-3 px-4 font-medium">Date</th>
                  <th className="text-left py-3 px-4 font-medium">Product</th>
                  <th className="text-left py-3 px-4 font-medium">Type</th>
                  <th className="text-right py-3 px-4 font-medium">Change</th>
                  <th className="text-right py-3 px-4 font-medium">Balance</th>
                  <th className="text-left py-3 px-4 font-medium">Reason &amp; Actor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loadingMovements ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <tr key={i}>
                      <td colSpan={6} className="py-3.5 px-4">
                        <div className="h-5 w-full rounded bg-muted animate-pulse" />
                      </td>
                    </tr>
                  ))
                ) : movements.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 px-4 text-center text-sm text-muted-foreground">
                      No stock movements recorded yet. Manual adjustments and order transitions will appear here automatically.
                    </td>
                  </tr>
                ) : (
                  movements.map((m) => {
                    const isPositive = m.change_qty >= 0;
                    return (
                      <tr key={m.id} className="hover:bg-muted/30 transition-colors">
                        <td className="py-3 px-4 text-xs text-muted-foreground whitespace-nowrap tabular-nums">
                          {new Date(m.created_at).toLocaleString()}
                        </td>
                        <td className="py-3 px-4 font-medium text-foreground max-w-[220px] truncate">
                          {m.product_name || m.product_id}
                        </td>
                        <td className="py-3 px-4 text-xs text-muted-foreground whitespace-nowrap">
                          {MOVEMENT_TYPE_LABELS[m.movement_type as StockMovementType] || m.movement_type}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap tabular-nums">
                          <span
                            className={`inline-flex items-center justify-end gap-0.5 text-xs font-semibold ${
                              isPositive ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"
                            }`}
                          >
                            {isPositive ? (
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            ) : (
                              <ArrowDownRight className="h-3.5 w-3.5" />
                            )}
                            {isPositive ? `+${m.change_qty}` : m.change_qty}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                          {m.previous_qty} → <span className="font-semibold text-foreground">{m.new_qty}</span>
                        </td>
                        <td className="py-3 px-4 text-xs text-muted-foreground max-w-[300px]">
                          <p className="text-foreground truncate">{m.reason}</p>
                          <p className="text-[11px] text-muted-foreground truncate">
                            {m.actor_name || m.actor_email || "System"}
                            {m.reference_id ? ` · Ref: ${m.reference_id}` : ""}
                          </p>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Manual Stock Adjustment Dialog */}
      <Dialog open={Boolean(adjustTarget)} onOpenChange={(open) => !open && setAdjustTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Adjust Stock</DialogTitle>
          </DialogHeader>
          {adjustTarget && (
            <form onSubmit={handleAdjustSubmit} className="space-y-4">
              <div className="text-sm">
                <p className="font-semibold text-foreground">{adjustTarget.name}</p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  Current stock: {adjustTarget.stock_quantity} · Sold: {adjustTarget.sold_units}
                </p>
              </div>

              <div className="flex items-center gap-1 p-1 bg-muted rounded-lg">
                {(
                  [
                    ["in", "Stock In (+)"],
                    ["out", "Stock Out (-)"],
                    ["set", "Set Exact"],
                  ] as const
                ).map(([dir, label]) => (
                  <button
                    key={dir}
                    type="button"
                    onClick={() => setAdjustDirection(dir)}
                    className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                      adjustDirection === dir ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="space-y-1.5">
                <Label>{adjustDirection === "set" ? "New Quantity" : "Quantity"}</Label>
                <Input
                  type="number"
                  min={adjustDirection === "set" ? 0 : 1}
                  value={adjustQty}
                  onChange={(e) => setAdjustQty(e.target.value)}
                  className="tabular-nums"
                  required
                />
                <p className="text-xs text-muted-foreground tabular-nums">
                  Resulting stock: {adjustTarget.stock_quantity} →{" "}
                  <span className="font-semibold text-foreground">{previewNewQty}</span>
                </p>
              </div>

              <div className="space-y-1.5">
                <Label>Reason (required)</Label>
                <Textarea
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  placeholder="e.g., Supplier restock batch #42, damaged unit write-off, physical count correction..."
                  rows={3}
                  required
                />
              </div>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setAdjustTarget(null)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={submittingAdjust}>
                  {submittingAdjust ? "Saving..." : "Apply Adjustment"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Per-Product Movement History Dialog */}
      <Dialog open={Boolean(historyTarget)} onOpenChange={(open) => !open && setHistoryTarget(null)}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Stock History — {historyTarget?.name}</DialogTitle>
          </DialogHeader>
          {loadingProductHistory ? (
            <div className="space-y-2 py-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-10 rounded bg-muted animate-pulse" />
              ))}
            </div>
          ) : productHistory.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No movement history recorded for this product yet.
            </p>
          ) : (
            <div className="divide-y divide-border">
              {productHistory.map((m) => {
                const pos = m.change_qty >= 0;
                return (
                  <div key={m.id} className="py-3 flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground">{m.reason}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {MOVEMENT_TYPE_LABELS[m.movement_type as StockMovementType] || m.movement_type} ·{" "}
                        {m.actor_name || m.actor_email || "System"} · {new Date(m.created_at).toLocaleString()}
                      </p>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <p
                        className={`text-sm font-semibold ${
                          pos ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"
                        }`}
                      >
                        {pos ? `+${m.change_qty}` : m.change_qty}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {m.previous_qty} → {m.new_qty}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Inventory Settings Dialog */}
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Inventory Threshold &amp; Order Rules</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Low Stock Alert Threshold</Label>
              <Input
                type="number"
                min={1}
                max={10000}
                value={settingsDraft.low_stock_threshold}
                onChange={(e) =>
                  setSettingsDraft((prev) => ({
                    ...prev,
                    low_stock_threshold: Math.max(1, Number(e.target.value) || 1),
                  }))
                }
                className="tabular-nums"
              />
              <p className="text-xs text-muted-foreground">
                Products with fewer units than this number are flagged as low stock.
              </p>
            </div>

            <div className="space-y-2">
              <Label>Auto-deduct stock on order status</Label>
              <div className="flex flex-wrap gap-2">
                {ORDER_STATUS_LIST.filter((s) => s !== "cancelled" && s !== "returned").map((status) => {
                  const checked = settingsDraft.deduct_on_statuses.includes(status);
                  return (
                    <button
                      key={status}
                      type="button"
                      onClick={() => toggleStatusRule("deduct_on_statuses", status)}
                      className={`px-3 py-1.5 rounded-md border text-xs font-medium capitalize transition-colors ${
                        checked
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {status}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <Label>Auto-restore stock on order status</Label>
              <div className="flex flex-wrap gap-2">
                {(["cancelled", "returned"] as const).map((status) => {
                  const checked = settingsDraft.restore_on_statuses.includes(status);
                  return (
                    <button
                      key={status}
                      type="button"
                      onClick={() => toggleStatusRule("restore_on_statuses", status)}
                      className={`px-3 py-1.5 rounded-md border text-xs font-medium capitalize transition-colors ${
                        checked
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {status}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSettingsOpen(false)}>
              Cancel
            </Button>
            <Button onClick={saveSettings} disabled={savingSettings}>
              {savingSettings ? "Saving..." : "Save Rules"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminStockManagement;

import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ShoppingCart,
  Package,
  Users,
  Clock,
  ArrowRight,
  TrendingUp,
  TrendingDown,
  Minus,
  AlertTriangle,
  Boxes,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api } from "@/lib/api";

const LOW_STOCK_THRESHOLD = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

interface AdminProductRow {
  id: string;
  name: string;
  slug: string;
  sku?: string | null;
  price: number;
  stock_quantity?: number | null;
  in_stock?: boolean | null;
  images?: string[] | null;
  created_at?: string | null;
}

const AdminDashboard = () => {
  const [data, setData] = useState<{ orders: any[]; productCount: number; customerCount: number }>({
    orders: [],
    productCount: 0,
    customerCount: 0,
  });
  const [products, setProducts] = useState<AdminProductRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [lowStockOpen, setLowStockOpen] = useState(false);

  useEffect(() => {
    Promise.all([
      api<{ orders: any[]; productCount: number; customerCount: number }>("/api/admin/dashboard").catch(() => ({
        orders: [],
        productCount: 0,
        customerCount: 0,
      })),
      api<AdminProductRow[]>("/api/admin/products").catch(() => []),
    ])
      .then(([dash, prods]) => {
        setData(dash);
        setProducts(Array.isArray(prods) ? prods : []);
      })
      .finally(() => setLoading(false));
  }, []);

  const orders = data.orders || [];
  const totalOrders = orders.length;
  const pendingOrders = orders.filter((o) => o.order_status === "pending").length;
  const totalValue = orders
    .filter((o) => o.order_status !== "cancelled")
    .reduce((sum, o) => sum + Number(o.total || 0), 0);

  const productMetrics = useMemo(() => {
    const total = products.length > 0 ? products.length : data.productCount;
    const now = Date.now();
    const last30Start = now - 30 * DAY_MS;
    const prev30Start = now - 60 * DAY_MS;

    let addedLast30 = 0;
    let addedPrev30 = 0;
    for (const p of products) {
      if (!p.created_at) continue;
      const ts = new Date(p.created_at).getTime();
      if (!Number.isFinite(ts)) continue;
      if (ts >= last30Start) addedLast30++;
      else if (ts >= prev30Start && ts < last30Start) addedPrev30++;
    }

    let growthPct = 0;
    if (addedPrev30 > 0) {
      growthPct = Math.round(((addedLast30 - addedPrev30) / addedPrev30) * 100);
    } else if (addedLast30 > 0) {
      growthPct = 100;
    }

    const lowStockList = products
      .filter((p) => {
        const qty = Number(p.stock_quantity ?? 0);
        return qty < LOW_STOCK_THRESHOLD;
      })
      .sort((a, b) => Number(a.stock_quantity ?? 0) - Number(b.stock_quantity ?? 0));

    const outOfStockCount = lowStockList.filter(
      (p) => Number(p.stock_quantity ?? 0) <= 0 || p.in_stock === false
    ).length;

    return {
      total,
      addedLast30,
      addedPrev30,
      growthPct,
      lowStockList,
      outOfStockCount,
    };
  }, [products, data.productCount]);

  const stats = [
    { label: "Total Orders", value: totalOrders.toLocaleString(), icon: ShoppingCart, to: "/admin/orders" },
    { label: "Pending Orders", value: pendingOrders.toLocaleString(), icon: Clock, to: "/admin/orders" },
    { label: "Order Value", value: `৳${totalValue.toLocaleString()}`, icon: Package, to: "/admin/reports" },
    { label: "Customers", value: data.customerCount.toLocaleString(), icon: Users, to: "/admin/customers" },
  ];

  const GrowthIcon =
    productMetrics.growthPct > 0
      ? TrendingUp
      : productMetrics.growthPct < 0
        ? TrendingDown
        : Minus;

  const growthColorClass =
    productMetrics.growthPct > 0
      ? "text-success"
      : productMetrics.growthPct < 0
        ? "text-destructive"
        : "text-muted-foreground";

  const growthLabel = `${productMetrics.growthPct > 0 ? "+" : ""}${productMetrics.growthPct}%`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display font-bold text-2xl text-foreground">Dashboard</h1>
        <p className="text-sm text-muted-foreground">Overview of storefront orders, catalog growth, inventory alerts, and customers.</p>
      </div>

      {/* Store & Order Overview */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((s) => (
          <Link key={s.label} to={s.to} className="block group">
            <Card className="p-5 border-border space-y-2 transition-colors group-hover:border-primary/40">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-xs font-medium">{s.label}</span>
                <s.icon className="h-4 w-4 text-primary" />
              </div>
              <p className="text-2xl font-bold text-foreground tabular-nums">{loading ? "—" : s.value}</p>
            </Card>
          </Link>
        ))}
      </div>

      {/* Dynamic Product & Inventory Statistics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Link to="/admin/products" className="block group">
          <Card className="p-5 border-border space-y-2 h-full transition-colors group-hover:border-primary/40">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-xs font-medium">Total Products</span>
              <Boxes className="h-4 w-4 text-primary" />
            </div>
            <p className="text-2xl font-bold text-foreground tabular-nums">
              {loading ? "—" : productMetrics.total.toLocaleString()}
            </p>
            <p className="text-xs text-muted-foreground flex items-center gap-1 group-hover:text-primary transition-colors">
              Manage catalog <ArrowRight className="h-3 w-3" />
            </p>
          </Card>
        </Link>

        <Card className="p-5 border-border space-y-2">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-medium">Product Growth (30d)</span>
            <GrowthIcon className={`h-4 w-4 ${growthColorClass}`} />
          </div>
          <div className="flex items-baseline gap-2">
            <p className={`text-2xl font-bold tabular-nums ${loading ? "text-foreground" : growthColorClass}`}>
              {loading ? "—" : growthLabel}
            </p>
          </div>
          <p className="text-xs text-muted-foreground tabular-nums">
            {loading
              ? "Calculating..."
              : `${productMetrics.addedLast30} added last 30d vs ${productMetrics.addedPrev30} prior 30d`}
          </p>
        </Card>

        <button
          type="button"
          onClick={() => setLowStockOpen(true)}
          className="text-left block w-full group"
        >
          <Card
            className={`p-5 space-y-2 h-full transition-colors ${
              !loading && productMetrics.lowStockList.length > 0
                ? "border-warning/60 bg-warning/5 group-hover:border-warning"
                : "border-border group-hover:border-primary/40"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                Low Stock Alert (&lt; {LOW_STOCK_THRESHOLD})
              </span>
              <AlertTriangle
                className={`h-4 w-4 ${
                  !loading && productMetrics.lowStockList.length > 0
                    ? "text-warning"
                    : "text-muted-foreground"
                }`}
              />
            </div>
            <p
              className={`text-2xl font-bold tabular-nums ${
                !loading && productMetrics.lowStockList.length > 0
                  ? "text-warning"
                  : "text-foreground"
              }`}
            >
              {loading ? "—" : productMetrics.lowStockList.length.toLocaleString()}
            </p>
            <p className="text-xs text-muted-foreground flex items-center justify-between gap-2">
              <span className="tabular-nums">
                {loading
                  ? "Checking inventory..."
                  : productMetrics.lowStockList.length === 0
                    ? "All products adequately stocked"
                    : `${productMetrics.outOfStockCount} out of stock · Click to view`}
              </span>
              <ArrowRight className="h-3 w-3 shrink-0 group-hover:text-foreground transition-colors" />
            </p>
          </Card>
        </button>
      </div>

      {/* Recent Orders */}
      <Card className="border-border overflow-hidden">
        <div className="p-5 border-b border-border flex items-center justify-between">
          <h2 className="font-semibold text-base text-foreground">Recent Orders</h2>
          <Link to="/admin/orders" className="text-xs font-medium text-primary hover:underline inline-flex items-center gap-1">
            View all <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        {orders.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">No orders submitted yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th className="text-left py-3 px-4">Order #</th>
                  <th className="text-left py-3 px-4">Customer</th>
                  <th className="text-left py-3 px-4">Status</th>
                  <th className="text-right py-3 px-4">Total</th>
                  <th className="text-right py-3 px-4">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {orders.slice(0, 8).map((o) => (
                  <tr key={o.id} className="hover:bg-muted/30">
                    <td className="py-3 px-4 font-medium">{o.order_number}</td>
                    <td className="py-3 px-4">{o.shipping_address?.name || o.guest_phone || "Guest"}</td>
                    <td className="py-3 px-4 capitalize text-muted-foreground">{o.order_status}</td>
                    <td className="py-3 px-4 text-right font-semibold">৳{Number(o.total).toLocaleString()}</td>
                    <td className="py-3 px-4 text-right text-muted-foreground">{new Date(o.created_at).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Low Stock Products Modal */}
      <Dialog open={lowStockOpen} onOpenChange={setLowStockOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-warning" />
              Low Stock Products (&lt; {LOW_STOCK_THRESHOLD} units)
            </DialogTitle>
          </DialogHeader>

          {productMetrics.lowStockList.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              No products are currently below {LOW_STOCK_THRESHOLD} units in stock.
            </div>
          ) : (
            <div className="max-h-[420px] overflow-y-auto divide-y divide-border border border-border rounded-xl">
              {productMetrics.lowStockList.map((p) => {
                const qty = Number(p.stock_quantity ?? 0);
                const out = qty <= 0 || p.in_stock === false;
                return (
                  <div key={p.id} className="flex items-center gap-3 p-3 hover:bg-muted/30">
                    <div className="h-11 w-11 rounded-lg bg-muted overflow-hidden shrink-0 flex items-center justify-center">
                      {p.images?.[0] ? (
                        <img
                          src={p.images[0]}
                          alt={p.name}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <Package className="h-5 w-5 text-muted-foreground" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-foreground truncate">{p.name}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {p.sku ? `SKU: ${p.sku} · ` : ""}৳{Number(p.price).toLocaleString()}
                      </p>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold tabular-nums shrink-0 ${
                        out
                          ? "bg-destructive/15 text-destructive"
                          : "bg-warning/15 text-warning"
                      }`}
                    >
                      {out ? "Out of stock (0)" : `${qty} left`}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setLowStockOpen(false)}>
              Close
            </Button>
            <Button asChild size="sm">
              <Link to="/admin/stock-management" onClick={() => setLowStockOpen(false)}>
                Open Stock Management
              </Link>
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminDashboard;

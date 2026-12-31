import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ShoppingCart, Package, Users, Clock, ArrowRight } from "lucide-react";
import { Card } from "@/components/ui/card";
import { api } from "@/lib/api";

const AdminDashboard = () => {
  const [data, setData] = useState<{ orders: any[]; productCount: number; customerCount: number }>({
    orders: [],
    productCount: 0,
    customerCount: 0,
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api<{ orders: any[]; productCount: number; customerCount: number }>("/api/admin/dashboard")
      .then((res) => setData(res))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const orders = data.orders || [];
  const totalOrders = orders.length;
  const pendingOrders = orders.filter((o) => o.order_status === "pending").length;
  const totalValue = orders
    .filter((o) => o.order_status !== "cancelled")
    .reduce((sum, o) => sum + Number(o.total || 0), 0);

  const stats = [
    { label: "Total Orders", value: totalOrders.toLocaleString(), icon: ShoppingCart },
    { label: "Pending Orders", value: pendingOrders.toLocaleString(), icon: Clock },
    { label: "Order Value", value: `৳${totalValue.toLocaleString()}`, icon: Package },
    { label: "Customers", value: data.customerCount.toLocaleString(), icon: Users },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display font-bold text-2xl text-foreground">Dashboard</h1>
        <p className="text-sm text-muted-foreground">Overview of storefront orders, catalog, and customers.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((s) => (
          <Card key={s.label} className="p-5 border-border space-y-2">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-xs font-medium">{s.label}</span>
              <s.icon className="h-4 w-4 text-primary" />
            </div>
            <p className="text-2xl font-bold text-foreground tabular-nums">{loading ? "—" : s.value}</p>
          </Card>
        ))}
      </div>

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
    </div>
  );
};

export default AdminDashboard;

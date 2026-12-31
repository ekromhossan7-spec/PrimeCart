import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Search, Package, Truck } from "lucide-react";
import TopBar from "@/components/store/TopBar";
import Header from "@/components/store/Header";
import Footer from "@/components/store/Footer";
import LiveChat from "@/components/store/LiveChat";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";

const TrackOrder = () => {
  const [params] = useSearchParams();
  const [query, setQuery] = useState(params.get("order") || "");
  const [orders, setOrders] = useState<any[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const search = async (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    setLoading(true);
    setError("");
    try {
      const isOrderNumber = clean.toUpperCase().startsWith("PC-") || clean.toUpperCase().startsWith("BGB-");
      const url = isOrderNumber
        ? `/api/orders/lookup?order=${encodeURIComponent(clean)}`
        : `/api/orders/lookup?phone=${encodeURIComponent(clean)}`;
      const res = await api<any[]>(url);
      setOrders(res);
      if (res.length === 0) setError("No matching orders found.");
    } catch (err) {
      setOrders([]);
      setError(err instanceof Error ? err.message : "No matching orders found.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const initial = params.get("order");
    if (initial) search(initial);
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      <TopBar />
      <Header />
      <main className="flex-1 container mx-auto px-4 py-12 max-w-2xl space-y-8">
        <div className="text-center space-y-2">
          <h1 className="font-display font-bold text-3xl text-foreground">Track Your Order</h1>
          <p className="text-sm text-muted-foreground">Enter your order number (e.g. PC-...) or phone number to check status.</p>
        </div>

        <form onSubmit={(e) => { e.preventDefault(); search(query); }} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Order number or phone number" className="pl-9" />
          </div>
          <Button type="submit" disabled={loading}>{loading ? "Searching..." : "Track"}</Button>
        </form>

        {error && <div className="border border-border rounded-xl p-6 text-center text-sm text-muted-foreground bg-card">{error}</div>}

        <div className="space-y-4">
          {orders.map((o) => (
            <div key={o.id} className="border border-border rounded-2xl p-6 bg-card space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-foreground tabular-nums">
                  <Package className="h-4 w-4 text-primary" />
                  <span>{o.order_number}</span>
                </div>
                <span className="text-xs font-semibold capitalize px-2.5 py-1 rounded-md bg-secondary text-primary">
                  {o.order_status}
                </span>
              </div>
              <div className="text-sm text-muted-foreground space-y-1">
                <p>Placed on {new Date(o.created_at).toLocaleDateString()}</p>
                <p className="tabular-nums">Total: <span className="font-semibold text-foreground">৳{Number(o.total).toLocaleString()}</span></p>
                {o.tracking_code && (
                  <p className="inline-flex items-center gap-1.5 text-foreground pt-1">
                    <Truck className="h-4 w-4 text-primary" /> Tracking Code: <span className="font-semibold">{o.tracking_code}</span>
                    {o.courier_status ? ` · ${o.courier_status}` : ""}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      </main>
      <Footer />
      <LiveChat />
    </div>
  );
};

export default TrackOrder;

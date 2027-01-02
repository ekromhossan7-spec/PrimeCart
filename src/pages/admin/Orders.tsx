import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Search, Truck, RefreshCw, Printer, Trash2, RotateCcw, PlugZap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FraudBadge, FraudDetail } from "@/components/admin/FraudCheck";
import OrderInvoice from "@/components/admin/OrderInvoice";
import AdminCreateOrder from "@/components/admin/AdminCreateOrder";
import { api } from "@/lib/api";
import { toast } from "sonner";

const STATUS_OPTIONS = ["pending", "confirmed", "processing", "shipped", "delivered", "cancelled", "returned"] as const;

interface ProviderOption {
  id: string;
  name: string;
  is_default?: boolean;
  enabled?: boolean;
}

const AdminOrders = () => {
  const [orders, setOrders] = useState<any[]>([]);
  const [providers, setProviders] = useState<ProviderOption[]>([]);
  const [selectedProviderId, setSelectedProviderId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sourceFilter, setSourceFilter] = useState<"all" | "general_shop" | "landing_page">("all");
  const [showTrash, setShowTrash] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [invoiceOrder, setInvoiceOrder] = useState<any | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [sendingCourier, setSendingCourier] = useState(false);
  const selectAllRef = useRef<HTMLInputElement>(null);

  const fetchOrders = async () => {
    setLoading(true);
    try {
      const [orderData, dsData] = await Promise.all([
        api<any[]>("/api/admin/orders"),
        api<{ providers: ProviderOption[]; env_steadfast_available: boolean }>("/api/admin/delivery-systems").catch(() => ({
          providers: [],
          env_steadfast_available: false,
        })),
      ]);
      setOrders(Array.isArray(orderData) ? orderData : []);

      const activeProviders: ProviderOption[] = (dsData.providers || []).filter((p) => p.enabled !== false);
      if (dsData.env_steadfast_available) {
        activeProviders.push({
          id: "env:steadfast",
          name: "Steadfast Courier (Env)",
          is_default: activeProviders.length === 0,
        });
      }
      setProviders(activeProviders);
      setSelectedProviderId((prev) => {
        if (prev && activeProviders.some((p) => p.id === prev)) return prev;
        const def = activeProviders.find((p) => p.is_default) || activeProviders[0];
        return def ? def.id : "";
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load orders");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOrders();
  }, []);

  const updateStatus = async (id: string, status: string) => {
    try {
      await api(`/api/admin/orders/${id}`, { method: "PATCH", body: JSON.stringify({ order_status: status }) });
      toast.success(`Order updated to ${status}`);
      fetchOrders();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update status");
    }
  };

  const bulkAction = async (action: string, order_status?: string) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    try {
      await api("/api/admin/orders/bulk", { method: "PATCH", body: JSON.stringify({ ids, action, order_status }) });
      setSelectedIds(new Set());
      toast.success("Orders updated");
      fetchOrders();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action failed");
    }
  };

  const sendToCourier = async (ids: string[]) => {
    setSendingCourier(true);
    try {
      const res = await api<{
        sent: number;
        provider_name?: string;
        consignment?: { tracking_code?: string; consignment_id?: string };
      }>("/api/admin/courier/send", {
        method: "POST",
        body: JSON.stringify({
          order_ids: ids,
          provider_id: selectedProviderId || undefined,
        }),
      });
      const label = res.provider_name || "delivery provider";
      toast.success(
        ids.length === 1
          ? `Sent via ${label} (Tracking: ${res.consignment?.tracking_code || res.consignment?.consignment_id || "pending"})`
          : `${res.sent} order(s) sent via ${label}`
      );
      setSelectedIds(new Set());
      fetchOrders();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to dispatch order");
    } finally {
      setSendingCourier(false);
    }
  };

  const syncCourier = async () => {
    setSyncing(true);
    try {
      const res = await api<{ updated: number }>("/api/admin/courier/sync", { method: "POST" });
      toast.success(`Synced ${res.updated} courier status(es)`);
      fetchOrders();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to sync courier status");
    } finally {
      setSyncing(false);
    }
  };

  const filtered = useMemo(() => orders.filter((o) => {
    const isTrashed = Boolean(o.trashed_at);
    if (showTrash !== isTrashed) return false;
    if (statusFilter !== "all" && o.order_status !== statusFilter) return false;
    const oSourceType = o.source_type === "landing_page" || o.landing_page_id ? "landing_page" : "general_shop";
    if (sourceFilter !== "all" && oSourceType !== sourceFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const hay = `${o.order_number} ${o.guest_phone || ""} ${o.shipping_address?.name || ""} ${o.tracking_code || ""} ${o.courier_provider_name || ""} ${o.source_label || ""} ${o.traffic_source || ""} ${o.utm_campaign || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }), [orders, showTrash, statusFilter, sourceFilter, search]);

  const visibleIds = useMemo(() => filtered.map((o) => String(o.id)), [filtered]);

  // Keep selected order IDs strictly scoped to currently visible/filtered results
  useEffect(() => {
    const visibleSet = new Set(visibleIds);
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (visibleSet.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [visibleIds]);

  const selectedVisibleCount = visibleIds.reduce((count, id) => (selectedIds.has(id) ? count + 1 : count), 0);
  const allVisibleSelected = visibleIds.length > 0 && selectedVisibleCount === visibleIds.length;
  const someVisibleSelected = selectedVisibleCount > 0 && selectedVisibleCount < visibleIds.length;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected, visibleIds.length]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of visibleIds) next.delete(id);
        return next;
      });
    } else {
      setSelectedIds(new Set(visibleIds));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display font-bold text-2xl text-foreground">Orders</h1>
          <p className="text-sm text-muted-foreground">Manage fulfillment, invoices, and multi-provider courier dispatch.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={syncCourier} disabled={syncing} className="gap-1.5 bg-card">
            <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} /> Sync Courier
          </Button>
          <Button variant="outline" size="sm" onClick={() => { setShowTrash((v) => !v); setSelectedIds(new Set()); }} className="gap-1.5 bg-card">
            {showTrash ? <RotateCcw className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}
            {showTrash ? "View Active" : "Trash"}
          </Button>
          <Button size="sm" onClick={() => setCreateOpen(true)} className="gap-1.5">
            <Plus className="h-4 w-4" /> Create Order
          </Button>
        </div>
      </div>

      <Card className="p-4 border-border flex flex-wrap gap-3 items-center bg-card">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search order #, name, phone, tracking, provider..." className="pl-9" />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="all">All Statuses</option>
          {STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>
          ))}
        </select>

        <select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value as "all" | "general_shop" | "landing_page")}
          aria-label="Filter by order source"
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="all">All Sources</option>
          <option value="general_shop">General Shop</option>
          <option value="landing_page">Landing Pages</option>
        </select>

        {providers.length > 0 ? (
          <div className="flex items-center gap-2">
            <Truck className="h-4 w-4 text-primary shrink-0" />
            <select
              value={selectedProviderId}
              onChange={(e) => setSelectedProviderId(e.target.value)}
              aria-label="Active dispatch provider"
              className="h-10 rounded-md border border-input bg-background px-3 text-sm"
            >
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}{p.is_default ? " (Default)" : ""}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <Button asChild variant="outline" size="sm" className="h-10 gap-1.5 text-xs">
            <Link to="/admin/delivery-systems">
              <PlugZap className="h-3.5 w-3.5 text-primary" /> Configure Delivery System
            </Link>
          </Button>
        )}

        {selectedIds.size > 0 && (
          <div className="flex flex-wrap gap-2 items-center w-full pt-2 border-t border-border">
            <span className="text-xs font-medium text-muted-foreground">{selectedIds.size} selected</span>
            {!showTrash ? (
              <>
                <Button size="sm" variant="outline" onClick={() => sendToCourier(Array.from(selectedIds))} disabled={sendingCourier || providers.length === 0} className="gap-1">
                  <Truck className="h-3.5 w-3.5 text-primary" /> Send to Delivery Provider
                </Button>
                <Button size="sm" variant="outline" onClick={() => bulkAction("status", "confirmed")}>Mark Confirmed</Button>
                <Button size="sm" variant="destructive" onClick={() => bulkAction("trash")}>Trash</Button>
              </>
            ) : (
              <>
                <Button size="sm" variant="outline" onClick={() => bulkAction("restore")}>Restore</Button>
                <Button size="sm" variant="destructive" onClick={() => bulkAction("delete")}>Delete Permanently</Button>
              </>
            )}
          </div>
        )}
      </Card>

      <Card className="border-border overflow-hidden bg-card">
        {loading ? (
          <div className="p-10 text-center text-sm text-muted-foreground">Loading orders...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">No orders found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th className="py-3 px-3 w-10">
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAll}
                      disabled={visibleIds.length === 0}
                      aria-label={allVisibleSelected ? "Deselect all visible orders" : "Select all visible orders"}
                      title={allVisibleSelected ? "Deselect all visible orders" : `Select all ${visibleIds.length} visible order(s)`}
                      className="h-4 w-4 accent-primary cursor-pointer rounded align-middle"
                    />
                  </th>
                  <th className="text-left py-3 px-3">Order</th>
                  <th className="text-left py-3 px-3">Customer</th>
                  <th className="text-left py-3 px-3">Risk</th>
                  <th className="text-left py-3 px-3">Order Status</th>
                  <th className="text-left py-3 px-3">Delivery Provider</th>
                  <th className="text-right py-3 px-3">Total</th>
                  <th className="text-right py-3 px-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {filtered.map((o) => (
                  <tr key={o.id} className={`align-top transition-colors ${selectedIds.has(o.id) ? "bg-primary/5 hover:bg-primary/10" : "hover:bg-muted/30"}`}>
                    <td className="py-3 px-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(o.id)}
                        onChange={() => toggleSelect(o.id)}
                        aria-label={`Select order ${o.order_number}`}
                        className="h-4 w-4 accent-primary cursor-pointer rounded align-middle"
                      />
                    </td>
                    <td className="py-3 px-3">
                      <p className="font-semibold">{o.order_number}</p>
                      <p className="text-xs text-muted-foreground">{new Date(o.created_at).toLocaleDateString()}</p>
                      <span
                        className={`mt-1 inline-flex max-w-[190px] truncate rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          o.source_type === "landing_page" || o.landing_page_id
                            ? "bg-primary/10 text-primary"
                            : "bg-muted text-muted-foreground"
                        }`}
                        title={o.source_label || "General Shop"}
                      >
                        {o.source_label || "General Shop"}
                      </span>
                      {(o.traffic_source || o.utm_campaign) && (
                        <p className="text-[10px] text-muted-foreground mt-0.5 truncate max-w-[190px]">
                          {[o.traffic_source, o.utm_campaign].filter(Boolean).join(" · ")}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <p className="font-medium">{o.shipping_address?.name || "Guest"}</p>
                      <p className="text-xs text-muted-foreground">{o.guest_phone || o.shipping_address?.phone}</p>
                    </td>
                    <td className="py-3 px-3">
                      <FraudBadge order={o} allOrders={orders} />
                      <FraudDetail order={o} allOrders={orders} />
                    </td>
                    <td className="py-3 px-3">
                      <select
                        value={o.order_status}
                        onChange={(e) => updateStatus(o.id, e.target.value)}
                        className="h-8 rounded border border-input bg-background px-2 text-xs capitalize"
                      >
                        {STATUS_OPTIONS.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-3 text-xs">
                      {o.tracking_code || o.consignment_id ? (
                        <div className="space-y-0.5">
                          {o.courier_provider_name && (
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-primary">
                              {o.courier_provider_name}
                            </p>
                          )}
                          <p className="font-semibold">{o.tracking_code || o.consignment_id}</p>
                          <p className="text-muted-foreground capitalize">{o.courier_status || "dispatched"}</p>
                        </div>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs gap-1"
                          disabled={sendingCourier || providers.length === 0}
                          onClick={() => sendToCourier([o.id])}
                        >
                          <Truck className="h-3 w-3 text-primary" /> Dispatch
                        </Button>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-semibold">৳{Number(o.total).toLocaleString()}</td>
                    <td className="py-3 px-3 text-right">
                      <div className="inline-flex gap-1">
                        <Button size="icon" variant="ghost" className="h-8 w-8 hover:text-primary" onClick={() => setInvoiceOrder(o)} title="View / Print Invoice" aria-label="View and print invoice">
                          <Printer className="h-4 w-4" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Dialog open={Boolean(invoiceOrder)} onOpenChange={(open) => { if (!open) setInvoiceOrder(null); }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Order Invoice</DialogTitle></DialogHeader>
          {invoiceOrder && <OrderInvoice order={invoiceOrder} />}
        </DialogContent>
      </Dialog>

      <AdminCreateOrder open={createOpen} onOpenChange={setCreateOpen} onCreated={fetchOrders} />
    </div>
  );
};

export default AdminOrders;

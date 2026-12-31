import { useEffect, useMemo, useState } from "react";
import { RefreshCw, Eye, ArrowRightCircle, Trash2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { toast } from "sonner";

type TabFilter = "abandoned" | "recovered" | "all";

function countFilledFields(r: any): number {
  const fields = [r.name, r.phone, r.email, r.address, r.city];
  return fields.filter((v) => String(v || "").trim().length > 0).length;
}

const AdminIncompleteOrders = () => {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<TabFilter>("abandoned");
  const [selected, setSelected] = useState<any | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const data = await api<any[]>("/api/admin/abandoned-checkouts");
      setRows(Array.isArray(data) ? data : []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load incomplete orders");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const convert = async (id: string) => {
    try {
      const res = await api<{ order_number: string }>(`/api/admin/abandoned-checkouts/${id}/convert`, { method: "POST" });
      toast.success(`Converted to order ${res.order_number}`);
      setSelected(null);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to convert order");
    }
  };

  const remove = async (id: string) => {
    try {
      await api(`/api/admin/abandoned-checkouts/${id}`, { method: "DELETE" });
      toast.success("Incomplete order removed");
      setSelected(null);
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to remove");
    }
  };

  const stats = useMemo(() => {
    const abandonedRows = rows.filter((r) => r.status !== "recovered");
    const withContact = abandonedRows.filter((r) => Boolean(String(r.phone || r.email || "").trim()));
    const potentialValue = abandonedRows.reduce((s, r) => s + Number(r.total || 0), 0);
    return {
      abandonedCount: abandonedRows.length,
      withContactCount: withContact.length,
      potentialValue,
    };
  }, [rows]);

  const visible = useMemo(() => {
    if (filter === "abandoned") return rows.filter((r) => r.status !== "recovered");
    if (filter === "recovered") return rows.filter((r) => r.status === "recovered");
    return rows;
  }, [rows, filter]);

  return (
    <div className="space-y-5">
      {/* Header matching reference */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display font-bold text-2xl sm:text-3xl text-foreground">Incomplete Orders</h1>
          <p className="text-sm text-muted-foreground">Track &amp; recover abandoned checkouts</p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading} className="gap-2 bg-card">
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {/* 3 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 tabular-nums">
        <Card className="p-5 border-border bg-card shadow-xs">
          <p className="text-xs font-medium text-muted-foreground">Abandoned</p>
          <p className="text-2xl sm:text-3xl font-bold text-foreground mt-1">{loading ? "—" : stats.abandonedCount}</p>
        </Card>
        <Card className="p-5 border-border bg-card shadow-xs">
          <p className="text-xs font-medium text-muted-foreground">With Contact Info</p>
          <p className="text-2xl sm:text-3xl font-bold text-foreground mt-1">{loading ? "—" : stats.withContactCount}</p>
        </Card>
        <Card className="p-5 border-border bg-card shadow-xs">
          <p className="text-xs font-medium text-muted-foreground">Potential Value</p>
          <p className="text-2xl sm:text-3xl font-bold text-foreground mt-1">
            {loading ? "—" : `৳${stats.potentialValue.toLocaleString()}`}
          </p>
        </Card>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {([
          { id: "abandoned", label: "Abandoned" },
          { id: "recovered", label: "Recovered" },
          { id: "all", label: "All" },
        ] as const).map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors border ${
                active
                  ? "bg-primary text-primary-foreground border-primary shadow-xs"
                  : "bg-card text-foreground border-border hover:border-primary/50"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Table Card */}
      <Card className="border-border overflow-hidden bg-card shadow-xs">
        {loading ? (
          <div className="p-12 text-center text-sm text-muted-foreground">Loading incomplete orders...</div>
        ) : visible.length === 0 ? (
          <div className="p-12 text-center text-sm text-muted-foreground">
            No {filter === "all" ? "" : `${filter} `}incomplete orders recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 border-b border-border text-xs font-semibold text-muted-foreground">
                <tr>
                  <th className="text-left py-3.5 px-5">Contact</th>
                  <th className="text-left py-3.5 px-4">Items</th>
                  <th className="text-left py-3.5 px-4">Value</th>
                  <th className="text-left py-3.5 px-4">Progress</th>
                  <th className="text-left py-3.5 px-4">Status</th>
                  <th className="text-left py-3.5 px-4">Last Activity</th>
                  <th className="text-right py-3.5 px-5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {visible.map((r) => {
                  const filled = countFilledFields(r);
                  const isRecovered = r.status === "recovered";
                  const itemCount = Array.isArray(r.items) ? r.items.length : 0;
                  const ts = r.updated_at || r.created_at;
                  return (
                    <tr key={r.id} className="hover:bg-muted/30 transition-colors">
                      <td className="py-4 px-5 align-middle">
                        <p className="font-semibold text-foreground">{r.name || "Unknown"}</p>
                        {r.phone && <p className="text-xs text-muted-foreground">{r.phone}</p>}
                        {r.email && <p className="text-xs text-muted-foreground truncate max-w-[210px]">{r.email}</p>}
                        {!r.phone && !r.email && <p className="text-xs text-muted-foreground">No contact</p>}
                      </td>

                      <td className="py-4 px-4 text-sm text-foreground whitespace-nowrap">
                        {itemCount} items
                      </td>

                      <td className="py-4 px-4 font-semibold text-foreground whitespace-nowrap">
                        ৳{Number(r.total || 0).toLocaleString()}
                      </td>

                      <td className="py-4 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-1 mb-1">
                          {Array.from({ length: 5 }).map((_, i) => (
                            <span
                              key={i}
                              className={`h-2 w-2 rounded-full ${i < filled ? "bg-emerald-500" : "bg-stone-200"}`}
                            />
                          ))}
                        </div>
                        <p className="text-xs text-muted-foreground">{filled}/5 fields</p>
                      </td>

                      <td className="py-4 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold ${
                            isRecovered
                              ? "bg-emerald-500 text-white"
                              : "bg-rose-500 text-white"
                          }`}
                        >
                          {isRecovered ? "Recovered" : "Abandoned"}
                        </span>
                      </td>

                      <td className="py-4 px-4 text-xs text-muted-foreground whitespace-nowrap">
                        {ts ? new Date(ts).toLocaleString() : "—"}
                      </td>

                      <td className="py-4 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8 text-foreground hover:bg-muted"
                            onClick={() => setSelected(r)}
                            title="View Details"
                            aria-label="View details"
                          >
                            <Eye className="h-4 w-4" />
                          </Button>
                          {!isRecovered && (
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8 text-emerald-600 hover:bg-emerald-50 hover:text-emerald-700"
                              onClick={() => convert(r.id)}
                              title="Convert to Order"
                              aria-label="Convert to order"
                            >
                              <ArrowRightCircle className="h-4 w-4" />
                            </Button>
                          )}
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8 text-rose-500 hover:bg-rose-50 hover:text-rose-600"
                            onClick={() => remove(r.id)}
                            title="Delete"
                            aria-label="Delete"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Details Modal */}
      <Dialog open={Boolean(selected)} onOpenChange={(open) => { if (!open) setSelected(null); }}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Incomplete Order Details</DialogTitle>
          </DialogHeader>
          {selected && (
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-3 bg-muted/40 rounded-lg p-3.5">
                <div>
                  <p className="text-xs text-muted-foreground">Name</p>
                  <p className="font-semibold">{selected.name || "—"}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Phone</p>
                  <p className="font-semibold">{selected.phone || "—"}</p>
                </div>
                <div className="col-span-2">
                  <p className="text-xs text-muted-foreground">Address</p>
                  <p className="font-medium">{selected.address || "—"}{selected.city ? `, ${selected.city}` : ""}</p>
                </div>
                {selected.notes && (
                  <div className="col-span-2">
                    <p className="text-xs text-muted-foreground">Note</p>
                    <p>{selected.notes}</p>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <p className="font-semibold text-xs uppercase tracking-wider text-muted-foreground">Cart Items</p>
                {(Array.isArray(selected.items) ? selected.items : []).map((it: any, i: number) => (
                  <div key={i} className="flex items-center justify-between gap-3 border border-border rounded-lg p-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {it.image && <img src={it.image} alt={it.name} referrerPolicy="no-referrer" className="h-10 w-10 rounded object-cover shrink-0" />}
                      <div className="min-w-0">
                        <p className="font-medium truncate">{it.name}</p>
                        <p className="text-xs text-muted-foreground">
                          Qty {it.quantity}{it.size ? ` · Size ${it.size}` : ""}{it.color ? ` · ${it.color}` : ""}
                        </p>
                      </div>
                    </div>
                    <span className="font-semibold tabular-nums shrink-0">
                      ৳{(Number(it.price || 0) * Number(it.quantity || 1)).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex justify-between font-bold text-base border-t border-border pt-3 tabular-nums">
                <span>Total Value</span>
                <span className="text-primary">৳{Number(selected.total || 0).toLocaleString()}</span>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                {selected.status !== "recovered" && (
                  <Button onClick={() => convert(selected.id)} className="gap-1.5 bg-primary hover:bg-accent text-primary-foreground">
                    <ArrowRightCircle className="h-4 w-4" /> Convert to Order
                  </Button>
                )}
                <Button variant="outline" className="text-destructive" onClick={() => remove(selected.id)}>
                  Delete
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminIncompleteOrders;

import { useCallback, useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  History,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { toast } from "sonner";
import {
  AUDIT_MODULE_LABELS,
  parseCsvCell,
  type AuditLogEntry,
} from "@/lib/inventory";

interface AuditLogsResponse {
  total: number;
  items: AuditLogEntry[];
  modules: string[];
  actors: Array<{ id: string; name: string | null; email: string | null }>;
}

const PAGE_SIZE = 50;

function formatActionLabel(action: string): string {
  return action
    .replace(/[._]/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

const AdminAuditLogs = () => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<AuditLogsResponse>({
    total: 0,
    items: [],
    modules: [],
    actors: [],
  });

  const [moduleFilter, setModuleFilter] = useState("all");
  const [actorFilter, setActorFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(0);

  const [selected, setSelected] = useState<AuditLogEntry | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        limit: String(PAGE_SIZE),
        offset: String(page * PAGE_SIZE),
      });
      if (moduleFilter !== "all") params.set("module", moduleFilter);
      if (actorFilter !== "all") params.set("actor", actorFilter);
      if (search.trim()) params.set("search", search.trim());
      if (fromDate) params.set("from", fromDate);
      if (toDate) params.set("to", toDate);

      const res = await api<AuditLogsResponse>(`/api/admin/audit-logs?${params.toString()}`);
      setData(res);
    } catch (err: any) {
      setError(err?.message || "Failed to load audit logs.");
      toast.error(err?.message || "Failed to load audit logs.");
    } finally {
      setLoading(false);
    }
  }, [moduleFilter, actorFilter, search, fromDate, toDate, page]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const resetFilters = () => {
    setModuleFilter("all");
    setActorFilter("all");
    setSearch("");
    setFromDate("");
    setToDate("");
    setPage(0);
  };

  const hasFilters =
    moduleFilter !== "all" || actorFilter !== "all" || search.trim() !== "" || fromDate !== "" || toDate !== "";

  const totalPages = Math.max(1, Math.ceil(data.total / PAGE_SIZE));
  const rangeStart = data.total === 0 ? 0 : page * PAGE_SIZE + 1;
  const rangeEnd = Math.min(data.total, (page + 1) * PAGE_SIZE);

  const exportCsv = () => {
    const header = ["Timestamp", "Actor", "Email", "Module", "Action", "Target", "Details", "IP Address"];
    const rows = data.items.map((item) => [
      parseCsvCell(new Date(item.created_at).toLocaleString()),
      parseCsvCell(item.actor_name || ""),
      parseCsvCell(item.actor_email || ""),
      parseCsvCell(AUDIT_MODULE_LABELS[item.module] || item.module),
      parseCsvCell(formatActionLabel(item.action)),
      parseCsvCell(item.entity_label || item.entity_id || ""),
      parseCsvCell(JSON.stringify(item.details || {})),
      parseCsvCell(item.ip_address || ""),
    ]);
    const csv = [header.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `prime-cart-audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display font-bold text-2xl text-foreground">Audit Log</h1>
          <p className="text-sm text-muted-foreground">
            Live chronological record of administrative changes across products, stock, orders, roles, and settings.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 whitespace-nowrap"
            onClick={exportCsv}
            disabled={data.items.length === 0}
          >
            <Download className="h-4 w-4" /> Export CSV
          </Button>
          <Button variant="outline" size="sm" className="gap-1.5 whitespace-nowrap" onClick={loadLogs}>
            <RefreshCw className="h-4 w-4" /> Refresh
          </Button>
        </div>
      </div>

      {/* Filter Bar */}
      <Card className="p-4 border-border">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="relative lg:col-span-2">
            <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
              placeholder="Search action, target, or staff..."
              className="pl-8 h-9 text-xs"
            />
          </div>

          <select
            value={moduleFilter}
            onChange={(e) => {
              setModuleFilter(e.target.value);
              setPage(0);
            }}
            className="h-9 rounded-md border border-input bg-background px-3 text-xs text-foreground"
          >
            <option value="all">All Modules</option>
            {data.modules.map((m) => (
              <option key={m} value={m}>
                {AUDIT_MODULE_LABELS[m] || m}
              </option>
            ))}
          </select>

          <select
            value={actorFilter}
            onChange={(e) => {
              setActorFilter(e.target.value);
              setPage(0);
            }}
            className="h-9 rounded-md border border-input bg-background px-3 text-xs text-foreground"
          >
            <option value="all">All Users</option>
            {data.actors.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name || a.email || a.id}
              </option>
            ))}
          </select>

          <Input
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(0);
            }}
            className="h-9 text-xs"
            aria-label="From date"
          />

          <div className="flex items-center gap-2">
            <Input
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(0);
              }}
              className="h-9 text-xs flex-1 min-w-0"
              aria-label="To date"
            />
            {hasFilters && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-9 w-9 shrink-0"
                onClick={resetFilters}
                title="Clear filters"
              >
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* Audit Table */}
      <Card className="border-border overflow-hidden">
        {error ? (
          <div className="py-12 px-4 text-center space-y-3">
            <p className="text-sm text-destructive">{error}</p>
            <Button variant="outline" size="sm" onClick={loadLogs}>
              Try Again
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th className="text-left py-3 px-4 font-medium">Timestamp</th>
                  <th className="text-left py-3 px-4 font-medium">User</th>
                  <th className="text-left py-3 px-4 font-medium">Module</th>
                  <th className="text-left py-3 px-4 font-medium">Action</th>
                  <th className="text-left py-3 px-4 font-medium">Target</th>
                  <th className="text-right py-3 px-4 font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading ? (
                  Array.from({ length: 6 }).map((_, i) => (
                    <tr key={i}>
                      <td colSpan={6} className="py-3.5 px-4">
                        <div className="h-5 w-full rounded bg-muted animate-pulse" />
                      </td>
                    </tr>
                  ))
                ) : data.items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 px-4 text-center text-sm text-muted-foreground">
                      <History className="h-6 w-6 mx-auto mb-2 text-muted-foreground/60" />
                      No audit activity matches your current filters yet.
                    </td>
                  </tr>
                ) : (
                  data.items.map((item) => (
                    <tr key={item.id} className="hover:bg-muted/30 transition-colors">
                      <td className="py-3 px-4 text-xs text-muted-foreground whitespace-nowrap tabular-nums">
                        {new Date(item.created_at).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <p className="font-medium text-foreground">
                          {item.actor_name || item.actor_email || "System"}
                        </p>
                        {item.actor_name && item.actor_email && (
                          <p className="text-[11px] text-muted-foreground">{item.actor_email}</p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-muted-foreground whitespace-nowrap">
                        {AUDIT_MODULE_LABELS[item.module] || item.module}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium text-foreground whitespace-nowrap">
                        {formatActionLabel(item.action)}
                      </td>
                      <td className="py-3 px-4 text-xs text-muted-foreground max-w-[260px] truncate">
                        {item.entity_label || item.entity_id || "—"}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-8 text-xs gap-1"
                          onClick={() => setSelected(item)}
                        >
                          <Eye className="h-3.5 w-3.5" /> View
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        <div className="flex items-center justify-between px-4 py-3 border-t border-border text-xs text-muted-foreground">
          <span className="tabular-nums">
            Showing {rangeStart}–{rangeEnd} of {data.total.toLocaleString()}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1 text-xs"
              disabled={page === 0 || loading}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Previous
            </Button>
            <span className="px-2 tabular-nums">
              {page + 1} / {totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1 text-xs"
              disabled={page + 1 >= totalPages || loading}
              onClick={() => setPage((p) => p + 1)}
            >
              Next <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </Card>

      {/* Details Modal */}
      <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Audit Event Details</DialogTitle>
          </DialogHeader>
          {selected && (
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <p className="text-muted-foreground">Action</p>
                  <p className="font-medium text-foreground">{formatActionLabel(selected.action)}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Module</p>
                  <p className="font-medium text-foreground">
                    {AUDIT_MODULE_LABELS[selected.module] || selected.module}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">User</p>
                  <p className="font-medium text-foreground">
                    {selected.actor_name || selected.actor_email || "System"}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Timestamp</p>
                  <p className="font-medium text-foreground tabular-nums">
                    {new Date(selected.created_at).toLocaleString()}
                  </p>
                </div>
                <div className="col-span-2">
                  <p className="text-muted-foreground">Target</p>
                  <p className="font-medium text-foreground">
                    {selected.entity_label || selected.entity_id || "—"}
                    {selected.entity_type ? ` (${selected.entity_type})` : ""}
                  </p>
                </div>
              </div>

              <div>
                <p className="text-xs text-muted-foreground mb-1.5">Recorded Payload</p>
                <pre className="rounded-lg border border-border bg-muted/50 p-3 text-xs font-mono overflow-x-auto max-h-60 text-foreground">
                  {JSON.stringify(selected.details || {}, null, 2)}
                </pre>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminAuditLogs;

import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Plus,
  Search,
  Copy,
  Edit2,
  Eye,
  Trash2,
  Globe,
  EyeOff,
  BarChart3,
  Check,
  ExternalLink,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import type { LandingPageRecord, LandingPageStatus } from "@/lib/landingPages";
import { toast } from "sonner";

const STATUS_BADGE: Record<LandingPageStatus, string> = {
  published: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  draft: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  unpublished: "bg-muted text-muted-foreground",
};

const LandingPages = () => {
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const canCreate = hasPermission("landing_pages.create");
  const canEdit = hasPermission("landing_pages.edit");
  const canDelete = hasPermission("landing_pages.delete");

  const [pages, setPages] = useState<LandingPageRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | LandingPageStatus>("all");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<LandingPageRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api<LandingPageRecord[]>("/api/admin/landing-pages");
      setPages(res);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load landing pages");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pages.filter((p) => {
      if (statusFilter !== "all" && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        (p.campaign_name || "").toLowerCase().includes(q) ||
        (p.product?.name || "").toLowerCase().includes(q)
      );
    });
  }, [pages, search, statusFilter]);

  const totals = useMemo(() => {
    return pages.reduce(
      (acc, p) => {
        acc.total += 1;
        if (p.status === "published") acc.published += 1;
        acc.views += p.stats?.views || 0;
        acc.orders += p.stats?.orders || 0;
        acc.revenue += p.stats?.revenue || 0;
        return acc;
      },
      { total: 0, published: 0, views: 0, orders: 0, revenue: 0 }
    );
  }, [pages]);

  const handleCopyUrl = async (page: LandingPageRecord) => {
    const url = `${window.location.origin}/landing/${page.slug}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(page.id);
      toast.success("Landing page URL copied");
      setTimeout(() => setCopiedId((prev) => (prev === page.id ? null : prev)), 2000);
    } catch {
      toast.info(url);
    }
  };

  const handleToggleStatus = async (page: LandingPageRecord) => {
    const next: LandingPageStatus = page.status === "published" ? "unpublished" : "published";
    try {
      await api(`/api/admin/landing-pages/${page.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: next }),
      });
      toast.success(next === "published" ? "Landing page published" : "Landing page unpublished");
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update status");
    }
  };

  const handleDuplicate = async (page: LandingPageRecord) => {
    try {
      const copy = await api<LandingPageRecord>(`/api/admin/landing-pages/${page.id}/duplicate`, {
        method: "POST",
      });
      toast.success("Landing page duplicated as draft");
      navigate(`/admin/landing-pages/${copy.id}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not duplicate landing page");
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/api/admin/landing-pages/${deleteTarget.id}`, { method: "DELETE" });
      toast.success("Landing page deleted");
      setDeleteTarget(null);
      void load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete landing page");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display font-bold text-2xl sm:text-3xl text-foreground">Landing Pages</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Build conversion-focused product sales pages synced with Prime Cart inventory & orders.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" asChild className="gap-1.5">
            <Link to="/admin/landing-analytics">
              <BarChart3 className="h-4 w-4" /> Analytics
            </Link>
          </Button>
          {canCreate && (
            <Button asChild className="gap-1.5">
              <Link to="/admin/landing-pages/new">
                <Plus className="h-4 w-4" /> Create Landing Page
              </Link>
            </Button>
          )}
        </div>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Total Pages</p>
          <p className="text-2xl font-bold text-foreground mt-1 tabular-nums">{totals.total}</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">{totals.published} published</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Tracked Views</p>
          <p className="text-2xl font-bold text-foreground mt-1 tabular-nums">{totals.views.toLocaleString()}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Orders (DB)</p>
          <p className="text-2xl font-bold text-foreground mt-1 tabular-nums">{totals.orders.toLocaleString()}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Revenue (DB)</p>
          <p className="text-2xl font-bold text-primary mt-1 tabular-nums">৳{totals.revenue.toLocaleString()}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by title, URL slug, campaign, or product..."
            className="pl-9 h-9"
          />
        </div>
        <div className="flex items-center gap-1.5">
          {(["all", "published", "draft", "unpublished"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={`h-9 rounded-lg border px-3 text-xs font-semibold capitalize transition-colors ${
                statusFilter === s
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-muted-foreground hover:text-foreground"
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="rounded-2xl border border-border bg-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-left text-xs font-semibold text-muted-foreground">
                <th className="py-3 px-4">Page & URL</th>
                <th className="py-3 px-4">Product</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Views</th>
                <th className="py-3 px-4 text-right">Orders</th>
                <th className="py-3 px-4 text-right">CR</th>
                <th className="py-3 px-4 text-right">Revenue</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-muted-foreground">
                    Loading landing pages...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center space-y-2">
                    <p className="text-muted-foreground">No landing pages found.</p>
                    {canCreate && (
                      <Button asChild size="sm">
                        <Link to="/admin/landing-pages/new">Create Your First Landing Page</Link>
                      </Button>
                    )}
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-muted/25 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-foreground">{p.title}</div>
                      <div className="flex items-center gap-1.5 mt-0.5 text-xs text-muted-foreground">
                        <span className="font-mono">/landing/{p.slug}</span>
                        <button
                          type="button"
                          onClick={() => handleCopyUrl(p)}
                          className="text-primary hover:underline inline-flex items-center gap-0.5"
                          title="Copy live URL"
                        >
                          {copiedId === p.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        </button>
                      </div>
                      <div className="text-[11px] text-muted-foreground mt-0.5">
                        {p.campaign_name ? `${p.campaign_name} · ` : ""}
                        Created {new Date(p.created_at).toLocaleDateString()}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      {p.product ? (
                        <div className="flex items-center gap-2.5 min-w-[160px]">
                          {p.product.images?.[0] && (
                            <img
                              src={p.product.images[0]}
                              alt={p.product.name}
                              referrerPolicy="no-referrer"
                              className="h-9 w-9 rounded-lg object-cover border border-border shrink-0"
                            />
                          )}
                          <div className="min-w-0">
                            <p className="font-medium text-xs text-foreground truncate max-w-[160px]">{p.product.name}</p>
                            <p className="text-[11px] text-primary font-semibold tabular-nums">৳{p.product.price.toLocaleString()}</p>
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">Product removed</span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${STATUS_BADGE[p.status]}`}>
                        {p.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-muted-foreground">
                      {(p.stats?.views || 0).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-medium">
                      {(p.stats?.orders || 0).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-muted-foreground">
                      {(p.stats?.conversion_rate || 0).toFixed(2)}%
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-semibold text-primary">
                      ৳{(p.stats?.revenue || 0).toLocaleString()}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1">
                        {p.status === "published" && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            asChild
                            title="Open live page"
                          >
                            <Link to={`/landing/${p.slug}`}>
                              <ExternalLink className="h-4 w-4" />
                            </Link>
                          </Button>
                        )}
                        {canEdit && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            title="Edit landing page"
                            onClick={() => navigate(`/admin/landing-pages/${p.id}`)}
                          >
                            <Edit2 className="h-4 w-4" />
                          </Button>
                        )}
                        {!canEdit && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            title="Preview"
                            asChild
                          >
                            <Link to={`/landing/${p.slug}`}>
                              <Eye className="h-4 w-4" />
                            </Link>
                          </Button>
                        )}
                        {canCreate && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            title="Duplicate"
                            onClick={() => handleDuplicate(p)}
                          >
                            <Copy className="h-4 w-4" />
                          </Button>
                        )}
                        {canEdit && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            title={p.status === "published" ? "Unpublish" : "Publish"}
                            onClick={() => handleToggleStatus(p)}
                          >
                            {p.status === "published" ? (
                              <EyeOff className="h-4 w-4 text-amber-600" />
                            ) : (
                              <Globe className="h-4 w-4 text-emerald-600" />
                            )}
                          </Button>
                        )}
                        {canDelete && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive hover:text-destructive"
                            title="Delete"
                            onClick={() => setDeleteTarget(p)}
                          >
                            <Trash2 className="h-4 w-4" />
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
      </div>

      {/* In-app Delete Confirmation Dialog */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Landing Page</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete <strong>{deleteTarget?.title}</strong>? Existing orders placed from this page will remain safely preserved in Order Management.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleConfirmDelete} disabled={deleting}>
              {deleting ? "Deleting..." : "Delete Page"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default LandingPages;

import { useEffect, useState } from "react";
import { Download, RefreshCw, Eye, ShoppingBag, TrendingUp, CheckCircle2, MousePointerClick } from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { toast } from "sonner";

interface AnalyticsResponse {
  range: { from: string; to: string; group: "daily" | "weekly" | "monthly"; landing_page_id: string | null };
  pages: Array<{ id: string; title: string; slug: string; campaign_name: string; status: string }>;
  summary: {
    page_views: number;
    unique_visitors: number;
    product_views: number;
    add_to_cart: number;
    initiate_checkout: number;
    add_payment_info: number;
    total_orders: number;
    confirmed_orders: number;
    delivered_orders: number;
    cancelled_orders: number;
    landing_page_orders: number;
    general_shop_orders: number;
    revenue: number;
    aov: number;
    conversion_rate: number;
  };
  page_breakdown: Array<{
    id: string;
    title: string;
    slug: string;
    campaign_name: string;
    status: string;
    views: number;
    unique_visitors: number;
    product_views: number;
    add_to_cart: number;
    initiate_checkout: number;
    total_orders: number;
    confirmed_orders: number;
    delivered_orders: number;
    cancelled_orders: number;
    revenue: number;
    aov: number;
    conversion_rate: number;
  }>;
  traffic_sources: Array<{
    source: string;
    views: number;
    unique_visitors: number;
    orders: number;
    revenue: number;
    conversion_rate: number;
  }>;
  campaigns: Array<{
    key: string;
    utm_source: string;
    utm_medium: string;
    utm_campaign: string;
    utm_content: string;
    views: number;
    orders: number;
    revenue: number;
    conversion_rate: number;
  }>;
  time_series: Array<{ period: string; views: number; orders: number; revenue: number }>;
}

function escapeCsvCell(val: unknown): string {
  let s = String(val ?? "");
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

const LandingPageAnalytics = () => {
  const today = new Date();
  const thirtyDaysAgo = new Date(today.getTime() - 29 * 24 * 60 * 60 * 1000);

  const [from, setFrom] = useState(thirtyDaysAgo.toISOString().slice(0, 10));
  const [to, setTo] = useState(today.toISOString().slice(0, 10));
  const [group, setGroup] = useState<"daily" | "weekly" | "monthly">("daily");
  const [lpFilter, setLpFilter] = useState("");
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ from, to, group });
      if (lpFilter) params.set("landing_page_id", lpFilter);
      const res = await api<AnalyticsResponse>(`/api/admin/landing-analytics?${params.toString()}`);
      setData(res);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load analytics");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [from, to, group, lpFilter]);

  const handleExportCsv = () => {
    if (!data) return;
    const headers = [
      "Page Title",
      "Slug",
      "Campaign",
      "Views (Est.)",
      "Unique Visitors (Est.)",
      "Add to Cart (Est.)",
      "Initiate Checkout (Est.)",
      "Total Orders (DB)",
      "Confirmed Orders (DB)",
      "Delivered Orders (DB)",
      "Cancelled Orders (DB)",
      "Revenue BDT (DB)",
      "AOV BDT",
      "Conversion Rate %",
    ];
    const rows = data.page_breakdown.map((p) =>
      [
        p.title,
        `/landing/${p.slug}`,
        p.campaign_name,
        p.views,
        p.unique_visitors,
        p.add_to_cart,
        p.initiate_checkout,
        p.total_orders,
        p.confirmed_orders,
        p.delivered_orders,
        p.cancelled_orders,
        p.revenue,
        p.aov,
        p.conversion_rate,
      ]
        .map(escapeCsvCell)
        .join(",")
    );
    const csv = [headers.map(escapeCsvCell).join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `landing-analytics-${from}-to-${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Analytics CSV exported");
  };

  const s = data?.summary;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display font-bold text-2xl sm:text-3xl text-foreground">Landing Page Analytics</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Track campaign funnel performance alongside verified order & revenue totals from your database.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void load()} className="gap-1.5">
            <RefreshCw className="h-4 w-4" /> Refresh
          </Button>
          <Button size="sm" onClick={handleExportCsv} disabled={!data} className="gap-1.5">
            <Download className="h-4 w-4" /> Export CSV
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-2xl border border-border bg-card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
        <div>
          <Label htmlFor="an-from" className="text-xs">From Date</Label>
          <Input id="an-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1 h-9" />
        </div>
        <div>
          <Label htmlFor="an-to" className="text-xs">To Date</Label>
          <Input id="an-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 h-9" />
        </div>
        <div>
          <Label htmlFor="an-lp" className="text-xs">Landing Page</Label>
          <select
            id="an-lp"
            value={lpFilter}
            onChange={(e) => setLpFilter(e.target.value)}
            className="mt-1 w-full h-9 rounded-md border border-input bg-background px-2.5 text-sm"
          >
            <option value="">All Store & Landing Pages</option>
            {(data?.pages || []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label className="text-xs">Report Grouping</Label>
          <div className="grid grid-cols-3 gap-1 mt-1">
            {(["daily", "weekly", "monthly"] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGroup(g)}
                className={`h-9 rounded-md border text-xs font-semibold capitalize transition-colors ${
                  group === g
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-input bg-background text-muted-foreground hover:text-foreground"
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading && !data ? (
        <div className="py-16 flex items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        </div>
      ) : (
        <>
          {/* Section 1: Estimated Tracking Events */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <MousePointerClick className="h-4 w-4 text-muted-foreground" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Estimated Tracking Events (Browser & Server Events)
              </h2>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              {[
                { label: "Page Views", value: s?.page_views || 0, icon: Eye },
                { label: "Unique Visitors", value: s?.unique_visitors || 0, icon: Eye },
                { label: "Product Views", value: s?.product_views || 0, icon: Eye },
                { label: "Add to Cart", value: s?.add_to_cart || 0, icon: ShoppingBag },
                { label: "Initiate Checkout", value: s?.initiate_checkout || 0, icon: TrendingUp },
              ].map((m) => (
                <div key={m.label} className="rounded-xl border border-border bg-card p-4">
                  <p className="text-xs font-medium text-muted-foreground">{m.label}</p>
                  <p className="text-xl sm:text-2xl font-bold text-foreground mt-1 tabular-nums">
                    {m.value.toLocaleString()}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Section 2: Authoritative Order Records */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                Authoritative Order Records (Verified Database Totals)
              </h2>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
              <div className="rounded-xl border border-primary/25 bg-primary/[0.04] p-4">
                <p className="text-xs font-medium text-muted-foreground">Total Orders</p>
                <p className="text-2xl font-bold text-foreground mt-1 tabular-nums">{(s?.total_orders || 0).toLocaleString()}</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  LP {s?.landing_page_orders || 0} · Shop {s?.general_shop_orders || 0}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-card p-4">
                <p className="text-xs font-medium text-muted-foreground">Confirmed</p>
                <p className="text-2xl font-bold text-foreground mt-1 tabular-nums">{(s?.confirmed_orders || 0).toLocaleString()}</p>
              </div>
              <div className="rounded-xl border border-border bg-card p-4">
                <p className="text-xs font-medium text-muted-foreground">Delivered</p>
                <p className="text-2xl font-bold text-emerald-600 mt-1 tabular-nums">{(s?.delivered_orders || 0).toLocaleString()}</p>
              </div>
              <div className="rounded-xl border border-border bg-card p-4">
                <p className="text-xs font-medium text-muted-foreground">Cancelled</p>
                <p className="text-2xl font-bold text-destructive mt-1 tabular-nums">{(s?.cancelled_orders || 0).toLocaleString()}</p>
              </div>
              <div className="rounded-xl border border-primary/25 bg-primary/[0.04] p-4">
                <p className="text-xs font-medium text-muted-foreground">Revenue</p>
                <p className="text-2xl font-bold text-primary mt-1 tabular-nums">৳{(s?.revenue || 0).toLocaleString()}</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">AOV ৳{(s?.aov || 0).toLocaleString()}</p>
              </div>
              <div className="rounded-xl border border-border bg-card p-4">
                <p className="text-xs font-medium text-muted-foreground">Conversion Rate</p>
                <p className="text-2xl font-bold text-foreground mt-1 tabular-nums">{(s?.conversion_rate || 0).toFixed(2)}%</p>
              </div>
            </div>
          </div>

          {/* Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
              <h2 className="font-semibold text-sm text-foreground">Views & Orders Over Time</h2>
              <div className="h-[260px]">
                {(data?.time_series || []).length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
                    No activity recorded in this period.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data?.time_series || []}>
                      <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                      <XAxis dataKey="period" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Line type="monotone" dataKey="views" name="Views (Est.)" stroke="#64748b" strokeWidth={2} dot={false} />
                      <Line type="monotone" dataKey="orders" name="Orders (DB)" stroke="#700151" strokeWidth={2.5} dot={{ r: 3 }} />
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
              <h2 className="font-semibold text-sm text-foreground">Revenue by Traffic Source (DB)</h2>
              <div className="h-[260px]">
                {(data?.traffic_sources || []).length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
                    No source data recorded in this period.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data?.traffic_sources || []}>
                      <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                      <XAxis dataKey="source" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="revenue" name="Revenue (৳)" fill="#700151" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          </div>

          {/* Per-Page Comparison Table */}
          <div className="rounded-2xl border border-border bg-card overflow-hidden">
            <div className="px-5 py-4 border-b border-border">
              <h2 className="font-semibold text-base text-foreground">Landing Page Performance Comparison</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-muted/40 border-b border-border text-left text-xs font-semibold text-muted-foreground">
                    <th className="py-3 px-4">Landing Page</th>
                    <th className="py-3 px-4 text-right">Views</th>
                    <th className="py-3 px-4 text-right">Unique</th>
                    <th className="py-3 px-4 text-right">Checkout</th>
                    <th className="py-3 px-4 text-right">Orders</th>
                    <th className="py-3 px-4 text-right">Delivered</th>
                    <th className="py-3 px-4 text-right">CR</th>
                    <th className="py-3 px-4 text-right">AOV</th>
                    <th className="py-3 px-4 text-right">Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {(data?.page_breakdown || []).length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-muted-foreground text-sm">
                        No landing pages created yet.
                      </td>
                    </tr>
                  ) : (
                    (data?.page_breakdown || []).map((p) => (
                      <tr key={p.id} className="hover:bg-muted/25">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-foreground">{p.title}</div>
                          <div className="text-[11px] font-mono text-muted-foreground">/landing/{p.slug}</div>
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums text-muted-foreground">{p.views}</td>
                        <td className="py-3 px-4 text-right tabular-nums text-muted-foreground">{p.unique_visitors}</td>
                        <td className="py-3 px-4 text-right tabular-nums text-muted-foreground">{p.initiate_checkout}</td>
                        <td className="py-3 px-4 text-right tabular-nums font-semibold">{p.total_orders}</td>
                        <td className="py-3 px-4 text-right tabular-nums text-emerald-600">{p.delivered_orders}</td>
                        <td className="py-3 px-4 text-right tabular-nums">{p.conversion_rate.toFixed(2)}%</td>
                        <td className="py-3 px-4 text-right tabular-nums text-muted-foreground">৳{p.aov.toLocaleString()}</td>
                        <td className="py-3 px-4 text-right tabular-nums font-bold text-primary">৳{p.revenue.toLocaleString()}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Traffic Sources & UTM Campaigns */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-2xl border border-border bg-card overflow-hidden">
              <div className="px-5 py-4 border-b border-border">
                <h2 className="font-semibold text-base text-foreground">Traffic Sources</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-muted/40 border-b border-border text-left text-xs font-semibold text-muted-foreground">
                      <th className="py-2.5 px-4">Source</th>
                      <th className="py-2.5 px-4 text-right">Views</th>
                      <th className="py-2.5 px-4 text-right">Orders</th>
                      <th className="py-2.5 px-4 text-right">CR</th>
                      <th className="py-2.5 px-4 text-right">Revenue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {(data?.traffic_sources || []).length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-muted-foreground text-xs">
                          No traffic source activity yet.
                        </td>
                      </tr>
                    ) : (
                      (data?.traffic_sources || []).map((t) => (
                        <tr key={t.source}>
                          <td className="py-2.5 px-4 font-medium text-foreground">{t.source}</td>
                          <td className="py-2.5 px-4 text-right tabular-nums text-muted-foreground">{t.views}</td>
                          <td className="py-2.5 px-4 text-right tabular-nums font-medium">{t.orders}</td>
                          <td className="py-2.5 px-4 text-right tabular-nums">{t.conversion_rate.toFixed(2)}%</td>
                          <td className="py-2.5 px-4 text-right tabular-nums font-semibold text-primary">
                            ৳{t.revenue.toLocaleString()}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-card overflow-hidden">
              <div className="px-5 py-4 border-b border-border">
                <h2 className="font-semibold text-base text-foreground">UTM Campaign Breakdown</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-muted/40 border-b border-border text-left text-xs font-semibold text-muted-foreground">
                      <th className="py-2.5 px-4">Campaign / Source</th>
                      <th className="py-2.5 px-4 text-right">Views</th>
                      <th className="py-2.5 px-4 text-right">Orders</th>
                      <th className="py-2.5 px-4 text-right">Revenue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {(data?.campaigns || []).length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-muted-foreground text-xs">
                          Add UTM parameters (e.g. ?utm_source=facebook&utm_campaign=eid) to see campaign stats here.
                        </td>
                      </tr>
                    ) : (
                      (data?.campaigns || []).map((c) => (
                        <tr key={c.key}>
                          <td className="py-2.5 px-4">
                            <div className="font-medium text-foreground text-xs">{c.utm_campaign}</div>
                            <div className="text-[11px] text-muted-foreground">
                              {c.utm_source} / {c.utm_medium}
                              {c.utm_content ? ` · ${c.utm_content}` : ""}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 text-right tabular-nums text-muted-foreground">{c.views}</td>
                          <td className="py-2.5 px-4 text-right tabular-nums font-medium">{c.orders}</td>
                          <td className="py-2.5 px-4 text-right tabular-nums font-semibold text-primary">
                            ৳{c.revenue.toLocaleString()}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default LandingPageAnalytics;
